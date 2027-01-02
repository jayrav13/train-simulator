import { CREEP, SCORE } from './config';
import { leavesCosts, timeTo, type LeavesCost } from './pace';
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

/** Before rounding */
const timeWorth = (late: number) => clamp(SCORE.time - Math.max(late, 0) / SCORE.secondsPerPoint, 0, SCORE.time);
export const timePoints = (late: number) => Math.round(timeWorth(late));

const stopWorth = (off: number) => SCORE.stop * clamp((SCORE.stopNone - Math.abs(off)) / (SCORE.stopNone - SCORE.stopFull), 0, 1);
export const stopPoints = (off: number) => Math.round(stopWorth(off));

/** A stop to be made: its mark, m, and when the timetable says to be there, s */
export interface Due { station: string; mark: number; arrive: number }

/** A train that has moved less than this has not moved, m */
const STAYS = 0.02;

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
  /** Whether the train stands, or as good as stands, where the next stop counts. Then `points` has what stopping right here gives. */
  near = false;
  /** While it is near and short of the mark: points that moving up to it would add to the trip at most, as that takes time too. Can be 0 on a trip with many stops. */
  gain = 0;
  /** The same for this stop alone, before rounding */
  worth = 0;
  /** Where the train stood when that was worked out, m */
  private stood = 0;
  /** Stops made or missed so far */
  readonly stops: Stop[] = [];

  /** Points that the rough moments have cost so far, before they are shared between the stops and rounded */
  lost = 0;
  /** What had been lost, and the seconds over the limit, at the stop before */
  private before = { lost: 0, over: 0 };
  private speed = 0;
  /** What a passenger feels, m/s^2 */
  private felt = 0;
  private standing = 0;
  private sinceEstimate = Infinity;

  /** Seconds given so far for leaves on the rail, what they cost on each stretch once there were any, and how far the train has come */
  private given = 0;
  private costs: LeavesCost[] | null = null;
  private readonly start: number;
  private furthest: number;
  /** When the stops made or missed so far were due */
  private readonly were: number[] = [];

  private readonly mass: number;

  constructor(private readonly train: Train, private readonly due: Due[]) {
    this.start = this.furthest = train.front;
    this.mass = train.vehicles.reduce((m, u) => m + u.spec.mass, 0);
    this.late = timeTo(train, due[0].mark) - due[0].arrive;
  }

  /** When each stop is due, s from the start. What the timetable says, and later where leaves on the rail cost time. */
  get arrivals(): number[] {
    let more = this.given;
    return this.due.map((d, i) => {
      if (i < this.were.length) return this.were[i];
      more += this.ahead(i);
      return d.arrive + more;
    });
  }

  /** Seconds that leaves will cost from here to a stop ahead, if they stay, since the stop before it */
  private ahead(i: number): number {
    const { train, due, stops } = this;
    if (train.rail !== 'leaves') return 0;
    this.costs ??= leavesCosts(train.route, train.vehicles.map((u) => u.spec), this.start, due.map((d) => d.mark));
    return this.costs[i].left(i === stops.length ? this.furthest : -Infinity);
  }

  /** When the next stop is due */
  private get next() { return this.due[this.stops.length].arrive + this.given + this.ahead(this.stops.length); }

  /**
   * Time is given for leaves metre by metre, for what they really cost there, as the rail can change at any moment:
   * so nobody gains by leaves that cost them nothing, and no stop is ever due earlier than on dry rail.
   */
  private allow(dt: number) {
    const { train, furthest } = this;
    this.furthest = Math.max(furthest, train.front);
    if (train.rail !== 'leaves') return;
    this.ahead(this.stops.length);
    this.given += this.costs![this.stops.length].lost(this.furthest, this.furthest - furthest, dt);
  }

  /** The score if the rest of the trip goes well and it stops on every mark, but for the next one while it is `near` that. */
  get points(): Points {
    return this.result ?? this.expected(this.late, this.near ? this.due[this.stops.length].mark - this.train.front : 0);
  }

  /** The same for a next stop `late` seconds behind the timetable and `off` metres from its mark. */
  private expected(late: number, off: number): Points {
    // Once all are made, there is no next one.
    const next = Math.min(this.due.length - this.stops.length, 1);
    const left = this.due.length - this.stops.length - next;
    const time = this.stops.map((s) => (s.off === null ? 0 : timePoints(s.late)));
    const stop = this.stops.map((s) => (s.off === null ? 0 : stopPoints(s.off)));
    return {
      time: Math.round(mean([...time, ...Array<number>(next).fill(timePoints(late)), ...Array<number>(left).fill(timePoints(this.late))])),
      // A longer trip has more chances to be rough, so the loss is shared between its stretches.
      smooth: Math.round(Math.max(SCORE.smooth - this.lost / this.due.length, 0)),
      stop: Math.round(mean([...stop, ...Array<number>(next).fill(stopPoints(off)), ...Array<number>(left).fill(SCORE.stop)])),
    };
  }

  /** What moving up to the mark is worth at most. The stops after it may make up for the time, so that counts for this one only. */
  private rollUp(mark: number): number {
    const off = mark - this.train.front;
    const { late, gain, stood } = this;
    this.stood = this.train.front;
    this.worth = 0;
    if (!this.near || off <= 0) return 0;
    const then = late + timeTo(this.train, mark);
    this.worth = stopWorth(0) - stopWorth(off) - (timeWorth(late) - timeWorth(then));
    const most = Math.max(total(this.expected(then, 0)) - total(this.expected(late, off)), 0);
    // For a train that stays where it is, time runs on, and rounding moves this to and fro by one: the higher of the two stays.
    return Math.abs(this.stood - stood) < STAYS && most === gain - 1 ? gain : most;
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
    this.were.push(this.next);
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
    this.allow(dt);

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

    const { station, mark } = this.due[this.stops.length];
    this.sinceEstimate += dt;
    // It may end at any moment now, and that is when it will have been made.
    const near = wait === null && Math.abs(train.speed) < CREEP && Math.abs(mark - train.front) <= SCORE.finishWithin;
    if (near !== this.near) {
      this.near = near;
      this.gain = this.worth = 0;
      this.sinceEstimate = Infinity;
    }
    if (this.sinceEstimate >= 0.5) {
      this.sinceEstimate = 0;
      this.late = time - (arrived ? this.standing : 0) + (wait ?? 0) + (near ? 0 : timeTo(train, mark)) - this.next;
      this.gain = this.rollUp(mark);
    }

    this.standing = arrived && wait === null ? this.standing + dt : 0;
    if (this.standing < SCORE.settle) return false;
    const seconds = time - this.standing;
    this.standing = 0;
    const due = this.next;
    this.were.push(due);
    this.late = seconds - due;
    this.rough = this.near = false;
    this.gain = this.worth = 0;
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
