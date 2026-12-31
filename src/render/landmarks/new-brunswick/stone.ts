import type { Making } from '../../geometry';
import { HUE, type Look } from './look';
import { EASTON, FOUR, ONE, TOP, TWO, WALL, WALL_FOOT } from './plan';
import { uv } from './sheet';
import { Kit, type Flat, type Site } from './site';

/** French Street passes at a slant below decks that the map gives; stone fronts with one low arch stand before them: where, and the face on either side */
const FRENCH = [{ u: [-268.5, -210.5] as Flat, o: FOUR + 3.05, way: 1 as const, foot: -7.2 }, { u: [-241.5, -182] as Flat, o: -3.05, way: -1 as const, foot: -8.4 }];
/** George Street below its girders, for the outer tracks */
const GEORGE = [{ u: [110.3, 136.3] as Flat, o: FOUR + 2.45, way: 1 as const }, { u: [100.4, 127.8] as Flat, o: -2.45, way: -1 as const }];

/** A front of stone along the track with an arch cut out of it, a ring of wedge stones around that, and its underside `deep` metres in. */
function arch(kit: Kit, look: Look, u: Flat, o: number, way: 1 | -1, { middle, half, spring, crown, foot, top, deep }: { middle: number; half: number; spring: number; crown: number; foot: number; top: number; deep: number }) {
  const n = 20;
  // A flat arc through the springs and the crown.
  const rise = crown - spring;
  const radius = (half * half + rise * rise) / (2 * rise);
  const low = (x: number) => crown - radius + Math.sqrt(Math.max(radius * radius - x * x, 0));
  const back = o - way * deep;
  for (const [a, b] of [[u[0], middle - half], [middle + half, u[1]]]) kit.wall(look.stone, [a, b], o, [foot, top], way, 0xffffff, undefined, 4);
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [-half + (i * 2 * half) / n, -half + ((i + 1) * 2 * half) / n];
    const [a, b] = way > 0 ? [x1, x0] : [x0, x1];
    const [pa, pb] = [middle + a, middle + b];
    const [ha, hb] = [low(a), low(b)];
    // Above the ring, so that the courses run on.
    const [p, q, r, s] = [[pa, o, ha], [pb, o, hb], [pb, o, top], [pa, o, top]].map((v) => kit.space(...v as [number, number, number]));
    const on = kit.on(look.stone);
    const at = (x: number, h: number) => [((way > 0 ? -x : x) + 400) / 4, (h - foot) / 4];
    on.tri(p, q, r, [...at(pa, ha), ...at(pb, hb), ...at(pb, top)]);
    on.tri(p, r, s, [...at(pa, ha), ...at(pb, top), ...at(pa, top)]);
    // The ring: one wedge for each piece, lighter and darker in turn, standing out a little.
    const f = o + way * 0.09;
    const up = (x: number, h: number, by: number): [number, number, number] => { const l = Math.hypot(x, h - crown + radius); return [middle + x + (x / l) * by, f, h + ((h - crown + radius) / l) * by]; };
    kit.quad(look.stone, up(a, ha, 0), up(b, hb, 0), up(b, hb, 0.75), up(a, ha, 0.75), i % 2 ? 0xe8d8c8 : 0xc4b4a6, [0.03 + i * 0.13, 0.03, 0.15 + i * 0.13, 0.15]);
    // The underside, going in.
    kit.quad(look.stone, [pa, back, ha], [pb, back, hb], [pb, f, hb], [pa, f, ha], 0x8a7c70, [0, 0, half / 20, deep / 4]);
  }
  for (const e of [-1, 1] as const) kit.cross(look.stone, middle + e * half, way > 0 ? [back, o] : [o, back], [foot, spring + 0.02], -e as 1 | -1, 0xa09080, undefined, 4);
  return back;
}

/** A fence of mesh on red-brown posts along a line, on top of a wall. */
function fence(kit: Kit, look: Look, line: Flat[], h: number, high = 1.7) {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(Math.round(long / 3), 1);
    for (let k = 0; k < n; k++) {
      const p = [a, b].map((_, j) => [a[0] + ((b[0] - a[0]) * (k + j)) / n, a[1] + ((b[1] - a[1]) * (k + j)) / n]);
      kit.box(look.plain, [p[0][0] - 0.035, p[0][0] + 0.035], [p[0][1] - 0.035, p[0][1] + 0.035], [h, h + high], HUE.post);
      kit.bar(look.plain, [p[0][0], p[0][1], h + high], [p[1][0], p[1][1], h + high], 0.05, HUE.post);
      kit.quad(look.mesh, [p[0][0], p[0][1], h + 0.05], [p[1][0], p[1][1], h + 0.05], [p[1][0], p[1][1], h + high], [p[0][0], p[0][1], h + high], 0xffffff, [0, 0, long / n / 3, 1]);
    }
  }
}

/** The stone of the line: the long wall below the platform, the tunnel of Easton Avenue, the arches of French Street and the abutments of George Street. */
export function* stone(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (let i = 1; i < WALL.length; i++) {
    const [a, b] = [WALL[i - 1], WALL[i]];
    kit.quad(look.stone, [b[0], b[1], WALL_FOOT], [a[0], a[1], WALL_FOOT], [a[0], a[1], -0.25], [b[0], b[1], -0.25], 0xffffff, [-b[0] / 4, 0, -a[0] / 4, 5.95 / 4]);
    // A coping, and the ground behind it as far as the platform.
    kit.quad(look.plain, [b[0], b[1] + 0.12, -0.25], [a[0], a[1] + 0.12, -0.25], [a[0], a[1] + 0.12, 0.12], [b[0], b[1] + 0.12, 0.12], HUE.cap);
    kit.quad(look.plain, [a[0], a[1] - 0.6, 0.12], [b[0], b[1] - 0.6, 0.12], [b[0], b[1] + 0.12, 0.12], [a[0], a[1] + 0.12, 0.12], HUE.cap);
  }
  // It leaves the foot bridge free, which crosses the wall here.
  const top = WALL.map(([u, o]): Flat => [u, o - 0.25]);
  const [before, after] = [-80.8, -75.8].map((u): Flat => [u, top[1][1]]);
  fence(kit, look, [top[0], top[1], before], 0.12);
  fence(kit, look, [after, ...top.slice(2)], 0.12);
  yield;

  // Easton Avenue. The land of the simulator is closed here, so the way through is a picture a little way in.
  const { middle, half, from, to, north, south, spring, crown, foot } = EASTON;
  for (const [o, way, land] of [[north, 1, 13.5], [south, -1, -2.4]] as const) {
    const back = arch(kit, look, [from, to], o, way, { middle, half, spring, crown, foot, top: 0.1, deep: way > 0 ? 0.3 : 1.7 });
    kit.wall(look.sheet, [middle - half, middle + half], back, [way > 0 ? -6.7 : -7.85, crown + 0.05], way, 0xffffff, uv('tunnel'));
    // Its top, from the front to where the platforms and the ballast begin, and its ends.
    kit.floor(look.plain, [from, to], way > 0 ? [land, o + 0.12] : [o - 0.12, land], 0.12, 1, 0x8a8478);
    kit.wall(look.plain, [from, to], o + way * 0.12, [-0.3, 0.12], way, HUE.cap);
    for (const [u, face] of [[from, -1], [to, 1]] as const) kit.cross(look.stone, u, way > 0 ? [land, o] : [o, land], [foot, 0.1], face, 0xffffff, undefined, 4);
    // On the south side only as far as the platform, which goes on above it.
    fence(kit, look, [[from, o - way * 0.2], [way > 0 ? to : ONE.from, o - way * 0.2]], 0.12);
  }
  // The small house of stone beside it, with an arched door to the stair and to the way below the tracks.
  kit.box(look.stone, [-108.2, -97.6], [17, 22.3], [-7, -0.1], 0xf2ece6, 4);
  kit.box(look.plain, [-108.4, -97.4], [16.9, 22.5], [-0.1, 0.16], HUE.cap);
  kit.cross(look.sheet, -108.23, [19.2, 21.6], [-6.6, -3.1], -1, 0x6a6058, uv('portal'));
  kit.wall(look.sheet, [-102.4, -100.2], 22.33, [-6.2, -3.2], 1, 0x8a7c70, uv('portal'));
  yield;

  for (const f of FRENCH) {
    const m = (f.u[0] + f.u[1]) / 2;
    arch(kit, look, f.u, f.o, f.way, { middle: m, half: 21, spring: f.foot + 1.1, crown: -2.35, foot: f.foot, top: 0.25, deep: 0.5 });
    kit.box(look.plain, f.u, f.way > 0 ? [f.o - 0.5, f.o + 0.14] : [f.o - 0.14, f.o + 0.5], [0.25, 0.5], HUE.cap);
    fence(kit, look, [[f.u[0], f.o - f.way * 0.18], [f.u[1], f.o - f.way * 0.18]], 0.5, 1.5);
    yield;
  }
  // George Street: dark girders with ribs, between piers of the same stone. [estimated]
  for (const g of GEORGE) {
    const face: Flat = g.way > 0 ? [g.o, g.o + 0.14] : [g.o - 0.14, g.o];
    kit.box(look.plain, g.u, face, [-2.2, 0.35], 0x4a4242);
    for (const h of [-2.2, 0.27]) kit.box(look.plain, g.u, g.way > 0 ? [g.o, g.o + 0.36] : [g.o - 0.36, g.o], [h, h + 0.1], 0x4a4242);
    for (let u = g.u[0] + 1; u < g.u[1]; u += 1.7) kit.box(look.plain, [u, u + 0.06], g.way > 0 ? [g.o, g.o + 0.3] : [g.o - 0.3, g.o], [-2.1, 0.3], 0x4a4242);
    for (const u of g.u) kit.box(look.stone, [u - 1.1, u + 1.1], g.way > 0 ? [g.o - 0.3, g.o + 0.7] : [g.o - 0.7, g.o + 0.3], [-7.5, 0.3], 0xffffff, 4);
    for (const u of g.u) kit.box(look.plain, [u - 1.2, u + 1.2], g.way > 0 ? [g.o - 0.3, g.o + 0.8] : [g.o - 0.8, g.o + 0.3], [0.3, 0.55], HUE.cap);
  }
  yield;
  yield* kit.meshes((m) => m !== look.mesh && m !== look.sheet, 'New Brunswick stone');
}

/** The ways up: the glazed bridge from the tower across the street, the steel stair at George Street, and steps on the other side. */
export function* ways(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  // The bridge, around the one of the map, from the platform to the tower.
  const [a, b]: Flat[] = [[-80.2, TWO.back + 0.1], [-68, 43.6]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const base = kit.space(a[0], a[1], 0).y;
  const own = kit.space;
  // Along it and across it, level with its platform end.
  kit.space = (x, y, h) => own(a[0] + dx * x - dy * y, a[1] + dy * x + dx * y, 0).setY(base + h);
  kit.box(look.plain, [0, l], [-1.9, 1.9], [-0.75, TOP], 0xc9c6bd);
  kit.box(look.plain, [0, l], [-1.95, 1.95], [TOP + 2.85, TOP + 3.05], HUE.steel);
  for (const side of [-1, 1] as const) {
    for (let x = 0; x <= l + 0.01; x += l / 10) kit.box(look.plain, [x - 0.05, x + 0.05], [side * 1.85 - 0.05, side * 1.85 + 0.05], [TOP, TOP + 2.9], HUE.steel);
    for (const h of [1.05, 2]) kit.box(look.plain, [0, l], [side * 1.85 - 0.03, side * 1.85 + 0.03], [TOP + h, TOP + h + 0.06], HUE.steel);
    kit.wall(look.mesh, [0, l], side * 1.85, [TOP, TOP + 2.85], side, 0xc8d6de, [0, 0.05, l / 2, 0.95]);
  }
  for (const x of [4.2, l - 6]) kit.box(look.plain, [x - 0.45, x + 0.45], [-1.2, 1.2], [-7, -0.7], 0xb9b5ab);
  kit.space = own;
  yield;

  // The stair of steel at George Street: four posts, landings, flights that go to and fro, and a roof with a fold.
  const [u0, u1, o0, o1] = [98.6, 104, TWO.back + 0.2, 22.6];
  for (const u of [u0, u1]) for (const o of [o0 + 0.3, o1]) kit.box(look.plain, [u - 0.1, u + 0.1], [o - 0.1, o + 0.1], [-6, TOP + 3.1], HUE.steel);
  const flights = 4;
  const step = (TOP + 5.6) / flights;
  for (let k = 0; k < flights; k++) {
    const h = TOP - k * step;
    const [near, far] = k % 2 ? [u1 - 1.1, u0 + 1.1] : [u0 + 1.1, u1 - 1.1];
    const o: Flat = k % 2 ? [o0 + 0.4, (o0 + o1) / 2] : [(o0 + o1) / 2, o1];
    const end = k % 2 ? [u1 - 1.1, u1] as Flat : [u0, u0 + 1.1] as Flat;
    kit.box(look.plain, end, [o0 + 0.3, o1], [h - 0.16, h], HUE.steel);
    const m = (o[0] + o[1]) / 2;
    kit.bar(look.plain, [near, m, h - 0.12], [far, m, h - step - 0.12], o[1] - o[0] - 0.2, 0x6d7274, 0.16);
    for (const e of [o[0] + 0.1, o[1] - 0.05]) for (const y of [0.5, 1]) kit.bar(look.plain, [near, e, h + y], [far, e, h - step + y], 0.045, 0x8c9294);
    for (const y of [0.5, 1]) kit.box(look.plain, [end[0], end[1]], [o1 - 0.03, o1 + 0.02], [h + y - 0.02, h + y + 0.02], 0x8c9294);
  }
  const mid = (u0 + u1) / 2;
  for (const [p, q, r, s] of [[u0 - 0.6, TOP + 3.05, mid, TOP + 3.75], [mid, TOP + 3.75, u1 + 0.6, TOP + 3.05]]) {
    kit.quad(look.ribs, [p, o0 - 0.5, q], [r, o0 - 0.5, s], [r, o1 + 0.6, s], [p, o1 + 0.6, q], 0xdadcdc, [0, 0, 2.6, 5]);
    kit.quad(look.ribs, [r, o0 - 0.5, s - 0.08], [p, o0 - 0.5, q - 0.08], [p, o1 + 0.6, q - 0.08], [r, o1 + 0.6, s - 0.08], 0x7c8082, [0, 0, 2.6, 5]);
  }
  yield;

  // Steps of stone with iron rails from the end of the platform towards New York down to George Street.
  const n = 22;
  for (let k = 0; k < n; k++) kit.box(look.plain, [ONE.to - 2.3, ONE.to - 0.2], [ONE.back - (k + 1) * 0.36, ONE.back - k * 0.36], [TOP - (k + 1) * 0.31 - 0.8, TOP - (k + 1) * 0.31], k % 2 ? 0x9b9184 : 0xa89e90);
  for (const u of [ONE.to - 2.3, ONE.to - 0.2]) for (const y of [0.45, 0.95]) kit.bar(look.plain, [u, ONE.back, TOP + y], [u, ONE.back - n * 0.36, TOP - n * 0.31 + y], 0.05, HUE.black);
  yield* kit.meshes((m) => m !== look.mesh, 'New Brunswick ways');
}
