import * as THREE from 'three';
import { random } from '../../textures';
import type { Making } from '../../geometry';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { FLOOR, FOOT, GARAGES, HOUSE, JOINS, OFFICE, PARAPET, ROCKS, STAIRS, type Flat, type Garage } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

const box = (u: Flat, o: Flat): Flat[] => [[u[0], o[0]], [u[1], o[0]], [u[1], o[1]], [u[0], o[1]]];
/** Heights of a wall of cast concrete in front of each floor, above that floor */
const SILL: Flat = [-0.55, PARAPET];

/** One side of a garage, seen from outside with `a` at the left: bands of concrete, and the dark between them with columns and a few lamps in it. */
function side(kit: Kit, look: Look, a: Flat, b: Flat, foot: number, floors: number, from: number, seed: number) {
  const r = random(seed);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [x, y] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  /** So far along, so far in */
  const at = (d: number, inwards: number, h: number): P => [a[0] + x * d - y * inwards, a[1] + y * d + x * inwards, h];
  const face = (m: THREE.Material, d: Flat, inwards: number, h: Flat, tint: number, pic?: [number, number, number, number]) => kit.quad(m, at(d[0], inwards, h[0]), at(d[1], inwards, h[0]), at(d[1], inwards, h[1]), at(d[0], inwards, h[1]), tint, pic);
  const bays = Math.max(Math.round(long / 9), 1);
  for (let n = from; n <= floors; n++) {
    const h = foot + n * FLOOR;
    const [low, high] = [n === 0 ? foot - 0.6 : h + SILL[0], n === 0 ? foot + 0.9 : h + SILL[1]];
    face(look.cast, [0, long], 0, [low, high], [0xffffff, 0xf4efe6, 0xfaf6ee][Math.floor(r() * 3)], [0, 0, long / 6, 1]);
    // Top of the band, and the slab behind it from below.
    kit.quad(look.plain, at(0, 0, high), at(long, 0, high), at(long, 0.25, high), at(0, 0.25, high), 0xa89c86);
    if (n) kit.quad(look.plain, at(0, 2.6, low), at(long, 2.6, low), at(long, 0, low), at(0, 0, low), 0x5f594e);
    if (n === floors) continue;
    face(look.plain, [0, long], 2.6, [high - 1.2, h + FLOOR + SILL[0]], 0x24221f);
    for (let i = 0; i <= bays; i++) {
      const d = Math.min(Math.max((long * i) / bays, 0.3), long - 0.3);
      const [p, q] = [at(d, 0.55, high - 0.3), at(d, 0.55, h + FLOOR + SILL[0])];
      kit.bar(look.plain, p, q, 0.55, 0x8f8470);
      if (i < bays && r() < 0.75) { const c = at(d + long / bays / 2, 2.2, h + FLOOR - 0.75); kit.box(look.lamp, [c[0] - 0.5, c[0] + 0.5], [c[1] - 0.06, c[1] + 0.06], [c[2], c[2] + 0.06]); }
    }
  }
}

function garage(kit: Kit, look: Look, { p, floors, foot, towers }: Garage, seed: number) {
  // Anticlockwise from above, so that what is outside lies to the right of each side.
  const ring = THREE.ShapeUtils.isClockWise(p.map(([u, o]) => new THREE.Vector2(u, o))) ? p.toReversed() : p;
  ring.forEach((a, i) => side(kit, look, a, ring[(i + 1) % ring.length], foot, floors, 0, seed + i));
  const top = foot + floors * FLOOR;
  kit.flat(look.plain, p, top, 0x7f7d78);
  // The inside of the wall around the top, and lamps on posts there.
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; kit.quad(look.plain, [b[0], b[1], top], [a[0], a[1], top], [a[0], a[1], top + PARAPET], [b[0], b[1], top + PARAPET], 0x9c917c); });
  const [u0, u1, o0, o1] = [Math.min(...p.map(([u]) => u)), Math.max(...p.map(([u]) => u)), Math.min(...p.map(([, o]) => o)), Math.max(...p.map(([, o]) => o))];
  for (let u = u0 + 14; u < u1 - 8; u += 27) for (const o of [o1 - 16, (o0 + o1) / 2, o0 + 18]) {
    kit.box(look.plain, [u - 0.07, u + 0.07], [o - 0.07, o + 0.07], [top, top + 6.2], HUE.steel);
    for (const d of [-0.75, 0.75]) kit.box(look.plain, [u + d - 0.3, u + d + 0.3], [o - 0.16, o + 0.16], [top + 6.1, top + 6.24], HUE.steel);
  }
  for (const { u, o, glass } of towers) {
    const high = top + FLOOR + 0.4;
    const out = box(u, o);
    kit.ring(look.cast, out, [foot - 0.5, high], 0xfaf5ec, { bay: 6, storey: 1.56 });
    kit.flat(look.plain, out, high, 0x6f6d69);
    if (glass === 'none') continue;
    // Dark glass from the first floor up, in a frame of the same concrete.
    const pic = (w: number): [number, number, number, number] => [0, 0, Math.max(Math.round(w / 3), 1), floors];
    const h: Flat = [foot + FLOOR, high - 0.9];
    kit.wall(look.panes, [u[0] + 0.5, u[1] - 0.5], o[1] + 0.04, h, 1, 0xffffff, pic(u[1] - u[0] - 1));
    if (glass === 'all') for (const [x, w] of [[u[0] - 0.04, -1], [u[1] + 0.04, 1]] as const) kit.cross(look.panes, x, [o[0] + 0.5, o[1] - 0.5], h, w, 0xffffff, pic(o[1] - o[0] - 1));
    else for (const [x, w] of [[u[0] - 0.04, -1], [u[1] + 0.04, 1]] as const) kit.cross(look.panes, x, [o[0] + 2.8, o[1] - 0.4], h, w, 0xffffff, pic(4));
  }
}

/** Both garages and the storeys that join them, and the white offices over the road. */
export function* garages(site: Site, look: Look): Making {
  for (const [i, g] of GARAGES.entries()) {
    const kit = new Kit(site.flatAt(i ? 250 : 120));
    garage(kit, look, g, 100 * i + 7);
    yield;
    yield* meshes(kit, 'Metropark garages', [look.lamp]);
  }
  const kit = new Kit(site.flatAt(191));
  for (const { u, o, from, floors } of JOINS) {
    const foot = FOOT + 0.3;
    for (const [a, b] of [[[u[0], o[0]], [u[1], o[0]]], [[u[1], o[1]], [u[0], o[1]]]] as [Flat, Flat][]) side(kit, look, a, b, foot, from + floors - 1, from, 41);
    kit.flat(look.plain, box(u, o), foot + (from + floors - 1) * FLOOR, 0x7f7d78);
    kit.floor(look.plain, u, o, foot + from * FLOOR + SILL[0], -1, 0x5f594e);
  }
  const { u, o, foot, top, band, base } = OFFICE;
  const deep = new Kit(site.flatAt(170));
  const out = box(u, o);
  deep.ring(look.panes, out, [foot - 1.5, base], 0xb0b0b0, { bay: 3, storey: 5 });
  deep.ring(look.plain, out, [base, base + 0.5], HUE.white);
  deep.ring(look.fins, out, [base + 0.5, band], 0xffffff, { bay: 1.95, storey: 7 });
  deep.ring(look.plain, out, [band, top], HUE.white);
  deep.flat(look.plain, out, top - 0.5, 0x86847f);
  deep.box(look.plain, [164, 176], [64, 76], [top - 0.5, top + 2.2], 0xa9a8a2);
  yield;
  yield* meshes(kit, 'Metropark garages', [look.lamp]);
  yield* meshes(deep, 'Metropark offices');
}

/** The low brick house below the platform, with its deep red band and glass towards the buses. */
export function* house(site: Site, look: Look): Making {
  const { u, o, band, top, over } = HOUSE;
  const kit = new Kit(site.flatAt((u[0] + u[1]) / 2));
  kit.ring(look.brick, box(u, o), [FOOT - 0.6, band], 0xffffff, { tile: 1.6 });
  // Doors towards the buses, and a window on each side.
  for (const u of [[101, 106.4], [106.9, 112.3], [112.8, 116.4]] as Flat[]) kit.wall(look.sheet, u, o[0] - 0.05, [FOOT, band - 0.15], -1, 0xffffff, uv('doors'));
  for (const [x, w] of [[u[0] - 0.05, -1], [u[1] + 0.05, 1]] as const) kit.cross(look.sheet, x, [-29.5, -25], [FOOT + 0.3, band - 0.2], w, 0xffffff, uv('doors'));
  const edge = box([u[0] - over, u[1] + over], [o[0] - over, o[1] + 0.35]);
  kit.ring(look.seams, edge, [band, top], 0xffffff, { tile: 1.63 });
  kit.flat(look.plain, edge, top - 0.02, HUE.tar);
  kit.floor(look.plain, [edge[0][0], edge[1][0]], [edge[0][1], edge[2][1]], band, -1, 0xb7b5ae);
  kit.wall(look.sheet, [105.4, 111.8], edge[0][1] - 0.05, [band + 0.1, top - 0.08], -1, 0xffffff, uv('house'));
  // On the roof: what keeps the house warm and cool, a hatch, a pipe.
  for (const [a, b, c, d, h, tint] of [[101, 104.5, -20, -17, 1.25, 0xa3a59f], [109.2, 111.6, -26.4, -23.6, 1, 0x8f918c], [114.4, 115.6, -18.4, -17.2, 0.6, 0x787a76]] as const) kit.box(look.plain, [a, b], [c, d], [top - 0.05, top + h], tint);
  kit.box(look.plain, [104.5, 109.2], [-18.3, -18], [top + 0.15, top + 0.35], 0x8f918c);
  // The shelter where tickets were sold to those who leave their car: a red hat on dark posts.
  const s = { u: [134.2, 141] as Flat, o: [-24.6, -18.4] as Flat };
  for (const a of s.u) for (const b of s.o) kit.box(look.plain, [a - 0.1, a + 0.1], [b - 0.1, b + 0.1], [FOOT - 0.5, -2.9], HUE.steel);
  hat(kit, look, s.u, s.o, -2.9, 0.7);
  for (const [u0, h] of [[-5, -3.9], [38, -3.4], [76.6, -3.2]] as Flat[]) { const v: Flat = [u0, u0 + 3.4]; for (const a of v) for (const b of [-26.2, -24.6]) kit.box(look.plain, [a - 0.06, a + 0.06], [b - 0.06, b + 0.06], [FOOT - 0.9, h], HUE.steel); hat(kit, look, v, [-26.4, -24.4], h, 0.35); }
  // Yellow posts keep cars off the pavement, and round white lamps stand along it.
  for (let x = 92; x < 134; x += 3.1) { round(kit, look.plain, [x, -34.6, FOOT - 0.3], [x, -34.6, FOOT + 1.05], 0.085, HUE.bollard, 8); round(kit, look.plain, [x, -34.6, FOOT + 1.05], [x, -34.6, FOOT + 1.09], 0.06, HUE.bollard, 8); }
  for (const x of [24, 58, 90, 144, 176]) { round(kit, look.plain, [x, -27.4, FOOT - 0.6], [x, -27.4, FOOT + 3.5], 0.06, HUE.steel, 8); round(kit, look.plain, [x, -27.4, FOOT + 3.5], [x, -27.4, FOOT + 3.9], 0.19, HUE.white, 10); round(kit, look.plain, [x, -27.4, FOOT + 3.9], [x, -27.4, FOOT + 4.05], 0.1, HUE.white, 10); }
  yield;
  yield* meshes(kit, 'Metropark house', [look.sheet]);
}
function hat(kit: Kit, look: Look, u: Flat, o: Flat, h: number, rise: number) {
  const e = 0.45;
  const [u0, u1, o0, o1] = [u[0] - e, u[1] + e, o[0] - e, o[1] + e];
  const m: P = [(u0 + u1) / 2, (o0 + o1) / 2, h + 0.25 + rise];
  const c: P[] = [[u0, o0, h + 0.25], [u1, o0, h + 0.25], [u1, o1, h + 0.25], [u0, o1, h + 0.25]];
  c.forEach((a, i) => kit.tri(look.plain, a, c[(i + 1) % 4], m, HUE.red));
  kit.ring(look.plain, c.map(([a, b]): Flat => [a, b]), [h, h + 0.25], HUE.red);
  kit.floor(look.plain, [u0, u1], [o0, o1], h, -1, 0xb7b5ae);
}

/** Pale boulders on the bank between the stair and the bridge, on the ground as it is drawn. */
export function* rocks(site: Site, look: Look, ground: (x: number, y: number) => number | null): Making {
  const r = random(84);
  const where: [THREE.Matrix4, THREE.Color][] = [];
  for (let n = 0; n < 430; n++) {
    const [u, o] = [ROCKS.u[0] + r() * (ROCKS.u[1] - ROCKS.u[0]), ROCKS.o[0] + r() * (ROCKS.o[1] - ROCKS.o[0])];
    const size = 0.24 + r() ** 2 * 0.42;
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 6, r() * 3));
    const light = 0.13 + r() * 0.15;
    const [x, y] = site.flat(u, o);
    const h = ground(x, y);
    if (h === null || STAIRS.some((s) => Math.abs(u - s.u) < s.half + 0.9)) continue;
    where.push([new THREE.Matrix4().compose(new THREE.Vector3(x, h + size * 0.12, -y), turn, new THREE.Vector3(size, size * 0.72, size * 0.85)), new THREE.Color(light, light * 0.98, light * 0.94)]);
  }
  if (!where.length) return;
  const shape = new THREE.DodecahedronGeometry(1, 0);
  const m = new THREE.InstancedMesh(shape, look.rock, where.length);
  where.forEach(([x, c], i) => { m.setMatrixAt(i, x); m.setColorAt(i, c); });
  m.name = 'Metropark boulders';
  m.castShadow = m.receiveShadow = true;
  m.computeBoundingSphere();
  Object.assign(m.userData, { reach: 1200, centre: m.boundingSphere!.center.clone() });
  yield m;
}
