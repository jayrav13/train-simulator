import { describe, expect, it } from 'vitest';
import type { RailCondition } from '../src/sim/adhesion';
import { TRACTION } from '../src/sim/config';
import { availableEffort, DT, Train } from '../src/sim/train';
import { G, MPH } from '../src/sim/units';
import { CONSIST, setSpeed, straightRoute } from './helpers';

const make = (grade = 0) => new Train(straightRoute(60_000, grade), CONSIST, 1000);
const run = (t: Train, seconds: number) => { for (let i = 0; i < seconds / DT; i++) t.step(); };
const stoppingDistance = (mph: number, emergency: boolean, rail: RailCondition = 'dry') => {
  const t = make();
  t.rail = rail;
  setSpeed(t, mph);
  t.controls.brake = 1;
  t.controls.emergency = emergency;
  const from = t.front;
  while (t.speed > 0.01 && t.time < 200) t.step();
  return t.front - from;
};

/** Average braking rate between two speeds, mph/s, with the brakes already on. */
function rate(from: number, to: number, emergency: boolean) {
  const t = make();
  setSpeed(t, 125);
  Object.assign(t.controls, { brake: 1, emergency });
  while (t.speed > from * MPH) t.step();
  const start = t.time;
  while (t.speed > to * MPH) t.step();
  return (from - to) / (t.time - start);
}

/** Amtrak's specification for new single-level cars, and an FRA study's limit for Amfleet cars. */
describe('braking rates match published ones', () => {
  it('in full service', () => {
    expect(rate(120, 70, false)).toBeGreaterThan(1.35);
    expect(rate(70, 1, false)).toBeGreaterThan(2);
  });
  it('in emergency', () => {
    const r = rate(120, 1, true);
    expect(r).toBeGreaterThan(2.5);
    expect(r).toBeLessThan(2.75);
  });
});

describe('train dynamics', () => {
  it('holds still on a grade with brakes applied', () => {
    const t = make(0.02);
    run(t, 20);
    expect(Math.abs(t.speed)).toBeLessThan(1e-3);
    expect(Math.abs(t.front - 1000)).toBeLessThan(0.1);
  });

  it('rolls back on a grade with brakes released', () => {
    const t = make(0.02);
    t.controls.brake = 0;
    run(t, 30);
    expect(t.speed).toBeLessThan(-1);
  });

  it('conserves momentum through the couplers', () => {
    const t = make();
    setSpeed(t, 0);
    t.controls.brake = 0;
    // Remove every external force, then start the cars at different speeds.
    t.vehicles.forEach((u, i) => {
      u.spec = { ...u.spec, davis: { a: 0, b: 0, c: 0 } };
      u.v = 10 + (i % 2) * 0.2;
      u.rim.fill(u.v);
    });
    const p = () => t.vehicles.reduce((n, { spec, v, rim }) =>
      n + spec.mass * (v + (spec.rotating * rim.reduce((a, b) => a + b, 0)) / spec.axles), 0);
    const before = p();
    run(t, 20);
    expect(p() / before).toBeCloseTo(1, 9);
  });

  it('matches an independent single-mass integration of the effort curve', () => {
    const t = make();
    t.controls.brake = 0;
    setSpeed(t, 0);
    t.controls.throttle = 1;
    while (t.speed < 100 * MPH && t.time < 600) t.step();

    const sum = (f: (c: (typeof CONSIST)[number]) => number) => CONSIST.reduce((n, c) => n + f(c), 0);
    const mass = sum((c) => c.mass * (1 + c.rotating));
    const [a, b, c] = [sum((x) => x.davis.a), sum((x) => x.davis.b), sum((x) => x.davis.c)];
    let v = 0;
    let time = 0;
    while (v < 100 * MPH) {
      const f = Math.min(availableEffort(v), (TRACTION.maxEffort * time) / TRACTION.rampTime);
      v += ((f - a - b * v - c * v * v) / mass) * 0.01;
      time += 0.01;
    }
    expect(Math.abs(t.time - time)).toBeLessThan(1);
  });

  it('pulls the first coupler with the force needed to accelerate the coaches', () => {
    const t = make(0.01);
    t.controls.brake = 0;
    t.controls.throttle = 0.5;
    run(t, 40);
    const v0 = t.speed;
    const v = t.speed;
    run(t, 1);
    const acc = t.speed - v0;
    const need = t.vehicles.slice(1).reduce((n, { spec: x }) =>
      n + x.mass * (1 + x.rotating) * acc + x.mass * G * 0.01 + x.davis.a + x.davis.b * v + x.davis.c * v * v, 0);
    expect(t.couplerForce[0] / need).toBeCloseTo(1, 1);
  });

  it('stops within plausible distances, shorter in emergency', () => {
    const service = stoppingDistance(125, false);
    const emergency = stoppingDistance(125, true);
    expect(service).toBeGreaterThan(1300);
    expect(service).toBeLessThan(2400);
    expect(emergency).toBeLessThan(service * 0.9);
  });

  it('needs more distance on slippery rail', () => {
    const [dry, wet, leaves] = (['dry', 'wet', 'leaves'] as const).map((r) => stoppingDistance(100, true, r));
    expect(wet).toBeGreaterThan(dry * 1.05);
    expect(leaves).toBeGreaterThan(wet * 1.3);
  });

  it('grips on dry rail, slips on wet, and sand restores effort', () => {
    const launch = (rail: RailCondition, sand: boolean) => {
      const t = make();
      setSpeed(t, 0);
      Object.assign(t.controls, { brake: 0, throttle: 1, sand });
      t.rail = rail;
      let slipped = 0;
      for (let i = 0; i < 20 / DT; i++) { t.step(); slipped += Number(t.vehicles[0].slipping); }
      return { speed: t.speed, slipped };
    };
    const dry = launch('dry', false);
    const wet = launch('wet', false);
    const sanded = launch('wet', true);
    expect(dry.slipped).toBe(0);
    expect(wet.slipped).toBeGreaterThan(0);
    expect(wet.speed).toBeLessThan(dry.speed * 0.9);
    expect(sanded.speed).toBeGreaterThan(wet.speed * 1.05);
  });

  it('falls back to continuous power once the motors are hot', () => {
    expect(availableEffort(40, TRACTION.continuousPower)).toBeLessThan(availableEffort(40));
    const t = make(0.02);
    setSpeed(t, 60);
    Object.assign(t.controls, { brake: 0, throttle: 1 });
    run(t, 60);
    expect(t.heat).toBeGreaterThan(0.05);
    t.heat = 1;
    run(t, 5);
    expect(Math.abs((t.effort * t.speed) / TRACTION.continuousPower - 1)).toBeLessThan(0.03);
  });

  it('returns energy when braking electrically, but not in emergency', () => {
    const returned = (emergency: boolean) => {
      const t = make();
      setSpeed(t, 100);
      Object.assign(t.controls, { brake: 0.5, emergency });
      run(t, 15);
      return t.energyReturned;
    };
    expect(returned(false)).toBeGreaterThan(1e7);
    expect(returned(true)).toBe(0);
  });

  it('is deterministic', () => {
    const go = () => {
      const t = make(0.003);
      t.controls.brake = 0;
      t.controls.throttle = 0.8;
      run(t, 30);
      t.controls.brake = 0.6;
      run(t, 10);
      return t.vehicles.map((u) => [u.s, u.v]);
    };
    expect(go()).toEqual(go());
  });
});
