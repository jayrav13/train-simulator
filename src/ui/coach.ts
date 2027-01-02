import type { Simulation } from '../sim/simulation';
import { farOff, stationBrake, stopsIn } from '../sim/advice';
import { ADVICE } from '../sim/config';
import { MPH } from '../sim/units';

/** Below this speed, m/s, the last metres begin: a little brake is worth asking for, and a lot is not */
export const LAST = 5;
/** What it asks for at least, and at most in the last metres. More than that jolts the passengers, and costs more points than the metres it saves. */
const LEAST = 0.2;
export const MOST = 0.5;
/** What it asks for at the very end, where 10% would stop the train a little short */
export const LIGHTEST = 0.05;
/** Slower than this, m/s, the train is as good as standing */
const CREEP = 0.25;
/** Holding on is good enough if the train then stands at most this far from the mark, m, or this share of the way left */
const SPARE = { metres: 1, share: 0.05 };
/** It is worth letting go of the brake for a while if even the lightest one would stop the train further short than this */
const FAR = { metres: 4, share: 0.15 };
/** It says that the brake is enough for this long before it asks for less, s of the trip, as the brakes do not wait for the reader */
const HOLD = 2;

const percent = (brake: number) => `${Math.round(brake * 100)}%`;
type Seen = Pick<Simulation, 'train' | 'trip' | 'next' | 'doors' | 'score' | 'safety' | 'autopilot' | 'signals'>;

/** What a driver who has never been here needs to be told: how to start, how to leave emergency, and how to brake for a stop. */
export class Coach {
  /** Whether the train has moved on this trip */
  private moved = false;
  /** What it is asking for, for the next stop, until the driver has done it */
  private asked: { verb: 'Brake' | 'Ease' | 'Release'; to: number; at: number } | null = null;
  /** Whether it is helping with that stop */
  private begun = false;
  /** When that was done, s of the trip */
  private since = -Infinity;

  begin() { this.moved = false; this.quiet(); }

  /** `held`: the train waits at a red signal. `rate`: how much faster than life the trip runs, as reading a note takes real time. */
  next(sim: Seen, held: boolean, rate = 1): string {
    const { train, trip, doors, score, safety, autopilot } = sim;
    const { controls: c } = train;
    const v = Math.abs(train.speed);
    if (v > 0.5) this.moved = true;
    if (autopilot || safety.penalty || doors !== null || score?.result) return this.quiet();
    if (c.emergency) return v < 0.01 ? 'Emergency brake: press Space to reset it' : 'Emergency brake: wait for the train to stop, then press Space';
    if (!this.moved) return held || c.throttle > 0 ? '' : c.brake > 0 ? 'Hold A to release the brake' : 'Hold W for power';
    return trip.open || c.reverser === -1 ? '' : this.stop(sim, rate);
  }

  private stop({ train, next: { mark, name }, safety, signals }: Seen, rate: number): string {
    const v = train.speed;
    const left = mark - train.front;
    const { brake } = train.controls;
    if (left <= 0 || v < CREEP) return this.quiet();
    // Once it has begun, it goes on to the end.
    if (!this.begun && farOff(v, left)) return '';
    const last = v < LAST;
    const { asked } = this;
    // Whoever has been told already is about to do it.
    const react = Math.max(ADVICE.react * rate - (asked ? train.time - asked.at : 0), 0);
    let need = Math.min(stationBrake(train, left, react), last ? MOST : 1);
    if (last && need <= 0.1 && stopsIn(train, LIGHTEST, react) <= left) need = LIGHTEST;
    // A limit or a signal may need what this stop does not.
    const other = safety.advice !== null || v > safety.limit * MPH || (signals.nextStop(train.front)?.s ?? Infinity) < mark;

    const spare = Math.max(SPARE.metres, left * SPARE.share);
    // What it asked for stays on the screen until it is done. Only more may become necessary meanwhile.
    if (asked) {
      // Not for a metre, or the number would go back and forth.
      if (asked.verb !== 'Release' && need > asked.to && stopsIn(train, asked.to, react) > left + spare) asked.to = need;
      if (asked.verb === 'Brake' ? brake < asked.to - 0.02 : !other && brake > asked.to + 0.015) return this.say(name);
    }
    if (asked) { this.asked = null; this.since = train.time; }

    const stands = left - stopsIn(train, brake, 0);
    // Too close for more brake to do anything in time, it is not worth a note.
    const late = brake > 0 && left < v * (react + ADVICE.lag) && stands > -3;
    const least = last || (this.begun && brake > 0) ? LEAST : ADVICE.from;
    if (need >= Math.max(least, brake + (this.begun ? 0.05 : 0.15)) && (!this.begun || (!late && stands < -spare))) return this.ask('Brake', need, train.time, name);
    if (brake < 0.02) return '';
    if (!this.begun) {
      // Whoever brakes without having been asked may do so for something else, until the stop itself is a reason.
      if (farOff(v, left, 0)) return '';
      this.begun = true;
    }
    if (other && stands > spare) return '';
    if (stands > spare && train.time - this.since >= (last ? 1 : HOLD)) {
      // Few large steps rather than many small ones, but the lightest brake as soon as it will do.
      if (need <= brake - (last || need <= 0.1 ? 0.045 : 0.18)) return this.ask('Ease', need, train.time, name);
      // Only where there is room to put it on again.
      if (need <= 0.1 && left > v * (2 * react + 4) && left - stopsIn(train, need, react) > Math.max(FAR.metres, left * FAR.share)) return this.ask('Release', 0, train.time, name);
    }
    return `Enough brake for ${name}. Hold it`;
  }

  private ask(verb: 'Brake' | 'Ease' | 'Release', to: number, at: number, name: string) {
    this.asked = { verb, to, at };
    this.begun = true;
    return this.say(name);
  }

  private say(name: string) {
    const { verb, to } = this.asked!;
    if (verb === 'Release') return `Release the brake, or you stop short of ${name}`;
    return `${verb === 'Ease' ? `Ease the brake to ${percent(to)}` : to >= 1 ? 'Brake fully' : `Brake to ${percent(to)}`} for ${name}`;
  }

  private quiet() { this.asked = null; this.begun = false; this.since = -Infinity; return ''; }
}
