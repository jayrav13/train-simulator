import type { Rails } from '../../src/route-file';
import { zigzag, type Kind } from './check';
import { Near, type Region, type Wall } from './region';

// What is no road, but was found by eye from a train (#288) and can be told by a rule: each of these was a fault wherever it was looked at.

/** The foundation of a mast reaches so far below its foot, as in src/render/catenary.ts, m */
const FOUNDATION = 1.7;
/** So far from the middle of a main track a platform must be free of buildings: the edge is at about 1.7 m, and somebody walks there */
const WAY = 3.4;
/** Ground within this distance past the last point of a track is its end, m */
const AHEAD = 6;
/** A wall lower than this is only a step in the land, and is drawn without a top that stands out (src/render/walls.ts), m */
const STEP = 0.3;
/** A tooth is a low piece of wall that comes out of the ground and is gone again: how long, and how high at most. Shorter ones are only slivers where a wall is cut by the grid of the ground, m */
const [SHORT, LONG, HIGH] = [1, 12, 2.5];
/** Others are counted this far around one, m */
const AROUND = 20;

/** Goes along side tracks, masts, platforms and walls, and calls `hit` for what cannot be so. */
export function beside(r: Region, hit: (kind: Kind, x: number, y: number, z: number, size: number) => void) {
  const points = new Near<[Rails, number, number]>(20);
  for (const t of [...Object.values(r.file.tracks), ...r.line.sides]) t.x.forEach((x, i) => points.add([t, x, t.y[i]], x - 3, t.y[i] - 3, x + 3, t.y[i] + 3));
  const below = (x: number, y: number) => { const { s } = r.along(x, y); return r.line.tunnels.some(([a, b]) => s >= a - 20 && s <= b + 20); };
  for (const t of r.line.sides) for (const last of [0, 1]) {
    const i = last ? t.x.length - 1 : 0;
    const [x, y, z] = [t.x[i], t.y[i], t.z[i]];
    if (t.stop?.[last] || !Number.isFinite(r.away(x, y)) || below(x, y)) continue;
    // Another track goes on from there.
    if (points.at(x, y).some(([o, u, v]) => o !== t && Math.hypot(u - x, v - y) < 3)) continue;
    const j = last ? i - 1 : 1;
    const long = Math.hypot(x - t.x[j], y - t.y[j]) || 1;
    const ahead = (m: number) => [x + ((x - t.x[j]) / long) * m, y + ((y - t.y[j]) / long) * m] as const;
    const places = [0.5, 1, 2, 3, 4, 5, AHEAD].map(ahead);
    // Through a door, or on below a bridge or a street
    if (places.some((p) => r.buildingAt(...p) || r.spansAt(...p).length)) continue;
    hit('stub', x, y, z, Math.max(...places.map((p) => r.ground(...p))) - z);
  }

  for (const { x, y, z } of r.poles) {
    const stands = [r.ground(x, y), r.platformAt(x, y)?.top ?? NaN,
      ...r.spansAt(x, y).map(({ a, b }) => Math.max(a[4], b[4])),
      ...r.blocks.filter(([u, v, angle, thick, across]) => {
        const [dx, dy] = [x - u, y - v];
        return Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) < thick / 2 + 0.4 && Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) < across / 2 + 0.4;
      }).map((b) => b[6])].filter((top) => top < z + 1.5);
    // Nothing of that kind: its foot is in the ground.
    if (stands.length) hit('mast', x, y, z - FOUNDATION, z - FOUNDATION - Math.max(...stands));
  }

  for (const t of Object.values(r.file.tracks)) for (let i = 1; i < t.x.length; i++) {
    const [dx, dy] = [(t.x[i] - t.x[i - 1]) / r.file.step, (t.y[i] - t.y[i - 1]) / r.file.step];
    for (const side of [-1, 1]) {
      const at = (m: number, o: number) => [t.x[i - 1] + dx * m - dy * o * side, t.y[i - 1] + dy * m + dx * o * side] as const;
      if (!r.platformAt(...at(0, 2.5))) continue;
      for (let m = 0; m < r.file.step; m++) for (let o = 1.8; o < WAY; o += 0.2) {
        const [q, b] = [r.platformAt(...at(m, o)), r.buildingAt(...at(m, o))];
        if (!q || q.hall || !b || b.top < q.top + 1 || b.z > q.top + 2) continue;
        hit('crowded', ...at(m, o), q.top, WAY - o);
        break;
      }
    }
  }

  platforms(r, hit);
  banked(r, hit);

  const teeth = r.chains.flatMap(toothed);
  const near = new Near<(typeof teeth)[number]>(AROUND);
  for (const t of teeth) near.add(t, t.x - AROUND, t.y - AROUND, t.x + AROUND, t.y + AROUND);
  for (const t of teeth) {
    const size = near.at(t.x, t.y).filter((u) => Math.hypot(u.x - t.x, u.y - t.y) < AROUND).length;
    hit('torn', t.x, t.y, t.z, size);
  }
}

/** Land this far behind a platform is looked at for heaps, m, over stretches of so many metres, and what goes up or down by less is no heap, m */
const [BEHIND, PIECE, LESS] = [[1.5, 3, 4.5], 30, 0.5];

/** The land beside platforms: whether it stands higher than they do, and whether it lies in heaps (#318) */
function platforms(r: Region, hit: (kind: Kind, x: number, y: number, z: number, size: number) => void) {
  for (const { p, wall, high, hall } of r.platforms) {
    if (hall) continue;
    const top = (i: number) => wall[i][0] + (high ?? r.file.look.platformHeight);
    const turn = Math.sign(p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + x * v - u * y; }, 0));
    const behind: [number, number, number][][] = BEHIND.map(() => []);
    p.forEach((a, i) => {
      const [j, b] = [(i + 1) % p.length, p[(i + 1) % p.length]];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
      for (let m = 0.5; m < long; m++) {
        const at = (o: number) => [a[0] + dx * m + dy * turn * o, a[1] + dy * m - dx * turn * o] as const;
        const z = top(i) + ((top(j) - top(i)) * m) / long;
        // The side of the track, another platform, or a street or passage that the line goes over
        const other = r.railAt(...at(2)).distance < 3.5 || r.platformAt(...at(1)) || r.spansAt(...at(1.5)).some(({ b: q }) => q[4] < z + 2);
        BEHIND.forEach((o, k) => behind[k].push([...at(o), other || r.railAt(...at(o)).distance < 4 || r.spansAt(...at(o)).length ? NaN : r.ground(...at(o))]));
        for (const o of other ? [] : [0.5, 1, 1.5, 2, 3]) {
          if (r.railAt(...at(o)).distance < 3 || r.platformAt(...at(o)) || r.buildingAt(...at(o)) || r.walled(...at(-0.5), ...at(o))) break;
          const size = r.ground(...at(o)) - z;
          if (size >= 0.3) { hit('over', ...at(o), z + size, size); break; }
        }
      }
    });
    for (const line of behind) for (let i = 0; i + PIECE <= line.length; i += PIECE / 2) hit('mounds', ...line[i + PIECE / 2], zigzag(line.slice(i, i + PIECE).map(([,, z]) => z).filter((z) => !Number.isNaN(z)), LESS));
  }
}

/** From where to where the bank of a track falls, as in tools/route/land.py, m from its middle. What stands closer stands on what carries the track. */
const [CARRIES, BANK] = [6.5, 14];

/** Banks that reach into buildings: the land at the wall towards the track stands higher than at another (#318) */
function banked(r: Region, hit: (kind: Kind, x: number, y: number, z: number, size: number) => void) {
  for (const b of r.buildings) {
    if (b.over || b.kind === 'roof' || r.away(...b.p[0]) > 60) continue;
    const around = b.p.flatMap(([x, y], i) => {
      const [u, v] = b.p[(i + 1) % b.p.length];
      const n = Math.max(Math.ceil(Math.hypot(u - x, v - y) / 2), 1);
      return Array.from({ length: n }, (_, k) => [x + ((u - x) * k) / n, y + ((v - y) * k) / n] as const);
    }).map(([x, y]) => ({ x, y, z: r.ground(x, y), ...(({ distance, z }) => ({ off: distance, rail: z }))(r.railAt(x, y)) }));
    const low = Math.min(...around.map(({ z }) => z));
    for (const { x, y, z, off, rail } of around) if (off > CARRIES && off < BANK && z < rail + 0.5) hit('banked', x, y, z, z - low);
  }
}

/** The teeth of a wall: where it comes out of the ground for a few metres only */
export function toothed(chain: Wall[]): { x: number; y: number; z: number }[] {
  const found: { x: number; y: number; z: number }[] = [];
  let [run, high, at]: [number, number, Wall | null] = [0, 0, null];
  const end = () => { if (at && run > SHORT && run < LONG && high > STEP && high < HIGH) found.push({ x: at.x, y: at.y, z: at.top }); [run, high, at] = [0, 0, null]; };
  chain.forEach((p, i) => {
    if (i) run += Math.hypot(p.x - chain[i - 1].x, p.y - chain[i - 1].y);
    const h = p.top - p.foot;
    if (h > high) [high, at] = [h, p];
    if (h < 0.1) end();
  });
  end();
  return found;
}
