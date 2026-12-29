import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTACT } from '../src/render/catenary';
import { REGIONS } from '../src/regions';
import type { RouteFile, SceneryFile } from '../src/route-file';

describe.each(REGIONS)('$name', ({ id }) => {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const scenery: SceneryFile = JSON.parse(readFileSync(`public/route/${id}/scenery.json`, 'utf8'));
  const raw = readFileSync(`public/route/${id}/trees.bin`);
  const trees = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

  /** Track points by 20 m square, for quick lookups. */
  const squares = new Map<string, [number, number, number][]>();
  for (const t of [...Object.values(file.tracks), ...scenery.sides]) {
    for (let i = 1; i < t.x.length; i++) {
      for (let w = 0; w < 1; w += 0.1) {
        const p: [number, number, number] = [t.x[i - 1] + (t.x[i] - t.x[i - 1]) * w, t.y[i - 1] + (t.y[i] - t.y[i - 1]) * w, t.z[i]];
        const key = `${Math.floor(p[0] / 20)},${Math.floor(p[1] / 20)}`;
        if (!squares.has(key)) squares.set(key, []);
        squares.get(key)!.push(p);
      }
    }
  }
  /** Distance to the nearest track centre, up to about 20 m, and the rail height there. */
  function nearest(x: number, y: number) {
    let [distance, rail] = [Infinity, 0];
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (const p of squares.get(`${Math.floor(x / 20) + a},${Math.floor(y / 20) + b}`) ?? []) {
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < distance) [distance, rail] = [d, p[2]];
        }
      }
    }
    return { distance, rail };
  }
  /** Points about every 0.5 m around an outline. */
  const around = (p: [number, number][]) => p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
    return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });

  describe('nothing blocks the trains', () => {
    it('road decks pass well above every track', () => {
      let crossings = 0;
      for (const d of scenery.decks) {
        if (d.kind === 'rail') continue;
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
      if (id === 'caltrain-sj-mv') expect(scenery.crossings.length).toBeGreaterThan(5);
      for (const c of scenery.crossings) {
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

    it('platforms, masts and fences leave room beside every track', () => {
      for (const p of scenery.platforms) for (const [x, y] of around(p.p)) expect(nearest(x, y).distance).toBeGreaterThan(1.65);
      for (const [, x, y, dx, dy, , right, left] of scenery.supports) {
        for (const o of [right, left]) expect(nearest(x - dy * o, y + dx * o).distance).toBeGreaterThan(2.5);
      }
      for (const f of scenery.fences) for (const [x, y] of f) expect(nearest(x, y).distance).toBeGreaterThan(10);
    });

    it('bridge supports stand clear, except those under the rails', () => {
      for (const [x, y, angle, along, across, , top] of scenery.blocks) {
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): [number, number] =>
          [x + (c * a * along - s * b * across) / 2, y + (s * a * along + c * b * across) / 2]);
        for (const [px, py] of around(corners)) {
          const { distance, rail } = nearest(px, py);
          if (distance < 2.2) expect(top).toBeLessThan(rail - 1);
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
        // Either joined, or a real end standing clear. Tracks also stop where the modelled line does.
        const edge = Object.values(file.tracks).some((m) => [0, m.x.length - 1].some((k) => Math.hypot(m.x[k] - t.x[end], m.y[k] - t.y[end]) < 150));
        if (!edge) expect(gap < 0.3 || gap > 3, `${gap.toFixed(2)} m at ${t.x[end]}, ${t.y[end]}`).toBe(true);
      }
      for (let i = 2; i <= last; i++) {
        const [a, b] = [Math.atan2(t.y[i - 1] - t.y[i - 2], t.x[i - 1] - t.x[i - 2]), Math.atan2(t.y[i] - t.y[i - 1], t.x[i] - t.x[i - 1])];
        expect(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))).toBeLessThan(file.step / 40);
      }
    }
  });

  it('trees stand back from the line', () => {
      expect(trees.length / 5).toBe(scenery.trees.reduce((n, t) => n + t[2], 0));
      let closest = Infinity;
      for (let i = 0; i < trees.length; i += 5) closest = Math.min(closest, nearest(trees[i], trees[i + 1]).distance);
      expect(closest).toBeGreaterThan(13);
    });
  });

  describe('overhead wires', () => {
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
      for (let i = 1; i < s.length; i++) {
        // Longer only across a bridge that carries the tracks, where no pole can stand.
        const t = file.tracks[file.directions.north.track];
        const bridge = scenery.decks.some((d) => d.kind === 'rail' && d.sections.some(([x, y]) =>
          t.x.slice(s[i - 1] / file.step, s[i] / file.step).some((tx, k) => Math.hypot(tx - x, t.y[s[i - 1] / file.step + k] - y) < 15)));
        expect(s[i] - s[i - 1]).toBeLessThanOrEqual(bridge ? 165 : 120);
      }
    });
  });
});
