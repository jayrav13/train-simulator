import { expect, it } from 'vitest';
import { callsOf, type Journey as Any, type Pattern } from '../src/network';
import { REGIONS } from '../src/regions';
import { SCORE } from '../src/sim/config';
import { Career, type Run } from '../src/ui/career';

type Journey = Any & { pattern: Pattern };
const V1 = 'train-simulator.career.v1';
const V2 = 'train-simulator.career.v2';
const north: Journey = { region: 'new-jersey', from: 'trenton', to: 'princeton-junction', pattern: 'express' };
const local: Journey = { ...north, pattern: 'local' };
const south: Journey = { ...north, from: north.to, to: north.from };
const run = (j: Journey, total: number, more: Partial<Run> = {}): Omit<Run, 'id'> => ({
  ...j, at: '2026-12-28T12:00:00.000Z', train: 't', rail: 'dry', rules: SCORE.rules,
  result: {
    total, time: 40, smooth: 0, stop: 0, seconds: 300, late: -5, off: 0.2,
    stops: callsOf(REGIONS.find((r) => r.id === j.region)!, j).map((station) => ({ station, late: -5, off: 0.2 })),
  }, ...more,
});
const memory = (start: Record<string, unknown> = {}) => {
  const m = new Map(Object.entries(start).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};
const open = (store: ReturnType<typeof memory>) => new Career(REGIONS, () => store);
/** As the first version saved them */
const old = (from: string, to: string, total: number) => ({ from, to, total, time: 40, smooth: 28, stop: 30, seconds: 301.5, late: -23.5, off: 0.31, at: '2026-12-28T20:15:00.000Z' });

it('keeps every trip and the top score of each line, direction and pattern', () => {
  const store = memory();
  const career = open(store);
  expect(career.best(north)).toBeNull();
  for (const r of [run(north, 70), run(north, 90), run(north, 80), run(south, 95), run(local, 60)]) career.add(r);
  const again = open(store);
  expect(again.on(north).map((r) => r.result.total)).toEqual([70, 90, 80]);
  expect([north, south, local].map((j) => again.best(j))).toEqual([90, 95, 60]);
  expect(new Set(again.runs.map((r) => r.id)).size).toBe(5);
});

it('does not compare scores from other rules', () => {
  const career = open(memory());
  career.add(run(north, 99, { rules: SCORE.rules + 1 }));
  career.add(run(north, 70));
  expect(career.best(north)).toBe(70);
  expect(career.on(north)).toHaveLength(2);
});

it('lists a local driven before a station was added on the way, without its score counting', () => {
  const career = open(memory());
  const now = run(local, 70);
  career.add({ ...now, result: { ...now.result, total: 99, stops: now.result.stops.slice(-1) } });
  expect(career.best(local)).toBeNull();
  career.add(now);
  expect(career.best(local)).toBe(70);
  expect(career.on(local)).toHaveLength(2);
});

it('brings along trips saved by the first version, once, and leaves them where they were', () => {
  const v1 = JSON.stringify([old('Trenton', 'Princeton Junction', 98), null, old('Mountain View', 'Santa Clara', 91), old('Atlantis', 'Trenton', 5), { from: 'Trenton', to: 'Hamilton', total: '9' }]);
  const store = memory({ [V1]: v1 });
  const career = open(store);
  expect(career.runs).toHaveLength(2);
  expect(career.best(north)).toBe(98);
  expect(career.best({ region: 'bay-area', from: 'mountain-view', to: 'santa-clara', pattern: 'express' })).toBe(91);
  expect(career.runs[0].result).toMatchObject({ total: 98, late: -23.5, stops: [{ station: 'princeton-junction', off: 0.31 }] });
  career.add(run(north, 70));
  expect(open(store).runs).toHaveLength(3);
  expect(store.m.get(V1)).toBe(v1);
});

it('adds to trips saved by another tab', () => {
  const store = memory();
  const [one, two] = [open(store), open(store)];
  one.add(run(north, 70));
  two.add(run(north, 80));
  one.add(run(north, 60));
  expect(two.runs).toHaveLength(3);
});

it('ignores damaged records, and keeps but does not show those of unknown stations', () => {
  expect(open(memory({ [V2]: 'not json' })).runs).toEqual([]);
  expect(open(memory({ [V2]: {} })).runs).toEqual([]);
  const strange = { id: 'x', ...run({ ...north, to: 'atlantis' }, 50) };
  const store = memory({ [V2]: { version: 2, runs: [strange, null, { id: 'y', ...run(north, 70) }] } });
  const career = open(store);
  expect(career.runs.map((r) => r.id)).toEqual(['y']);
  career.add(run(north, 75));
  expect(JSON.parse(store.m.get(V2)!).runs).toContainEqual(strange);
});

it('never overwrites what a newer version saved', () => {
  const text = JSON.stringify({ version: 3, runs: [{ id: 'y', ...run(north, 70) }] });
  const store = memory({ [V2]: text });
  const career = open(store);
  career.add(run(north, 75));
  expect(career.problem).toBe('newer');
  expect(career.runs).toHaveLength(2);
  expect(store.m.get(V2)).toBe(text);
});

it('still remembers trips for the session if the browser refuses to save', () => {
  const career = new Career(REGIONS, () => { throw new Error('denied'); });
  career.add(run(north, 70));
  career.add(run(north, 75));
  expect(career.problem).toBe('refused');
  expect(career.runs).toHaveLength(2);
});

it('exports to a file and imports only what is missing', () => {
  const [here, there] = [open(memory()), open(memory())];
  here.add(run(north, 70));
  here.add(run(local, 80));
  expect(there.import(here.export())).toEqual({ added: 2, known: 0, unreadable: 0 });
  there.add(run(south, 90));
  expect(here.import(there.export())).toEqual({ added: 1, known: 2, unreadable: 0 });
  expect(here.runs).toHaveLength(3);
  expect(here.import(JSON.stringify({ version: 2, runs: [null] }))).toEqual({ added: 0, known: 0, unreadable: 1 });
  for (const bad of ['x', '[]', '{"version":9,"runs":[]}']) expect(() => here.import(bad)).toThrow('file');
  expect(here.runs).toHaveLength(3);
});

it('never takes in a run in open mode, even from a file', () => {
  const career = open(memory());
  const free = { id: 'x', ...run(north, 50), pattern: 'open' };
  expect(career.import(JSON.stringify({ version: 2, runs: [free] }))).toEqual({ added: 0, known: 0, unreadable: 1 });
  expect(career.runs).toEqual([]);
});

it('keeps the trips of a region that became part of another', () => {
  const store = memory();
  const before = { ...REGIONS[0], id: 'old-place', formerly: [] };
  new Career([before], () => store).add({ ...run(north, 88), region: before.id });
  expect(open(store).runs).toEqual([]);
  const joined = new Career([{ ...REGIONS[0], formerly: [before.id] }], () => store);
  expect(joined.on(north).map((r) => r.result.total)).toEqual([88]);
  expect(joined.best(north)).toBe(88);
});

it('shows trips imported under an old id of their region, and saves them as they were in the file', () => {
  for (const n of REGIONS) for (const region of n.formerly) {
    const [from, to] = n.lines[0].stops;
    // Neighbours: a local between them is the same trip as an express.
    const r = { id: 'x', ...run({ region: n.id, from, to, pattern: 'express' }, 88), region, pattern: 'local', more: 'from a file' };
    const store = memory();
    const career = open(store);
    const text = JSON.stringify({ version: 2, runs: [r] });
    expect(career.import(text)).toEqual({ added: 1, known: 0, unreadable: 0 });
    const journey: Journey = { region: n.id, from, to, pattern: 'express' };
    expect(career.on(journey).map((x) => x.id)).toEqual(['x']);
    expect(career.best(journey)).toBe(88);
    expect(JSON.parse(store.m.get(V2)!).runs).toEqual([r]);
    expect(career.import(text)).toEqual({ added: 0, known: 1, unreadable: 0 });
  }
});

it('lists trips by when they were driven, not by when they came in', () => {
  const [store, there] = [memory(), open(memory())];
  const here = open(store);
  const at = (day: number, more = '') => ({ at: `2026-12-${day}T12:00:00${more || '.000Z'}` });
  here.add(run(north, 70, at(20)));
  // The same moment as 11:00 in UTC, though it reads as later
  there.add(run(north, 90, at(20, '+01:00')));
  there.add(run(north, 80, at(10)));
  here.import(there.export());
  here.add(run(north, 60, at(20)));
  expect(here.on(north).map((r) => r.result.total)).toEqual([80, 90, 70, 60]);
  // What is saved keeps its order.
  expect(JSON.parse(store.m.get(V2)!).runs.map((r: Run) => r.result.total)).toEqual([70, 90, 80, 60]);
});
