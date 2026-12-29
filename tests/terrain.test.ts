import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import type { RouteFile } from '../src/route-file';

describe.each(REGIONS)('$name', ({ id }) => {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const raw = readFileSync(`public/route/${id}/terrain.bin`);
  const heights = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const { chunk, cells, keys } = file.terrain;
  let offset = 0;
  const slot = new Map(keys.map((k, i) => {
    const n = chunk / cells[i] + 1;
    offset += n * n;
    return [k.join(), { cell: cells[i], n, start: offset - n * n }];
  }));

  /** Height of the drawn terrain triangles, split the same way as in render/ground.ts. */
  function ground(x: number, y: number): number {
    const [kx, ky] = [Math.floor(x / chunk), Math.floor(y / chunk)];
    const c = slot.get(`${kx},${ky}`);
    if (c === undefined) throw new Error(`no terrain at ${x}, ${y}`);
    const { cell, n, start } = c;
    const [u, v] = [(x - kx * chunk) / cell, (y - ky * chunk) / cell];
    const [i, j] = [Math.min(Math.floor(u), n - 2), Math.min(Math.floor(v), n - 2)];
    const h = (a: number, b: number) => heights[start + (j + b) * n + i + a];
    const [p, q] = [u - i, v - j];
    return p + q <= 1
      ? h(0, 0) + p * (h(1, 0) - h(0, 0)) + q * (h(0, 1) - h(0, 0))
      : h(1, 1) + (1 - p) * (h(0, 1) - h(1, 1)) + (1 - q) * (h(1, 0) - h(1, 1));
  }

  it('keeps the ground below the ties on every track', () => {
    const buried: string[] = [];
    for (const [ref, t] of Object.entries(file.tracks)) {
      for (let i = 1; i < t.x.length; i++) {
        const [dx, dy] = [(t.x[i] - t.x[i - 1]) / file.step, (t.y[i] - t.y[i - 1]) / file.step];
        for (const o of [-1.7, 0, 1.7]) {
          for (const w of [0, 0.5]) {
            const above = ground(t.x[i] - dx * w * file.step - dy * o, t.y[i] - dy * w * file.step + dx * o) - t.z[i];
            if (above > -0.4) buried.push(`track ${ref} s=${i * file.step} ${above.toFixed(2)}`);
          }
        }
      }
    }
    expect(buried).toEqual([]);
  });

  it('has no gaps between neighbouring chunks', () => {
    let worst = 0;
    for (const [kx, ky] of keys) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (!slot.has(`${kx + dx},${ky + dy}`)) continue;
        for (let w = 0.5; w < chunk; w += 2.5) {
          const [x, y] = dx ? [(kx + 1) * chunk, ky * chunk + w] : [kx * chunk + w, (ky + 1) * chunk];
          worst = Math.max(worst, Math.abs(ground(x, y) - ground(x - dx * 1e-6, y - dy * 1e-6)));
        }
      }
    }
    expect(worst).toBeLessThan(0.001);
  });

  it('has an aerial photo for every chunk', () => {
    for (const k of keys) expect(existsSync(`public/route/${id}/photo/${k.join('_')}.jpg`), k.join()).toBe(true);
  });
});
