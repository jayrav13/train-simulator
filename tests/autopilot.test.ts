import { describe, expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { Route } from '../src/sim/route';
import { Simulation } from '../src/sim/simulation';
import { DT, type Controls } from '../src/sim/train';
import { setSpeed, straightRoute } from './helpers';

const station = (name: string, mark: number) => ({ id: name, name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const signals = Array.from({ length: 12 }, (_, i) => ({ s: 1500 + i * 1500, name: '', kind: i === 11 ? 'end' as const : 'block' as const }));
const route = new Route({ ...straightRoute(20_000).data, signals, speedLimits: [{ s: 0, mph: 80 }], stations: [station('A', 1000), station('B', 5000), station('C', 9000)] });

/** A local trip from A by B to C, put at a place and speed as a player might leave it. */
function trip(front: number, mph: number, controls: Partial<Controls> = {}, open = false) {
  const sim = new Simulation(route, {
    open, from: 'A', calls: [{ station: 'B', arrive: 300, depart: 340 }, { station: 'C', arrive: 600, depart: 640 }], coaches: 3, held: [], traffic: null,
  });
  const { train } = sim;
  setSpeed(train, 5);
  for (let i = 0; i < 24; i++) sim.step(); // it has left A
  const shift = front - train.front;
  for (const u of train.vehicles) u.s += shift;
  setSpeed(train, mph);
  Object.assign(train.controls, { brake: 0, ...controls });
  const run = (seconds: number, done = () => false) => {
    for (let i = 0; i < seconds / DT; i++) { if (done()) return true; sim.step(); }
    return done();
  };
  const engage = () => { sim.autopilot = new Driver(train, sim.next); };
  return { sim, train, run, engage };
}

describe('taking over part way', () => {
  it.each([
    ['at speed with power on', 2500, 75, { throttle: 1 }],
    ['over the limit', 2500, 83, { throttle: 1 }],
    ['standing with the locomotive brake on', 2500, 0, { brake: 1, independent: 1 }],
    ['during an emergency stop', 2500, 60, { emergency: true, brake: 1 }],
    ['running backwards', 3500, -10, { reverser: -1, throttle: 0.3 }],
    ['short of the mark', 4960, 0, { brake: 1 }],
  ] as [string, number, number, Partial<Controls>][])('%s, it makes both stops on the mark', (_, front, mph, controls) => {
    const { sim, run, engage } = trip(front, mph, controls);
    engage();
    expect(run(900, () => sim.score!.result !== null)).toBe(true);
    expect(sim.score!.stops.map((s) => Math.abs(s.off!) < 1)).toEqual([true, true]);
    expect(sim.assisted).toBe(true);
  }, 30_000);

  it('resets a penalty brake and goes on', () => {
    const { sim, train, run, engage } = trip(2500, 90);
    run(6);
    expect(train.penalty).toBe(true);
    engage();
    expect(run(900, () => sim.score!.result !== null)).toBe(true);
    expect(sim.score!.stops).toHaveLength(2);
  }, 30_000);

  it('waits with the doors open, then leaves', () => {
    const { sim, train, run, engage } = trip(4993, 0, { brake: 1 });
    expect(run(5, () => sim.doors !== null)).toBe(true);
    engage();
    run(5);
    expect(train.front).toBeCloseTo(4993, 0);
    expect(run(90, () => train.speed > 5)).toBe(true);
    expect(sim.next.id).toBe('C');
  }, 30_000);
});

describe('past a stop', () => {
  it.each([[false, SCORE.finishWithin + 30], [true, SCORE.stopNone + 30]])('goes on to the next one, open mode %s', (open, past) => {
    const { sim, run, engage } = trip(5000 + past, 0, { brake: 1 }, open);
    run(3);
    expect(sim.next.id).toBe('B');
    engage();
    expect(run(600, () => sim.doors !== null || !!sim.score?.result)).toBe(true);
    expect(sim.next.id).toBe('C');
    expect(Math.abs(sim.next.mark - sim.train.front)).toBeLessThan(1);
  }, 30_000);

  it('stops and says so when it is the last one', () => {
    const { sim, train, run, engage } = trip(5500, 60);
    run(1);
    expect(sim.next.id).toBe('C');
    for (const u of train.vehicles) u.s += 3400;
    expect(sim.overshot).toBe(false);
    engage();
    expect(run(120, () => sim.overshot && Math.abs(train.speed) < 0.01)).toBe(true);
    const at = train.front;
    run(20);
    expect(train.front).toBeCloseTo(at, 0);
    expect(sim.score!.result).toBeNull();
  }, 30_000);
});

it('drives on after the trip has been scored', () => {
  const { sim, train, run, engage } = trip(8960, 0, { brake: 1 });
  for (const s of ['B']) expect(sim.next.id).toBe(s);
  run(1);
  expect(sim.next.id).toBe('C');
  engage();
  expect(run(200, () => sim.score!.result !== null)).toBe(true);
  expect(run(60, () => train.speed > 5)).toBe(true);
}, 30_000);

it('leaves the levers as they are when switched off', () => {
  const { sim, train, run, engage } = trip(2500, 40);
  engage();
  run(3);
  const before = { ...train.controls };
  expect(before.throttle).toBeGreaterThan(0);
  sim.autopilot = null;
  run(1);
  expect(train.controls).toEqual(before);
}, 30_000);
