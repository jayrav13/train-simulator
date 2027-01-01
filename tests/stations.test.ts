import { describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { readRegion } from './world';

vi.setConfig({ testTimeout: 60_000 });

describe.each(REGIONS)('stations of $name', ({ id }) => {
  const { file, line, squares, buried } = readRegion(id);
  const platforms = squares.flatMap((s) => s.platforms);
  const high = file.look.platformHeight;
  const tracks = [...Object.values(file.tracks), ...line.sides].flatMap((t) => t.x.map((x, i): [number, number, number] => [x, t.y[i], t.z[i]])).filter(([x, y]) => !buried(x, y));
  /** Distance from a point to the middle of the nearest track, whose points are 5 m apart or less */
  const clear = (x: number, y: number) => {
    const near = tracks.filter(([u, v]) => Math.abs(u - x) < 9 && Math.abs(v - y) < 9);
    return Math.min(...near.map(([u, v]) => Math.hypot(u - x, v - y)), 9);
  };
  it('shelters, lamps, benches and stairs keep clear of every track', () => {
    for (const p of platforms) {
      for (const [x, y] of [...(p.lamps ?? []), ...(p.benches ?? []), ...(p.shelters ?? [])]) expect(clear(x, y), p.name).toBeGreaterThan(1.7);
      for (const f of p.flights ?? []) for (const [x, y] of f.p) expect(clear(x, y), `${p.name} stairs`).toBeGreaterThan(1.7);
      for (const r of p.rails ?? []) for (const [x, y] of r) expect(clear(x, y), `${p.name} railing`).toBeGreaterThan(1.7);
    }
  });

  /** Places every 20 cm along a line of points */
  const along = (p: readonly (readonly number[])[]) => p.slice(1).flatMap((b, i) => {
    const a = p[i];
    const n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2), 1);
    return Array.from({ length: n + 1 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  /** Whether a place lies in a rectangle, at least `deep` from its sides */
  const within = ([px, py]: number[], x: number, y: number, angle: number, long: number, wide: number, deep: number) => {
    const [dx, dy, c, s] = [px - x, py - y, Math.cos(angle), Math.sin(angle)];
    return Math.abs(dx * c + dy * s) < long / 2 - deep && Math.abs(dy * c - dx * s) < wide / 2 - deep;
  };

  it('no railing stands in a shelter or behind the top of a stair', () => {
    for (const p of platforms) {
      const places = (p.rails ?? []).flatMap(along);
      for (const [x, y, angle, long, wide] of p.shelters ?? []) expect(places.filter((q) => within(q, x, y, angle, long, wide, 0.1)), `${p.name} shelter`).toEqual([]);
      for (const f of p.flights ?? []) {
        if (f.open) continue;
        const [a, b] = f.p;
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        // 1 m of the platform behind it, but for what the posts at its sides take
        expect(places.filter((q) => within(q, a[0] - Math.cos(angle) * 0.5, a[1] - Math.sin(angle) * 0.5, angle, 1, f.w, 0.3)), `${p.name} stairs at ${a[0]}, ${a[1]}`).toEqual([]);
      }
    }
  });

  it('no fence runs through stairs or shelters', () => {
    const places = squares.flatMap((s) => s.fences.flatMap(along));
    for (const p of platforms) {
      for (const [x, y, angle, long, wide] of p.shelters ?? []) expect(places.filter((q) => within(q, x, y, angle, long, wide, 0)), `${p.name} shelter`).toEqual([]);
      for (const f of p.flights ?? []) {
        if (f.open) continue;
        f.p.slice(1).forEach((b, i) => {
          const a = f.p[i];
          const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
          expect(places.filter((q) => within(q, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0]), long, f.w, 0)), `${p.name} stairs`).toEqual([]);
        });
      }
    }
  });

  it('no stairs up from a platform go through its roof', () => {
    for (const p of platforms) for (const f of p.flights ?? []) {
      if (!f.open) continue;
      for (const r of p.roofs ?? []) for (let i = 1; i < r.s.length; i++) {
        const [a, b] = [r.s[i - 1], r.s[i]];
        const middle = [0, 1].map((k) => (a[k] + a[k + 2] + b[k] + b[k + 2]) / 4);
        const way = [0, 1].map((k) => b[k] + b[k + 2] - a[k] - a[k + 2]);
        for (const [x, y, z] of f.p) {
          if (Math.abs(z - a[4]) < 1) expect(within([x, y], middle[0], middle[1], Math.atan2(way[1], way[0]), Math.hypot(way[0], way[1]) / 2, Math.hypot(a[0] - a[2], a[1] - a[3]), 0), `${p.name} at ${x}, ${y}`).toBe(false);
        }
      }
    }
  });

  it('warning strips lie only along edges beside a track', () => {
    for (const p of platforms) {
      for (const piece of p.strip) {
        const [x, y] = [0, 1].map((k) => piece.reduce((sum, q) => sum + q[k], 0) / piece.length);
        if (!buried(x, y)) expect(clear(x, y), `${p.name} at ${x.toFixed()}, ${y.toFixed()}`).toBeLessThan(5);
      }
    }
  });

  it('no bridge lies on a platform', () => {
    const inside = (x: number, y: number, p: [number, number][]) => p.reduce((odd, [x0, y0], i) => {
      const [x1, y1] = p[(i + 1) % p.length];
      return y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) ? !odd : odd;
    }, false);
    for (const d of squares.flatMap((s) => s.decks)) {
      if (d.kind === 'rail') continue; // the line's own, which carries the platform
      for (const [lx, ly, rx, ry, z] of d.sections) {
        const [x, y] = [(lx + rx) / 2, (ly + ry) / 2];
        for (const p of platforms) {
          if (!inside(x, y, p.p)) continue;
          const floor = Math.max(...p.top.flat().map((q) => q[2])) + high;
          expect(z > floor + 2 || z < floor - 1, `${p.name}: bridge at ${z}, floor at ${floor}`).toBe(true);
        }
      }
    }
  });
});
