import type { Simulation } from '../sim/simulation';
import { farOff, stationBrake, stopsIn } from '../sim/advice';
import { ADVICE, CREEP, PLAN, SCORE, zoneOf } from '../sim/config';
import { CAB } from '../sim/signals';
import { MPH } from '../sim/units';

/** Below this speed, m/s, the last metres begin: a little brake is worth asking for, and a lot is not */
export const LAST = 5;
/** What it asks for at least, and at most in the last metres. More than that jolts the passengers, and costs more points than the metres it saves. */
const LEAST = 0.2;
export const MOST = 0.5;
/** What it asks for at the very end, where 10% would stop the train a little short */
export const LIGHTEST = 0.05;
/** Holding on is good enough if the train then stands at most this far from the mark, m, or this share of the way left */
const SPARE = { metres: 1, share: 0.05 };
/** Standing this far past the mark is near enough not to speak of it, m */
const PAST = 2;
/** How far the forecast can be off, as a share of the way left */
const SURE = 0.03;
/** It is worth letting go of the brake for a while if even the lightest one would stop the train further short than this */
const FAR = { metres: 4, share: 0.25, again: 0.4 };
/** It says that the brake is enough for this long before it asks for less, s of the trip, as the brakes do not wait for the reader */
const HOLD = 2;
/** Less brake than this is none */
const ON = 0.02;
/** The lever is where it was asked for, or as near to it as a hand on a key gets */
const NEAR = 0.02;
export const MISS = 0.055;
/** The lever has come to rest if it has not moved for this long, s */
const REST = 0.3;
/** Braking for this long far from the stop is taken to be for it, s */
const EARLY = 5;
/** A train that could go on may stand for this long before it is told how, s as the player has them: whoever means to go on has begun by then */
export const STUCK = 4;
/** Nearer to its stop than this, m, it stands too far from it. Further away it just stands. */
const SHORT = 1000;
/** Slower than this, m/s, the train stands */
const STANDS = 0.01;

/** Whether the train rolls against the way it is set to go, as on a climb before the power holds it */
const rollsBack = ({ speed, controls }: Seen['train']) => speed * controls.reverser < -STANDS;
/**
 * What is left to do to get going, or nothing. Both keys are named at once: power cannot come before the brake is off, but if it
 * follows within about two seconds the train does not roll back on any climb of these lines.
 */
const start = (train: Seen['train']) => {
  const { brake, independent, throttle, reverser } = train.controls;
  if (reverser === -1) return 'press R to go forward';
  if (brake > 0) return 'hold A to release the brake, then W';
  if (independent > 0) return 'hold Q to release the locomotive brake, then W';
  return throttle > 0 && !rollsBack(train) ? '' : 'hold W for power';
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const percent = (brake: number) => `${Math.round(brake * 100)}%`;
type Seen = Pick<Simulation, 'train' | 'trip' | 'next' | 'doors' | 'score' | 'safety' | 'autopilot' | 'signals' | 'lastCall' | 'traffic'>;

/** What a driver who has never been here needs to be told: how to start, also after standing for no reason, how to leave emergency, and how to brake for a stop. */
export class Coach {
  /** Whether the train has moved on this trip */
  private moved = false;
  /** What it is asking for, for the next stop, until the driver has done it */
  private asked: { verb: 'Brake' | 'Ease' | 'Release'; to: number; at: number; from: number } | null = null;
  /** Whether it is helping with that stop */
  private begun = false;
  /** When that was done, s of the trip, and the brake it was about */
  private since = -Infinity;
  private told: number | null = null;
  /** The speed at which the brake went on, m/s, and when */
  private onset = 0;
  private braked = 0;
  /** Where the brake lever was last, and since when it has not moved */
  private lever = 0;
  private still = -Infinity;
  /** Whether it has had the brake let go once for this stop. Again only if there is much to gain, or it would go back and forth. */
  private let = false;
  /** How far from the number it was told the driver has set the brake */
  private hand = 0;
  /** How far past the mark it has said the train will stand */
  private over: 'little' | 'far' | 'missed' | null = null;

  /** Since when the train has been standing with nothing to wait for, s of the trip. -Infinity once it has been told. */
  private idle: number | null = null;

  begin() { this.moved = false; this.hand = 0; this.idle = null; this.quiet(); }

  /** `held`: the train waits at a red signal. `rate`: how much faster than life the trip runs, as reading a note takes real time. */
  next(sim: Seen, held: boolean, rate = 1): string {
    const { train, trip, doors, score, safety, autopilot } = sim;
    const { controls: c } = train;
    const v = Math.abs(train.speed);
    if (v > 0.5 && !rollsBack(train)) this.moved = true;
    const { idle } = this;
    this.idle = null;
    if (autopilot || safety.penalty || doors !== null || score?.result) return this.quiet();
    if (c.emergency) return v < 0.01 ? 'Emergency brake: press Space to reset it' : 'Emergency brake: wait for the train to stop, then press Space';
    if (!this.moved) return held ? '' : capital(start(train));
    // Once it has been told how to go on, rolling back is no going on.
    if (v < STANDS || (idle === -Infinity && rollsBack(train))) {
      this.quiet();
      return held ? '' : this.stuck(sim, idle, rate);
    }
    return trip.open || c.reverser === -1 ? '' : this.stop(sim, rate);
  }

  /** For a train that stands between stops although it may go on. Nobody has to go on in open mode, and near the mark `heading` speaks. */
  private stuck({ train, trip, next: { mark }, signals, safety, lastCall, traffic }: Seen, idle: number | null, rate: number): string {
    const left = mark - train.front;
    if (trip.open || left <= zoneOf(false)) return '';
    // With the next signal at stop, or a train in the same block, it waits, unless its stop comes first.
    const ends = Math.min(signals.nextStop(train.front)?.s ?? Infinity, traffic?.rear ?? Infinity);
    if (safety.cab.mph <= CAB.approach.mph && ends < mark) return '';
    this.idle = idle ?? train.time;
    if (train.time - this.idle < STUCK * rate) return '';
    this.idle = -Infinity;
    const how = start(train);
    return how && `${left < SHORT ? `Too far from the mark to ${lastCall ? 'finish' : 'open the doors'}` : 'The way is clear'}: ${how}`;
  }

  private stop({ train, next: { mark, name }, safety, signals, lastCall }: Seen, rate: number): string {
    const v = train.speed;
    const left = mark - train.front;
    const { brake } = train.controls;
    if (left <= 0 || (v < CREEP && brake >= ON)) return this.quiet();
    if (brake < ON || this.onset === 0) [this.onset, this.braked] = [v, train.time];
    // Once it has begun, it goes on to the end. Whoever brakes early is judged by the speed they had.
    if (!this.begun && farOff(this.onset, left)) return '';
    const last = v < LAST;
    const most = last ? MOST : 1;
    const { asked } = this;
    // Whoever has been told already is about to do it.
    const react = Math.max(ADVICE.react * rate - (asked ? train.time - asked.at : 0), 0);
    const moving = Math.abs(brake - this.lever) > 1e-4;
    if (moving) [this.lever, this.still] = [brake, train.time];
    const rests = train.time - this.still > REST;
    // Where this hand puts the lever, beside what it is told: the next number allows for it.
    if (asked && asked.verb !== 'Release' && rests && Math.abs(brake - asked.from) > 0.01 && Math.abs(brake - asked.to) <= MISS) this.hand = brake - asked.to;
    const { hand } = this;
    let need = Math.min(stationBrake(train, left, react, hand), most);
    if (need <= 0.1 && (last || (this.told !== null && this.told <= 0.1)) && LIGHTEST + hand > ON && stopsIn(train, LIGHTEST + hand, react, left) <= left - 0.5) need = LIGHTEST;
    const spare = Math.max(SPARE.metres, left * SPARE.share);
    const hold = `Enough brake for ${name}. Hold it`;
    /** How far short of the mark it stands if the lever stays; negative if past it */
    const stands = left - stopsIn(train, brake, 0, left + PLAN.missed * 2);

    // What it asked for stays on the screen until the hand has come to rest and the train will stop as it should.
    if (asked) {
      const { verb } = asked;
      // Not more for a metre, or the number would go back and forth, and not while the hand is on its way.
      if (verb === 'Brake' && rests && need > asked.to && stopsIn(train, Math.min(asked.to + hand, 1), react, left + spare) > left + spare) asked.to = need;
      asked.to = Math.min(asked.to, most);
      const there = Math.abs(brake - asked.to) <= NEAR;
      // Who sets the lever a little off what it said has done it, if that will do.
      const near = rests && Math.abs(brake - asked.from) > 0.01 && Math.abs(brake - asked.to) <= MISS;
      const other = this.needed(train, mark, safety, signals);
      const open = verb === 'Brake' ? stands < (there ? -spare : 0) && brake < most - MISS
        : !other && stands > 0 && brake >= ON && !there && !(near && verb === 'Ease');
      if (open || (!rests && (verb === 'Brake' || !other))) return this.say(name);
    }
    if (asked) { this.told = asked.to; this.asked = null; this.since = train.time; }

    if (!this.begun) {
      if (need >= Math.max(last ? LEAST : ADVICE.from, brake + 0.15)) return this.ask('Brake', need, train.time, name);
      // Braking for a moment is no stop.
      if (brake < ON || this.needed(train, mark, safety, signals) || (stands > spare && farOff(v, left, 0) && train.time - this.braked < EARLY)) return '';
      this.begun = true;
    }
    // Let go because it said so, it takes the brake again as gently.
    if (brake < ON) {
      const creeps = last && left < v * (react + ADVICE.lag + 1) + 1;
      return creeps || need >= (last || (this.told ?? 1) <= 0.1 ? LEAST : ADVICE.from) ? this.ask('Brake', Math.max(need, LEAST), train.time, name) : '';
    }
    // With the whole brake on there is nothing left to ask for, so it says sooner what will come of it.
    const whole = brake >= most - MISS;
    if (stands < -(this.over ? PAST / 2 : whole ? Math.max(PAST, left * SURE) : spare)) {
      // Too close for more brake to do anything in time, it is not worth asking.
      const late = left < v * (react + ADVICE.lag) && stands > -3;
      if (!late && !whole) return this.ask('Brake', need, train.time, name);
      if (this.over || stands < -PAST) return this.past(-stands, left, lastCall, name);
    }
    this.over = null;
    if (stands > spare * 1.5) {
      // A lower limit first, which the panel about it or this same brake takes care of.
      if (this.needed(train, mark, safety, signals)) return safety.advice?.enough === false || (signals.nextStop(train.front)?.s ?? Infinity) < mark ? '' : hold;
      if (rests && train.time - this.since >= (last ? 1.5 : HOLD)) {
        // Only where there is room to put it on again.
        const far = this.let ? FAR.again : FAR.share;
        if (need <= 0.1 && left > v * (2 * react + 4) && left - stopsIn(train, Math.max(LIGHTEST + hand, ON), react) > Math.max(FAR.metres, left * far)) return this.ask('Release', 0, train.time, name);
        // Few large steps rather than many small ones, but the lightest brake as soon as it will do.
        if (need + hand <= brake - (last || need <= 0.1 ? 0.045 : 0.18)) return this.ask('Ease', need, train.time, name);
      }
    }
    return hold;
  }

  /** Whether something else than the stop may need the brake: a limit, here or before the mark, or a signal */
  private needed({ route, front, speed }: Seen['train'], mark: number, safety: Seen['safety'], signals: Seen['signals']) {
    return safety.advice !== null || speed > safety.limit * MPH || (signals.nextStop(front)?.s ?? Infinity) < mark
      || route.data.speedLimits.some((l) => l.s > front && l.s < mark && speed > l.mph * MPH);
  }

  /** What is left to do for a train that no brake stops in time. `by` is how far past the mark it will stand, m. What it says stays, as `by` changes a little all the time. */
  private past(by: number, left: number, lastCall: boolean, name: string) {
    const little = SCORE.stopNone + left * SURE;
    if (this.over === null || (this.over === 'little' && by > little * 1.3)) {
      this.over = by <= little ? 'little' : by > PLAN.missed && !lastCall ? 'missed' : 'far';
    }
    return {
      little: `You stop a little past the mark at ${name}. Hold the brake`,
      far: `Too late for ${name}. Brake to a stop, then back up to the mark`,
      missed: `Too late to stop at ${name}. You may drive on to the next stop`,
    }[this.over];
  }

  private ask(verb: 'Brake' | 'Ease' | 'Release', to: number, at: number, name: string) {
    if (verb === 'Release') this.let = true;
    this.asked = { verb, to, at, from: this.lever };
    this.begun = true;
    this.over = null;
    return this.say(name);
  }

  private say(name: string) {
    const { verb, to } = this.asked!;
    if (verb === 'Release') return `Release the brake, or you stop short of ${name}`;
    if (verb === 'Ease') return `Ease the brake to ${percent(to)}, or you stop short of ${name}`;
    return `${to >= 1 ? 'Brake fully' : `Brake to ${percent(to)}`} for ${name}`;
  }

  private quiet() {
    this.asked = this.told = this.over = null;
    this.begun = false;
    this.since = -Infinity;
    this.onset = 0;
    this.let = false;
    return '';
  }
}
