import { describe, expect, it } from 'vitest';
import { PLAN, SCORE } from '../src/sim/config';
import { Route } from '../src/sim/route';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { straightRoute } from './helpers';

const base = straightRoute().data;
const station = (name: string, mark: number) => ({ id: name, name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const route = new Route({ ...base, stations: [station('A', 1000), station('B', 5000)] });

/** Run a little, then stand `off` metres past the mark (negative: short) with a brake setting for a few seconds. */
function stand(off: number, brake: number, emergency = false) {
  const sim = new Simulation(route, { open: false, from: 'A', calls: [{ station: 'B', arrive: 300, depart: 340 }], coaches: 7, held: [], traffic: null });
  const { train } = sim;
  const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) sim.step(); };
  Object.assign(train.controls, { brake: 0, throttle: 1 });
  run(25);
  expect(train.speed).toBeGreaterThan(1);
  Object.assign(train.controls, { brake: 1, throttle: 0 });
  run(25);
  const shift = sim.destination.mark + off - train.front;
  for (const u of train.vehicles) u.s += shift;
  Object.assign(train.controls, { brake, emergency });
  run(SCORE.settle + 0.5);
  return sim;
}

it.each([-49, 49])('ends the trip %d m from the mark with the brake fully on, without stop points', (off) => {
  expect(stand(off, 1).score!.result).toMatchObject({ stop: 0 });
});
it('lets the driver move closer while the brake is not fully on', () => {
  const sim = stand(-40, 0.5);
  expect(sim.canFinish).toBe(true);
  expect(sim.score!.result).toBeNull();
});
it('counts an emergency stop', () => expect(stand(-20, 0.5, true).score!.result).not.toBeNull());
it.each([-51, 51])('does not end %d m away', (off) => expect(stand(off, 1).score!.result).toBeNull());

it('changes nothing about the score when driving on after arriving', () => {
  const sim = stand(-3, 1);
  const { train } = sim;
  const score = sim.score!;
  const before = structuredClone(score.result);
  expect(before).not.toBeNull();
  Object.assign(train.controls, { brake: 0, throttle: 1 });
  for (let i = 0; i < 40 / DT; i++) sim.step();
  expect(train.speed).toBeGreaterThan(2);
  Object.assign(train.controls, { brake: 0, throttle: 0, emergency: true });
  for (let i = 0; i < 30 / DT; i++) sim.step();
  expect(score.result).toEqual(before);
  expect(score.stops).toHaveLength(1);
  expect(sim.doors).toBeNull();
});

describe('a stop on the way', () => {
  const far = new Route({ ...base, stations: [station('A', 1000), station('B', 3000), station('C', 9000)] });
  const local = () => new Simulation(far, {
    open: false, from: 'A', calls: [{ station: 'B', arrive: 200, depart: 240 }, { station: 'C', arrive: 600, depart: 640 }], coaches: 7, held: [], traffic: null,
  });
  const run = (sim: Simulation, seconds: number) => { for (let i = 0; i < seconds / DT; i++) sim.step(); };
  const pull = (sim: Simulation) => { Object.assign(sim.train.controls, { brake: 0, throttle: 1 }); run(sim, 30); };
  const move = (sim: Simulation, front: number) => { const d = front - sim.train.front; for (const u of sim.train.vehicles) u.s += d; };

  it('opens the doors, holds the train, then goes on to the next', () => {
    const sim = local();
    pull(sim);
    Object.assign(sim.train.controls, { brake: 1, throttle: 0 });
    run(sim, 25);
    move(sim, 2999.5);
    run(sim, SCORE.settle + 0.5);
    expect(sim.doors).toBeGreaterThan(PLAN.doors - 2);
    expect(sim.next.id).toBe('B');
    Object.assign(sim.train.controls, { brake: 0, throttle: 1 });
    run(sim, 20);
    expect(Math.abs(sim.train.speed)).toBeLessThan(0.01);
    run(sim, PLAN.doors);
    expect(sim.doors).toBeNull();
    expect(sim.next.id).toBe('C');
    expect(sim.train.speed).toBeGreaterThan(1);
    expect(sim.score!.stops).toHaveLength(1);
    expect(sim.score!.result).toBeNull();
  });
  it('is missed by running far past it', () => {
    const sim = local();
    pull(sim);
    move(sim, 3000 + PLAN.missed - 100);
    run(sim, 0.2);
    expect(sim.next.id).toBe('B');
    move(sim, 3000 + PLAN.missed + 1);
    run(sim, 0.2);
    expect(sim.next.id).toBe('C');
    expect(sim.score!.stops).toMatchObject([{ station: 'B', late: 0, off: null }]);
  });
});

describe('in open mode', () => {
  /** Run up to B, then stand `off` metres past its mark with the brake fully on. */
  const stop = (off: number) => {
    const sim = new Simulation(route, { open: true, from: 'A', calls: [{ station: 'B', arrive: 300, depart: 340 }], coaches: 7, held: [], traffic: null });
    const run = (seconds: number) => { for (let i = 0; i < seconds / DT; i++) sim.step(); };
    Object.assign(sim.train.controls, { brake: 0, throttle: 1 });
    run(25);
    Object.assign(sim.train.controls, { brake: 1, throttle: 0 });
    run(25);
    const shift = sim.next.mark + off - sim.train.front;
    for (const u of sim.train.vehicles) u.s += shift;
    run(SCORE.settle + 0.5);
    return { sim, run };
  };

  it.each([-9.5, 9.5])('opens the doors %d m from the mark', (off) => expect(stop(off).sim.doors).not.toBeNull());
  it.each([-10.5, 10.5, 45])('leaves the train free to move %d m from it, with the same stop still ahead', (off) => {
    const { sim, run } = stop(off);
    expect([sim.doors, sim.canFinish, sim.next.id]).toEqual([null, false, 'B']);
    Object.assign(sim.train.controls, { brake: 0, throttle: 0.6 });
    run(20);
    expect(sim.train.speed).toBeGreaterThan(1);
  });
});

it('reports speeding, automatic stops and energy with the score, and nothing after it', () => {
  const sim = stand(0, 1);
  const { drive } = sim.score!.result!;
  expect(drive).toMatchObject({ over: 0, stopped: 0 });
  expect(drive!.used).toBeGreaterThan(1e7);
  expect(drive!.returned).toBeGreaterThan(0);
  expect(drive!.returned).toBeLessThan(drive!.used);
  const before = { ...drive };
  Object.assign(sim.train.controls, { brake: 0, throttle: 1 });
  for (let i = 0; i < 20 / DT; i++) sim.step();
  expect(sim.score!.result!.drive).toEqual(before);
});

it('counts time over the track limit and each automatic stop once', () => {
  const slow = new Route({ ...base, speedLimits: [{ s: 0, mph: 20 }], stations: [station('A', 1000), station('B', 5000)] });
  const sim = new Simulation(slow, { open: false, from: 'A', calls: [{ station: 'B', arrive: 300, depart: 340 }], coaches: 7, held: [], traffic: null });
  Object.assign(sim.train.controls, { brake: 0, throttle: 1 });
  for (let i = 0; i < 90 / DT && !sim.safety.stopped; i++) sim.step();
  for (let i = 0; i < 5 / DT; i++) sim.step();
  expect(sim.safety.over).toBeGreaterThan(0.5);
  expect(sim.safety.stopped).toBe(1);
});
