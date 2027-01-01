import { expect, it } from 'vitest';
import { changes } from '../tools/route/places.mjs';

const fault = (kind: string, x: number, score: number, size: number, long = 0) => ({ kind, x, y: 0, score, size, long, away: 20, seen: 1, north: '', south: '' });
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
