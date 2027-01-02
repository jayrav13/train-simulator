import { describe, expect, it } from 'vitest';
import { SCORE } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { Route } from '../src/sim/route';
import { total } from '../src/sim/score';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { Coach } from '../src/ui/coach';
import { heading } from '../src/ui/navigation';
import { straightRoute } from './helpers';

const { data } = straightRoute();
const station = (name: string, mark: number) => ({ id: name, name, s: mark, mark, platform: [mark - 280, mark + 20] as [number, number] });
const MARKS = Array.from({ length: 14 }, (_, i) => 1500 + i * 4000);
const NAMES = 'BCDEFGHIJKLMNO';
const route = new Route({ ...data, stations: [station('A', 1000), ...MARKS.map((m, i) => station(NAMES[i], m))] });

const run = (sim: Simulation, seconds: number, each = () => {}) => { for (let i = 0; i < seconds / DT; i++) { sim.step(); if (i % 24 === 0) each(); } };
/** Stands `off` metres short of B with half the brake, after a run that left it `late` seconds behind the timetable, if more than 0. */
function stand(off: number, { late = -60, stops = 1, open = false } = {}) {
  // It stands there after about 50 s.
  const calls = MARKS.slice(0, stops).map((_, i) => ({ station: NAMES[i], arrive: 50 - late + i * 1000, depart: 90 - late + i * 1000 }));
  const sim = new Simulation(route, { open, from: 'A', calls, coaches: 7, held: [], traffic: null });
  const { train } = sim;
  Object.assign(train.controls, { brake: 0, throttle: 0.6 });
  run(sim, 22);
  Object.assign(train.controls, { brake: 0.5, throttle: 0 });
  run(sim, 25);
  expect(Math.abs(train.speed)).toBeLessThan(0.01);
  const shift = MARKS[0] - off - train.front;
  for (const u of train.vehicles) u.s += shift;
  run(sim, 1.5);
  return sim;
}
const pointsOf = (sim: Simulation) => total(sim.score!.points);
const hint = (sim: Simulation) => heading(sim).hint;

describe('standing near the mark', () => {
  it.each([0.5, 3, 9.2, 34, -5.3, -23])('shows the score that finishing there gives, %s m short', (off) => {
    const sim = stand(off);
    const said = pointsOf(sim);
    sim.train.controls.brake = 1;
    run(sim, SCORE.settle + 0.5);
    expect(sim.score!.result!.total).toBe(said);
  });
  it('shows what stopping there gives on the way too, as a share of the trip', () => {
    const sim = stand(9.2, { stops: 4 });
    const said = pointsOf(sim);
    expect(sim.score!.gain).toBe(7);
    expect(hint(sim)).toBe('9 m short: roll up for up to 7 more points, or full brake to open the doors');
    sim.train.controls.brake = 1;
    run(sim, SCORE.settle + 0.5);
    expect(sim.doors).not.toBeNull();
    expect(pointsOf(sim)).toBe(said);
    expect(sim.score!.gain).toBe(0);
    expect(hint(sim)).toContain('Doors open');
  });
});

describe('the note about rolling up', () => {
  it('says how far, and for how many points', () => {
    expect(hint(stand(9.2))).toBe('9 m short: roll up for up to 27 more points, or full brake to finish here');
    expect(hint(stand(34))).toBe('34 m short: roll up for up to 30 more points, or full brake to finish here');
  });
  it('goes by what this stop loses on a trip with many, and never promises 0 points', () => {
    const notes = (off: number) => [-60, 0, 7, 8, 9].map((late) => hint(stand(off, { late, stops: 14 })));
    for (const h of notes(5)) expect(h).toMatch(/^5 m short: roll up for (up to [12] more points?|a better stop), or full brake to open the doors$/);
    for (const h of notes(1.5)) expect(h).toBe('Full brake to open the doors');
    // It loses 7 of 30 points, which is less than half a point of the trip.
    const sim = stand(3, { stops: 14 });
    expect(sim.score!.gain).toBe(0);
    expect(hint(sim)).toBe('3 m short: roll up for a better stop, or full brake to open the doors');
  });
  it('takes back what it promised as the train creeps up to the mark', () => {
    const sim = stand(1.5, { stops: 3 });
    expect(sim.score!.gain).toBe(1);
    for (const u of sim.train.vehicles) u.s += 0.9;
    run(sim, 1);
    expect(sim.score!.near).toBe(true);
    expect([sim.score!.gain, sim.score!.worth]).toEqual([0, 0]);
  });
  it('counts the time it takes, once the train is late', () => {
    const { gain } = stand(9.2, { late: 30 }).score!;
    expect(gain).toBeGreaterThan(20);
    expect(gain).toBeLessThan(27);
  });
  it('is not there near or past the mark, in reverse, before a red signal, in an automatic stop or in open mode', () => {
    for (const off of [1.2, 0, -5.3]) expect(hint(stand(off))).toBe('Full brake to finish here');
    expect(hint(stand(-23))).toBe('Full brake to finish here, or R to reverse');
    expect(hint(stand(9.2, { open: true }))).toBe('Full brake to open the doors');
    const sim = stand(9.2);
    const plain = 'Full brake to finish here';
    expect(heading(Object.assign(Object.create(sim) as Simulation, { signals: { nextStop: () => ({ s: 1495 }) } })).hint).toBe(plain);
    expect(heading(Object.assign(Object.create(sim) as Simulation, { safety: { penalty: 'alerter' } })).hint).toBe(plain);
    sim.train.controls.reverser = -1;
    expect(hint(sim)).toBe(plain);
  });
  it.each([-60, -4, 30])('keeps its number while the player thinks, %s s behind the timetable', (late) => {
    const sim = stand(9.2, { late });
    const said: (string | null)[] = [];
    run(sim, 20, () => { const h = hint(sim); if (h !== said[said.length - 1]) said.push(h); });
    // It changes as the time in hand runs out, or settles by one.
    expect(said.length, said.join(' | ')).toBeLessThanOrEqual(late === -4 ? 5 : 2);
  });
  it.each([[9.2, -60], [9.2, 30], [34, -60], [3, 30]])('promises no more than there is, %s m short and %s s behind', (off, late) => {
    const sim = stand(off, { late });
    const before = pointsOf(sim);
    const { gain } = sim.score!;
    const coach = new Coach();
    const driver = new Driver(sim.train, sim.next);
    const said: string[] = [];
    for (let i = 0; i < 90 / DT && !sim.score!.result; i++) {
      driver.update();
      sim.step();
      if (i % 8) continue;
      const h = heading(sim).hint;
      const text = h === null ? said[said.length - 1] : h || coach.next(sim, false);
      if (text !== said[said.length - 1]) said.push(text);
    }
    const { total: after } = sim.score!.result!;
    expect(after - before).toBeLessThanOrEqual(gain);
    expect(after).toBeGreaterThan(before);
    // Nothing tells the player to finish as the train begins to roll.
    expect(said[0]).toContain('roll up');
    expect(said.slice(0, -1).join(' | ')).not.toMatch(/\| Full brake/);
    expect(said[said.length - 1]).toBe('Full brake to finish here');
  });
});
