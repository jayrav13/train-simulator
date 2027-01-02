import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { surface } from '../src/render/streets';
import { CROWN, HOLE, mouthsOf } from '../src/render/tunnels';
import { folderOf } from './route-files';
import { readRegion } from './world';

describe.each(REGIONS)('$name', ({ id }) => {
  const { file, line, squares, buried: below } = readRegion(id);
  const { chunk, cells, keys } = file.terrain;
  const drawn = new Map(squares.flatMap((s) => s.ground.map((g) => [g.key, g.heights])));
  const slot = new Map(keys.map((k, i) => [k.join('_'), { cell: cells[i], n: chunk / cells[i] + 1, heights: drawn.get(k.join('_'))! }]));

  /** Height of the drawn terrain triangles, split the same way as in render/ground.ts. */
  function ground(x: number, y: number): number {
    const [kx, ky] = [Math.floor(x / chunk), Math.floor(y / chunk)];
    const c = slot.get(`${kx}_${ky}`);
    if (c === undefined) throw new Error(`no terrain at ${x}, ${y}`);
    const { cell, n, heights } = c;
    const [u, v] = [(x - kx * chunk) / cell, (y - ky * chunk) / cell];
    const [i, j] = [Math.min(Math.floor(u), n - 2), Math.min(Math.floor(v), n - 2)];
    const h = (a: number, b: number) => heights[(j + b) * n + i + a];
    const [p, q] = [u - i, v - j];
    return p + q <= 1
      ? h(0, 0) + p * (h(1, 0) - h(0, 0)) + q * (h(0, 1) - h(0, 0))
      : h(1, 1) + (1 - p) * (h(0, 1) - h(1, 1)) + (1 - q) * (h(1, 0) - h(1, 1));
  }

  /** The ground as it is drawn, cut where a wall stands between two tracks */
  const at = new Map(squares.map((s, i) => [file.world.squares[i].slice(0, 2).join('_'), surface(s, [file.world.squares[i][0], file.world.squares[i][1]], file)]));
  const size = file.world.square;
  const asDrawn = (x: number, y: number) => {
    const [kx, ky] = [Math.floor(x / size), Math.floor(y / size)];
    return at.get(`${kx}_${ky}`)?.(x - kx * size, y - ky * size) ?? -Infinity;
  };

  it('keeps the ground below the ties on every track', () => {
    const buried: string[] = [];
    for (const [ref, t] of Object.entries(file.tracks)) {
      for (let i = 1; i < t.x.length; i++) {
        if (below(t.x[i], t.y[i])) continue;
        const [dx, dy] = [(t.x[i] - t.x[i - 1]) / file.step, (t.y[i] - t.y[i - 1]) / file.step];
        for (const o of [-1.7, 0, 1.7]) {
          for (const w of [0, 0.5]) {
            const above = asDrawn(t.x[i] - dx * w * file.step - dy * o, t.y[i] - dy * w * file.step + dx * o) - t.z[i];
            if (above > -0.4) buried.push(`track ${ref} s=${i * file.step} ${above.toFixed(2)}`);
          }
        }
      }
    }
    expect(buried).toEqual([]);
  });

  it('keeps the ground below the rails of side tracks, also beside and below higher tracks', () => {
    // Beyond the ends of a line nothing is seen.
    const seen = file.tracks[file.main];
    const beyond = (x: number, y: number) => [0, seen.x.length - 1].some((i) => Math.hypot(seen.x[i] - x, seen.y[i] - y) < 400);
    const buried: string[] = [];
    for (const [n, t] of line.sides.entries()) {
      for (let i = 1; i < t.x.length - 2; i++) {
        if (below(t.x[i], t.y[i]) || below(t.x[i + 1], t.y[i + 1]) || beyond(t.x[i], t.y[i])) continue;
        const [dx, dy] = [(t.x[i + 1] - t.x[i]) / file.step, (t.y[i + 1] - t.y[i]) / file.step];
        // Every metre, as a wedge of land can lie between two points
        for (let m = 0; m < file.step; m++) {
          const [x, y, z] = [t.x[i] + dx * m, t.y[i] + dy * m, t.z[i] + ((t.z[i + 1] - t.z[i]) * m) / file.step];
          const over = Math.max(...[-0.7, 0, 0.7].map((o) => asDrawn(x - dy * o, y + dx * o))) - z;
          if (over > 0.1) buried.push(`side ${n} at ${x.toFixed(0)}, ${y.toFixed(0)}: ${over.toFixed(2)} m`);
        }
      }
    }
    expect(buried).toEqual([]);
  });

  it('has tracks that join at one height for as long as they lie on top of each other', () => {
    // A connection between two tracks 2.4 m apart in height, which has to leave both early
    const known = (x: number, y: number) => id === 'new-jersey' && Math.hypot(x - 39716, y - 42676) < 80;
    const seen = file.tracks[file.main];
    const beyond = (x: number, y: number) => [0, seen.x.length - 1].some((i) => Math.hypot(seen.x[i] - x, seen.y[i] - y) < 400);
    const all = [...line.sides, ...Object.values(file.tracks)];
    const patches = new Map<string, [number, number][]>();
    all.forEach((t, n) => t.x.forEach((x, i) => {
      const key = `${Math.floor(x / 20)},${Math.floor(t.y[i] / 20)}`;
      patches.set(key, [...patches.get(key) ?? [], [n, i]]);
    }));
    /** How far a place is from the line of each track near it, and the height of the rails there */
    const near = (x: number, y: number) => {
      const best = new Map<number, [number, number]>();
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const [n, i] of patches.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) ?? []) {
        const t = all[n];
        for (const j of [i, i - 1]) {
          if (j < 0 || j + 1 >= t.x.length) continue;
          const [dx, dy] = [t.x[j + 1] - t.x[j], t.y[j + 1] - t.y[j]];
          const u = Math.min(Math.max(((x - t.x[j]) * dx + (y - t.y[j]) * dy) / (dx * dx + dy * dy), 0), 1);
          const d = Math.hypot(t.x[j] + dx * u - x, t.y[j] + dy * u - y);
          if (d < (best.get(n)?.[0] ?? Infinity)) best.set(n, [d, t.z[j] + (t.z[j + 1] - t.z[j]) * u]);
        }
      }
      return best;
    };
    const steps: string[] = [];
    line.sides.forEach((t, n) => {
      for (const way of [1, -1]) {
        const first = way > 0 ? 0 : t.x.length - 1;
        if (beyond(t.x[first], t.y[first]) || below(t.x[first], t.y[first])) continue;
        for (const [other, [d, z]] of near(t.x[first], t.y[first])) {
          if (other === n || d > 0.3 || Math.abs(z - t.z[first]) > 3) continue;
          for (let i = first; i >= 0 && i < t.x.length; i += way) {
            const [far, height] = near(t.x[i], t.y[i]).get(other) ?? [Infinity, 0];
            if (far > 1.9) break;
            if (Math.abs(height - t.z[i]) > 0.15 && !known(t.x[i], t.y[i])) steps.push(`side ${n} and ${other} at ${t.x[i].toFixed(0)}, ${t.y[i].toFixed(0)}: ${(height - t.z[i]).toFixed(2)} m`);
          }
        }
      }
    });
    expect(steps).toEqual([]);
  });

  // No bed of a street and no slope from one may reach over a platform: a wall stands at its back instead. As it is drawn, with the cuts
  it('keeps the ground below the surface of every platform', () => {
    const size = file.world.square;
    const at = new Map(squares.map((s, i) => [file.world.squares[i].slice(0, 2).join('_'), surface(s, [file.world.squares[i][0], file.world.squares[i][1]], file)]));
    const ground = (x: number, y: number) => {
      const [kx, ky] = [Math.floor(x / size), Math.floor(y / size)];
      return at.get(`${kx}_${ky}`)!(x - kx * size, y - ky * size)!;
    };
    const through: string[] = [];
    for (const p of squares.flatMap((s) => s.platforms)) {
      if (p.hall) continue;
      for (const piece of p.top) {
        const middle = [0, 1, 2].map((k) => piece.reduce((t, c) => t + c[k], 0) / piece.length);
        for (const [x, y, z] of [middle, ...piece, ...piece.map((c, i) => c.map((v, k) => (v + piece[(i + 1) % piece.length][k]) / 2))]) {
          const above = ground(x, y) - z - (p.high ?? file.look.platformHeight);
          if (above > -0.1) through.push(`${p.name} at ${x.toFixed(0)}, ${y.toFixed(0)}: ${above.toFixed(1)} m`);
        }
      }
    }
    expect(through).toEqual([]);
  });

  it('leaves the mouths of tunnels open, with the land low on one side and over the roof on the other', () => {
    for (const [i, m] of mouthsOf({ file, line }).entries()) {
      const sides = [-1, 1].map((way) => {
        const heights: number[] = [];
        for (let u = HOLE; u < HOLE + 9; u += 0.5) {
          for (let v = -m.half + 0.2; v < m.half; v += 0.5) heights.push(ground(m.x + m.dx * u * way - m.dy * v, m.y + m.dy * u * way + m.dx * v) - m.z);
        }
        return heights;
      }).sort((a, b) => Math.max(...a) - Math.max(...b));
      // The other track may lie a little higher.
      expect(Math.max(...sides[0]), `mouth ${i}, outside`).toBeLessThan(0);
      expect(Math.min(...sides[1]), `mouth ${i}, inside`).toBeGreaterThan(CROWN);
    }
  });

  it('has trains that change tracks run on drawn rails all the way', () => {
    const rails = [...Object.values(file.tracks), ...line.sides];
    const near = new Map<string, [number, number, number, number][]>();
    for (const t of rails) {
      for (let i = 1; i < t.x.length; i++) {
        const key = `${Math.floor(t.x[i] / 20)}_${Math.floor(t.y[i] / 20)}`;
        near.set(key, [...(near.get(key) ?? []), [t.x[i - 1], t.y[i - 1], t.x[i], t.y[i]]]);
      }
    }
    const off: string[] = [];
    for (const p of Object.values(file.paths ?? {})) {
      p.x.forEach((x, i) => {
        const y = p.y[i];
        let best = Infinity;
        for (const a of [-1, 0, 1]) {
          for (const b of [-1, 0, 1]) {
            for (const [ax, ay, bx, by] of near.get(`${Math.floor(x / 20) + a}_${Math.floor(y / 20) + b}`) ?? []) {
              const [dx, dy] = [bx - ax, by - ay];
              const u = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0), 1);
              best = Math.min(best, Math.hypot(ax + u * dx - x, ay + u * dy - y));
            }
          }
        }
        if (best > 0.06) off.push(`${i * file.step}: ${best.toFixed(2)} m`);
      });
    }
    expect(off).toEqual([]);
  });

  it('has no gaps between neighbouring chunks', () => {
    const gaps: string[] = [];
    for (const [kx, ky] of keys) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (!slot.has(`${kx + dx}_${ky + dy}`)) continue;
        let [worst, where] = [0, ''];
        for (let w = 0.5; w < chunk; w += 2.5) {
          const [x, y] = dx ? [(kx + 1) * chunk, ky * chunk + w] : [kx * chunk + w, (ky + 1) * chunk];
          const gap = Math.abs(ground(x, y) - ground(x - dx * 1e-6, y - dy * 1e-6));
          // A height that is missing is the worst, and stays it.
          if (!Number.isNaN(worst) && !(gap <= worst)) [worst, where] = [gap, `${x.toFixed(0)}, ${y.toFixed(0)}`];
        }
        // `npm run route:try` reads this, to tell gaps at the edge of a trial from others.
        if (!(worst < 0.001)) gaps.push(`between ${kx}_${ky} and ${kx + dx}_${ky + dy} at ${where}: ${worst.toFixed(2)} m`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it('stores every chunk once', () => {
    const all = squares.flatMap((s) => s.ground.map((g) => g.key)).sort();
    expect(all).toEqual(keys.map((k) => k.join('_')).sort());
  });

  it('has an aerial photo for every chunk', () => {
    for (const k of keys) expect(existsSync(`${folderOf(id)}/photo/${k.join('_')}.webp`), k.join()).toBe(true);
  });
});
