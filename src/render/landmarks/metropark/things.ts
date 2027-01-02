import type * as THREE from 'three';
import { CONTACT } from '../../catenary';
import type { Making } from '../../geometry';
import type { WorldData } from '../../load';
import { early, Wires } from '../../wires';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { BAY, EDGE, HELD, LAMPS, NAMES, NARROW, POLE, POLES, SIGNS, TOP, type Flat, type Turn } from './plan';
import { bench, fills, mesh, under } from './platforms';
import { ARROW, SHEET, uv, type Piece } from './sheet';
import { across, cuts, facing, SIDES, span, type Site, type Way } from './site';

const WAYS = ['one', 'two'] as const;

/** Supports of the route near the station, and to which side each pulls the wires */
const supports = (site: Site, line: WorldData['line']) => line.supports.flatMap(([s, x, y, dx, dy, z, right, left], n) => {
  if (Math.abs(s - site.s0) > 700) return [];
  const foot = (o: number): [number, number] => [x - dy * o, y + dx * o];
  return [{ s, u: site.where(x, y)[0], z, dx, dy, right: foot(right), left: foot(left), stagger: n % 2 ? 0.2 : -0.2 }];
});

/** Where the station holds the wires instead of the rule, as northbound chainages */
export function hung(site: Site, line: WorldData['line']): [number, number][] {
  const own = supports(site, line).filter(({ u }) => u > HELD[0] && u < HELD[1]);
  return own.length ? [[own[0].s - 1, own.at(-1)!.s + 1]] : [];
}

/** Tall poles of brown steel that stand on the platforms, yellow up to the roof, and all that hangs from them. */
export function* poles(site: Site, look: Look, line: WorldData['line'], material: THREE.ShaderMaterial): Making {
  const kit = new Kit(site.at);
  const w = new Wires(site.at(160, 6, 0).round());
  const held = supports(site, line);
  const pulled = (u: number) => {
    const i = Math.min(Math.max(held.findIndex((a) => a.u >= u), 1), held.length - 1);
    const [a, b] = [held[i - 1], held[i]];
    return a.stagger + ((b.stagger - a.stagger) * (u - a.u)) / (b.u - a.u);
  };
  const disc = (u: number, o: number, h: number, n = 3) => { for (let i = 0; i < n; i++) round(kit, look.glaze, [u, o, h - i * 0.15], [u, o, h - i * 0.15 + 0.08], 0.12, HUE.insulator, 8); };
  const { half, high, yellow, arms, out } = POLE;
  const tracks = [0, 4.5, 7.95, 12.45];
  for (const u of POLES) {
    for (const way of WAYS) {
      const o = across(way, out);
      for (const [h, tint] of [[[-1.2, yellow], HUE.yellow], [[yellow, high], HUE.pole]] as [Flat, number][]) {
        // An H of steel: two flanges that face the track, and a web between them.
        for (const s of [-1, 1]) kit.box(look.plain, [u - half, u + half], [o + s * half - 0.018, o + s * half + 0.018], h, tint);
        kit.box(look.plain, [u - 0.016, u + 0.016], [o - half + 0.02, o + half - 0.02], h, tint);
      }
      // Rust where the paint ends, a collar of concrete at the foot, a plate with a number.
      kit.box(look.plain, [u - half - 0.006, u + half + 0.006], [o - half - 0.03, o + half + 0.03], [yellow - 0.05, yellow + 0.1], HUE.poleRust);
      const foot = u > SIDES[way].from && u < SIDES[way].to ? TOP : -0.72;
      kit.box(look.plain, [u - 0.3, u + 0.3], [o - 0.3, o + 0.3], [foot - 0.3, foot + 0.07], HUE.pier);
      for (const h of arms) {
        kit.box(look.plain, [u - 0.06, u + 0.06], [o - 1.6, o + 1.6], [h - 0.08, h + 0.08], HUE.pole);
        for (const e of [-1.45, 1.45]) disc(u, o + e, h + 0.42);
      }
      for (const s of [-1, 1]) kit.bar(look.plain, [u, o, arms[0] - 1], [u, o + s * 1.5, arms[0] - 0.08], 0.06, HUE.pole);
      const inside = facing(way);
      for (const h of [7.75, CONTACT + 0.32]) round(kit, look.glaze, [u, o + inside * 0.35, h], [u, o + inside * 0.75, h], 0.07, HUE.insulator, 8);
    }
    // Across all four tracks: one that hangs, one that is straight, and one that holds the lowest in place.
    const [a, b] = [across('one', out), across('two', out)];
    const drop = (o: number) => { const t = (o - a) / (b - a); return 12.4 - 4 * 3.4 * t * (1 - t); };
    w.hanging(site.at(u, a, 12.4), site.at(u, b, 12.4), 3.4, 0.014, 14);
    w.segment(site.at(u, a, 7.75), site.at(u, b, 7.75), 0.012);
    w.segment(site.at(u, a, CONTACT + 0.32), site.at(u, b, CONTACT + 0.32), 0.009);
    for (const o of tracks) {
      w.segment(site.at(u, o, drop(o)), site.at(u, o, 7.75), 0.009);
      w.segment(site.at(u, o, 7.75), site.at(u, o, CONTACT + 0.5), 0.012);
      w.segment(site.at(u, o + pulled(u), CONTACT + 0.32), site.at(u, o + pulled(u), CONTACT), 0.012);
      disc(u, o, 7.67);
    }
  }
  yield;
  // The power lines high above, from the last pole of the rule on either side and over the platforms.
  const [before, after] = [held.findLast(({ u }) => u <= HELD[0]), held.find(({ u }) => u >= HELD[1])];
  for (const way of WAYS) for (const [k, arm] of arms.entries()) for (const e of [-1.45, 1.45]) {
    const end = (s: (typeof held)[number]) => {
      const [x, y] = way === 'one' ? s.right : s.left;
      const p = site.at(0, 0, 0);
      return p.set(x - s.dy * e, s.z + [18.95, 16.55][k], -(y + s.dx * e));
    };
    const at = [...(before ? [end(before)] : []), ...POLES.map((u) => site.at(u, across(way, out) + e, arm + 0.37)), ...(after ? [end(after)] : [])];
    for (let i = 1; i < at.length; i++) w.hanging(at[i - 1], at[i], 1.3, 0.012, 10);
  }
  yield;
  yield* early(meshes(kit, 'Metropark wire poles'), look.glaze);
  const m = w.mesh(material);
  m.name = 'Metropark wires';
  yield m;
}

/** One face of such a sign: its words in four parts around an arrow, which points where this face needs it */
function words(kit: Kit, look: Look, u: number, o: Flat, [low, high]: Flat, front: 1 | -1, piece: Piece, turn: Turn) {
  const [, , w, h] = SHEET[piece];
  const [ax, ay, size] = ARROW[piece === 'one' || piece === 'two' ? 'board' : 'way'];
  const all = uv(piece);
  const put = (x0: number, y0: number, x1: number, y1: number, pic?: [number, number, number, number]) => {
    const [p, q] = [((o[1] - o[0]) * x0) / w, ((o[1] - o[0]) * x1) / w];
    const at = (x: number, y: number) => [all[0] + ((all[2] - all[0]) * x) / w, all[3] - ((all[3] - all[1]) * y) / h];
    const [[l, t], [r, b]] = [at(x0, y0), at(x1, y1)];
    kit.cross(look.sheet, u + front * 0.058, front > 0 ? [o[0] + p, o[0] + q] : [o[1] - q, o[1] - p], [high - ((high - low) * y1) / h, high - ((high - low) * y0) / h], front, 0xffffff, pic ?? [l, b, r, t]);
  };
  put(0, 0, w, ay); put(0, ay + size, w, h); put(0, ay, ax, ay + size); put(ax + size, ay, w, ay + size);
  const [l, b, r, t] = uv('arrow', { part: turn === 'up' ? 1 : 0, of: 2 });
  put(ax, ay, ax + size, ay + size, turn === 'right' ? [r, b, l, t] : [l, b, r, t]);
}

/** A sign across a platform, seen from both ways, in a frame, hung from the roof or on two posts */
function hang(kit: Kit, look: Look, way: Way, u: number, [a, b]: Flat, [low, high]: Flat, faces: [[Piece, Turn], [Piece, Turn]], posts: boolean) {
  const o = span(way, a, b);
  kit.box(look.plain, [u - 0.045, u + 0.045], [o[0] - 0.03, o[1] + 0.03], [low - 0.03, high + 0.03], HUE.black);
  faces.forEach(([piece, turn], i) => words(kit, look, u, o, [low, high], i ? -1 : 1, piece, turn));
  for (const s of [a + (b - a) * 0.15, b - (b - a) * 0.15]) {
    const x = across(way, s);
    if (posts) for (const d of [-0.085, 0.085]) kit.box(look.plain, [u + d - 0.03, u + d + 0.03], [x - 0.03, x + 0.03], [TOP, low + 0.02], HUE.black);
    else kit.box(look.plain, [u - 0.02, u + 0.02], [x - 0.02, x + 0.02], [high, under(way, s)], HUE.black);
  }
}

/** Signs, benches, bins, lamps, screens, posters, and the fence of the open part. */
export function* furniture(site: Site, look: Look): Making {
  // A kit for each platform and one for the fence: a shape goes to the graphics card whole, in one frame.
  const flat = [look.sheet, look.lit, look.lamp, look.mesh];
  for (const way of WAYS) {
    const kit = new Kit(site.at);
    const s = SIDES[way];
    const f = facing(way);
    const glass = across(way, s.glass);
    const walls = [...fills(way)];
    // The name, across the platform where a driver sees it ahead at the stop, and once along it.
    const wide: Flat = way === 'one' ? [3.05, 5.15] : [2.75, 4.35];
    const tall = (wide[1] - wide[0]) * (168 / 416);
    const low = way === 'one' ? TOP + 2.33 : TOP + 1.9;
    hang(kit, look, way, NAMES.across[way], wide, [low, low + tall], way === 'one' ? [[way, 'right'], [way, 'left']] : [[way, 'left'], [way, 'right']], way === 'two');
    const n = NAMES.along[way];
    const plate = across(way, s.glass - 0.55);
    for (const d of [-0.78, 0.78]) kit.box(look.plain, [n + d - 0.04, n + d + 0.04], [plate - 0.04, plate + 0.04], [TOP, TOP + 2.2], HUE.black);
    kit.box(look.plain, [n - 0.78, n + 0.78], [plate - 0.045, plate + 0.045], [TOP + 1.84, TOP + 2.2], HUE.black);
    round(kit, look.plain, [n - 0.82, plate, TOP + 2.2], [n + 0.82, plate, TOP + 2.2], 0.065, 0xa4a8aa, 10);
    for (const d of [1, -1] as const) kit.wall(look.sheet, [n - 0.74, n + 0.74], plate + d * 0.058, [TOP + 1.87, TOP + 2.17], d, 0xffffff, uv('across'));
    for (const [u, back, on] of SIGNS[way]) {
      const o: Flat = way === 'one' ? [3.2, 5.1] : [2.95, 4.3];
      const h = (o[1] - o[0]) / 4;
      hang(kit, look, way, u, o, [TOP + 2.5, TOP + 2.5 + h], [back, on], false);
    }
    // Number of the track on a small plate, at right angles to the column it hangs on.
    for (const u of way === 'one' ? [66.5, 184.6, 285.4] : [63.2, 97.9]) {
      const o = span(way, s.glass - 0.95, s.glass - 0.13);
      kit.box(look.plain, [u - 0.03, u + 0.03], o, [TOP + 2.28, TOP + 2.78], HUE.black);
      for (const d of [1, -1] as const) kit.cross(look.sheet, u + d * 0.042, o, [TOP + 2.3, TOP + 2.76], d, 0xffffff, uv('track', { part: way === 'one' ? 0 : 1, of: 2 }));
    }
    yield;

    // Posters in some of the lower panes, benches in front of others.
    let n1 = way === 'one' ? 0 : 3;
    walls.forEach(([b, fill], i) => {
      if (fill !== 'plain' || b.u[1] - b.u[0] < 4) return;
      if (i % 2 || i % 5 === 0) {
        for (const d of [-1.45, 1.45]) {
          const u: Flat = [b.m + d - 0.62, b.m + d + 0.62];
          kit.box(look.plain, [u[0] - 0.05, u[1] + 0.05], [glass + f * 0.05 - 0.03, glass + f * 0.05 + 0.03], [TOP + 1.05, TOP + 2.02], HUE.black);
          kit.wall(look.sheet, u, glass + f * 0.092, [TOP + 1.1, TOP + 1.97], f, 0xffffff, uv('posters', { part: n1++ % 8, of: 4, rows: 2 }));
        }
      }
      if (i % 3 !== 2) bench(kit, look, b.m - (i % 2 ? 0.8 : -0.8), across(way, s.glass - 0.42), f);
      if (i % 4 === 2) bin(kit, look, b.u[0] + 0.75, across(way, s.glass - 0.45));
      if (i % 9 === 5) stand(kit, look, way, b.u[1] - 1, f);
    });
    yield;

    // Under the roof: round lamps with a thin red ring, two to a bay, one of them out.
    let k = 0;
    for (const u of cuts(s.roof, BAY / 2).map(([a, b]) => (a + b) / 2)) {
      if (s.notches.some(([a, b]) => u > a && u < b)) continue;
      lamp(kit, look, u, across(way, 3.62), under(way, 3.62), ++k % 23 === 9);
    }
    // Screens with the next trains, back to back.
    for (const u of way === 'one' ? [60, 167, 245.5] : [27, 129]) {
      const o = span(way, s.glass - 1.6, s.glass - 0.5);
      kit.box(look.plain, [u - 0.13, u + 0.13], o, [TOP + 2.28, TOP + 2.95], HUE.black);
      for (const d of [1, -1] as const) kit.cross(look.lit, u + d * 0.145, [o[0] + 0.04, o[1] - 0.04], [TOP + 2.34, TOP + 2.9], d, 0xb0b0b0, uv('screen'));
      kit.box(look.plain, [u - 0.03, u + 0.03], [(o[0] + o[1]) / 2 - 0.03, (o[0] + o[1]) / 2 + 0.03], [TOP + 2.95, under(way, s.glass - 1)], HUE.black);
    }
    yield;
    yield* meshes(kit, 'Metropark furniture', flat);
  }

  const kit = new Kit(site.at);
  // The open part towards Trenton: black mesh, and round lamps on posts that lean out over the platform.
  const back = across('two', NARROW - 0.12);
  const open = ([a, b]: Flat) => { for (const [p, q] of cuts([a, b], 2.44)) mesh(kit, look, [p, back, TOP], [q, back, TOP], 1.22); };
  open([SIDES.two.roof[1] + 0.2, 201.6]); open([204.4, SIDES.two.to]); open([-12, SIDES.two.roof[0] - 0.2]);
  mesh(kit, look, [SIDES.two.to - 0.1, across('two', EDGE + 0.75), TOP], [SIDES.two.to - 0.1, back, TOP], 1.22);
  mesh(kit, look, [SIDES.one.to - 0.1, across('one', SIDES.one.glass), TOP], [SIDES.one.to - 0.1, across('one', EDGE + 0.75), TOP], 1.22);
  for (let u = LAMPS.from; u < LAMPS.to; u += LAMPS.every) post(kit, look, u, back);
  post(kit, look, -8, back);
  for (const [u, d] of [[170, 1], [188, 1], [222, 0], [246, 1], [271, 0], [296, 1]] as const) { bench(kit, look, u, across('two', NARROW - 0.62), -1); if (d) bin(kit, look, u + 1.9, across('two', NARROW - 0.6)); }
  // End of each platform.
  for (const [way, u, d] of [['one', SIDES.one.to - 0.16, -1], ['two', SIDES.two.to - 0.16, -1]] as const) kit.cross(look.sheet, u, span(way, 3, 3.5), [TOP + 0.55, TOP + 1.13], d, 0xffffff, uv('ending'));
  yield;
  yield* meshes(kit, 'Metropark furniture', flat);
}

/** A black bin with a domed lid */
function bin(kit: Kit, look: Look, u: number, o: number) {
  round(kit, look.plain, [u, o, TOP], [u, o, TOP + 0.84], 0.27, HUE.black, 10);
  round(kit, look.plain, [u, o, TOP + 0.84], [u, o, TOP + 0.9], 0.3, 0x2e3133, 10);
  kit.box(look.plain, [u - 0.2, u + 0.2], [o - 0.2, o + 0.2], [TOP + 0.88, TOP + 1.02], 0x2a2c2e);
}

/** Train times on a stand of two posts, along the platform */
function stand(kit: Kit, look: Look, way: Way, u: number, f: 1 | -1) {
  const o = across(way, SIDES[way].glass - 0.3);
  for (const d of [-0.52, 0.52]) kit.box(look.plain, [u + d - 0.03, u + d + 0.03], [o - 0.03, o + 0.03], [TOP, TOP + 2.05], HUE.black);
  kit.box(look.plain, [u - 0.5, u + 0.5], [o - 0.035, o + 0.035], [TOP + 0.72, TOP + 2.02], HUE.black);
  kit.wall(look.sheet, [u - 0.46, u + 0.46], o + f * 0.045, [TOP + 0.76, TOP + 1.98], f, 0xffffff, uv('times'));
}

/** A dark drum with its light below and a thin red ring, hung from `h` */
function lamp(kit: Kit, look: Look, u: number, o: number, h: number, out = false) {
  round(kit, look.plain, [u, o, h - 0.26], [u, o, h - 0.04], 0.25, HUE.steel, 14);
  for (const d of [0.25, 0.17]) round(kit, look.plain, [u, o, h - d], [u, o, h - d + 0.02], 0.256, HUE.red, 14);
  disk(kit, out ? look.plain : look.lamp, u, o, h - 0.25, 0.235, out ? 0x6a6b66 : 0xffffff);
}
function disk(kit: Kit, m: THREE.Material, u: number, o: number, h: number, r: number, tint: number, up = false) {
  for (let i = 0; i < 12; i++) {
    const [s, t] = [(i / 12) * Math.PI * 2, ((i + 1) / 12) * Math.PI * 2];
    const [a, b]: P[] = [[u + Math.cos(s) * r, o + Math.sin(s) * r, h], [u + Math.cos(t) * r, o + Math.sin(t) * r, h]];
    if (up) kit.tri(m, [u, o, h], a, b, tint); else kit.tri(m, [u, o, h], b, a, tint);
  }
}

/** A post with two round lamps below a short arm */
function post(kit: Kit, look: Look, u: number, o: number) {
  const top = TOP + 3.75;
  round(kit, look.plain, [u, o, TOP], [u, o, top], 0.065, HUE.steel, 8);
  kit.box(look.plain, [u - 0.13, u + 0.13], [o - 0.13, o + 0.13], [TOP, TOP + 0.06], HUE.steel);
  kit.bar(look.plain, [u, o + 0.1, top - 0.06], [u, o - 0.8, top + 0.08], 0.08, HUE.steel);
  kit.bar(look.plain, [u, o, top - 0.6], [u, o - 0.55, top - 0.02], 0.045, HUE.steel);
  lamp(kit, look, u, o - 0.68, top + 0.03);
  disk(kit, look.plain, u, o - 0.68, top - 0.01, 0.25, HUE.steel, true);
}
export const lampSpots = () => { const all = [-8]; for (let u = LAMPS.from; u < LAMPS.to; u += LAMPS.every) all.push(u); return all; };
