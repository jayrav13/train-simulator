import { describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import * as THREE from 'three';
import { railed } from '../src/route-file';
import { bridges } from '../src/render/bridges';
import { surface } from '../src/render/streets';
import { readRegion } from './world';

// Drawn on a canvas, which Node does not have
vi.mock('../src/render/textures', () => ({ asphalt: () => null, chainLink: () => null, concrete: () => null }));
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
  it('shelters, lamps, furniture and stairs keep clear of every track', () => {
    for (const p of platforms) {
      for (const [x, y] of [...(p.lamps ?? []), ...(p.benches ?? []), ...(p.bins ?? []), ...(p.machines ?? []), ...(p.shelters ?? [])]) expect(clear(x, y), p.name).toBeGreaterThan(1.7);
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

  const inside = (x: number, y: number, p: readonly (readonly number[])[]) => p.reduce((odd, [x0, y0], i) => {
    const [x1, y1] = p[(i + 1) % p.length];
    return y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) ? !odd : odd;
  }, false);
  /** The square that a place lies in, and that place in it */
  const size = file.world.square;
  const placeIn = (x: number, y: number) => {
    const k = [Math.floor(x / size), Math.floor(y / size)];
    return { i: file.world.squares.findIndex(([kx, ky]) => kx === k[0] && ky === k[1]), at: [x - k[0] * size, y - k[1] * size] as const };
  };
  const heights = new Map<number, ReturnType<typeof surface>>();
  const ground = (x: number, y: number) => {
    const { i, at } = placeIn(x, y);
    if (i < 0) return null;
    if (!heights.has(i)) heights.set(i, surface(squares[i], [file.world.squares[i][0], file.world.squares[i][1]], file));
    return heights.get(i)!(...at);
  };

  it('no building stands in the way along a platform', () => {
    const buildings = squares.flatMap((s) => s.buildings).filter((b) => b.kind !== 'roof').map((b) => {
      const [xs, ys] = [0, 1].map((k) => b.p.map((q) => q[k]));
      return { ...b, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    });
    const found: string[] = []; // one check at the end, as one for each building at each place takes minutes
    for (const p of platforms) {
      const floor = Math.max(...p.top.flat().map((q) => q[2])) + (p.high ?? high);
      const near = buildings.filter((b) => b.z < floor + 2 && b.top > floor + 0.5);
      // Where the strip along the edge lies
      for (const piece of p.strip) {
        const [x, y] = [0, 1].map((k) => piece.reduce((sum, q) => sum + q[k], 0) / piece.length);
        if (buried(x, y)) continue;
        for (const b of near) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inside(x, y, b.p)) found.push(`${p.name}: a ${b.kind} at ${x.toFixed()}, ${y.toFixed()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('masts beside a platform stand on something', () => {
    const without = new Set(line.hung.map(([s]) => s));
    const blocks = squares.flatMap((s) => s.blocks);
    for (const [s, x, y, dx, dy, z, ...poles] of line.supports) {
      if (without.has(s)) continue;
      for (const o of poles.slice(0, 2)) {
        const [px, py] = [x - dy * o, y + dx * o];
        if (buried(px, py) || !platforms.some((p) => p.p.some(([u, v]) => Math.hypot(u - px, v - py) < 12))) continue;
        const land = ground(px, py);
        // Foundations end 1.7 m below the rails.
        if (land === null || land > z - 2.2) continue;
        const held = blocks.some(([u, v, angle, along, across]) => within([px, py], u, v, angle, along, across, -0.1))
          || squares.some((q) => q.decks.some((d) => railed(d) && d.sections.some(([lx, ly, rx, ry]) => Math.hypot((lx + rx) / 2 - px, (ly + ry) / 2 - py) < 12)));
        expect(held, `a mast at ${px.toFixed()}, ${py.toFixed()}, ${(z - land).toFixed(1)} m above the land`).toBe(true);
      }
    }
  });

  it('no parking bay beside a platform hangs over a ditch', () => {
    const edges = platforms.flatMap((p) => p.p);
    file.world.squares.forEach(([kx, ky], i) => {
      for (const row of squares[i].rows) {
        const [x0, y0, x1, y1] = row.map((v) => v / 10);
        const long = Math.hypot(x1 - x0, y1 - y0);
        const [ux, uy] = [(x1 - x0) / long, (y1 - y0) / long];
        for (let at = 1.35; at < long; at += 2.7) {
          const [x, y] = [kx * size + x0 + ux * at, ky * size + y0 + uy * at];
          if (!edges.some(([u, v]) => Math.abs(u - x) < 25 && Math.abs(v - y) < 25)) continue;
          const z = [-2.5, 0, 2.5].map((c) => ground(x + uy * c, y - ux * c));
          for (const [a, b] of [[z[0], z[1]], [z[1], z[2]]]) if (a !== null && b !== null) expect(Math.abs(a - b), `a bay at ${x.toFixed()}, ${y.toFixed()}`).toBeLessThan(0.75);
        }
      }
    });
  });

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

  it('no girder of a railway bridge comes up through a platform', () => {
    const found = new Set<string>();
    const draw = bridges(file);
    for (const s of squares) {
      // Of all squares, as a bridge and a platform may lie in two
      const over = platforms.filter((p) => s.decks.some((d) => railed(d) && d.sections.some(([x, y]) => p.p.some(([u, v]) => Math.hypot(u - x, v - y) < 30))));
      if (!over.length) continue;
      for (const o of draw({ ...s, decks: s.decks.filter(railed), crossings: [], blocks: [] } as typeof s)) {
        if (!(o instanceof THREE.Mesh)) continue;
        const at = o.geometry.getAttribute('position') as THREE.BufferAttribute;
        // The middle of each side of a triangle too, as a piece may begin and end beside the platform
        for (let i = 0; i < at.count; i++) for (const j of [i, i % 3 < 2 ? i + 1 : i - 2]) {
          const [x, y, z] = [o.position.x + (at.getX(i) + at.getX(j)) / 2, -o.position.z - (at.getZ(i) + at.getZ(j)) / 2, o.position.y + (at.getY(i) + at.getY(j)) / 2];
          for (const p of over) {
            if (!inside(x, y, p.p)) continue;
            const [, k] = p.p.reduce(([best, n], [u, v], m) => { const far = Math.hypot(u - x, v - y); return far < best ? [far, m] : [best, n]; }, [Infinity, 0]);
            const up = z - p.wall[k][0] - (p.high ?? high);
            if (up > 0.03) found.add(`${p.name} at ${x.toFixed()}, ${y.toFixed()}: ${up.toFixed(2)} m`);
          }
        }
      }
    }
    expect([...found]).toEqual([]);
  });

  it('no bridge lies on a platform', () => {
    for (const d of squares.flatMap((s) => s.decks)) {
      if (railed(d)) continue; // the line's own, which carries the platform
      for (const [lx, ly, rx, ry, z] of d.sections) {
        const [x, y] = [(lx + rx) / 2, (ly + ry) / 2];
        for (const p of platforms) {
          if (!inside(x, y, p.p)) continue;
          const floor = Math.max(...p.top.flat().map((q) => q[2])) + (p.high ?? high);
          expect(z > floor + 2 || z < floor - 1, `${p.name}: bridge at ${z}, floor at ${floor}`).toBe(true);
        }
      }
    }
  });
});
