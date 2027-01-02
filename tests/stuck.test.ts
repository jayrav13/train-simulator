import { describe, expect, it } from 'vitest';
import { PLAN } from '../src/sim/config';
import { Route } from '../src/sim/route';
import { CAB, type CabAspect } from '../src/sim/signals';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { Coach, STUCK } from '../src/ui/coach';
import { heading } from '../src/ui/navigation';
import { straightRoute } from './helpers';

const station = (name: string, mark: number) => ({ id: name, name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const lineOf = (grade: number) => new Route({ ...straightRoute(20_000, grade).data, stations: [station('A', 1000), station('B', 5000), station('C', 9000)] });
const level = lineOf(0);

interface Way { stops?: number; open?: boolean; cab?: CabAspect; red?: number; penalty?: string; rate?: number; other?: number; grade?: number }
/** A train that ran a little and now stands `left` metres before B, with its own coach and what the screen said, each with when */
function stand(left: number, { stops = 1, open = false, cab = CAB.clear, red, penalty, rate = 1, other, grade = 0 }: Way = {}) {
  const calls = ['B', 'C'].slice(0, stops).map((station, i) => ({ station, arrive: 300 + i * 300, depart: 340 + i * 300 }));
  const sim = new Simulation(grade ? lineOf(grade) : level, { open, from: 'A', calls, coaches: 7, held: [], traffic: null });
  const { train } = sim;
  const { controls: c } = train;
  const coach = new Coach();
  const said: { at: number; says: string }[] = [];
  const signs = { cab, red, penalty };
  // The line of this test has no signals, so what they would say is put in.
  const seen = Object.create(sim, {
    traffic: { value: other === undefined ? null : { rear: other } },
    signals: { value: { nextStop: () => (signs.red === undefined ? undefined : { s: signs.red }) } },
    safety: { get: () => ({ penalty: signs.penalty ?? null, advice: null, limit: 125, cab: signs.cab }) },
  }) as Simulation;
  const run = (seconds: number, held = false) => {
    for (let i = 0; i < seconds / DT; i++) {
      sim.step();
      if (i % 24) continue;
      const says = heading(seen).hint || coach.next(seen, held, rate);
      if (says !== (said.at(-1)?.says ?? '')) said.push({ at: sim.time, says });
    }
  };
  Object.assign(c, { brake: 0, throttle: 1 });
  run(15);
  Object.assign(c, { brake: 1, throttle: 0 });
  for (let i = 0; i < 30 && Math.abs(train.speed) > 1e-3; i++) run(1);
  const shift = 5000 - left - train.front;
  for (const u of train.vehicles) u.s += shift;
  coach.begin();
  // As if it had moved on this trip, but the time of standing begins now.
  Object.assign(coach, { moved: true });
  said.length = 0;
  const from = sim.time;
  return { sim, c, run, signs, said, now: () => said.at(-1)?.says ?? '', texts: () => said.map((x) => x.says), from };
}

describe('a train that stands with the way clear', () => {
  it.each([60, 230, 900])('is told after a moment that %s m is too far from the mark, and then each step', (left) => {
    const t = stand(left);
    t.run(20);
    expect(t.said).toHaveLength(1);
    expect(t.said[0].at - t.from).toBeGreaterThan(STUCK - 0.1);
    expect(t.said[0].at - t.from).toBeLessThan(STUCK + 0.5);
    t.c.brake = 0;
    t.run(0.5);
    t.c.throttle = 0.4;
    t.run(10);
    expect(t.texts()).toEqual(['Too far from the mark to finish: hold A to release the brake, then W', 'Too far from the mark to finish: hold W for power', '']);
  });
  it('is told so anywhere on the line, and before a stop on the way', () => {
    const t = stand(3000);
    t.run(6);
    expect(t.now()).toBe('The way is clear: hold A to release the brake, then W');
    const u = stand(230, { stops: 2 });
    u.run(6);
    expect(u.now()).toBe('Too far from the mark to open the doors: hold A to release the brake, then W');
  });
  it('hears of the locomotive brake, and of the direction', () => {
    const t = stand(3000);
    Object.assign(t.c, { brake: 0, independent: 1, throttle: 0.3 });
    t.run(6);
    expect(t.now()).toBe('The way is clear: hold Q to release the locomotive brake, then W');
    const u = stand(230);
    u.c.reverser = -1;
    u.run(6);
    expect(u.now()).toBe('Too far from the mark to finish: press R to go forward');
  });
  it('has as long to go on by itself at any speed of the trip', () => {
    const t = stand(3000, { rate: 2 });
    t.run(STUCK * 2 - 0.5);
    expect(t.said).toEqual([]);
    t.run(1);
    expect(t.now()).toContain('The way is clear');
  });
  it('is told after the doors have closed, if it does not leave', () => {
    const t = stand(0, { stops: 2 });
    t.run(3 + PLAN.doors);
    expect(t.now()).toBe('');
    t.run(STUCK + 1);
    expect(t.now()).toBe('The way is clear: hold A to release the brake, then W');
  });
});

describe('on a climb', () => {
  const CLEAR = 'The way is clear: hold W for power';
  it('does not roll back if the power follows the brake at once, as the note says', () => {
    const t = stand(3000, { grade: 0.015 });
    t.run(6);
    const { train } = t.sim;
    const from = train.front;
    let back = 0;
    for (let i = 0; i < 100; i++) {
      t.c.brake = Math.max(1 - i * 0.05, 0);
      t.c.throttle = i < 35 ? 0 : 0.5;
      t.run(0.1);
      back = Math.max(back, from - train.front);
    }
    expect(back).toBeLessThan(0.01);
    expect(train.speed).toBeGreaterThan(0.5);
  });
  it('keeps the note while the train rolls back, until the power holds it', () => {
    const t = stand(3000, { grade: 0.01 });
    t.run(6);
    t.c.brake = 0;
    t.run(15);
    expect(t.sim.train.speed).toBeLessThan(-0.5);
    expect(t.texts()).toEqual(['The way is clear: hold A to release the brake, then W', CLEAR]);
    // Too little to hold it
    t.c.throttle = 0.05;
    t.run(3);
    expect(t.now()).toBe(CLEAR);
    t.c.throttle = 0.6;
    t.run(20);
    expect(t.sim.train.speed).toBeGreaterThan(0.5);
    expect(t.texts().slice(2)).toEqual(['']);
  });
});

describe('a train that stands for a reason', () => {
  it.each<[string, number, Way]>([
    ['before a signal at stop', 3000, { cab: CAB.approach, red: 3500 }],
    ['before a signal at stop near its stop', 230, { cab: CAB.approach, red: 4900 }],
    ['behind another train', 3000, { cab: CAB.restricting, other: 3800 }],
    ['in an automatic stop', 3000, { penalty: 'alerter' }],
    ['in open mode', 3000, { open: true }],
  ])('hears nothing %s', (_, left, way) => {
    const t = stand(left, way);
    t.run(20);
    expect(t.said).toEqual([]);
  });
  it('hears nothing of it near the mark, or past it', () => {
    for (const left of [30, -30, -200]) {
      const t = stand(left);
      t.run(8);
      expect(t.texts().join()).not.toMatch(/Too far|clear/);
      expect(t.said.length).toBeLessThanOrEqual(2);
    }
  });
  it('hears it some seconds after the signal has cleared', () => {
    const t = stand(3000, { cab: CAB.approach, red: 3500 });
    t.run(20);
    Object.assign(t.signs, { cab: CAB.clear, red: undefined });
    t.run(STUCK - 0.5);
    expect(t.said).toEqual([]);
    t.run(1);
    expect(t.now()).toContain('The way is clear');
  });
  it('hears it if the train in its block is past its mark', () => {
    const t = stand(100, { cab: CAB.restricting, red: 9000, other: 5100 });
    t.run(6);
    expect(t.now()).toContain('Too far from the mark');
  });
  it('hears it if the signal at stop is behind its mark', () => {
    const t = stand(230, { cab: CAB.approach, red: 5040 });
    t.run(6);
    expect(t.now()).toContain('Too far from the mark');
  });
});
