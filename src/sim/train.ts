import { BRAKE, COUPLER, TRACTION, type VehicleSpec } from './config';
import type { Route } from './route';
import { approach, clamp, G, MPH } from './units';

export interface Controls {
  /** 0..1 */
  throttle: number;
  /** 0..1 of full service */
  brake: number;
  emergency: boolean;
  reverser: -1 | 0 | 1;
}

export interface Vehicle {
  spec: VehicleSpec;
  /** Chainage of the vehicle centre, m */
  s: number;
  /** m/s, positive towards increasing chainage */
  v: number;
  /** Current friction brake force available at the wheel, N */
  brakeForce: number;
}

/** Fixed simulation step. Couplers are stiff, so this stays small. */
export const DT = 1 / 480;

/** Wheel-rim effort available at a speed, N. */
export function availableEffort(v: number): number {
  const speed = Math.abs(v);
  if (speed >= TRACTION.maxSpeed * MPH) return 0;
  return Math.min(TRACTION.maxEffort, TRACTION.peakPower / Math.max(speed, 0.1));
}

export class Train {
  readonly vehicles: Vehicle[];
  readonly controls: Controls = { throttle: 0, brake: 1, emergency: false, reverser: 1 };
  readonly length: number;
  /** Actual tractive effort, N (signed by the reverser) */
  effort = 0;
  time = 0;
  /** Force in each coupler, N, positive in tension. Entry i joins vehicles i and i+1. */
  readonly couplerForce: number[];

  private readonly gap: number[];
  private readonly force: Float64Array;

  constructor(readonly route: Route, consist: VehicleSpec[], frontAt: number) {
    let s = frontAt;
    this.vehicles = consist.map((spec) => {
      const centre = s - spec.length / 2;
      s -= spec.length;
      return { spec, s: centre, v: 0, brakeForce: spec.serviceBrake };
    });
    this.length = frontAt - s;
    this.gap = consist.slice(1).map((c, i) => (c.length + consist[i].length) / 2);
    this.couplerForce = this.gap.map(() => 0);
    this.force = new Float64Array(consist.length);
  }

  get front() { return this.vehicles[0].s + this.vehicles[0].spec.length / 2; }
  get rear() { return this.front - this.length; }
  get speed() { return this.vehicles[0].v; }

  step(dt = DT) {
    const { controls: c, vehicles, force, route } = this;
    const braking = c.emergency || c.brake > 0;

    // Power is cut while braking, as the real interlock does.
    const demand = braking ? 0 : clamp(c.throttle, 0, 1);
    const available = availableEffort(vehicles[0].v);
    const target = demand * available * c.reverser;
    this.effort = approach(this.effort, target, (TRACTION.maxEffort / TRACTION.rampTime) * dt);
    this.effort = clamp(this.effort, -available, available);

    for (let i = 0; i < vehicles.length; i++) {
      const { spec, s } = vehicles[i];
      force[i] = -spec.mass * G * route.grade(s);
    }
    force[0] += this.effort;

    for (let i = 0; i < this.gap.length; i++) {
      const a = vehicles[i];
      const b = vehicles[i + 1];
      const stretch = a.s - b.s - this.gap[i];
      const past = stretch - clamp(stretch, -COUPLER.slack, COUPLER.slack);
      const f = past === 0 ? 0 : past * COUPLER.stiffness + (a.v - b.v) * COUPLER.damping;
      this.couplerForce[i] = f;
      force[i] -= f;
      force[i + 1] += f;
    }

    for (let i = 0; i < vehicles.length; i++) {
      const u = vehicles[i];
      const { spec } = u;
      const wanted = spec.serviceBrake * (c.emergency ? BRAKE.emergencyRatio : clamp(c.brake, 0, 1));
      const time = c.emergency ? BRAKE.emergencyTime : wanted > u.brakeForce ? BRAKE.applyTime : BRAKE.releaseTime;
      u.brakeForce = approach(u.brakeForce, wanted, (spec.serviceBrake / time) * dt);

      const speed = Math.abs(u.v);
      // Curve resistance: about 0.8 lb/ton per degree of curve, i.e. 0.7 m / radius of weight.
      const curve = spec.mass * G * 0.7 * Math.abs(route.curvature(u.s));
      const resist = spec.davis.a + spec.davis.b * speed + spec.davis.c * speed * speed + curve + u.brakeForce;

      // Resistance opposes motion and can hold the vehicle still, but never reverse it.
      const m = spec.mass * (1 + spec.rotating);
      const free = u.v + (force[i] / m) * dt;
      u.v = approach(free, 0, (resist / m) * dt);
      u.s += u.v * dt;
    }
    this.time += dt;
  }
}
