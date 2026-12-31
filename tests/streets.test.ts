import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { BAY, bayRow, corners, pairs, split, surface, walk } from '../src/render/streets';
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
  const rails = new Map<string, [number, number, number][]>();
  for (const t of [...Object.values(file.tracks), ...line.sides]) t.x.forEach((x, i) => {
    if (buried(x, t.y[i])) return;
    const key = `${Math.floor(x / 20)},${Math.floor(t.y[i] / 20)}`;
    rails.set(key, [...rails.get(key) ?? [], [x, t.y[i], t.z[i]]]);
  });
  const nearest = (x: number, y: number) => {
    let [best, rail] = [Infinity, 0];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const [u, v, z] of rails.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) ?? []) {
        const d = Math.hypot(u - x, v - y);
        if (d < best) [best, rail] = [d, z];
      }
    }
    return { best, rail };
  };
  const toTrack = (x: number, y: number) => nearest(x, y).best;

  it('has streets, lines and crosswalks that make sense', () => {
    const count = (k: 'streets' | 'marks' | 'walks') => all.reduce((n, { square }) => n + square[k].length, 0);
    expect(count('streets')).toBeGreaterThan(1000);
    expect(count('marks')).toBeGreaterThan(80);
    expect(count('walks')).toBeGreaterThan(20);
    for (const { square } of all) {
      for (const s of square.streets) {
        expect([0, 1, 2, 3]).toContain(s[0]);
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

  it('keeps streets level beside a raised line and below it', () => {
    const steep: string[] = [];
    for (const { at, square } of all) {
      const height = surface(square, at, file);
      for (const [kind, , ...line] of square.streets) {
        if (kind > 1) continue;
        const all = walk([...pairs(line, 0)]);
        // A wall may stand across its end, where it goes on under a roof.
        const p = all.filter(({ x, y, s }) => {
          const { best, rail } = nearest(at[0] * size + x, at[1] * size + y);
          return best > 6 && best < 13 && s > 4 && s < all[all.length - 1].s - 4 && rail - (height(x, y) ?? rail) > 1.5;
        });
        for (let i = 1; i < p.length; i++) {
          if (p[i].s - p[i - 1].s > 3) continue;
          const [a, b] = [height(p[i - 1].x, p[i - 1].y), height(p[i].x, p[i].y)];
          // Ordinary streets climb up to a metre here, by the survey.
          if (a !== null && b !== null && Math.abs(b - a) > 1.4) steep.push(`${(at[0] * size + p[i].x).toFixed(0)}, ${(at[1] * size + p[i].y).toFixed(0)}: ${(b - a).toFixed(1)} m`);
        }
      }
    }
    expect(steep).toEqual([]);
  });

  it('cuts the ground beside a wall without a gap', () => {
    const { chunk } = file.terrain;
    for (const { square } of all) {
      for (const [cx, cy, pieces, walls] of square.cuts ?? []) {
        const { heights } = square.ground.find((g) => g.key === `${cx}_${cy}`)!;
        const n = Math.round(Math.sqrt(heights.length));
        const cell = chunk / (n - 1);
        const area = new Map<number, number>();
        /** How well each corner of a cut square meets the squares around it */
        const meets = new Map<string, number>();
        for (const p of pieces) {
          const own = corners(p);
          for (const [x, y, z] of own) {
            const [u, v] = [x / cell, y / cell];
            if (u % 1 || v % 1) continue;
            const at = (p[1] + v) * n + p[0] + u;
            const key = `${p[0]},${p[1]},${at}`;
            meets.set(key, Math.min(meets.get(key) ?? Infinity, Math.abs(z - heights[at])));
          }
          const k = p[1] * n + p[0];
          for (const [a, b, c] of split(own)) area.set(k, (area.get(k) ?? 0) + ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2);
        }
        for (const m of meets.values()) expect(m).toBeLessThan(0.02);
        for (const a of area.values()) expect(Math.abs(a - cell * cell)).toBeLessThan(0.05);
        for (const [,, , , foot, top, , , foot2, top2] of walls) expect(Math.min(top - foot, top2 - foot2)).toBeGreaterThanOrEqual(-1);
      }
    }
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
