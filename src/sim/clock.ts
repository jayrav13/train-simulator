import { DT } from './train';

/** How many seconds of the trip can pass in one real second */
export const RATES = [1, 1.5, 2] as const;
export type Rate = (typeof RATES)[number];

/** The most that one picture counts for, in real seconds. After a stall the trip slows down rather than jumps. */
export const STALL = 0.1;

/** Hands real time to the simulation in fixed steps. A faster trip takes more of the same steps, so it goes just as it would have. */
export class Clock {
  rate: Rate = 1;
  /** Time not yet worked off, less than one step, s */
  owed = 0;

  constructor(private readonly step: () => void) {}

  /** `real` seconds have passed for the player. */
  pass(real: number) { this.advance(Math.min(real, STALL) * this.rate); }

  /** Move the trip on by `seconds` of its own time. */
  advance(seconds: number) {
    this.owed += seconds;
    while (this.owed >= DT) {
      this.step();
      this.owed -= DT;
    }
  }
}
