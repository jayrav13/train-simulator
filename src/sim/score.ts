import { SCORE } from './config';
import { timeTo } from './pace';
import type { Train } from './train';
import { clamp } from './units';

/** Points for each part, whole numbers. They add up to the score, out of 100. */
export interface Points { time: number; smooth: number; stop: number }

export interface Result extends Points {
  total: number;
  /** Seconds taken, and seconds behind the timetable (negative if early) */
  seconds: number;
  late: number;
  /** Metres short of the mark; negative if past it */
  off: number;
}

export const total = (p: Points) => p.time + p.smooth + p.stop;

export const timePoints = (late: number) =>
  Math.round(clamp(SCORE.time - Math.max(late, 0) / SCORE.secondsPerPoint, 0, SCORE.time));

export const stopPoints = (off: number) =>
  Math.round(SCORE.stop * clamp((SCORE.stopNone - Math.abs(off)) / (SCORE.stopNone - SCORE.stopFull), 0, 1));

/** Watches one trip and scores it. */
export class Score {
  /** Set once the train has stood at its destination for a moment */
  result: Result | null = null;
  /** Expected seconds behind the timetable if the line ahead is clear; negative if early */
  late = 0;
  /** Whether the ride is rough enough at this moment to cost points */
  rough = false;

  private lost = 0;
  private speed = 0;
  /** What a passenger feels, m/s^2 */
  private felt = 0;
  private standing = 0;
  private sinceEstimate = Infinity;

  private readonly mass: number;

  constructor(private readonly train: Train, private readonly mark: number, readonly schedule: number) {
    this.mass = train.vehicles.reduce((m, u) => m + u.spec.mass, 0);
    this.late = timeTo(train, mark) - schedule;
  }

  /** The score if the rest of the trip goes well and it stops on the mark. */
  get points(): Points {
    return this.result ?? {
      time: timePoints(this.late),
      smooth: Math.round(Math.max(SCORE.smooth - this.lost, 0)),
      stop: SCORE.stop,
    };
  }

  step(dt: number, time: number, arrived: boolean) {
    if (this.result) return;
    const { train } = this;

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

    this.sinceEstimate += dt;
    if (this.sinceEstimate >= 0.5) {
      this.sinceEstimate = 0;
      this.late = time + timeTo(train, this.mark) - this.schedule;
    }

    this.standing = arrived ? this.standing + dt : 0;
    if (this.standing < SCORE.settle) return;
    const seconds = time - this.standing;
    const off = this.mark - train.front;
    this.late = seconds - this.schedule;
    this.rough = false;
    const points = { ...this.points, stop: stopPoints(off) };
    this.result = { ...points, total: total(points), seconds, late: this.late, off };
  }
}
