import * as THREE from 'three';
import type { Making } from '../../geometry';
import { HUE, type Look } from './look';
import { ANNEX, HOUSE, LIFT, TOP } from './plan';
import { uv, type Piece } from './sheet';
import { copies, Kit, place, type Flat, type Site } from './site';

/** The brick is a little greyer than its picture, from the soot of the trains */
const BUFF = 0xe6dcd4;

/** A roof of four slopes over a rectangle. `ridge` is how far its top edge runs either way from the middle, along u. */
function hipped(kit: Kit, m: THREE.Material, u: Flat, o: Flat, low: number, high: number, tint?: number) {
  const [w, d] = [(u[1] - u[0]) / 2, (o[1] - o[0]) / 2];
  const [mu, mo] = [(u[0] + u[1]) / 2, (o[0] + o[1]) / 2];
  const r = Math.max(w - d, 0);
  const slope = Math.hypot(d, high - low) / 3;
  const run = (2 * w) / 3;
  kit.quad(m, [u[0], o[0], low], [u[1], o[0], low], [mu + r, mo, high], [mu - r, mo, high], tint, [0, 0, run, slope]);
  kit.quad(m, [u[1], o[1], low], [u[0], o[1], low], [mu - r, mo, high], [mu + r, mo, high], tint, [0, 0, run, slope]);
  kit.tri(m, [u[1], o[0], low], [u[1], o[1], low], [mu + r, mo, high], tint, [0, 0, (2 * d) / 3, 0, d / 3, slope]);
  kit.tri(m, [u[0], o[1], low], [u[0], o[0], low], [mu - r, mo, high], tint, [0, 0, (2 * d) / 3, 0, d / 3, slope]);
}

/** A window or door with its white frame, stone sill and lintel, on a wall along the track (`way` as it faces) or across it. */
function opening(kit: Kit, look: Look, piece: Piece, along: boolean, at: number, wall: number, h: Flat, wide: number, way: 1 | -1, stone = true) {
  const half = wide / 2;
  const slab = (a: Flat, deep: number, z: Flat, tint: number) => {
    const d: Flat = way > 0 ? [wall - 0.02, wall + deep] : [wall - deep, wall + 0.02];
    if (along) kit.box(look.plain, a, d, z, tint); else kit.box(look.plain, d, a, z, tint);
  };
  if (along) kit.wall(look.sheet, [at - half, at + half], wall + way * 0.03, h, way, 0xffffff, uv(piece));
  else kit.cross(look.sheet, wall + way * 0.03, [at - half, at + half], h, way, 0xffffff, uv(piece));
  for (const e of [-1, 1]) slab([at + e * half - 0.06, at + e * half + 0.06], 0.09, h, HUE.white);
  if (!stone) return;
  slab([at - half - 0.18, at + half + 0.18], 0.13, [h[0] - 0.16, h[0]], HUE.cap);
  slab([at - half - 0.22, at + half + 0.22], 0.08, [h[1], h[1] + 0.3], HUE.cap);
}

/** The station house of 1903: orange-buff brick, white wood, a hipped roof of slate with three gabled dormers a side, and a porch around the street floor. */
export function* house(site: Site, look: Look): Making {
  const kit = new Kit(site.level(HOUSE.middle));
  const { half: w, track, street, foot, walls, eaves, ridge, over } = HOUSE;
  const { brick, plain, slate, ribs } = look;
  kit.ring(brick, [[-w, street], [w, street], [w, track], [-w, track]], [foot, walls], BUFF, { tile: 2.4 });
  // Granite foot, belts of stone, and corners a little proud of the walls.
  const belt = (h: Flat, out: number, tint: number) => kit.box(plain, [-w - out, w + out], [street - out, track + out], h, tint);
  belt([foot, -6.95], 0.1, 0x8f8c86);
  belt([0.95, 1.2], 0.09, HUE.cap);
  belt([walls - 0.75, walls - 0.6], 0.06, HUE.cap);
  for (const a of [-1, 1]) for (const o of [street, track]) kit.box(brick, [a * w - 0.32, a * w + 0.32].map((x) => Math.min(Math.max(x, -w - 0.06), w + 0.06)) as Flat, [Math.max(o - 0.4, street - 0.06), Math.min(o + 0.4, track + 0.06)], [-6.95, walls - 0.1], 0xe6d6c8, 2.4);
  // The deep white cornice, with its row of blocks.
  belt([walls - 0.1, walls + 0.25], 0.22, HUE.white);
  belt([walls + 0.45, eaves], over, HUE.white);
  belt([walls + 0.25, walls + 0.45], 0.4, 0xbcb8ac);
  for (let a = -w - 0.3; a <= w + 0.31; a += 0.62) for (const o of [street - 0.58, track + 0.4]) kit.box(plain, [a - 0.1, a + 0.1], [o, o + 0.18], [walls + 0.22, walls + 0.46], HUE.white);
  for (let o = street - 0.3; o <= track + 0.31; o += 0.62) for (const a of [-w - 0.58, w + 0.4]) kit.box(plain, [a, a + 0.18], [o - 0.1, o + 0.1], [walls + 0.22, walls + 0.46], HUE.white);
  yield;
  const edge = { u: [-w - over - 0.05, w + over + 0.05] as Flat, o: [street - over - 0.05, track + over + 0.05] as Flat };
  hipped(kit, slate, edge.u, edge.o, eaves, ridge);
  const deep = (edge.o[1] - edge.o[0]) / 2;
  const pitch = (ridge - eaves) / deep;
  kit.box(plain, [-(edge.u[1] - deep), edge.u[1] - deep], [(street + track) / 2 - 0.12, (street + track) / 2 + 0.12], [ridge - 0.08, ridge + 0.07], 0x7c7f7c);

  // Dormers: the middle one is twice as wide. Everything about them is worked out from the slope they stand on.
  for (const way of [1, -1] as const) for (const [a, half, high] of [[-6.4, 1.05, 1.5], [0, 1.95, 1.5], [6.4, 1.05, 1.5]]) {
    const front = way > 0 ? edge.o[1] - 1.5 : edge.o[0] + 1.5;
    const base = eaves + 1.5 * pitch;
    const top = base + high;
    const peak = top + half * 0.62;
    /** Where the slope is this high */
    const back = (h: number) => (way > 0 ? edge.o[1] : edge.o[0]) - way * ((h - eaves) / pitch);
    kit.wall(plain, [a - half, a + half], front, [base - 0.2, top], way, HUE.white);
    const n = half > 1.5 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const m = a + (n > 1 ? (k - 0.5) * 1.7 : 0);
      kit.wall(look.sheet, [m - 0.72, m + 0.72], front + way * 0.03, [base + 0.1, top - 0.1], way, 0xffffff, uv('dormer'));
    }
    for (const e of [-1, 1] as const) {
      const x = a + e * half;
      const [p, q, r]: [number, number, number][] = [[x, front, base - 0.05], [x, front, top], [x, back(top), top]];
      // Which way round a side runs depends on where it is.
      if ((e > 0) !== (way > 0)) kit.tri(slate, p, r, q, 0xb8b8b4); else kit.tri(slate, p, q, r, 0xb8b8b4);
      kit.box(plain, [x - 0.1, x + 0.1], way > 0 ? [front - 0.1, front + 0.06] : [front - 0.06, front + 0.1], [base - 0.05, top], HUE.white);
      // Its own small roof, one slope either side of its ridge, standing out in front.
      const [lip, out, drop] = [front + way * 0.35, half + 0.3, 0.3 * 0.62];
      const low: [number, number, number] = [a + e * out, lip, top - drop];
      const rear: [number, number, number] = [a + e * out, back(top - drop), top - drop];
      const [r0, r1]: [number, number, number][] = [[a, lip, peak], [a, back(peak), peak]];
      if ((e > 0) !== (way > 0)) { kit.quad(slate, low, rear, r1, r0); kit.quad(plain, rear, low, r0, r1, HUE.white); } else { kit.quad(slate, rear, low, r0, r1); kit.quad(plain, low, rear, r1, r0, HUE.white); }
      kit.bar(plain, [a + e * out, lip, top - drop + 0.03], [a, lip, peak + 0.03], 0.14, HUE.white, 0.2);
    }
    const [l, r]: [number, number, number][] = [[a - half, front + way * 0.02, top], [a + half, front + way * 0.02, top]];
    if (way > 0) kit.tri(plain, r, l, [a, front + way * 0.02, peak - 0.05], 0xd8d5cb); else kit.tri(plain, l, r, [a, front + way * 0.02, peak - 0.05], 0xd8d5cb);
    kit.box(plain, [a - half - 0.3, a + half + 0.3], way > 0 ? [front, front + 0.34] : [front - 0.34, front], [top - 0.12, top + 0.05], HUE.white);
  }
  yield;

  // The chimney at the north-east end, and a duct of later years beside it.
  kit.box(brick, [w - 1.5, w - 0.1], [-15.6, -14.6], [eaves - 0.2, ridge + 1], 0xf0e2d4, 2.4);
  kit.box(plain, [w - 1.6, w], [-15.7, -14.5], [ridge + 0.75, ridge + 0.95], HUE.cap);

  // To the tracks: doors, and nine-over-one windows down to the platform.
  const near = (piece: Piece, a: number, h: Flat, wide: number) => opening(kit, look, piece, true, a, track, h, wide, 1);
  near('pair', -2.2, [TOP + 0.02, TOP + 2.95], 2.1);
  near('pair', 10, [TOP + 0.02, TOP + 2.95], 1.5);
  for (const a of [6.1, 2, -6, -9.9]) near('sash', a, [TOP + 0.75, TOP + 2.95], 1.25);
  // To the street: seven above, the middle three together between pilasters; doors in an arch and four windows below.
  const far = (piece: Piece, a: number, h: Flat, wide: number, stone = true) => opening(kit, look, piece, true, a, street, h, wide, -1, stone);
  for (const a of [-9.9, -6.3, 6.3, 9.9]) far('sash', a, [1.75, 4.1], 1.3);
  for (const a of [-1.45, 0, 1.45]) far('sash', a, [1.75, 4.1], 1.3);
  for (const a of [-2.35, 2.35]) kit.box(plain, [a - 0.14, a + 0.14], [street - 0.16, street], [1.2, 4.35], HUE.cap);
  // Sunk panels below them, the detail the survey singles out.
  for (const a of [-9.9, -6.3, 0, 6.3, 9.9]) kit.wall(brick, [a - (a ? 0.8 : 2.2), a + (a ? 0.8 : 2.2)], street - 0.015, [-0.5, 0.55], -1, 0xb49684, undefined, 2.4);
  far('arched', 0, [-7.7, -4], 2.9, false);
  for (const a of [-10, -6, 6, 10]) far('sash', a, [-6.4, -4.1], 1.4);
  for (const [a, way] of [[-w, -1], [w, 1]] as const) for (const o of [-12, -17]) opening(kit, look, 'sash', false, o, a, [1.75, 4.1], 1.3, way);
  yield;

  // The porch: ribbed metal on white columns with feet of brick, around three sides.
  const { porch, porchHigh: hi, porchLow: lo, street0 } = HOUSE;
  const [x0, x1, y] = [-w - porch, w + porch, street - porch];
  const slope = Math.hypot(porch, hi - lo) / 1.2;
  kit.quad(ribs, [x0, y, lo], [x1, y, lo], [w, street, hi], [-w, street, hi], 0xd6d8d8, [0, 0, (x1 - x0) / 1.2, slope]);
  kit.quad(ribs, [x0, track - 1, lo], [x0, y, lo], [-w, street, hi], [-w, track - 1, hi], 0xd6d8d8, [0, 0, (track - 1 - y) / 1.2, slope]);
  kit.quad(ribs, [x1, y, lo], [x1, track - 3, lo], [w, track - 3, hi], [w, street, hi], 0xd6d8d8, [0, 0, (track - 3 - y) / 1.2, slope]);
  // Its ceiling of dark boards, and the white beam that the columns carry.
  for (const [u, o] of [[[x0, x1], [y, street]], [[x0, -w], [street, track - 1]], [[w, x1], [street, track - 3]]] as [Flat, Flat][]) {
    kit.floor(plain, u, o, lo - 0.05, -1, 0x5a3a26);
    kit.floor(plain, u, o, street0 + 0.12, 1, 0x9d978b);
  }
  kit.box(plain, [x0 - 0.12, x1 + 0.12], [y - 0.12, y + 0.16], [lo - 0.5, lo + 0.04], HUE.white);
  kit.box(plain, [x0 - 0.12, x0 + 0.16], [y, track - 1], [lo - 0.5, lo + 0.04], HUE.white);
  kit.box(plain, [x1 - 0.16, x1 + 0.12], [y, track - 3], [lo - 0.5, lo + 0.04], HUE.white);
  kit.box(plain, [x0, x1], [y, street], [street0 - 0.8, street0 + 0.1], 0x8f8a80);
  const columns: THREE.Matrix4[] = [];
  const column = (a: number, o: number) => {
    kit.box(brick, [a - 0.36, a + 0.36], [o - 0.36, o + 0.36], [foot, -6.7], 0xf2e4d8, 2.4);
    kit.box(plain, [a - 0.42, a + 0.42], [o - 0.42, o + 0.42], [-6.7, -6.58], HUE.white);
    kit.box(plain, [a - 0.27, a + 0.27], [o - 0.27, o + 0.27], [lo - 0.62, lo - 0.48], HUE.white);
    columns.push(place(kit.space, a, o, -6.6));
  };
  for (let k = 0; k < 8; k++) column(x0 + 0.4 + (k * (x1 - x0 - 0.8)) / 7, y + 0.4);
  for (const o of [-18.6, -14.4]) { column(x0 + 0.4, o); column(x1 - 0.4, o); }
  kit.box(plain, [-1.95, 1.95], [y - 0.02, y + 0.06], [lo - 1.25, lo - 0.52], HUE.black);
  kit.wall(look.sheet, [-1.9, 1.9], y - 0.03, [lo - 1.2, lo - 0.55], -1, 0xffffff, uv('door'));
  yield;

  yield* lifts(site, look, kit);
  yield* kit.meshes(() => true, 'New Brunswick house');
  yield copies(new THREE.CylinderGeometry(0.17, 0.22, lo - 0.55 + 6.6, 12, 1, true).translate(0, (lo - 0.55 + 6.6) / 2, 0), look.white, columns);
}

/** The two lift houses in brick with steep hipped roofs. They stand on the slope of the line, so they are put in its own measure. */
function* lifts(site: Site, look: Look, kit: Kit): Making {
  const own = kit.space;
  for (const [box, foot, way] of [[ANNEX, HOUSE.foot, 1], [LIFT, -6.2, -1]] as const) {
    const middle = (box.u[0] + box.u[1]) / 2;
    kit.space = site.level(middle);
    const u: Flat = [box.u[0] - middle, box.u[1] - middle];
    const o = box.o;
    kit.ring(look.brick, [[u[0], o[0]], [u[1], o[0]], [u[1], o[1]], [u[0], o[1]]], [foot, box.walls], BUFF, { tile: 2.4 });
    kit.box(look.plain, [u[0] - 0.35, u[1] + 0.35], [o[0] - 0.35, o[1] + 0.35], [box.walls, box.walls + 0.28], HUE.white);
    kit.box(look.plain, [u[0] - 0.07, u[1] + 0.07], [o[0] - 0.07, o[1] + 0.07], [TOP - 0.3, TOP - 0.05], HUE.cap);
    hipped(kit, look.slate, [u[0] - 0.42, u[1] + 0.42], [o[0] - 0.42, o[1] + 0.42], box.walls + 0.28, box.ridge + 0.6);
    const wall = way > 0 ? o[1] : o[0];
    opening(kit, look, 'pair', true, -1.1, wall, [TOP + 0.02, TOP + 2.4], 1.4, way);
    opening(kit, look, 'sash', true, 1.35, wall, [TOP + 0.85, TOP + 2.4], 1.1, way);
    for (const side of [-1, 1] as const) opening(kit, look, 'sash', false, (o[0] + o[1]) / 2, side < 0 ? u[0] : u[1], [TOP + 0.85, TOP + 2.4], 1.1, side);
    opening(kit, look, 'sash', true, 0, way > 0 ? o[0] : o[1], [TOP + 0.85, TOP + 2.4], 1.1, -way as 1 | -1);
    yield;
  }
  kit.space = own;
}

/** What hides a train from a camera: walls and roofs, as heights from the rails there. */
export const SOLID = [
  { u: [HOUSE.middle - HOUSE.half, HOUSE.middle + HOUSE.half] as Flat, o: [HOUSE.street, HOUSE.track] as Flat, h: [HOUSE.foot, HOUSE.ridge - 1] as Flat },
  { u: ANNEX.u, o: ANNEX.o, h: [HOUSE.foot, ANNEX.ridge] as Flat },
  { u: LIFT.u, o: LIFT.o, h: [-6.2, LIFT.ridge] as Flat },
];
