import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { BAY, bayRow, corners, distances, paint, pairs, REACH, SIZE, spike, split, surface, walk, waysOf } from '../src/render/streets';
import type { RouteFile } from '../src/route-file';
import type { Square } from '../src/render/world-file';
import { readRegion } from './world';

it('walks a line in even steps, with the direction at each', () => {
  const p = walk([[0, 0], [10, 0], [10, 10]], 2.5);
  expect(p).toHaveLength(9);
  expect(p[4]).toMatchObject({ x: 10, y: 0, s: 10 });
  expect(p[1].dx).toBeCloseTo(1);
  expect(p[7].dy).toBeCloseTo(1);
});

it('leaves out paint that stands up at a wall, but not on a slope', () => {
  // A line between two parking bays, 5.2 m long, and one between lanes
  const line = (long: number, up: number) => [{ x: 0, y: 5, z: 0 }, { x: long, y: 5 + up, z: 0 }, { x: long, y: 5 + up, z: 0.1 }, { x: 0, y: 5, z: 0.1 }];
  expect(spike(line(5.2, 0.8))).toBe(false);
  expect(spike(line(2.8, 0.5))).toBe(false);
  expect(spike(line(2.8, 0.9))).toBe(true);
  expect(spike(line(5.2, 2.5))).toBe(true);
});

describe('the picture of the streets', () => {
  const CHUNK = 500;
  const make = (ways: number[][], x0 = 0, y0 = 0) => {
    const making = distances(waysOf(ways), x0, y0, CHUNK);
    let step = making.next();
    while (!step.done) step = making.next();
    return step.value;
  };
  /** Metres inside a way at a place in the chunk, read as the graphics card does it */
  const read = (data: Uint8Array, x: number, y: number, channel = 0) => {
    const [u, v] = [(x / CHUNK) * (SIZE - 1), (y / CHUNK) * (SIZE - 1)];
    const [i, j] = [Math.min(Math.floor(u), SIZE - 2), Math.min(Math.floor(v), SIZE - 2)];
    const at = (a: number, b: number) => data[((j + b) * SIZE + i + a) * 4 + channel] / 255;
    const [p, q] = [u - i, v - j];
    const value = (at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q;
    return (value - 0.5) * 2 * REACH * (CHUNK / (SIZE - 1));
  };

  const pairsBack = (p: number[]) => p.flatMap((_, i) => (i % 2 ? [] : [p[p.length - 2 - i], p[p.length - 1 - i]]));

  it('keeps straight edges straight, whichever way they run', () => {
    for (const degrees of [0, 1, 5, 21.7, 45, 70, 89, 90, 135]) {
      const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      const end = (k: number) => [2500 + dx * k * 10, 2500 + dy * k * 10];
      const data = make([[0, 127, ...end(-200), ...end(200)]])!;
      for (let s = -150; s < 150; s += 0.7) for (const side of [-1, 1]) for (const inside of [-0.32, 0, 0.5]) {
        const o = side * (6.35 - inside);
        expect(Math.abs(read(data, 250 + dx * s - dy * o, 250 + dy * s + dx * o) - inside)).toBeLessThan(0.02);
      }
    }
  });

  it('goes on in the next chunk without a step', () => {
    const ways = [[0, 127, 3000, 1000, 7000, 3000], [2, 18, 4000, 4000, 6000, 3900]];
    const [west, east] = [make(ways)!, make(ways, CHUNK)!];
    for (let j = 0; j < SIZE; j++) for (let k = 0; k < 3; k++) expect(east[j * SIZE * 4 + k]).toBe(west[(j * SIZE + SIZE - 1) * 4 + k]);
  });

  it('ends streets round and car parks straight, and joins what meets', () => {
    const data = make([[0, 100, 1000, 1000, 2000, 1000], [0, 100, 2000, 1000, 2000, 2000], [1, 100, 1000, 3000, 2000, 3000]])!;
    expect(read(data, 96, 100)).toBeCloseTo(1, 1);
    expect(read(data, 96, 300, 2)).toBeLessThan(-REACH * 0.9);
    expect(read(data, 102, 300, 2)).toBeGreaterThan(2);
    expect(read(data, 204, 97)).toBeCloseTo(0, 1);
    expect(read(data, 200, 100)).toBeGreaterThan(2.8);
  });

  it('joins flat ends that meet, also of ways that differ in width, without a crack', () => {
    for (const [kind, channel, one, two] of [[1, 2, 32, 32], [2, 1, 18, 18], [2, 1, 18, 30], [2, 1, 30, 18]]) {
      // At a slight bend, between two points of the picture
      const data = make([[kind, one, 1000, 1000, 2005, 1003], [kind, two, 3000, 1030, 2005, 1003]])!;
      const whole = make([[kind, Math.min(one, two), 1000, 1000, 2005, 1003, 3000, 1030]])!;
      for (let x = 198; x < 203; x += 0.1) expect(read(data, x, 100.3, channel)).toBeGreaterThan(read(whole, x, 100.3, channel) - 0.02);
      // The wider one still ends where it ends.
      const past = one > two ? 201.6 : 199.4;
      if (one !== two) expect(read(data, past, 101.7, channel)).toBeLessThan(0);
    }
  });

  it('keeps the flat end of a way whose twin starts at the same place', () => {
    const data = make([[1, 60, 1000, 1000, 2000, 1000], [1, 60, 1000, 1000, 2000, 1010]])!;
    expect(read(data, 98, 100, 2)).toBeLessThan(-REACH * 0.9);
  });

  it('ends flat also where the last bit of a way is short', () => {
    for (const bits of [[1005, 1000], [1002, 1000, 1005, 1000, 1010, 1001]]) {
      const [first, last] = [[1, 55, 1000, 1000, ...bits, 2000, 1000], [1, 55, 2000, 1000, ...pairsBack(bits), 1000, 1000]];
      for (const way of [first, last]) {
        const data = make([way])!;
        for (const y of [98, 99, 100, 101, 102]) expect(read(data, 98, y, 2)).toBeLessThan(-REACH * 0.9);
        expect(read(data, 102, 100, 2)).toBeGreaterThan(1.8);
      }
    }
  });

  it('forgets a picture once the graphics card has it', () => {
    const square = { streets: [[0, 100, 0, 1000, 5000, 1000]], ground: [{ key: '0_0' }] } as unknown as Square;
    const file = { terrain: { chunk: CHUNK }, world: { square: 1000 } } as RouteFile;
    const made = [...paint(square, [0, 0], file)].find((x) => x)!;
    expect(made.texture.image.data).toHaveLength(SIZE * SIZE * 4);
    made.texture.onUpdate!(made.texture);
    expect(made.texture.image).toMatchObject({ data: null, width: SIZE, height: SIZE });
  });

  it('leaves nothing on top of a wall, and no picture where there is no way', () => {
    const wall = [3, 40, 1500, 900, 1500, 1100];
    const data = make([[0, 100, 1000, 1000, 2000, 1000], wall])!;
    expect(read(data, 150, 100)).toBeLessThan(-REACH * 0.9);
    expect(read(data, 155, 100)).toBeGreaterThan(2);
    expect(make([wall])).toBeNull();
    expect(make([[0, 100, 8000, 8000, 9000, 9000]])).toBeNull();
  });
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

  it('has a wall wherever the cut ground has a step', () => {
    const open: string[] = [];
    const { chunk } = file.terrain;
    for (const { at, square } of all) {
      const height = surface(square, at, file);
      for (const [cx, cy, pieces, walls] of square.cuts ?? []) {
        const [ox, oy] = [cx * chunk - at[0] * size, cy * chunk - at[1] * size];
        const n = Math.round(Math.sqrt(square.ground.find((g) => g.key === `${cx}_${cy}`)!.heights.length));
        const cell = chunk / (n - 1);
        // By the grid square they belong to, and its neighbours, as a step can lie right between two
        const near = new Map<string, number[][]>();
        for (const w of walls) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
          const key = `${w[0] + a},${w[1] + b}`;
          near.set(key, [...near.get(key) ?? [], w]);
        }
        const edges = new Map<string, number[][]>();
        for (const piece of pieces) corners(piece).forEach(([ax, ay, az], k, all) => {
          const [bx, by, bz] = all[(k + 1) % all.length];
          const [u, v] = [piece[0] * cell, piece[1] * cell];
          if (Math.hypot(bx - ax, by - ay) > 0.02) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
            const key = `${piece[0] + a},${piece[1] + b}`;
            edges.set(key, [...edges.get(key) ?? [], [u + ax, v + ay, az, u + bx, v + by, bz]]);
          }
        });
        for (const piece of pieces) {
          const own = corners(piece);
          own.forEach(([ax, ay], k) => {
            const [bx, by] = own[(k + 1) % own.length];
            const long = Math.hypot(bx - ax, by - ay);
            // Beside a shorter edge the ground is so steep that two places a few millimetres apart already differ.
            if (long < 0.15) return;
            const [x, y] = [piece[0] * cell + (ax + bx) / 2, piece[1] * cell + (ay + by) / 2];
            const [nx, ny] = [(-(by - ay) / long) * 0.004, ((bx - ax) / long) * 0.004];
            // On the edge itself, as the ground beside it can be very steep: from the edges of all pieces that pass there, and where
            // the next square is whole, from that
            const levels = (edges.get(`${piece[0]},${piece[1]}`) ?? []).flatMap(([x1, y1, z1, x2, y2, z2]) => {
              const [dx, dy] = [x2 - x1, y2 - y1];
              const l = Math.hypot(dx, dy);
              const u = ((x - x1) * dx + (y - y1) * dy) / (l * l);
              const along = Math.abs(dx * (by - ay) - dy * (bx - ax)) < 0.05 * l * long;
              return along && u > 0 && u < 1 && Math.abs((x - x1) * dy - (y - y1) * dx) / l < 0.012 ? [z1 + (z2 - z1) * u] : [];
            });
            if (levels.length < 2) {
              const beyond = height(ox + x - nx, oy + y - ny);
              if (beyond !== null) levels.push(beyond);
            }
            const [one, other] = [Math.min(...levels), Math.max(...levels)];
            if (other - one < 0.32) return;
            const [low, high] = [Math.min(one, other), Math.max(one, other)];
            // Two can stand one on top of the other, with a strip of a centimetre or two between.
            const here = (near.get(`${piece[0]},${piece[1]}`) ?? []).flatMap(([i, j, x1, y1, f1, t1, x2, y2, f2, t2]) => {
              const [px, py, dx, dy] = [(x - i * cell) * 100 - x1, (y - j * cell) * 100 - y1, x2 - x1, y2 - y1];
              const u = Math.min(Math.max((px * dx + py * dy) / (dx * dx + dy * dy || 1), 0), 1);
              return Math.hypot(px - dx * u, py - dy * u) < 6 ? [[(f1 + (f2 - f1) * u) / 100, (t1 + (t2 - t1) * u) / 100]] : [];
            }).sort((a, b) => a[0] - b[0]);
            let up = low;
            for (const [foot, top] of here) if (foot < up + 0.3) up = Math.max(up, top);
            // Below a bridge a wall ends 25 cm lower.
            const stands = up > high - 0.4 && here.length > 0;
            if (!stands) open.push(`${(cx * chunk + x).toFixed(1)}, ${(cy * chunk + y).toFixed(1)}: ${(high - low).toFixed(2)} m`);
          });
        }
      }
    }
    expect(open).toEqual([]);
  });

  it('has no building that floats over the finished land', () => {
    const floating: string[] = [];
    const deep = new Map<string, number[][]>();
    for (const t of [...Object.values(file.tracks), ...line.sides]) t.x.forEach((x, i) => {
      const key = `${Math.floor(x / 10)},${Math.floor(t.y[i] / 10)}`;
      deep.set(key, [...deep.get(key) ?? [], [x, t.y[i], t.z[i]]]);
    });
    /** Whether a track passes within 6 m of a place, lower than `z` */
    const below = (x: number, y: number, z: number) => [-1, 0, 1].some((a) => [-1, 0, 1].some((b) =>
      deep.get(`${Math.floor(x / 10) + a},${Math.floor(y / 10) + b}`)?.some(([u, v, w]) => w < z && Math.hypot(u - x, v - y) < 6)));
    const main = file.tracks[file.main];
    const along = main.x.flatMap((x, i) => (i % 8 ? [] : [[x, main.y[i]]]));
    for (const { at, square } of all) {
      const height = surface(square, at, file);
      for (const b of square.buildings) {
        if ('over' in b || !along.some(([x, y]) => Math.hypot(x - b.p[0][0], y - b.p[0][1]) < 250)) continue;
        // One that stands over tracks well below it keeps its foot, so that its walls are not between them.
        const over = b.p.some(([x, y], k) => {
          const [u, v] = b.p[(k + 1) % b.p.length];
          const n = Math.ceil(Math.hypot(u - x, v - y) / 2);
          return Array.from({ length: n }, (_, i) => [x + ((u - x) * i) / n, y + ((v - y) * i) / n]).some(([p, q]) => below(p, q, b.z - 3));
        });
        if (over) continue;
        for (const [x, y] of [b.p, ...b.courts ?? []].flat()) {
          const land = height(x - at[0] * size, y - at[1] * size);
          // A little more than the checks elsewhere, as the ground is drawn from a coarser grid than the one a building is founded on
          if (land !== null && b.z - land > 0.35) { floating.push(`${x}, ${y}: ${(b.z - land).toFixed(1)} m`); break; }
        }
      }
    }
    expect(floating).toEqual([]);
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
