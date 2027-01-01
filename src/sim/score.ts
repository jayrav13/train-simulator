import { SCORE } from './config';
import { leavesCost, timeTo } from './pace';
import type { Train } from './train';
import { clamp } from './units';

/** Points for each part, whole numbers. They add up to the score, out of 100. */
export interface Points { time: number; smooth: number; stop: number }

/** How one stop went. `off` is null if the train ran past without stopping. */
export interface Stop {
  station: string;
  /** Seconds behind the timetable; negative if early */
  late: number;
  /** Metres short of the mark; negative if past it */
  off: number | null;
  /** Seconds since the start on arrival, or on passing. This and what follows are not kept for the earliest trips */
  at?: number;
  /** Points for a smooth ride since the stop before, if that stretch were a trip of its own */
  smooth?: number;
  /** Seconds over the track limit since the stop before */
  over?: number;
}

/** What else is reported about a trip. None of it changes the score. */
export interface Drive {
  /** Seconds over the track limit */
  over: number;
  /** Automatic stops */
  stopped: number;
  /** Energy taken from the wires and given back by braking, J */
  used: number;
  returned: number;
}

export interface Result extends Points {
  total: number;
  /** Seconds taken */
  seconds: number;
  /** At the destination, as in `Stop` */
  late: number;
  off: number;
  stops: Stop[];
  /** Not kept for the earliest trips */
  drive?: Drive;
}

export const total = (p: Points) => p.time + p.smooth + p.stop;

export const timePoints = (late: number) =>
  Math.round(clamp(SCORE.time - Math.max(late, 0) / SCORE.secondsPerPoint, 0, SCORE.time));

export const stopPoints = (off: number) =>
  Math.round(SCORE.stop * clamp((SCORE.stopNone - Math.abs(off)) / (SCORE.stopNone - SCORE.stopFull), 0, 1));

/** A stop to be made: its mark, m, and when the timetable says to be there, s */
export interface Due { station: string; mark: number; arrive: number }

const tenth = (x: number) => Math.round(x * 10) / 10;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** Watches one trip and scores it. Time and stop points are the average over its stops. */
export class Score {
  /** Set once the train has stood at its destination for a moment */
  result: Result | null = null;
  /** Expected seconds behind the timetable at the next stop if the line ahead is clear; negative if early */
  late = 0;
  /** Whether the ride is rough enough at this moment to cost points */
  rough = false;
  /** Stops made or missed so far */
  readonly stops: Stop[] = [];

  private lost = 0;
  /** What had been lost, and the seconds over the limit, at the stop before */
  private before = { lost: 0, over: 0 };
  private speed = 0;
  /** What a passenger feels, m/s^2 */
  private felt = 0;
  private standing = 0;
  private sinceEstimate = Infinity;

  /** When each stop is due. Later than planned by what leaves on the rail cost */
  private readonly due: Due[];
  /** Whether that is so for the rest of the trip */
  private leaves = false;

  private readonly mass: number;

  constructor(private readonly train: Train, due: Due[]) {
    this.due = due.map((d) => ({ ...d }));
    this.mass = train.vehicles.reduce((m, u) => m + u.spec.mass, 0);
    this.late = timeTo(train, due[0].mark) - due[0].arrive;
  }

  /** When each stop is due, s from the start */
  get arrivals(): number[] {
    this.allow();
    return this.due.map((d) => d.arrive);
  }

  /**
   * The rail can change at any moment. From then on leaves add what they cost from here, and their end takes off what
   * they would still have cost. So time is given for what is driven on them, and changing just before a stop gains nothing.
   */
  private allow() {
    const { train, due, stops } = this;
    const leaves = train.rail === 'leaves';
    if (leaves === this.leaves || this.result) return;
    this.leaves = leaves;
    const left = due.slice(stops.length);
    const cost = leavesCost(train.route, train.vehicles.map((u) => u.spec), train.front, left.map((d) => d.mark), Math.max(train.speed, 0));
    left.forEach((d, i) => { d.arrive += leaves ? cost[i] : -cost[i]; });
    this.sinceEstimate = Infinity;
  }

  /** The score if the rest of the trip goes well and it stops on every mark. */
  get points(): Points {
    if (this.result) return this.result;
    const left = this.due.length - this.stops.length;
    const time = this.stops.map((s) => (s.off === null ? 0 : timePoints(s.late)));
    const stop = this.stops.map((s) => (s.off === null ? 0 : stopPoints(s.off)));
    return {
      time: Math.round(mean([...time, ...Array<number>(left).fill(timePoints(this.late))])),
      // A longer trip has more chances to be rough, so the loss is shared between its stretches.
      smooth: Math.round(Math.max(SCORE.smooth - this.lost / this.due.length, 0)),
      stop: Math.round(mean([...stop, ...Array<number>(left).fill(SCORE.stop)])),
    };
  }

  /** How the stretch since the stop before went. */
  private stretch(at: number, over: number) {
    const smooth = Math.round(Math.max(SCORE.smooth - (this.lost - this.before.lost), 0));
    const more = { at: tenth(at), smooth, over: tenth(over - this.before.over) };
    this.before = { lost: this.lost, over };
    return more;
  }

  /** The train ran past the next stop. `over` is the seconds over the limit so far. */
  miss(time: number, over: number) {
    this.stops.push({ station: this.due[this.stops.length].station, late: 0, off: null, ...this.stretch(time, over) });
    this.sinceEstimate = Infinity;
  }

  /**
   * `arrived` is whether the train is standing at the next stop, and `wait` how many seconds it still has
   * to stand at the last one, or null. `over` is the seconds over the limit so far. Returns true when a stop has just been made.
   */
  step(dt: number, time: number, arrived: boolean, wait: number | null = null, over = 0): boolean {
    if (this.result) return false;
    const { train } = this;
    this.allow();

    // The motion of the train as a whole. Single cars also get small shocks through the
    // couplers, which the driver can hardly avoid.
    const v = train.vehicles.reduce((p, u) => p + u.spec.mass * u.v, 0) / this.mass;
    const before = this.felt;
    this.felt += ((v - this.speed) / dt - before) * (1 - Math.exp(-dt / SCORE.evenOut));
    this.speed = v;
    const push = Math.max(Math.abs(this.felt) - SCORE.push, 0);
    const jerk = Math.max(Math.abs(this.felt - before) / dt - SCORE.jerk, 0);
    this.lost += (push * SCORE.pushCost + jerk * SCORE.jerkCost) * dt;
    this.rough = push > 0 || jerk > 0;

    const { station, mark, arrive } = this.due[this.stops.length];
    this.sinceEstimate += dt;
    if (this.sinceEstimate >= 0.5) {
      this.sinceEstimate = 0;
      this.late = time + (wait ?? 0) + timeTo(train, mark) - arrive;
    }

    this.standing = arrived && wait === null ? this.standing + dt : 0;
    if (this.standing < SCORE.settle) return false;
    const seconds = time - this.standing;
    this.standing = 0;
    this.late = seconds - arrive;
    this.rough = false;
    const off = mark - train.front;
    this.stops.push({ station, late: this.late, off, ...this.stretch(seconds, over) });
    this.sinceEstimate = Infinity;
    if (this.stops.length === this.due.length) {
      const { points } = this;
      this.result = { ...points, total: total(points), seconds, late: this.late, off, stops: this.stops };
    }
    return true;
  }
}
