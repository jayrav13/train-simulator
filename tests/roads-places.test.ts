import { expect, it } from 'vitest';
import { changes, elsewhere } from '../tools/route/places.mjs';
import { REGIONS } from '../src/regions';

const fault = (kind: string, x: number, score: number, size: number, long = 0) => ({ kind, x, y: 0, score, size, long, away: 20, seen: Math.min(score, 1), north: '', south: '' });
const list = (...faults: ReturnType<typeof fault>[]) => faults.map((f) => ({ faults: [f] }));

it('compares the roads before and after a trial by place, not by how many faults there are', () => {
  const before = list(fault('jagged', 0, 50, 4, 100), fault('hump', 500, 30, 2), fault('tilt', 900, 20, 1.5));
  const after = list(
    // Still there, but split in two, which is no new place
    fault('jagged', -30, 20, 2, 40), fault('jagged', 30, 18, 1.8, 40),
    fault('hump', 501, 30, 2), fault('bank', 905, 45, 3), fault('steep', 2000, 10, 0.3));
  const { better, worse } = changes(before, after);
  expect(better.map((p) => [p.from, p.to, p.what])).toEqual([[50, 20, ['jagged 4 -> 2']]]);
  expect(worse.map((p) => [p.from, p.to, p.what])).toEqual([[20, 45, ['bank none -> 3', 'tilt 1.5 -> none']], [0, 10, ['steep none -> 0.3']]]);
});

it('calls a fault that no train sees worse when it is new or larger', () => {
  const { better, worse } = changes(
    list(fault('pier', 0, 0, 1), fault('pier', 500, 0, 2), fault('hump', 1000, 0, 2)),
    list(fault('pier', 0, 0, 1.5), fault('pier', 500, 0, 1), fault('bank', 1500, 0, 3)));
  expect(worse.map((p) => p.what)).toEqual([['bank none -> 3'], ['pier 1 -> 1.5']]);
  expect(better.map((p) => p.what)).toEqual([['hump 2 -> none'], ['pier 2 -> 1']]);
});

it('tells tests of other regions from those of the one that was tried', () => {
  const networks = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
  const of = (test: string) => REGIONS.filter((r) => !elsewhere(test, r.id, networks)).map((r) => r.id);
  for (const r of REGIONS) expect(of(`stations of ${r.name} no bridge lies on a platform`)).toEqual([r.id]);
  expect(of('main tracks of bay-area run into the track they join')).toEqual(['bay-area']);
  expect(of('New York Penn Station stands in the hall of the map')).toEqual(['new-jersey']);
  expect(of('the picture of the streets ends streets round')).toHaveLength(3);
});
