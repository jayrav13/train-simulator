import { slopeTo, stopRate } from './advice';
import { SAFETY } from './config';
import type { Station } from './route';
import { DT, type Train } from './train';
import { clamp, MPH } from './units';

/**
 * Scripted driver: keeps under every limit ahead and stops at a station mark.
 * Used by the tests, the train ahead and the autopilot. Call `update` every simulation step. It can take
 * over from any speed or handle position, but never runs backwards.
 */
export class Driver {
  /** Deceleration at which it starts braking, where the rail allows it, and full service deceleration, m/s^2 */
  private readonly most = 0.5;
  private readonly full = 0.95;
  /** Time for a brake change to take effect, s */
  private readonly lag = 2.5;
  private braking = false;
  private wait = 0;

  /** Cab signal limit in mph, and where to stop for a signal, if any */
  cabLimit = Infinity;
  stopSignal = Infinity;

  constructor(private readonly train: Train, public stop: Pick<Station, 'mark'>) {}

  private get target() { return Math.min(this.stop.mark, this.stopSignal); }

  /** On slippery rail it starts sooner, and sooner still on a downgrade. */
  private get plan(): number {
    const { train, most } = this;
    const v = Math.max(train.speed, 0);
    return Math.min(most, 0.7 * stopRate(train.rail, v, slopeTo(train, (v * v) / most)));
  }

  /** Steady deceleration needed to meet the hardest restriction ahead. */
  private needed(): number {
    const { train, lag } = this;
    const v = train.speed;
    const need = (distance: number, target: number) => {
      if (v <= target) return 0;
      const room = Math.max(distance - (this.braking ? 0 : v * lag), 0.5);
      return (v * v - target * target) / (2 * room);
    };
    let a = need(this.target - train.front, 0);
    for (const l of train.route.data.speedLimits) {
      if (l.s > train.front) a = Math.max(a, need(l.s - train.front, (l.mph - 2) * MPH));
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

  update(dt = DT) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.1;
    const { train } = this;
    const c = train.controls;
    if (this.recover()) return;
    const left = this.target - train.front;
    c.sand = train.vehicles[0].slipping;
    if (left < 0.3 || (train.speed < 0.3 && left < 3)) {
      Object.assign(c, { throttle: 0, brake: Math.max(c.brake, train.speed < 0.05 ? 1 : 0.4) });
      return;
    }
    const need = this.needed();
    const limit = (Math.min(train.route.limitOver(train.rear, train.front), this.cabLimit) - 2) * MPH;
    const { plan } = this;
    if (need > plan) this.braking = true;
    else if (need < plan * 0.35) this.braking = false;

    // Brake for what is ahead or for being over the limit now, whichever needs more.
    const ahead = this.braking ? clamp((need - 0.1) / (this.full - 0.1), 0.01, 1) : 0;
    // Over the signal limit, braking lighter than the suppression level would run out the countdown.
    const least = train.speed > (this.cabLimit + 1) * MPH ? SAFETY.suppression + 0.05 : 0.1;
    const over = train.speed > limit + 1 ? clamp((train.speed - limit) * 0.12, least, 0.8) : 0;
    if (ahead || over) {
      c.throttle = 0;
      c.brake = Math.max(ahead, over);
    } else {
      c.brake = 0;
      // Creep up to the mark gently if it stopped short.
      c.throttle = clamp((Math.min(limit, 0.5 + left / 8) - train.speed) * 0.6, 0, 1);
    }
  }
}
