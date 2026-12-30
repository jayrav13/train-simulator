import { creepForce, peakAdhesion, type RailCondition } from './adhesion';
import { AirBrakes, type BrakeHandles } from './brakes';
import { ADHESION, AIR, BRAKE_FADE, COUPLER, TRACTION, type VehicleSpec } from './config';
import type { Route } from './route';
import { approach, clamp, G, MPH } from './units';

export interface Controls extends BrakeHandles {
  /** 0..1 */
  throttle: number;
  reverser: -1 | 0 | 1;
  sand: boolean;
}

export interface Vehicle {
  spec: VehicleSpec;
  /** Chainage of the vehicle centre, m */
  s: number;
  /** m/s, positive towards increasing chainage */
  v: number;
  /** Rim speed of each axle, m/s */
  rim: Float64Array;
  /** Slip/slide protection: share of torque each axle is allowed, 0..1 */
  grip: Float64Array;
  /** Any axle slipping or sliding well past peak adhesion */
  slipping: boolean;
}

/** Fixed simulation step. Couplers and wheels are stiff, so this stays small. */
export const DT = 1 / 480;

/** Wheel-rim effort available at a speed, N. */
export function availableEffort(v: number, power = TRACTION.peakPower): number {
  const speed = Math.abs(v);
  if (speed >= TRACTION.maxSpeed * MPH) return 0;
  const { maxEffort, corner } = TRACTION;
  const starting = maxEffort - (maxEffort - corner.effort) * Math.min(speed / corner.speed, 1);
  return Math.min(starting, power / Math.max(speed, 0.1));
}

/** Electric braking available at a speed, N. */
export function availableElectricBrake(v: number): number {
  const speed = Math.abs(v);
  const [off, full] = TRACTION.electricFade;
  const fade = clamp((speed - off) / (full - off), 0, 1);
  return fade * Math.min(TRACTION.maxElectricBrake, TRACTION.electricBrakePower / Math.max(speed, 0.1));
}

export class Train {
  readonly vehicles: Vehicle[];
  readonly controls: Controls = {
    throttle: 0, brake: 1, independent: 0, emergency: false, reverser: 1, sand: false,
  };
  readonly brakes: AirBrakes;
  readonly length: number;
  /** Set by the safety system: cuts power and applies full service until reset */
  penalty = false;
  /** While passengers get on and off, the brakes are held on and there is no power */
  doorsOpen = false;
  private readonly handles: BrakeHandles = { brake: 1, independent: 0, emergency: false };
  rail: RailCondition = 'dry';
  /** Tractive effort asked of the motors, N (signed). Slip control may deliver less. */
  effort = 0;
  /** Shares of motor effort and electric braking left after slip control */
  private motorGrip = 1;
  /** Electric braking effort, N, always positive */
  electricBrake = 0;
  /** Motor heating, 0 cold to 1 at the limit */
  heat = 0;
  /** Energy drawn from and returned to the wire, J */
  energyUsed = 0;
  energyReturned = 0;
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
      return {
        spec, s: centre, v: 0, slipping: false,
        rim: new Float64Array(spec.axles), grip: new Float64Array(spec.axles).fill(1),
      };
    });
    this.length = frontAt - s;
    this.gap = consist.slice(1).map((c, i) => (c.length + consist[i].length) / 2);
    this.couplerForce = this.gap.map(() => 0);
    this.force = new Float64Array(consist.length);
    this.brakes = new AirBrakes(consist.length);
  }

  get front() { return this.vehicles[0].s + this.vehicles[0].spec.length / 2; }
  get rear() { return this.front - this.length; }
  /** Effort actually delivered at the wheels, N */
  get deliveredEffort() { return this.effort * this.motorGrip; }
  get speed() { return this.vehicles[0].v; }

  step(dt = DT) {
    const { controls: c, vehicles, force, route, brakes } = this;
    const loco = vehicles[0];
    this.motors(dt);

    for (let i = 0; i < vehicles.length; i++) force[i] = -vehicles[i].spec.mass * G * route.grade(vehicles[i].s);
    for (let i = 0; i < this.gap.length; i++) {
      const a = vehicles[i];
      const b = vehicles[i + 1];
      const stretch = a.s - b.s - this.gap[i];
      const past = stretch - clamp(stretch, -COUPLER.slack, COUPLER.slack);
      let f = 0;
      if (past !== 0) {
        const closing = a.v - b.v;
        const loading = Math.tanh((closing * Math.sign(past)) / 0.02);
        f = past * COUPLER.stiffness * (1 + COUPLER.friction * loading) + closing * COUPLER.damping;
      }
      this.couplerForce[i] = f;
      force[i] -= f;
      force[i + 1] += f;
    }

    for (let i = 0; i < vehicles.length; i++) {
      const u = vehicles[i];
      const { spec } = u;
      const weight = spec.mass * G;
      const speed = Math.abs(u.v);
      const friction = (spec.serviceBrake * (brakes.cylinder[i] / AIR.fullCylinder)
        * (1 - (BRAKE_FADE * speed) / (TRACTION.maxSpeed * MPH))) / spec.axles;
      const electric = i === 0 ? this.electricBrake / spec.axles : 0;
      const drive = i === 0 ? this.effort / spec.axles : 0;
      const mu = peakAdhesion(u.v, this.rail, i === 0 && c.sand);

      // Curve resistance: about 0.7 m / radius of vehicle weight.
      const resist = spec.davis.a + spec.davis.b * speed + spec.davis.c * speed * speed
        + weight * 0.7 * Math.abs(route.curvature(u.s));

      // Brakes hold a stopped vehicle outright; the creep model alone would let it crawl.
      const holding = Math.min((friction + electric) * spec.axles, mu * weight) + resist;
      if (drive === 0 && speed < 0.02 && Math.abs(force[i]) < holding && friction > 0) {
        u.v = 0;
        u.rim.fill(0);
        u.slipping = false;
        continue;
      }
      // Pulling hard lifts weight off the leading truck and onto the trailing one.
      const transfer = i === 0 ? ((this.effort - Math.sign(u.v) * this.electricBrake) * TRACTION.drawHeight) / spec.truckSpacing / 2 : 0;
      const wheelMass = (spec.mass * spec.rotating) / spec.axles;
      const creepScale = Math.max(speed, ADHESION.minSpeed);
      let rail = 0;
      u.slipping = false;
      for (let k = 0; k < spec.axles; k++) {
        const load = weight / spec.axles + (k < spec.axles / 2 ? -transfer : transfer);
        const rim = u.rim[k];
        const [f, slope] = creepForce(rim, u.v, mu * load);
        // Implicit in the contact force, which is far stiffer than the time step.
        const inertia = wheelMass + dt * slope;
        const driven = rim + (dt * (drive * u.grip[k] - f)) / inertia;
        const next = approach(driven, 0, (dt * (friction + electric) * u.grip[k]) / inertia);
        rail += f + slope * (next - rim);
        u.rim[k] = next;

        const over = Math.abs(next - u.v) / creepScale > ADHESION.protectAt;
        u.grip[k] = clamp(u.grip[k] + (over ? -ADHESION.reduceRate : ADHESION.restoreRate) * dt, 0.05, 1);
        u.slipping ||= over;
      }
      const free = u.v + ((force[i] + rail) / spec.mass) * dt;
      u.v = approach(free, 0, (resist / spec.mass) * dt);
      u.s += u.v * dt;
    }

    this.motorGrip = loco.grip.reduce((a, b) => a + b, 0) / loco.grip.length;
    const line = TRACTION.efficiency;
    const power = Math.abs(this.deliveredEffort * loco.v);
    this.energyUsed += (power / line + TRACTION.headEndPower) * dt;
    this.energyReturned += this.electricBrake * this.motorGrip * Math.abs(loco.v) * line * dt;
    this.time += dt;
  }

  /** Update tractive effort, electric braking and the air brakes that blend with it. */
  private motors(dt: number) {
    const { controls: c, brakes, handles: h } = this;
    const loco = this.vehicles[0];
    h.brake = this.penalty || this.doorsOpen ? 1 : c.brake;
    h.independent = c.independent;
    h.emergency = c.emergency;
    const slew = (TRACTION.maxEffort / TRACTION.rampTime) * dt;

    // Power is cut while the automatic brake is applied, and until the pipe recovers.
    const interlock = h.emergency || h.brake > 0 || brakes.pipe[0] < AIR.pipe - AIR.fullReduction - 5;
    const { peakPower: peak, continuousPower: steady } = TRACTION;
    const load = Math.abs(this.deliveredEffort * loco.v) / steady;
    // Heats at the peak rate for thermalTime, then settles at continuous power.
    this.heat = clamp(this.heat + ((load * load - 1) / ((peak / steady) ** 2 - 1)) * (dt / TRACTION.thermalTime), 0, 1);
    const power = steady + (peak - steady) * clamp((1 - this.heat) / 0.1, 0, 1);
    const available = availableEffort(loco.v, power);
    const wanted = interlock ? 0 : clamp(c.throttle, 0, 1) * available * c.reverser;
    this.effort = clamp(approach(this.effort, wanted, slew), -available, available);

    // The motors take as much of the locomotive's automatic braking as they can.
    const drop = clamp((brakes.control[0] - brakes.pipe[0] - AIR.dead) / (AIR.fullReduction - AIR.dead), 0, 1);
    const call = c.emergency || brakes.pipe[0] < AIR.emergencyBelow ? 0 : drop * loco.spec.serviceBrake;
    const limit = availableElectricBrake(loco.v);
    this.electricBrake = Math.min(approach(this.electricBrake, Math.min(call, limit), slew), limit);
    brakes.step(dt, h, call > 0 ? clamp(this.electricBrake / call, 0, 1) : 0);
  }
}
