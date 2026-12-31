/**
 * Decides what the train sounds like at each moment: how loud and how high each running sound is, and
 * which single knocks and strokes are due. No audio here, so it can be tested. `engine.ts` makes the sound.
 */
import { AIR, TRACTION } from '../sim/config';
import type { Simulation } from '../sim/simulation';
import { clamp } from '../sim/units';

/** Sounds that run on and change with the train */
export const RUNNING = ['motor', 'inverter', 'hum', 'fans', 'roll', 'roar', 'sing', 'wind', 'air', 'squeal', 'flange', 'compressor', 'sand', 'rain', 'horn'] as const;
export type Running = (typeof RUNNING)[number];
/** Loudness 0..1, and pitch in Hz where it changes */
export interface Level { loud: number; hz: number }
/** One knock or stroke. `after` is in seconds from now, `pan` from -1 left to 1 right. */
export interface Strike { kind: 'joint' | 'coupler' | 'bell' | 'crossing' | 'puff' | 'blowoff'; after: number; loud: number; pan: number }
export interface Mix { levels: Record<Running, Level>; strikes: Strike[]; pan: number; /** Turns of the wheels a second */ wheel: number; /** Whether something overhead throws the sound back */ under: boolean }

/** Where the camera is, in route coordinates, and which way is right */
export interface Ear {
  x: number; y: number; z: number;
  right: [x: number, y: number];
  /** Standing still beside the line, so that a passing train changes pitch */
  still: boolean;
}
export interface Crossing { x: number; y: number }

/** Distance at which sounds begin to fade, m */
const NEAR = 40;
const fade = (d: number) => Math.min((NEAR / Math.max(d, 1)) ** 1.3, 1);
const SOUND = 343;

/** Gears and motor electronics, chosen by ear from how such trains sound. All estimated. */
const WHINE = 21; // Hz per m/s
/** The electronics hold one steady note while the train starts, and rise only a little: a note that climbed or
 *  stepped with speed would sound like an engine being revved through its gears. */
const SWITCHING = 440; // Hz
const DRIFT = 2.5; // Hz per m/s
/** Seconds for the sound of the motors to follow a change of power */
const EASE = 0.7;
/** Fans: how much of the way to a new speed they go in a second */
const FAN = 0.35;
/** Across a coach wheel, m */
const WHEEL = 0.914;
/** Brakes let go of their last air below this, psi */
const LAST_AIR = 5;
/** Between the axles of a truck, m */
const AXLES = 2.6;
/** Strokes a second */
const BELL = 2;
const CROSSING_BELL = 2.8;
/** Crossings ring this long before the train arrives, s */
const WARNING = 25;
/** Crossings further off than this are not heard, m */
const EARSHOT = 300;

export const inverterHz = (v: number) => SWITCHING + DRIFT * v;

type Heard = Pick<Simulation, 'train' | 'route' | 'time'>;

export class Listener {
  /** Rung until switched off */
  bell = false;
  private time: number;
  private front: number;
  private pipe: number;
  private cylinders: number;
  private forces: number[];
  private distance = NaN;
  private pitch = 1;
  private fan = 0.2;
  private work = 0;
  private cylinder: Float64Array;
  private compressor: boolean;
  /** Chainage of each crossing met so far */
  private readonly places = new Map<Crossing, number>();

  /** `covers` are the stretches of this route with something overhead. */
  constructor(private readonly sim: Heard, private readonly covers: [number, number][] = []) {
    const { train, time } = sim;
    this.time = time;
    this.front = train.front;
    this.pipe = train.brakes.pipe[0];
    this.cylinders = this.pressed();
    this.forces = [...train.couplerForce];
    this.cylinder = train.brakes.cylinder.slice();
    this.compressor = train.brakes.compressor;
  }

  private pressed() {
    const { cylinder, count } = this.sim.train.brakes;
    let sum = 0;
    for (const p of cylinder) sum += p;
    return sum / count;
  }

  /** Call once for each picture while the simulation runs. `rate`: how much faster than life; bells keep their own time. */
  next(ear: Ear, horn: boolean, crossings: Iterable<Crossing> = [], rate = 1): Mix {
    const { train, route, time } = this.sim;
    const { brakes, controls, vehicles } = train;
    const dt = Math.max(time - this.time, 1e-3);
    const moved = train.front - this.front;
    // The scripted driver can jump ahead; nothing is heard of what lies between.
    const jumped = dt > 0.5;
    const v = Math.abs(train.speed);
    const loco = vehicles[0];

    const near = (s: number) => {
      const p = route.position(s);
      return { ...p, away: Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) };
    };
    const side = (x: number, y: number) => {
      const [dx, dy] = [x - ear.x, y - ear.y];
      const flat = Math.hypot(dx, dy);
      return flat < 1 ? 0 : clamp(((dx * ear.right[0] + dy * ear.right[1]) / flat) * Math.min(flat / NEAR, 1), -1, 1);
    };
    const nose = near(loco.s);
    const each = vehicles.map((u) => near(u.s).away);
    const closest = Math.min(...each);
    const [byLoco, byTrain] = [fade(nose.away), fade(closest)];

    const parting = (nose.away - this.distance) / dt;
    const shift = ear.still && !jumped && Math.abs(parting) < v + 5 ? SOUND / (SOUND + parting) : 1;
    this.pitch += (shift - this.pitch) * Math.min(dt * 10, 1);
    this.distance = nose.away;
    const { pitch } = this;

    const pressed = this.pressed();
    const released = jumped ? 0 : Math.max(this.cylinders - pressed, 0) / dt;
    const exhausted = jumped ? 0 : Math.max(this.pipe - brakes.pipe[0], 0) / dt;
    const pull = (Math.abs(train.deliveredEffort) + train.electricBrake) / TRACTION.maxEffort;
    const load = clamp(Math.max(pull, train.heat), 0, 1);
    this.fan += (0.2 + 0.8 * load - this.fan) * Math.min(FAN * dt, 1);
    const under = this.covers.some(([a, b]) => loco.s > a && loco.s < b);
    const pace = clamp(v / 45, 0, 1);
    const curve = Math.abs(route.curvature(loco.s));
    const level = (loud: number, hz = 0): Level => ({ loud: clamp(loud, 0, 1), hz });
    this.work += (Math.sqrt(clamp(pull, 0, 1)) - this.work) * Math.min(dt / EASE, 1);
    const working = this.work * byLoco;
    // Pitch follows the train and not its wheels, which can spin up for a moment and would then howl.
    const levels: Mix['levels'] = {
      motor: level(0.5 * working * clamp((v - 4) / 14, 0, 1), v * WHINE * pitch),
      inverter: level(0.5 * working * (1 - 0.85 * clamp(v / 22, 0, 1)), inverterHz(v) * pitch),
      hum: level(0.25 * byLoco + 0.35 * working, 120),
      fans: level((0.15 + 0.6 * this.fan) * byLoco, 80 + this.fan * 260),
      roll: level(0.8 * pace ** 0.8 * byTrain * (under ? 1.25 : 1), 90 + v * 3),
      roar: level(0.65 * pace ** 1.4 * byTrain * (under ? 1.5 : 1), 260 + v * 13),
      sing: level(0.5 * pace ** 2 * byTrain * (under ? 1.5 : 1), 1700 + v * 22),
      wind: level(0.5 * clamp(v / TRACTION.maxSpeed * 2.237, 0, 1) ** 2 * byTrain, 500 + v * 14),
      air: level((released / AIR.releaseRate + exhausted / AIR.reduceRate) * 0.4 * byTrain),
      // Brake pads sing just before the train stops.
      squeal: level(v < 0.15 ? 0 : 0.5 * Math.max(1 - Math.abs(v - 1.6) / 2.4, 0) * clamp(pressed / AIR.fullCylinder, 0, 1) * byTrain, (2350 + v * 60) * pitch),
      flange: level(0.5 * clamp((curve - 1 / 900) * 1500, 0, 1) * clamp((v - 2) / 6, 0, 1) * (train.rail === 'dry' ? 1 : 0.3) * byTrain, (1750 + v * 25) * pitch),
      compressor: level(brakes.compressor ? 0.5 * byLoco : 0, 46),
      sand: level(controls.sand ? 0.5 * byLoco : 0),
      rain: level(train.rail === 'wet' ? 0.4 : 0),
      // Loud enough to carry.
      horn: level(horn ? Math.max(Math.min(60 / Math.max(nose.away, 1), 1), 0.12) : 0, pitch),
    };

    const strikes: Strike[] = [];
    if (!jumped) {
      // Welded rail is smooth, but it is cut and insulated at each signal, and every axle knocks there.
      if (v > 0.5) for (const { s } of route.data.signals) {
        vehicles.forEach((u, i) => {
          for (const half of [u.spec.truckSpacing / 2, -u.spec.truckSpacing / 2]) {
            const at = u.s + half;
            if ((at - s) * (at - moved - s) > 0 || at === s) continue;
            const loud = fade(each[i]) * clamp(0.35 + v / 60, 0, 1);
            const pan = side(nose.x, nose.y);
            strikes.push({ kind: 'joint', after: 0, loud, pan }, { kind: 'joint', after: AXLES / v, loud: loud * 0.85, pan });
          }
        });
      }
      // Slack running in or out between the vehicles, when starting and stopping.
      let bump = 0;
      train.couplerForce.forEach((f, i) => {
        if (Math.sign(f) !== Math.sign(this.forces[i])) bump = Math.max(bump, Math.abs(f - this.forces[i]) * fade(each[i]));
      });
      if (v < 6 && bump > 8_000) strikes.push({ kind: 'coupler', after: 0, loud: clamp(bump / 60_000, 0.15, 1), pan: 0 });
      this.cylinder.forEach((was, i) => {
        if (was >= LAST_AIR && brakes.cylinder[i] < LAST_AIR) strikes.push({ kind: 'puff', after: i * 0.05, loud: fade(each[i]), pan: side(nose.x, nose.y) });
      });
      if (this.compressor && !brakes.compressor) strikes.push({ kind: 'blowoff', after: 0, loud: byLoco, pan: 0 });
      const beat = (often: number, from = 0) => Math.floor((time * often) / rate + from) !== Math.floor((this.time * often) / rate + from);
      if (this.bell && beat(BELL)) strikes.push({ kind: 'bell', after: 0, loud: byLoco, pan: side(nose.x, nose.y) });
      for (const c of crossings) {
        const away = Math.hypot(c.x - ear.x, c.y - ear.y);
        if (away > EARSHOT) continue;
        let s = this.places.get(c);
        if (s === undefined) this.places.set(c, s = route.locate([[c.x, c.y]])[0]);
        const coming = v > 1 && s > train.front && s - train.front < v * WARNING;
        const over = s <= train.front && s > train.rear - 5;
        if ((coming || over) && beat(CROSSING_BELL, (s % 7) / 7)) strikes.push({ kind: 'crossing', after: 0, loud: fade(away * 1.6), pan: side(c.x, c.y) });
      }
    }

    this.time = time;
    this.front = train.front;
    this.pipe = brakes.pipe[0];
    this.cylinders = pressed;
    this.forces = [...train.couplerForce];
    this.cylinder = brakes.cylinder.slice();
    this.compressor = brakes.compressor;
    return { levels, strikes, wheel: v / (Math.PI * WHEEL), under, pan: ear.still ? side(nose.x, nose.y) * 0.7 : 0 };
  }
}
