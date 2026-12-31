import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { BAY, bayRow, surface, walk } from '../src/render/streets';
import { readRegion } from './world';

it('walks a line in even steps, with the direction at each', () => {
  const p = walk([[0, 0], [10, 0], [10, 10]], 2.5);
  expect(p).toHaveLength(9);
  expect(p[4]).toMatchObject({ x: 10, y: 0, s: 10 });
  expect(p[1].dx).toBeCloseTo(1);
  expect(p[7].dy).toBeCloseTo(1);
});

describe.each(REGIONS.map((r) => r.id))('streets of %s', (id) => {
  const { file, line, squares, buried } = readRegion(id);
  const { square: size } = file.world;
  const all = file.world.squares.map(([kx, ky], i) => ({ at: [kx, ky] as [number, number], square: squares[i] }));
  /** Points of the tracks by 20 m square */
  const rails = new Map<string, [number, number][]>();
  for (const t of [...Object.values(file.tracks), ...line.sides]) t.x.forEach((x, i) => {
    if (buried(x, t.y[i])) return;
    const key = `${Math.floor(x / 20)},${Math.floor(t.y[i] / 20)}`;
    rails.set(key, [...rails.get(key) ?? [], [x, t.y[i]]]);
  });
  const toTrack = (x: number, y: number) => {
    let best = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const [u, v] of rails.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) ?? []) best = Math.min(best, Math.hypot(u - x, v - y));
    }
    return best;
  };

  it('has streets, lines and crosswalks that make sense', () => {
    const count = (k: 'streets' | 'marks' | 'walks') => all.reduce((n, { square }) => n + square[k].length, 0);
    expect(count('streets')).toBeGreaterThan(1000);
    expect(count('marks')).toBeGreaterThan(80);
    expect(count('walks')).toBeGreaterThan(20);
    for (const { square } of all) {
      for (const s of square.streets) {
        expect([0, 1, 2]).toContain(s[0]);
        expect(s[1]).toBeGreaterThan(10);
        expect(s[1]).toBeLessThan(400);
        expect(s.length % 2).toBe(0);
        expect(s.length).toBeGreaterThanOrEqual(6);
      }
      for (const m of square.marks) {
        expect(m[0]).toBeGreaterThan(0);
        expect(m.length % 2).toBe(1);
        // Cut exactly at the edge of the square, or they would be drawn twice.
        expect(Math.min(...m.slice(3))).toBeGreaterThanOrEqual(0);
        expect(Math.max(...m.slice(3))).toBeLessThanOrEqual(size * 10);
      }
    }
  });

  it('has parking bays, clear of the tracks and of each other', () => {
    let bays = 0;
    const taken = new Map<string, [number, number][]>();
    for (const { at, square } of all) {
      for (const row of square.rows) {
        const [x, y, dx, dy, n] = bayRow(row);
        expect(n).toBeGreaterThan(1);
        expect(Math.abs(Math.hypot(row[2] - row[0], row[3] - row[1]) / 10 - n * BAY)).toBeLessThan(0.3);
        for (let k = 0; k < n; k++) {
          const [u, v] = [at[0] * size + x + dx * (k + 0.5) * BAY, at[1] * size + y + dy * (k + 0.5) * BAY];
          expect(toTrack(u, v)).toBeGreaterThan(6);
          const key = (a: number, b: number) => `${Math.floor(u / 5) + a},${Math.floor(v / 5) + b}`;
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
            for (const [p, q] of taken.get(key(a, b)) ?? []) expect(Math.hypot(p - u, q - v)).toBeGreaterThan(BAY - 0.4);
          }
          taken.set(key(0, 0), [...taken.get(key(0, 0)) ?? [], [u, v]]);
          bays++;
        }
      }
    }
    expect(bays).toBeGreaterThan(4000);
  });

  it('has room for cars along streets, clear of the tracks', () => {
    let metres = 0;
    for (const { at, square } of all) {
      for (const line of square.kerbs) {
        expect(line.length % 2).toBe(0);
        const points = line.flatMap((v, i): [number, number][] => (i % 2 ? [] : [[v / 10, line[i + 1] / 10]]));
        const p = walk(points);
        metres += p[p.length - 1].s;
        for (const { x, y } of p) expect(toTrack(at[0] * size + x, at[1] * size + y)).toBeGreaterThan(6);
      }
    }
    expect(metres).toBeGreaterThan(10_000);
  });

  it('keeps lines and crosswalks off the tracks, unless they pass below', () => {
    let close = 0;
    for (const { at, square } of all) {
      for (const m of [...square.marks.map((s) => s.slice(3)), ...square.walks]) {
        for (let i = 0; i < m.length; i += 2) if (toTrack(at[0] * size + m[i] / 10, at[1] * size + m[i + 1] / 10) < 2.5) close++;
      }
    }
    expect(close).toBeLessThan(60);
  });

  it('finds the height of the drawn ground', () => {
    const { at, square } = all.find(({ square: s }) => s.ground.length)!;
    const height = surface(square, at, file);
    const { key, heights } = square.ground[0];
    const n = Math.round(Math.sqrt(heights.length));
    const cell = file.terrain.chunk / (n - 1);
    const [cx, cy] = key.split('_').map(Number);
    const [x, y] = [cx * file.terrain.chunk - at[0] * size, cy * file.terrain.chunk - at[1] * size];
    expect(height(x + 3 * cell, y + 5 * cell)).toBeCloseTo(heights[5 * n + 3], 4);
    // Halfway along the edge that two triangles share
    expect(height(x + 3.5 * cell, y + 5.5 * cell)).toBeCloseTo((heights[5 * n + 4] + heights[6 * n + 3]) / 2, 4);
  });
});
