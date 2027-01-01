import { peakAdhesion } from './adhesion';
import { slopeTo, stopRate } from './advice';
import { AIR, BRAKE_FADE, SAFETY, TRACTION } from './config';
import type { Station } from './route';
import { availableEffort, DT, type Train } from './train';
import { clamp, G, MPH } from './units';

/** Share of the grip that it pulls with where the rail is slippery. Dry rail holds all it asks for. */
const USE = 0.9;

/** How often it looks and moves the levers, s */
const EVERY = 0.1;

/**
 * Scripted driver: keeps under every limit ahead and stops at a station mark, as gently as `SCORE` asks.
 * Used by the tests, the train ahead and the autopilot. Call `update` every simulation step. It can take
 * over from any speed or handle position, but never runs backwards.
 */
export class Driver {
  /** Deceleration at which it starts braking, where the rail allows it, and the most it uses to come down to a limit it is over, m/s^2 */
  private readonly most = 0.5;
  private readonly firm = 0.6;
  /** The most it gains speed by, m/s^2: full power is rougher than passengers like, above all with few coaches */
  private readonly pull: number;
  /** Below the first speed, m/s, it eases the brake to this deceleration, m/s^2, so that the train does not stand still with a jolt */
  private readonly easeBelow: number;
  private readonly ease = 0.2;
  /** Time for the brake to take effect, s, from nothing and when it is already on */
  private readonly lag = 2.5;
  private readonly change = 0.8;
  private braking = false;
  private wait = 0;
  /** Speed of the whole train when it last looked, m/s, and how fast that changes, m/s^2 */
  private was: number | null = null;
  private gaining = 0;
  /** Of the whole train: kg, kg with what the turning parts add, and N */
  private readonly mass: number;
  private readonly inertia: number;
  private readonly service: number;

  /** Cab signal limit in mph, and where to stop for a signal, if any */
  cabLimit = Infinity;
  stopSignal = Infinity;

  /**
   * `brisk` is for the train ahead, which nobody scores: full power and no easing, so that it clears the signals
   * in good time. Driven more gently it would hold up every player behind it.
   */
  constructor(private readonly train: Train, public stop: Pick<Station, 'mark'>, brisk = false) {
    this.pull = brisk ? Infinity : 0.65;
    this.easeBelow = brisk ? 0 : 1.7;
    const { vehicles } = train;
    this.mass = vehicles.reduce((m, { spec }) => m + spec.mass, 0);
    this.inertia = vehicles.reduce((m, { spec }) => m + spec.mass * (1 + spec.rotating), 0);
    this.service = vehicles.reduce((f, { spec }) => f + spec.serviceBrake, 0);
  }

  private get target() { return Math.min(this.stop.mark, this.stopSignal); }

  /** Easing the brake, or about to. */
  private get slow() { return this.train.speed < this.easeBelow + 1; }

  /** On slippery rail it starts sooner, and sooner still on a downgrade. */
  private get plan(): number {
    const { train, most } = this;
    const v = Math.max(train.speed, 0);
    return Math.min(most, 0.7 * stopRate(train.rail, v, slopeTo(train, (v * v) / most)));
  }

  /** What holds the train back without any brake, N: resistance and the slope. Negative where it would run away. */
  private get drag(): number {
    const { vehicles, route, speed } = this.train;
    const v = Math.abs(speed);
    return vehicles.reduce((f, { s, spec: { mass, davis } }) => f + mass * G * route.grade(s) + davis.a + davis.b * v + davis.c * v * v, 0);
  }

  /** Brake handle position that slows the train at this rate, m/s^2. */
  private brakeFor(rate: number): number {
    const fade = 1 - (BRAKE_FADE * Math.abs(this.train.speed)) / (TRACTION.maxSpeed * MPH);
    const share = (rate * this.inertia - this.drag) / (this.service * fade);
    const reduction = AIR.dead + share * (AIR.fullReduction - AIR.dead);
    return clamp((reduction - AIR.minReduction) / (AIR.fullReduction - AIR.minReduction), 0.01, 1);
  }

  /** The most power that is still comfortable, 0..1. */
  private get gentle(): number {
    const available = availableEffort(this.train.speed);
    return available > 0 ? clamp((this.pull * this.inertia + this.drag) / available, 0, 1) : 0;
  }

  /** The most the locomotive can pull before its wheels slip, N, with sand or without. */
  private grip(sand: boolean): number {
    const { rail, speed, vehicles: [{ spec }] } = this.train;
    if (rail === 'dry') return Infinity;
    const mu = peakAdhesion(speed, rail, sand);
    // The leading wheels slip first, as pulling takes weight off them.
    return USE * mu * spec.mass * G / (1 + (2 * mu * TRACTION.drawHeight) / spec.truckSpacing);
  }

  /** Sand comes before the wheels slip, not after. It stays on for a little less than it took, so that it does not flicker. */
  private needsSand(pull: number, sanded: boolean) { return pull > this.grip(false) * (sanded ? 0.8 : 1); }

  /** Steady deceleration needed to meet the hardest restriction ahead. */
  private needed(): number {
    const { train, braking, easeBelow, ease } = this;
    // What is set now works only in a moment, so this looks at where the train will be by then.
    // At the end both look equally far, or the one would take back what the other decides.
    const now = train.speed;
    const close = braking || this.slow;
    const late = close ? this.change : this.lag;
    const v = close ? Math.max(now + this.gaining * late, 0) : now;
    const gone = ((now + v) / 2) * late;
    const need = (distance: number, target: number, least = 0.3) =>
      v <= target ? 0 : (v * v - target * target) / (2 * Math.max(distance - gone, least));
    const left = this.target - train.front;
    // Easing is for when there is room for it. Otherwise the place itself counts.
    let a = Math.max(need(left - easeBelow ** 2 / (2 * ease), easeBelow), need(left, 0));
    for (const l of train.route.data.speedLimits) {
      // A hair too fast in the last metres before a limit, which it is anyway 2 mph under, is no reason to brake hard.
      if (l.s > train.front) a = Math.max(a, need(l.s - train.front, (l.mph - 2) * MPH, v));
    }
    return a;
  }

  /** Undo what the driver before left behind; true while that keeps it from driving. */
  private recover(): boolean {
    const { train } = this;
    const c = train.controls;
    c.independent = 0;
    const still = Math.abs(train.speed) < 0.01;
    if (c.emergency) {
      c.throttle = 0;
      if (still) Object.assign(c, { emergency: false, brake: 1 });
      return true;
    }
    if (c.reverser !== 1) {
      Object.assign(c, { throttle: 0, brake: Math.max(c.brake, 0.5) });
      if (still) c.reverser = 1;
      return true;
    }
    if (train.penalty || train.doorsOpen) {
      Object.assign(c, { throttle: 0, brake: 1 });
      return true;
    }
    return false;
  }

  /** Follow how fast the speed of the whole train changes. Single cars also move a little against each other. */
  private feel() {
    const speed = this.train.vehicles.reduce((p, { spec, v }) => p + spec.mass * v, 0) / this.mass;
    this.gaining += ((speed - (this.was ?? speed)) / EVERY - this.gaining) * 0.3;
    this.was = speed;
  }

  update(dt = DT) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = EVERY;
    const { train } = this;
    const c = train.controls;
    this.feel();
    if (this.recover()) return;
    const left = this.target - train.front;
    const { slipping } = train.vehicles[0];
    const sanded = c.sand;
    // The motors take seconds to let go, so it sands until they have.
    c.sand = slipping || this.needsSand(train.effort, sanded);
    if (left < 0.5 || (train.speed < 0.3 && left < 1)) {
      // Standing, it holds the train firmly. Too fast to ease, it brakes for what is left, and past the place as hard as it can.
      const rate = Math.max(this.ease, train.speed ** 2 / (2 * Math.max(left, 0.3)));
      Object.assign(c, { throttle: 0, brake: train.speed < 0.05 ? 1 : this.brakeFor(rate) });
      return;
    }
    const need = this.needed();
    const limit = (Math.min(train.route.limitOver(train.rear, train.front), this.cabLimit) - 2) * MPH;
    const { plan } = this;
    if (need > plan) this.braking = true;
    else if (this.slow) {
      // Creeping up to the place. On a climb the train slows by itself, and the lightest brake is more than it may need:
      // it goes on for what that gives, and off only when next to nothing is left to do.
      const more = need - this.drag / this.inertia;
      if (need < 0.07 || more < 0.04) this.braking = false;
      else if (need > 0.12 && more > 0.16) this.braking = true;
    // Once it brakes, it goes on to the end rather than letting go and braking again, unless there is far more room than it needs.
    } else if (need < plan * 0.6) this.braking = false;

    // Brake for what is ahead or for being over the limit now, whichever needs more.
    const ahead = this.braking ? this.brakeFor(need) : 0;
    // Over the signal limit, braking lighter than the suppression level would run out the countdown.
    const least = train.speed > (this.cabLimit + 1) * MPH ? SAFETY.suppression : 0.1;
    const over = train.speed > limit + 1 ? Math.max(this.brakeFor(Math.min((train.speed - limit) * 0.12, this.firm, stopRate(train.rail, train.speed, 0))), least) : 0;
    if (ahead || over) {
      c.throttle = 0;
      c.brake = Math.max(ahead, over);
    } else {
      c.brake = 0;
      // Creep up to the mark gently if it stopped short.
      const wanted = clamp((Math.min(limit, 0.5 + left / 8) - train.speed) * 0.6, 0, this.gentle);
      const available = availableEffort(train.speed);
      c.sand ||= this.needsSand(wanted * available, sanded);
      c.throttle = available > 0 ? Math.min(wanted, this.grip(c.sand) / available) : 0;
    }
  }
}
