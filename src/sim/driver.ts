import type { Station } from './route';
import type { Train } from './train';
import { clamp, MPH } from './units';

/**
 * Scripted driver: keeps under every limit ahead and stops at a station mark.
 * Used by the tests and by the `?auto` demo.
 */
export class Driver {
  /** Planned deceleration, m/s^2 */
  private readonly decel = 0.55;

  constructor(private readonly train: Train, public stop: Station) {}

  /** Highest speed from which every restriction ahead can still be met, m/s. */
  private allowedSpeed(): number {
    const { train, stop } = this;
    const { route, front, rear } = train;
    let v = (route.limitOver(rear, front) - 2) * MPH;
    // Allow for the time the brakes take to build up.
    const reach = (s: number) => Math.max(s - front - train.speed * 1.5, 0);
    for (const l of route.data.speedLimits) {
      if (l.s > front) v = Math.min(v, Math.sqrt(((l.mph - 2) * MPH) ** 2 + 2 * this.decel * reach(l.s)));
    }
    const left = stop.mark - front;
    return Math.min(v, Math.sqrt(2 * this.decel * Math.max(left - Math.min(train.speed * 1.5, left * 0.3), 0)));
  }

  update() {
    const { train, stop } = this;
    const c = train.controls;
    if (stop.mark - train.front < 0.5 || (train.speed < 0.15 && stop.mark - train.front < 3)) {
      c.throttle = 0;
      c.brake = 1;
      return;
    }
    const error = this.allowedSpeed() - train.speed;
    const want = error * 0.6;
    if (want > 0) {
      c.brake = 0;
      c.throttle = clamp(want, 0, 1);
    } else {
      c.throttle = 0;
      c.brake = clamp(-want - 0.05, 0, 1);
    }
  }
}
