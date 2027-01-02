import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CONTACT } from '../src/render/catenary';
import { REGIONS } from '../src/regions';
import { polesOf, railed, wayOf } from '../src/route-file';
import { walk } from '../src/render/streets';
import { TREE_FIELDS, type Square } from '../src/render/world-file';
import { readRegion } from './world';

// These look at everything along 57 miles, which takes a busy or slow computer more than the usual 5 s.
vi.setConfig({ testTimeout: 60_000 });

describe.each(REGIONS)('$name', ({ id }) => {
  const { file, line, squares, buried } = readRegion(id);
  const all = <K extends 'decks' | 'crossings' | 'platforms' | 'fences' | 'blocks'>(kind: K) => squares.flatMap((s) => s[kind] as Square[K][number][]);
  const scenery = {
    ...line, decks: all('decks'), crossings: all('crossings'), platforms: all('platforms'), fences: all('fences'), blocks: all('blocks'),
  };

  /** Track points by 20 m square, for quick lookups, and the gauge of those that belong to another railway. */
  const patches = new Map<string, [number, number, number, number | undefined][]>();
  for (const t of [...Object.values(file.tracks), ...scenery.sides]) {
    for (let i = 1; i < t.x.length; i++) {
      if (buried(t.x[i], t.y[i])) continue;
      for (let w = 0; w < 1; w += 0.1) {
        const p: [number, number, number, number | undefined] = [t.x[i - 1] + (t.x[i] - t.x[i - 1]) * w, t.y[i - 1] + (t.y[i] - t.y[i - 1]) * w, t.z[i], 'gauge' in t ? t.gauge : undefined];
        const key = `${Math.floor(p[0] / 20)},${Math.floor(p[1] / 20)}`;
        if (!patches.has(key)) patches.set(key, []);
        patches.get(key)!.push(p);
      }
    }
  }
  /** Distance to the nearest track centre, up to about 20 m, and the rail height there. */
  function nearest(x: number, y: number) {
    let [distance, rail, gauge]: [number, number, number | undefined] = [Infinity, 0, undefined];
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (const p of patches.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) ?? []) {
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < distance) [distance, rail, gauge] = [d, p[2], p[3]];
        }
      }
    }
    return { distance, rail, gauge };
  }
  const { chunk, cells, keys } = file.terrain;
  const slots = new Map(keys.map((k, i) => [k.join('_'), cells[i]]));
  const land = new Map(squares.flatMap((s) => s.ground.map((g) => [g.key, g.heights])));
  /** Height of the land, at the nearest point of its grid. */
  function ground(x: number, y: number) {
    const [kx, ky] = [Math.floor(x / chunk), Math.floor(y / chunk)];
    const cell = slots.get(`${kx}_${ky}`);
    return cell ? land.get(`${kx}_${ky}`)![Math.round((y - ky * chunk) / cell) * (chunk / cell + 1) + Math.round((x - kx * chunk) / cell)] : Infinity;
  }
  /** Points about every 0.5 m around an outline. */
  const around = (p: [number, number][]) => p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
    return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });

  describe('nothing blocks the trains', () => {
    it('has no walls across the lanes where two decks join', () => {
      const roads = scenery.decks.filter((d) => d.kind === 'road');
      const pieces = roads.flatMap((d) => d.sections.slice(1).map((b, i) => ({ d, a: d.sections[i], b })));
      const wrong: string[] = [];
      for (const d of roads) {
        if (d.open) expect(d.open).toHaveLength(d.sections.length - 1);
        d.sections.slice(1).forEach((b, i) => {
          const a = d.sections[i];
          for (const [k, side] of [[0, 1], [2, 2]]) {
            if ((d.open?.[i] ?? 0) & side) continue;
            const [x, y, z] = [(a[k] + b[k]) / 2, (a[k + 1] + b[k + 1]) / 2, (a[4] + b[4]) / 2];
            for (const o of pieces) {
              if (o.d === d || Math.abs((o.a[4] + o.b[4]) / 2 - z) > 1 || Math.hypot(o.a[0] - x, o.a[1] - y) > 40) continue;
              // At least a metre inside all four sides of the other piece
              const q = [[o.a[0], o.a[1]], [o.a[2], o.a[3]], [o.b[2], o.b[3]], [o.b[0], o.b[1]]];
              const inside = q.every(([px, py], n) => {
                const [nx, ny] = q[(n + 1) % 4];
                return ((nx - px) * (y - py) - (ny - py) * (x - px)) / Math.hypot(nx - px, ny - py) > (n % 2 ? 1 : 0);
              });
              if (inside) wrong.push(`${x.toFixed(0)}, ${y.toFixed(0)}`);
            }
          }
        });
      }
      expect(wrong).toEqual([]);
    });

    it('roads that end in the air at another bridge meet it at its height', () => {
      const roads = scenery.decks.filter((d) => d.kind === 'road');
      const faults: string[] = [];
      for (const d of roads) {
        for (const [e, o] of [[0, 1], [d.sections.length - 1, d.sections.length - 2]]) {
          const [[x, y], [u, v]] = [e, o].map((i) => [0, 1].map((k) => (d.sections[i][k] + d.sections[i][k + 2]) / 2));
          const long = Math.hypot(x - u, y - v);
          const [px, py] = [x + ((x - u) / long) * 2, y + ((y - v) / long) * 2];
          if (d.sections[e][4] - ground(px, py) < 4) continue;
          // A ramp that begins there takes it down.
          if (scenery.decks.some((r) => r.kind === 'ramp' && Math.hypot((r.sections[0][0] + r.sections[0][2]) / 2 - x, (r.sections[0][1] + r.sections[0][3]) / 2 - y) < 0.5)) continue;
          const steps = roads.filter((other) => other !== d).flatMap((other) => other.sections.slice(1).flatMap((b, i) => {
            const a = other.sections[i];
            const corners = [[a[0], a[1]], [b[0], b[1]], [b[2], b[3]], [a[2], a[3]]];
            const turns = corners.map(([cx, cy], k) => { const [nx, ny] = corners[(k + 1) % 4]; return (nx - cx) * (py - cy) - (ny - cy) * (px - cx) > 0; });
            return turns.every((t) => t === turns[0]) ? [Math.abs((a[4] + b[4]) / 2 - d.sections[e][4])] : [];
          }));
          if (steps.length && Math.min(...steps) > 1) faults.push(`${x.toFixed(0)}, ${y.toFixed(0)}: ${Math.min(...steps).toFixed(1)} m`);
        }
      }
      expect(faults).toEqual([]);
    });

    it('road bridges over the line end on land, on a ramp or at another bridge', () => {
      const middle = (q: number[]) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
      const roads = scenery.decks.filter((d) => d.kind === 'road' || d.kind === 'ramp');
      const over = roads.filter((d) => d.kind === 'road' && d.sections.slice(1).some((b, i) => {
        const [[x, y], [u, v]] = [middle(d.sections[i]), middle(b)];
        return [0, 0.25, 0.5, 0.75, 1].some((w) => nearest(x + (u - x) * w, y + (v - y) * w).distance < 2.2);
      }));
      expect(over.length).toBeGreaterThan(5);
      const faults: string[] = [];
      for (const d of over) {
        const last = d.sections.length - 1;
        for (const [e, o] of [[0, 1], [last, last - 1]]) {
          const [[x, y], [u, v], z] = [middle(d.sections[e]), middle(d.sections[o]), d.sections[e][4]];
          const long = Math.hypot(x - u, y - v);
          const [ax, ay] = [(x - u) / long, (y - v) / long];
          // Right behind the end, in the middle and halfway to both sides
          const half = Math.hypot(d.sections[e][0] - d.sections[e][2], d.sections[e][1] - d.sections[e][3]) / 4;
          const drop = [-half, 0, half].map((w) => z - ground(x + ax * 3 - ay * w, y + ay * 3 + ax * w)).sort((a, b) => a - b)[1];
          if (drop < 2) continue;
          // Something at its height begins or passes there. One that runs in a circle ends where it begins.
          const goesOn = roads.some((r) => r.sections.slice(1).some((q, i) => {
            const p = r.sections[i];
            if ((r === d && Math.abs(i - Math.min(e, o)) < last - 1) || Math.abs((p[4] + q[4]) / 2 - z) > 1.7) return false;
            const [[px, py], [qx, qy]] = [middle(p), middle(q)];
            const w = Math.min(Math.max(((x + ax - px) * (qx - px) + (y + ay - py) * (qy - py)) / ((qx - px) ** 2 + (qy - py) ** 2), 0), 1);
            return Math.hypot(px + (qx - px) * w - x - ax, py + (qy - py) * w - y - ay) < Math.hypot(p[0] - p[2], p[1] - p[3]) / 2;
          }));
          if (goesOn) continue;
          faults.push(`${x.toFixed(0)}, ${y.toFixed(0)}: ${drop.toFixed(1)} m`);
        }
      }
      expect(faults).toEqual([]);
    });

    it('road decks pass well above every track', () => {
      let crossings = 0;
      for (const d of scenery.decks) {
        if (railed(d)) continue;
        for (let i = 1; i < d.sections.length; i++) {
          const [a, b] = [d.sections[i - 1], d.sections[i]];
          for (let u = 0; u < 1; u += 0.1) {
            for (let v = 0; v <= 1; v += 0.1) {
              const at = (s: number[], k: number) => s[k] + (s[k + 2] - s[k]) * v;
              const { distance, rail } = nearest(at(a, 0) + (at(b, 0) - at(a, 0)) * u, at(a, 1) + (at(b, 1) - at(a, 1)) * u);
              if (distance > 2.2) continue;
              crossings++;
              expect(a[4] + (b[4] - a[4]) * u - d.depth - rail).toBeGreaterThan(6.4);
            }
          }
        }
      }
      expect(crossings).toBeGreaterThan(100);
    });

    it('level crossings lie just below the top of the rails', () => {
      if (id === 'bay-area') expect(scenery.crossings.length).toBeGreaterThan(5);
      for (const c of scenery.crossings) {
        // Every crossing has at least one track in it, at the height of the rails.
        expect(c.tracks.length).toBeGreaterThan(0);
        for (const [,, z] of c.tracks.flat()) expect(Math.min(...c.sections.map((q) => Math.abs(q[4] + 0.025 - z)))).toBeLessThan(0.15);
        for (const [lx, ly, rx, ry, z] of c.sections) {
          const [x, y] = [(lx + rx) / 2, (ly + ry) / 2];
          // Side tracks may be paved over, as nothing runs there.
          for (const t of Object.values(file.tracks)) {
            const i = t.x.findIndex((tx, k) => Math.hypot(tx - x, t.y[k] - y) < 2);
            if (i < 0) continue;
            expect(t.z[i] - z).toBeGreaterThan(-0.01);
            expect(t.z[i] - z).toBeLessThan(0.1);
          }
        }
      }
    });

    it('gates stand square to their road, clear of every track, and reach over the lanes they close', () => {
      const roads = scenery.crossings.filter((c) => c.kind === 'road' && (c.lanes || c.gates.length));
      if (id === 'bay-area') expect(roads.length).toBeGreaterThan(25);
      for (const c of roads) {
        // Two ways in, or one for a one-way road, which is closed from both sides if wide.
        expect([1, 2]).toContain(c.gates.length);
        if (!c.oneway) expect(c.gates.length).toBe(2);
        for (const [x, y, angle, length] of c.gates) {
          const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
          for (let d = 0; d <= length; d += 0.5) expect(nearest(x + ux * d, y + uy * d).distance).toBeGreaterThan(4.3);
          const middle = c.sections.map(([lx, ly, rx, ry]) => [(lx + rx) / 2, (ly + ry) / 2]);
          const near = middle.reduce((best, [mx, my], i) => (Math.hypot(mx - x, my - y) < Math.hypot(middle[best][0] - x, middle[best][1] - y) ? i : best), 0);
          const [a, b] = [middle[Math.max(near - 1, 0)], middle[Math.min(near + 1, middle.length - 1)]];
          const along = Math.hypot(b[0] - a[0], b[1] - a[1]);
          expect(Math.abs(ux * (b[0] - a[0]) + uy * (b[1] - a[1])) / along).toBeLessThan(0.2);
          const half = Math.hypot(c.sections[near][0] - c.sections[near][2], c.sections[near][1] - c.sections[near][3]) / 2;
          expect(Math.hypot(middle[near][0] - x, middle[near][1] - y)).toBeGreaterThan(half);
          expect(length).toBeGreaterThan(half);
          expect(length).toBeLessThan(2 * half + 1.5);
        }
      }
    });

    it('platforms, masts and fences leave room beside every track', () => {
      for (const p of scenery.platforms) for (const [x, y] of around(p.p)) expect(nearest(x, y).distance).toBeGreaterThan(1.65);
      for (const { x, y } of polesOf(line)) expect(nearest(x, y).distance).toBeGreaterThan(2.5);
      for (const f of scenery.fences) for (const [x, y] of f) expect(nearest(x, y).distance).toBeGreaterThan(4.5);
    });

    it('no fence stands on a street', () => {
      const S = file.world.square;
      /** Pieces of street by 20 m square: both ends, half the width, and 1 if it is a street with round ends */
      const pieces = new Map<string, number[][]>();
      file.world.squares.forEach(([kx, ky], n) => {
        for (const [kind, width, ...p] of squares[n].streets) {
          if (kind === 2) continue; // paths may pass through a fence
          for (let i = 2; i < p.length; i += 2) {
            const [ax, ay, bx, by] = [p[i - 2], p[i - 1], p[i], p[i + 1]].map((v, j) => v / 10 + (j % 2 ? ky : kx) * S);
            const half = width / 20;
            const cell = (a: number, b: number, by: number) => Math.floor((Math.min(a, b) + by) / 20);
            for (let u = cell(ax, bx, -half); u <= Math.floor((Math.max(ax, bx) + half) / 20); u++) {
              for (let v = cell(ay, by, -half); v <= Math.floor((Math.max(ay, by) + half) / 20); v++) {
                pieces.set(`${u},${v}`, [...pieces.get(`${u},${v}`) ?? [], [ax, ay, bx, by, half, kind === 0 ? 1 : 0]]);
              }
            }
          }
        }
      });
      let metres = 0;
      const wrong: string[] = [];
      for (const f of scenery.fences) {
        for (const { x, y } of walk(f.map(([x, y]) => [x, y]), 1)) {
          metres++;
          for (const [ax, ay, bx, by, half, round] of pieces.get(`${Math.floor(x / 20)},${Math.floor(y / 20)}`) ?? []) {
            const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1);
            const w = Math.min(Math.max(along, 0), 1);
            // Car parks and their bays end square. They may touch a fence, give or take the rounding.
            if (!round && Math.min(along, 1 - along) * Math.hypot(bx - ax, by - ay) < 0.15) continue;
            if (Math.hypot(ax + (bx - ax) * w - x, ay + (by - ay) * w - y) < half - 0.15) wrong.push(`${x.toFixed()}, ${y.toFixed()}`);
          }
        }
      }
      expect(wrong).toEqual([]);
      expect(metres).toBeGreaterThan(20_000);
    });

    it.runIf(id === 'new-jersey')('buildings with a courtyard are there, and not a block in the courtyard', () => {
      // From USA Structures, which gives the courtyards as outlines of their own: 147 by 86 m around one of 2,300 m2, by Newark
      const [x, y] = [50455, 57801];
      const near = squares.flatMap((s) => s.buildings).filter((b) => b.p.some(([u, v]) => Math.hypot(u - x, v - y) < 95));
      const size = (p: [number, number][]) => Math.abs(p.reduce((sum, a, i) => sum + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
      expect(Math.max(...near.map((b) => size(b.p)))).toBeGreaterThan(12_000);
    });

    it('only low buildings have the walls of a warehouse', () => {
      // Their foundations reach 1 m into the ground. From four floors up, buildings have windows on each.
      for (const b of squares.flatMap((s) => s.buildings)) if (b.kind === 'industrial') expect(b.top - b.z - 1).toBeLessThan(14.25);
    });

    // Walls go down to the land outside, which at the mouth of a tunnel is as low as the rails.
    it('no wall of a building above a tunnel reaches down to its tracks', () => {
      const below = new Map<string, [number, number, number][]>();
      for (const t of [...Object.values(file.tracks), ...line.sides]) t.x.forEach((x, i) => {
        if (!buried(x, t.y[i])) return;
        // In every square that it reaches into, so that a wall has to look in one only
        const keys = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => `${Math.floor((x + a * 3.5) / 20)},${Math.floor((t.y[i] + b * 3.5) / 20)}`);
        for (const key of new Set(keys)) below.set(key, [...below.get(key) ?? [], [x, t.y[i], t.z[i]]]);
      });
      const faults: string[] = [];
      for (const b of squares.flatMap((s) => s.buildings)) {
        if (b.kind === 'roof' || b.over) continue; // open below
        for (const [x, y] of around(b.p)) {
          const hit = below.get(`${Math.floor(x / 20)},${Math.floor(y / 20)}`)?.find(([u, v, z]) => Math.hypot(u - x, v - y) < 3.5 && b.z < z + 3 && b.top > z);
          if (hit) { faults.push(`${x.toFixed(0)}, ${y.toFixed(0)}: its foot is ${(b.z - hit[2]).toFixed(1)} m above the rails`); break; }
        }
      }
      expect(faults).toEqual([]);
    });

    it('no building stands on a platform along most of it', () => {
      const inside = (x: number, y: number, p: [number, number][]) => p.reduce((odd, [ax, ay], i) => {
        const [bx, by] = p[(i + 1) % p.length];
        return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
      }, false);
      const buildings = squares.flatMap((s) => s.buildings).filter((b) => b.kind !== 'roof' && !b.over);
      for (const p of scenery.platforms) {
        if (p.hall) continue;
        const near = buildings.filter((b) => b.p.some(([x, y]) => Math.hypot(x - p.p[0][0], y - p.p[0][1]) < 500));
        const pieces = p.top.map((t) => [0, 1].map((k) => t.reduce((sum, q) => sum + q[k], 0) / t.length));
        expect(pieces.filter(([x, y]) => near.some((b) => inside(x, y, b.p))).length / pieces.length, p.name).toBeLessThan(0.5);
      }
    });

    it('sidings end at buffers only where no other track goes on', () => {
      const ends = scenery.sides.flatMap((t) => (t.stop ?? []).flatMap((stop, k) => (stop ? [{ t, i: k ? t.x.length - 1 : 0 }] : [])));
      if (id !== 'maryland') expect(ends.length).toBeGreaterThan(0);
      for (const { t, i } of ends) {
        for (const o of [...Object.values(file.tracks), ...scenery.sides]) {
          // The line passes below the yard before New York Penn.
          if (o !== t) expect(Math.min(...o.x.map((x, k) => (Math.abs(o.z[k] - t.z[i]) > 4 ? Infinity : Math.hypot(x - t.x[i], o.y[k] - t.y[i]))))).toBeGreaterThan(2);
        }
      }
    });

    it('platforms follow their track up and down', () => {
      for (const p of scenery.platforms) {
        for (const [x, y, z] of [...p.p.map(([x, y], i) => [x, y, p.wall[i][0]]), ...p.top.flat()]) {
          const { distance, rail, gauge } = nearest(x, y);
          // One between our track and that of another railway follows ours.
          if (gauge && p.high === undefined) continue;
          // Other tracks can pass far below.
          if (distance < 2.5 && z - rail < 4) expect(Math.abs(z - rail), `${p.name} at ${x}, ${y}`).toBeLessThan(0.1);
        }
      }
    });

    it('bridge supports stand clear, except those under the rails', () => {
      for (const [x, y, angle, along, across, bottom, top] of scenery.blocks) {
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): [number, number] =>
          [x + (c * a * along - s * b * across) / 2, y + (s * a * along + c * b * across) / 2]);
        for (const [px, py] of around(corners)) {
          const { distance, rail } = nearest(px, py);
          // A beam may also pass over a track far below.
          if (distance < 2.2 && bottom < rail + 4.3) expect(top).toBeLessThan(rail - 1);
        }
      }
    });

    it('side tracks meet the tracks they join and bend gently', () => {
    const all = [...Object.values(file.tracks), ...scenery.sides];
    for (const t of scenery.sides) {
      const last = t.x.length - 1;
      for (const end of [0, last]) {
        let gap = Infinity;
        for (const o of all) {
          if (o === t) continue;
          for (let i = 1; i < o.x.length; i++) {
            const [dx, dy] = [o.x[i] - o.x[i - 1], o.y[i] - o.y[i - 1]];
            const u = Math.min(Math.max(((t.x[end] - o.x[i - 1]) * dx + (t.y[end] - o.y[i - 1]) * dy) / (dx * dx + dy * dy), 0), 1);
            gap = Math.min(gap, Math.hypot(o.x[i - 1] + dx * u - t.x[end], o.y[i - 1] + dy * u - t.y[end]));
          }
        }
        // Out of sight, below the roof of a tunnel
        if (t.gauge && squares.some((s) => s.lids?.some((l) => l.slice(1, 6).some(([lx, ly, rx, ry]) => Math.hypot((lx + rx) / 2 - t.x[end], (ly + ry) / 2 - t.y[end]) < Math.hypot(lx - rx, ly - ry) / 2 + 3)))) continue;
        // Either joined, or a real end standing clear. Tracks also stop where the modelled line does.
        const edge = Object.values(file.tracks).some((m) => [0, m.x.length - 1].some((k) => Math.hypot(m.x[k] - t.x[end], m.y[k] - t.y[end]) < 150))
          // and those of another railway where nobody can make them out.
          || (t.gauge !== undefined && Object.values(file.tracks).every((m) => m.x.every((x, k) => Math.hypot(x - t.x[end], m.y[k] - t.y[end]) > 350)));
        if (!edge) expect(gap < 0.3 || gap > 2.1 || (line.hall !== undefined && buried(t.x[end], t.y[end])), `${gap.toFixed(2)} m at ${t.x[end]}, ${t.y[end]}`).toBe(true);
      }
      for (let i = 2; i <= last; i++) {
        const [a, b] = [Math.atan2(t.y[i - 1] - t.y[i - 2], t.x[i - 1] - t.x[i - 2]), Math.atan2(t.y[i] - t.y[i - 1], t.x[i] - t.x[i - 1])];
        expect(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))).toBeLessThan(file.step / 40);
      }
    }
  });

  it('trees stand back from the line', () => {
      let [closest, count] = [Infinity, 0];
      for (const { trees, woods } of squares) {
        expect(trees.length / TREE_FIELDS).toBe(woods.reduce((n, w) => n + w, 0));
        count += trees.length / TREE_FIELDS;
        for (let i = 0; i < trees.length; i += TREE_FIELDS) closest = Math.min(closest, nearest(trees[i], trees[i + 1]).distance);
      }
      expect(count).toBeGreaterThan(25_000);
      expect(closest).toBeGreaterThan(13);
    });
  });

  describe('overhead wires', () => {
    it('hang from beams between the arches of a bridge, where no pole stands', () => {
      const hung = new Set(line.hung.map(([s]) => s));
      for (const t of squares.flatMap((s) => s.steel ?? [])) {
        if (t.kind !== 'arch') continue;
        const [[ax, ay], [bx, by]] = t.ends;
        const long = Math.hypot(bx - ax, by - ay);
        const within = line.supports.filter(([, x, y]) => {
          const [along, off] = [((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long, ((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long];
          return along > 0 && along < long && Math.abs(off) < t.half;
        });
        expect(within.length).toBeGreaterThan(0);
        for (const [s] of within) expect(hung.has(Math.round(s * 10) / 10)).toBe(true);
        expect(t.beams).toHaveLength(within.length);
      }
    });

    it('run where the raised pantograph ends', () => {
      const b = readFileSync('public/models/acs64.glb');
      const gltf = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
      const body = gltf.nodes.find((n: { name: string }) => n.name === 'body');
      const tops = gltf.meshes[body.mesh].primitives.map((p: { attributes: { POSITION: number } }) => gltf.accessors[p.attributes.POSITION].max[1]);
      expect(Math.abs(Math.max(...tops) - CONTACT)).toBeLessThan(0.05);
    });

    it('are supported often enough along the whole line', () => {
      const s = scenery.supports.map((m) => m[0]);
      expect(s[0]).toBeLessThan(200);
      let long = 0;
      for (let i = 1; i < s.length; i++) {
        // Longer only across a bridge that carries the tracks, where no pole can stand.
        const t = wayOf(file, 'north');
        const bridge = scenery.decks.some((d) => d.kind === 'rail' && d.sections.some(([x, y]) =>
          t.x.slice(s[i - 1] / file.step, s[i] / file.step).some((tx, k) => Math.hypot(tx - x, t.y[s[i - 1] / file.step + k] - y) < 15)));
        // The longest is under the road bridge at South San Francisco, from which the wire could hang.
        expect(s[i] - s[i - 1]).toBeLessThanOrEqual(190);
        if (!bridge && s[i] - s[i - 1] > 120) long++;
      }
      // And in a few places where a road or a building leaves no room beside the track.
      expect(long).toBeLessThanOrEqual(Math.max(s.length / 200, 1));
    });
  });
});
