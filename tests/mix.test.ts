import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inverterHz, Listener, RUNNING, type Ear, type Mix } from '../src/audio/mix';
import { journeys } from '../src/network';
import { prepare, REGIONS } from '../src/regions';
import { Driver } from '../src/sim/driver';
import { Route } from '../src/sim/route';
import { Simulation } from '../src/sim/simulation';
import { DT, Train } from '../src/sim/train';
import { CONSIST, setSpeed, straightRoute } from './helpers';

const signals = [{ s: 3000, name: '', kind: 'block' as const }];
function setup(mph: number, front = 2000) {
  const route = new Route({ ...straightRoute().data, signals });
  const train = new Train(route, CONSIST, front);
  if (mph) { setSpeed(train, mph); train.controls.brake = 0; }
  const sim = { route, train, get time() { return train.time; } };
  return { route, train, listener: new Listener(sim) };
}
/** Beside the locomotive, like the chase camera */
const beside = (train: Train): Ear => ({ x: train.front - 10, y: -20, z: 5, right: [1, 0], still: false });
function listen({ train, listener }: ReturnType<typeof setup>, seconds: number, ear = beside, ...rest: [boolean?, { x: number; y: number }[]?]) {
  const out: Mix[] = [];
  for (let i = 1; i <= seconds / DT; i++) {
    train.step();
    if (i % 8 === 0) out.push(listener.next(ear(train), rest[0] ?? false, rest[1]));
  }
  return out;
}
const strikes = (all: Mix[], kind: string) => all.flatMap((m) => m.strikes).filter((s) => s.kind === kind);

it('is almost silent when standing', () => {
  const { levels } = listen(setup(0), 2).at(-1)!;
  expect(RUNNING.filter((k) => levels[k].loud > 0.01)).toEqual(['hum', 'fans']);
});

it('grows louder and higher with speed', () => {
  const [slow, fast] = [20, 100].map((mph) => listen(setup(mph), 1).at(-1)!.levels);
  for (const k of ['roll', 'roar', 'sing', 'wind'] as const) {
    expect(fast[k].loud).toBeGreaterThan(slow[k].loud);
    expect(fast[k].hz).toBeGreaterThan(slow[k].hz);
  }
  expect(fast.motor.hz / slow.motor.hz).toBeCloseTo(5, 0);
});

it('hums with the motors only while they work', () => {
  const s = setup(40);
  expect(listen(s, 1).at(-1)!.levels.motor.loud).toBe(0);
  s.train.controls.throttle = 1;
  expect(listen(s, 5).at(-1)!.levels.motor.loud).toBeGreaterThan(0.25);
});

it('does not sound like a car: no steps in the electronics, and nothing revs as the train sets off', () => {
  for (let v = 0; v < 56; v += 0.5) {
    expect(inverterHz(v)).toBeGreaterThan(250);
    expect(inverterHz(v)).toBeLessThan(700);
    expect(inverterHz(v + 0.5) - inverterHz(v)).toBeLessThan(5);
  }
  for (const rail of ['dry', 'leaves'] as const) {
    const s = setup(0);
    s.train.rail = rail;
    Object.assign(s.train.controls, { brake: 0, throttle: 1 });
    const all = listen(s, 40);
    // The whine comes in only once the train rolls along, and the fans and hum are always louder.
    for (const { levels: { motor, hum, fans } } of all) if (motor.hz < 100) expect(motor.loud).toBeLessThan(0.05 + 0.2 * (hum.loud + fans.loud));
    // Slipping wheels do not make it howl.
    all.slice(1).forEach((m, i) => expect(Math.abs(m.levels.motor.hz - all[i].levels.motor.hz)).toBeLessThan(3));
  }
});

it('knocks once for every axle at a signal', () => {
  const s = setup(60, 2990);
  expect(strikes(listen(s, 10), 'joint')).toHaveLength(CONSIST.length * 4);
});

it('hisses as the brakes come off', () => {
  const s = setup(0);
  s.train.controls.brake = 0;
  expect(Math.max(...listen(s, 4).map((m) => m.levels.air.loud))).toBeGreaterThan(0.2);
});

it('lets the last air out of every car, and speeds the fans up under load', () => {
  const s = setup(0);
  s.train.controls.brake = 0;
  const idle = listen(s, 1).at(-1)!.levels.fans;
  expect(strikes(listen(s, 15), 'puff')).toHaveLength(CONSIST.length);
  s.train.controls.throttle = 1;
  const busy = listen(s, 15).at(-1)!.levels.fans;
  expect(busy.hz).toBeGreaterThan(idle.hz * 1.5);
  expect(busy.loud).toBeGreaterThan(idle.loud);
});

it('is louder under a bridge', () => {
  const { train, route } = setup(60);
  const sim = { route, train, get time() { return train.time; } };
  const heard = (covers: [number, number][]) => new Listener(sim, covers).next(beside(train), false);
  const [open, covered] = [heard([]), heard([[1900, 2100]])];
  expect(covered.under).toBe(true);
  expect(open.under).toBe(false);
  expect(covered.levels.roar.loud).toBeGreaterThan(open.levels.roar.loud);
});

it('drops in pitch as the train passes a listener beside the line', () => {
  const s = setup(80, 1800);
  const all = listen(s, 12, () => ({ x: 2000, y: -11, z: 3, right: [1, 0], still: true }), true);
  expect(all[100].levels.horn.hz).toBeGreaterThan(1.08);
  expect(all.at(-1)!.levels.horn.hz).toBeLessThan(0.93);
  expect(all[100].pan).toBeLessThan(0);
  expect(all.at(-1)!.pan).toBeGreaterThan(0);
});

it('rings the bell and crossing bells only when due', () => {
  const s = setup(60, 2000);
  const crossing = [{ x: 2300, y: 0 }];
  expect(strikes(listen(s, 5, beside, false, crossing), 'crossing').length).toBeGreaterThan(10);
  expect(strikes(listen(s, 20, beside, false, crossing).slice(-300), 'crossing')).toEqual([]);
  s.listener.bell = true;
  expect(strikes(listen(s, 5), 'bell')).toHaveLength(10);
});

it('rings the bell at its own pace when the trip runs faster', () => {
  const s = setup(60, 2000);
  s.listener.bell = true;
  let rung = 0;
  // A little over five real seconds at 2x
  for (let i = 0; i < 306; i++) {
    for (let k = 0; k < 16; k++) s.train.step();
    rung += s.listener.next(beside(s.train), false, [], 2).strikes.filter((x) => x.kind === 'bell').length;
  }
  expect(rung).toBe(10);
});

describe('on a whole trip', () => {
  it.each(REGIONS)('stays within bounds in $name', (region) => {
    const [journey] = journeys(region);
    const file = JSON.parse(readFileSync(`public/route/${region.id}/route.json`, 'utf8'));
    const { route, trip } = prepare(file, journey);
    const sim = new Simulation(route, trip);
    sim.autopilot = new Driver(sim.train, sim.next);
    const listener = new Listener(sim);
    let bumps = 0;
    const wrong: number[] = [];
    while (!sim.score!.result && sim.time < 1500) {
      for (let i = 0; i < 8; i++) sim.step();
      const p = sim.route.position(sim.train.front - 10);
      const { levels, strikes } = listener.next({ x: p.x, y: p.y - 20, z: p.z + 5, right: [1, 0], still: false }, false);
      // One assertion at the end: there are over a million values.
      const fine = (loud: number, x: number) => loud >= 0 && loud <= 1 && Number.isFinite(x);
      if (!RUNNING.every((k) => fine(levels[k].loud, levels[k].hz)) || !strikes.every((x) => fine(x.loud, x.after))) wrong.push(sim.time);
      bumps += strikes.filter((s) => s.kind === 'coupler').length;
    }
    expect(wrong).toEqual([]);
    expect(bumps).toBeGreaterThan(0);
    expect(bumps).toBeLessThan((sim.time / 60) * 10);
  }, 30_000);
});
