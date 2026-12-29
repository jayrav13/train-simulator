import { expect, it } from 'vitest';
import { Career, type Run } from '../src/ui/career';

const run = (from: string, to: string, total: number): Run =>
  ({ from, to, total, time: 40, smooth: 0, stop: 0, seconds: 300, late: -5, off: 0.2, at: '2026-12-28T12:00:00.000Z' });
const memory = (start?: string) => {
  const m = new Map<string, string>(start === undefined ? [] : [['train-simulator.career.v1', start]]);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
};

it('keeps every trip and the top score of each line, one direction at a time', () => {
  const store = memory();
  const career = new Career(() => store);
  expect(career.best({ from: 'A', to: 'B' })).toBeNull();
  for (const r of [run('A', 'B', 70), run('A', 'B', 90), run('A', 'B', 80), run('B', 'A', 95)]) career.add(r);
  const reopened = new Career(() => store);
  expect(reopened.on({ from: 'A', to: 'B' }).map((r) => r.total)).toEqual([70, 90, 80]);
  expect(reopened.best({ from: 'A', to: 'B' })).toBe(90);
  expect(reopened.best({ from: 'B', to: 'A' })).toBe(95);
});

it('adds to trips saved by another tab', () => {
  const store = memory();
  const [one, two] = [new Career(() => store), new Career(() => store)];
  one.add(run('A', 'B', 70));
  two.add(run('A', 'B', 80));
  one.add(run('A', 'B', 60));
  expect(two.runs.length).toBe(3);
});

it('ignores damaged records', () => {
  expect(new Career(() => memory('not json')).runs).toEqual([]);
  expect(new Career(() => memory('{}')).runs).toEqual([]);
  const mixed = JSON.stringify([run('A', 'B', 70), null, { from: 'A', to: 'B', total: '99' }]);
  expect(new Career(() => memory(mixed)).best({ from: 'A', to: 'B' })).toBe(70);
});

it('still remembers trips for the session if the browser refuses to save', () => {
  const career = new Career(() => { throw new Error('denied'); });
  career.add(run('A', 'B', 70));
  career.add(run('A', 'B', 75));
  expect(career.saved).toBe(false);
  expect(career.runs.length).toBe(2);
});
