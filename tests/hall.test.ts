import { describe, expect, it } from 'vitest';
import { endsOf } from '../src/render/buffers';
import { CROWN } from '../src/render/tunnels';
import { REGIONS } from '../src/regions';
import { readRegion } from './world';

describe.each(REGIONS)('$name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const halls = squares.flatMap((s) => s.tunnels).filter((t) => t.hall);
  if (!line.hall) {
    it('has no hall below ground', () => expect(halls).toEqual([]));
    return;
  }
  const [from, to] = line.hall;

  it('keeps the land above the ceiling of the hall, from wall to wall', () => {
    const { chunk, cells, keys } = file.terrain;
    const heights = new Map(squares.flatMap((s) => s.ground.map((g) => [g.key, g.heights])));
    const cell = new Map(keys.map((k, i) => [k.join('_'), cells[i]]));
    const low: string[] = [];
    for (const { sections } of halls) {
      for (const [lx, ly, rx, ry, z] of sections) {
        const n = Math.ceil(Math.hypot(rx - lx, ry - ly));
        for (let k = 0; k <= n; k++) {
          const [x, y] = [lx + ((rx - lx) * k) / n, ly + ((ry - ly) * k) / n];
          const [kx, ky] = [Math.floor(x / chunk), Math.floor(y / chunk)];
          const key = `${kx}_${ky}`;
          const [c, h] = [cell.get(key)!, heights.get(key)!];
          const [i, j] = [Math.floor((x - kx * chunk) / c), Math.floor((y - ky * chunk) / c)];
          // The lowest corner of the piece of land above
          const least = Math.min(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => h[(j + b) * (chunk / c + 1) + i + a]));
          if (least < z + CROWN) low.push(`${(least - z).toFixed(1)} m at ${x.toFixed(0)}, ${y.toFixed(0)}`);
        }
      }
    }
    expect(low).toEqual([]);
  });

  it('hangs the wires in all of the hall from its ceiling', () => {
    const inside = line.hung.filter(([s]) => s > from && s < to);
    expect(inside.length).toBeGreaterThan(5);
    for (const [s, high] of inside) expect(high, `${s}`).toBeGreaterThan(CROWN - 0.5);
  });

  it('has only platforms with a track beside them', () => {
    const [hx, hy] = halls[0].sections[0];
    const rails = [...Object.values(file.tracks), ...line.sides].flatMap((t) => t.x.map((x, i) => [x, t.y[i]])).filter(([x, y]) => Math.hypot(x - hx, y - hy) < to - from + 500);
    for (const p of squares.flatMap((s) => s.platforms).filter((q) => q.hall)) {
      const near = p.p.filter(([x, y]) => rails.some(([a, b]) => Math.hypot(a - x, b - y) < 7));
      expect(near.length / p.p.length, `${p.p[0]}`).toBeGreaterThan(0.4);
    }
  });

  it('has one buffer at every side track that ends in the hall', () => {
    const ends = endsOf({ file, line }).flat().map(({ t, i }) => [t.x[i], t.y[i]]);
    expect(ends.length).toBeGreaterThan(10);
    ends.forEach(([x, y], k) => {
      for (const [a, b] of ends.slice(0, k)) expect(Math.hypot(a - x, b - y)).toBeGreaterThan(2);
      // None stands in the way of a main track.
      for (const t of Object.values(file.tracks)) expect(Math.min(...t.x.map((v, i) => Math.hypot(v - x, t.y[i] - y)))).toBeGreaterThan(2.5);
    });
  });
});
