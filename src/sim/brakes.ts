/**
 * Air brake system for a passenger train with graduated release.
 *
 * The handle sets the equalizing reservoir on the locomotive. A relay makes the brake
 * pipe follow it, and the change travels back car by car. On each vehicle a control
 * valve compares the pipe with a control reservoir and sets cylinder pressure from a
 * supply reservoir, which is refilled through the main reservoir pipe.
 *
 * Pressures are gauge psi, as on the real instruments. Volumes are litres.
 */
import { AIR } from './config';
import { approach, clamp } from './units';

export interface BrakeHandles {
  /** Automatic brake, 0 = release, 1 = full service */
  brake: number;
  /** Locomotive-only brake, 0..1 */
  independent: number;
  emergency: boolean;
}

export class AirBrakes {
  /** Main and equalizing reservoirs */
  main = AIR.mainMax;
  equalizing: number;
  compressor = false;
  /** Per vehicle, front to back */
  readonly pipe: Float64Array;
  readonly control: Float64Array;
  readonly supply: Float64Array;
  readonly cylinder: Float64Array;
  /** Vehicles whose vent valve is dumping the pipe */
  readonly venting: boolean[];
  private readonly flow: Float64Array;

  /** Starts fully charged with a full service application. */
  constructor(readonly count: number) {
    const applied = AIR.pipe - AIR.fullReduction;
    this.equalizing = applied;
    this.pipe = new Float64Array(count).fill(applied);
    this.control = new Float64Array(count).fill(AIR.pipe);
    this.supply = new Float64Array(count).fill(AIR.mainMax);
    this.cylinder = new Float64Array(count).fill(AIR.fullCylinder);
    this.venting = Array(count).fill(false);
    this.flow = new Float64Array(count);
  }

  /** `electric` is the share (0..1) of the locomotive's automatic braking met by its motors. */
  step(dt: number, h: BrakeHandles, electric: number) {
    const { pipe, flow, count } = this;

    if (h.emergency) this.equalizing = 0;
    else {
      const reduction = h.brake > 0 ? AIR.minReduction + (AIR.fullReduction - AIR.minReduction) * clamp(h.brake, 0, 1) : 0;
      const target = AIR.pipe - reduction;
      this.equalizing = approach(this.equalizing, target, (target < this.equalizing ? AIR.reduceRate : AIR.chargeRate) * dt);
    }

    flow.fill(0);
    for (let i = 0; i + 1 < count; i++) {
      const f = (pipe[i] - pipe[i + 1]) * AIR.pipeConductance;
      flow[i] -= f;
      flow[i + 1] += f;
    }
    // Relay valve: feeds from the main reservoir or exhausts, whichever is needed.
    const relay = clamp((this.equalizing - pipe[0]) * AIR.relayGain, -AIR.relayExhaust, AIR.relayFeed);
    if (relay < 0 || this.main > pipe[0]) {
      flow[0] += relay;
      if (relay > 0) this.main -= (relay * dt * AIR.pipeVolume) / AIR.mainVolume;
    }
    if (h.emergency) this.venting[0] = true;
    for (let i = 0; i < count; i++) {
      // A fast enough drop trips this vehicle's vent valve, passing the emergency along.
      if (-flow[i] > AIR.ventTrip && pipe[i] > AIR.ventReset) this.venting[i] = true;
      if (this.venting[i]) flow[i] -= pipe[i] * AIR.ventRate;
      if (pipe[i] < AIR.ventReset && !(i === 0 && h.emergency)) this.venting[i] = false;
    }
    for (let i = 0; i < count; i++) pipe[i] = Math.max(pipe[i] + flow[i] * dt, 0);

    for (let i = 0; i < count; i++) {
      // The control reservoir remembers the charged pressure: it fills but does not drain.
      if (pipe[i] > this.control[i]) this.control[i] = Math.min(pipe[i], AIR.pipe);
      const drop = this.control[i] - pipe[i];
      const service = clamp(((drop - AIR.dead) / (AIR.fullReduction - AIR.dead)) * AIR.fullCylinder, 0, AIR.fullCylinder);
      const emergency = pipe[i] < AIR.emergencyBelow;
      let target = emergency ? AIR.emergencyCylinder : service;
      if (i === 0) {
        if (!emergency) target *= 1 - electric;
        target = Math.max(target, clamp(h.independent, 0, 1) * AIR.fullCylinder);
      }
      target = Math.min(target, this.supply[i]);
      const before = this.cylinder[i];
      const rate = target < before ? AIR.releaseRate : emergency ? AIR.emergencyRate : AIR.applyRate;
      this.cylinder[i] = approach(before, target, rate * dt);
      const used = Math.max(this.cylinder[i] - before, 0);
      this.supply[i] -= (used * AIR.cylinderVolume) / AIR.supplyVolume;
      const refill = Math.max(this.main - this.supply[i], 0) * AIR.supplyConductance * dt;
      this.supply[i] += refill;
      this.main -= (refill * AIR.supplyVolume) / AIR.mainVolume;
    }

    if (this.main < AIR.mainMin) this.compressor = true;
    if (this.main >= AIR.mainMax) this.compressor = false;
    if (this.compressor) this.main += AIR.compressorRate * dt;
  }
}
