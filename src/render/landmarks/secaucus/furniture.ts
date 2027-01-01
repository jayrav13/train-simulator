import * as THREE from 'three';
import type { Making } from '../../geometry';
import type { Close } from '../../sight';
import { BOARD } from './board';
import type { Look } from './look';
import type { Atlas } from './paint';
import { POSTER, posterName } from './posters';
import { CLOCKS, OPENING, SILL } from './shell';
import { SIGN } from './signs';
import { at, BAY, bayAt, BAYS, copies, LEVEL, Mass, near, place, PLAN, POSTS, toRoute, type Tracks } from './site';
import { COLUMN, decksOf, LINES, PILLAR, topOf } from './upper';

/** Where the departure boards hang: `u`, the middle of the board across the platform, and the bay or place it is in. */
export const BOARDS: [number, number][] = [
  [bayAt(21) + 2.6, -5.9], [bayAt(11) + BAY / 2, -5.9],
  [72.6, 33.6], [bayAt(11) + BAY / 2, 33.6],
  [bayAt(8) + BAY / 2, 12], [bayAt(16) + BAY / 2, 12],
];
/** The name of the station on signs across each platform, in every fourth bay: which sign, and the middle of it */
export const names = (top: (u: number) => number) => Array.from({ length: BAYS }, (_, k) => k).filter((k) => k % 4 === 2 && bayAt(k) < PLAN.end - 30)
  .flatMap((k) => ([['name-2', -5.2], ['name-3', 34.5], ['name-A', 9.4], ['name-B', 14.8]] as const).map(([name, v]) => ({ name, u: bayAt(k) + BAY / 2, v, z: top(bayAt(k) + BAY / 2) + 3.1 })));

/** What the chase camera keeps away from as it goes under the building: pillars and columns, the signs across the platforms and the departure boards. */
export function close(t: Tracks): Close[] {
  const { soffit, ground } = LEVEL;
  /** Something `long` across the platform, and `half` as thick */
  const across = (u: number, v: number, long: number, half: number, z: number, top: number): Close => ({ from: toRoute(u, v - long / 2), to: toRoute(u, v + long / 2), half, z, top });
  return [
    ...LINES.flatMap((u) => [across(u, PILLAR.v, 0, PILLAR.across / 2, ground, soffit), across(u, COLUMN.v, 0, COLUMN.size / 2, ground, soffit)]),
    ...names(topOf(t)).map(({ u, v, z }) => across(u, v, SIGN.name[0] + 0.08, 0.05, z - SIGN.name[1] / 2, soffit)),
    ...BOARDS.map(([u, v]) => across(u, v, BOARD.wide + 0.28, 0.14, soffit - BOARD.high - 0.24, soffit)),
  ];
}

/** The coffee and doughnut shop on the north platform, and its cart on the south one: the middle of each front */
export const SHOP = { u: 61.4, cart: bayAt(20) + 3.4 };

/** A flat picture from an atlas that looks along `n`, with its middle at (u, v, z). */
function hang(m: Mass, atlas: Atlas, name: string, u: number, v: number, z: number, [w, h]: readonly [number, number], [nu, nv]: [number, number]) {
  // To the right of someone who looks at it.
  const [ru, rv] = [-nv, nu];
  const p = (x: number, y: number) => at(u + (ru * x * w) / 2, v + (rv * x * w) / 2, z + (y * h) / 2);
  m.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), atlas.uv(name));
}

/** Benches, bins, lamps, railings, signs, posters and the departure boards of the upper level. */
export function* furniture(look: Look, t: Tracks): Making {
  const { west, face, end, east, south, north, wall, cross } = PLAN;
  const { soffit, eaves } = LEVEL;
  const top = topOf(t);
  const [vs, vn] = [south + wall, north - wall];
  const [benches, bins, posts]: THREE.Matrix4[][] = [[], [], []];
  const [black, plates, bills, boards, frames] = Array.from({ length: 5 }, () => new Mass());
  const { signAtlas: signs, posterAtlas: posters } = look;
  let count = 0;
  const BRONZE = 0x4f4840;
  frames.paint(BRONZE);

  /** A poster in a black frame on a wall or pillar. */
  const poster = (u: number, v: number, n: [number, number]) => {
    const z = top(u) + 0.7 + POSTER.high / 2;
    const [du, dv] = [Math.abs(n[1]) * (POSTER.wide / 2 + 0.07), Math.abs(n[0]) * (POSTER.wide / 2 + 0.07)];
    black.box(u - du - (n[0] ? 0.03 : 0), u + du + (n[0] ? 0.03 : 0), v - dv - (n[1] ? 0.03 : 0), v + dv + (n[1] ? 0.03 : 0), z - POSTER.high / 2 - 0.07, z + POSTER.high / 2 + 0.07);
    hang(bills, posters, posterName(count++ * 4 + 1), u + n[0] * 0.045, v + n[1] * 0.045, z, [POSTER.wide, POSTER.high], n);
  };
  /** A sign that hangs from the ceiling across a platform and is read from both ways along it. */
  const across = (name: string, u: number, v: number, size: readonly [number, number], z: number) => {
    black.box(u - 0.04, u + 0.04, v - size[0] / 2 - 0.04, v + size[0] / 2 + 0.04, z - size[1] / 2 - 0.04, z + size[1] / 2 + 0.04);
    for (const d of [-1, 1]) {
      hang(plates, signs, name, u + d * 0.05, v, z, size, [d, 0]);
      black.box(u - 0.02, u + 0.02, v + (d * size[0]) / 3 - 0.02, v + (d * size[0]) / 3 + 0.02, z + size[1] / 2, soffit);
    }
  };

  // Under the building: every bay of the long walls has a bench under its opening and a poster on its pier.
  const bays = [
    ...[face, (face + cross[0]) / 2].map((u) => ({ u, wide: (cross[0] - face) / 2, open: true })),
    ...Array.from({ length: 5 }, (_, k) => ({ u: cross[0] + (k * (cross[1] - cross[0])) / 5, wide: (cross[1] - cross[0]) / 5, open: false })),
    ...Array.from({ length: BAYS }, (_, k) => ({ u: bayAt(k), wide: BAY, open: true })),
  ];
  bays.forEach(({ u, wide, open }, k) => {
    const mid = u + wide / 2;
    // In front of the waiting rooms the benches stand against the solid part of the wall.
    const seat = open ? mid - 1.7 : u + wide - 1.15;
    benches.push(place(seat, vs + 0.5, top(seat)), place(seat, vn - 0.5, top(seat), Math.PI));
    if (k % 2 === 0) bins.push(place(mid + 1.3, vs + 0.48, top(mid)), place(mid - 1.3, vn - 0.48, top(mid)));
    if (open && u > face + 1) {
      poster(u, vs, [0, 1]);
      poster(u, vn, [0, -1]);
    }
    if (open && k % 2) {
      const z = top(mid) + SILL + OPENING + (soffit - top(mid) - SILL - OPENING) / 2;
      hang(plates, signs, 'plate', mid, vs + 0.012, z, SIGN.plate, [0, 1]);
      hang(plates, signs, 'plate', mid, vn - 0.012, z, SIGN.plate, [0, -1]);
    }
    // On the island: benches back to back between the pillars.
    if (open && u > face + 1 && !BOARDS.some(([b, v]) => v === PILLAR.v && Math.abs(b - mid) < 3)) {
      benches.push(place(mid, PILLAR.v + 0.34, top(mid)), place(mid, PILLAR.v - 0.34, top(mid), Math.PI));
    }
  });
  for (const { name, u, v, z } of names(top)) across(name, u, v, SIGN.name, z);
  for (const u of [40.5, 55, 70.5]) benches.push(place(u, PILLAR.v + 0.34, top(u)), place(u, PILLAR.v - 0.34, top(u), Math.PI));
  yield;
  for (const u of [...POSTS, ...Array.from({ length: BAYS }, (_, k) => bayAt(k))]) {
    poster(u, PILLAR.v - PILLAR.across / 2, [0, -1]);
    poster(u, PILLAR.v + PILLAR.across / 2, [0, 1]);
    bins.push(place(u + PILLAR.along / 2 + 0.5, PILLAR.v, top(u)));
  }
  yield;

  // The departure boards, in frames of brown-grey metal.
  for (const [u, v] of BOARDS) {
    const z = soffit - 0.12 - BOARD.high / 2;
    frames.box(u - 0.13, u + 0.13, v - BOARD.wide / 2 - 0.14, v + BOARD.wide / 2 + 0.14, z - BOARD.high / 2 - 0.12, soffit);
    for (const d of [-1, 1]) {
      const p = (x: number, y: number) => at(u + d * 0.14, v + (d * x * BOARD.wide) / 2, z + (y * BOARD.high) / 2);
      boards.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1), [0, 0, 1, 1]);
    }
  }

  // The coffee and doughnut shop, and its cart.
  const zs = top(SHOP.u);
  hang(plates, signs, 'shop', SHOP.u, vn - 0.03, zs + SIGN.shop[1] / 2, SIGN.shop, [0, -1]);
  // An awning over its window.
  frames.paint(0x2f5d50);
  frames.quad(at(SHOP.u + SIGN.shop[0] / 2, vn - 0.02, zs + 3.45), at(SHOP.u - SIGN.shop[0] / 2, vn - 0.02, zs + 3.45), at(SHOP.u - SIGN.shop[0] / 2, vn - 1.1, zs + 3.05), at(SHOP.u + SIGN.shop[0] / 2, vn - 1.1, zs + 3.05));
  frames.paint(BRONZE);
  // Two small tables in front of it.
  for (const u of [SHOP.u - 4.6, SHOP.u + 4.6]) {
    black.box(u - 0.33, u + 0.33, vn - 1.4, vn - 0.74, zs + 0.72, zs + 0.76);
    black.box(u - 0.03, u + 0.03, vn - 1.1, vn - 1.04, zs, zs + 0.72);
    black.box(u - 0.2, u + 0.2, vn - 1.27, vn - 0.87, zs, zs + 0.03);
    for (const s of [-0.62, 0.62]) {
      black.box(u + s - 0.16, u + s + 0.16, vn - 1.23, vn - 0.91, zs + 0.44, zs + 0.47);
      black.box(u + s - 0.02, u + s + 0.02, vn - 1.09, vn - 1.05, zs, zs + 0.44);
    }
  }
  const zc = top(SHOP.cart);
  frames.paint(0x2f5d50).box(SHOP.cart - 1.2, SHOP.cart + 1.2, vs + 0.05, vs + 0.95, zc + 0.12, zc + 1.05);
  frames.paint(0x8a5a34).box(SHOP.cart - 1.3, SHOP.cart + 1.3, vs + 0.02, vs + 1.05, zc + 1.05, zc + 1.1);
  frames.paint(0x2f5d50).box(SHOP.cart - 1.3, SHOP.cart + 1.3, vs + 0.02, vs + 1.15, zc + 2.25, zc + 2.33);
  for (const [du, dv] of [[-1.24, 0.08], [1.24, 0.08], [-1.24, 1.0], [1.24, 1.0]]) black.box(SHOP.cart + du - 0.025, SHOP.cart + du + 0.025, vs + dv - 0.025, vs + dv + 0.025, zc + 1.1, zc + 2.25);
  for (const du of [-0.9, 0.9]) black.box(SHOP.cart + du - 0.2, SHOP.cart + du + 0.2, vs + 0.4, vs + 0.46, zc, zc + 0.4);
  frames.paint(BRONZE);
  hang(plates, signs, 'cart', SHOP.cart, vs + 0.96, zc + 0.6, [2.3, 0.9], [0, 1]);
  yield;

  // The open ends of the platforms: lamps with two globes, the name on each post, benches, and railings on the outer edges.
  const decks = decksOf(t);
  const lamps: [number, number][] = [];
  for (let u = west + 6; u < face - 17; u += 11) lamps.push([u, vs + 0.75], [u, vn - 0.75], [u + 5.5, (decks[1].low(u) + decks[1].high(u)) / 2]);
  lamps.push([end + 2.4, vs + 0.75], [end + 2.4, vn - 0.75], [end + 2.4, 13.4]);
  lamps.forEach(([u, v], i) => {
    const z = top(u);
    posts.push(place(u, v, z));
    // The name, like a flag on the post, read from a train that rolls in.
    const inward = v < 0 ? 1 : v > 30 ? -1 : 0;
    if (u < face) {
      const mid = inward ? v + inward * (SIGN.plate[0] / 2 + 0.12) : v;
      black.box(u - 0.035, u + 0.035, mid - SIGN.plate[0] / 2 - 0.03, mid + SIGN.plate[0] / 2 + 0.03, z + 2.42, z + 3.06);
      for (const d of [-1, 1]) hang(plates, signs, 'plate', u + d * 0.045, mid, z + 2.74, SIGN.plate, [d, 0]);
    }
    if (i % 3 === 0 && u < face) {
      benches.push(place(u + 2.6, vs + 0.5, top(u)), place(u + 2.6, vn - 0.5, top(u), Math.PI));
      bins.push(place(u + 4.4, vs + 0.5, top(u)), place(u + 4.4, vn - 0.5, top(u)));
    }
  });
  const rail = (a: [number, number], b: [number, number]) => {
    const [along, n] = [a[0] !== b[0], Math.max(Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2), 1)];
    const z = top(a[0]);
    for (const h of [0.5, 1.05]) {
      black.box(Math.min(a[0], b[0]) - (along ? 0 : 0.025), Math.max(a[0], b[0]) + (along ? 0 : 0.025), Math.min(a[1], b[1]) - (along ? 0.025 : 0), Math.max(a[1], b[1]) + (along ? 0.025 : 0), z + h - 0.025, z + h + 0.025);
    }
    for (let i = 0; i <= n; i++) {
      const [u, v] = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
      black.box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, z, z + 1.1);
    }
  };
  rail([west, vs + 0.06], [face, vs + 0.06]);
  rail([west, vn - 0.06], [face, vn - 0.06]);
  rail([end, vs + 0.06], [east, vs + 0.06]);
  rail([end, vn - 0.06], [east, vn - 0.06]);
  for (const u of [west + 0.06, east - 0.06]) for (const d of decks) rail([u, d.low(u) + (d.tracks[0] ? 0.9 : 0.06)], [u, d.high(u) - (d.tracks[1] ? 0.9 : 0.06)]);
  yield;

  // The name in metal letters over both mouths, where a driver sees it from far off, and the dedication over the bus side.
  const zf = (soffit + eaves) / 2 + 0.3;
  hang(plates, signs, 'frieze', face - 0.03, (south + north) / 2, zf, SIGN.frieze, [-1, 0]);
  hang(plates, signs, 'frieze', end + 0.03, (south + north) / 2, zf, SIGN.frieze, [1, 0]);
  hang(plates, signs, 'dedication', (cross[0] + cross[1]) / 2, PLAN.wings[0] - 0.03, 24.85, SIGN.dedication, [0, -1]);
  for (const c of CLOCKS) hang(plates, signs, 'clock', c.u, c.v, c.z, SIGN.clock, [c.facing.x, c.facing.y]);
  yield;

  const centre: [number, number, number] = [150, 14, 12];
  const { shapes } = look;
  yield near(copies(shapes.bench, look.black, benches), ...centre, 500);
  yield near(copies(shapes.bin, look.black, bins), ...centre, 400);
  yield copies(shapes.post, look.black, posts, true);
  yield copies(shapes.globe, look.lamp, posts);
  yield black.mesh(look.black);
  yield plates.mesh(look.signs, false);
  yield near(bills.mesh(look.posters, false), ...centre, 700);
  yield boards.mesh(look.board, false);
  yield frames.mesh(look.frame);
}
