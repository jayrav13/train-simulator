import { expect, it } from 'vitest';
import { toothed } from '../tools/roads/beside';
import { carries, wedges } from '../tools/roads/check';
import { joined, type Wall } from '../tools/roads/region';

it('tells the street that a ramp carries from one that runs into it', () => {
  // 8 m wide, along x
  const ramp = { a: [0, 4, 0, -4, 3], b: [30, 4, 30, -4, 0] } as Parameters<typeof carries>[0];
  expect(carries(ramp, 15, 0, 1, 0)).toBe(true);
  expect(carries(ramp, 25, 1, -1, 0)).toBe(true);
  // Across it, and one beside its middle
  expect(carries(ramp, 15, 0, 0, 1)).toBe(false);
  expect(carries(ramp, 15, 3.5, 1, 0)).toBe(false);
});

it('counts the pieces of a wall that come out of the ground for a few metres only', () => {
  const wall = (...high: number[]): Wall[] => high.map((h, i) => ({ x: i * 3, y: 0, foot: 10, top: 10 + h }));
  expect(toothed(wall(0, 0.5, 0, 0.4, 0.6, 0)).map((t) => t.x)).toEqual([3, 12]);
  // A wall that goes on is none, and a step in the land is hardly seen.
  expect(toothed(wall(0, 0.5, 1, 1, 1, 1, 0))).toEqual([]);
  expect(toothed(wall(0, 0.2, 0, 0.2, 0))).toEqual([]);
});

it('puts the pieces of a wall together, in whichever order they come', () => {
  const at = (x: number): Wall => ({ x, y: 0, foot: 0, top: 1 });
  const lines = joined([[at(4), at(6.01)], [at(0), at(2)], [at(2.01), at(4)], [at(20), at(22)]]);
  expect(lines.map((l) => l.map((p) => Math.round(p.x)))).toEqual([[0, 2, 4, 6], [20, 22]]);
  // Ends that meet are rounded each for itself, also to either side of a tenth of a metre.
  const wall = [[at(0), at(2.04)], [at(2.06), at(4)], [at(4.03), at(4.06)], [at(4.06), at(8)]] as [Wall, Wall][];
  for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 1, 3, 0]]) expect(joined(order.map((i) => wall[i]))).toHaveLength(1);
  const round = [[at(0), at(5)], [at(5), at(9)], [at(9), at(0)]] as [Wall, Wall][];
  expect(joined(round).map((l) => l.length)).toEqual([4]);
});

it('finds land that lies on the roadway of a bridge, and not where its ends lie in the ground', () => {
  // 30 m long and 8 m wide, along x, at a height of 5 m
  const bridge = { sections: [[0, 4, 0, -4, 5], [15, 4, 15, -4, 5], [30, 4, 30, -4, 5]] } as Parameters<typeof wedges>[0];
  const strip = (from: number, to: number, high: number) => (x: number) => (x > from && x < to ? 5 + high : 2);
  const none = () => false;
  const found = wedges(bridge, strip(13, 16, 0.05), none);
  expect(found).toHaveLength(24);
  expect(Math.max(...found.map((f) => f.size))).toBeCloseTo(24, 0);
  expect(wedges(bridge, strip(13, 16, 0.01), none)).toEqual([]);
  expect(wedges(bridge, strip(0, 1.9, 0.3), none)).toEqual([]);
  // Over the whole width, and no further
  expect(wedges(bridge, strip(0, 4, 0.3), none)).toHaveLength(16);
  // A street that goes on over it
  expect(wedges(bridge, strip(13, 16, 0.05), () => true)).toEqual([]);
});
