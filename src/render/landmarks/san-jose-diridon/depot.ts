import * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { cuts } from './ground';
import { HUE, type Look } from './look';
import { DEPOT, HUTS, TANK, type Span } from './plan';
import { uv, type Piece } from './sheet';
import type { Site } from './site';

const TILE = 1.6;

/** A roof of tiles sloping up from all four sides, over its walls by `over`, with boxed eaves */
function hip(kit: Kit, look: Look, u: Span, v: Span, eaves: number, pitch: number, over: number) {
  const [a, b, c, d] = [u[0] - over, u[1] + over, v[0] - over, v[1] + over];
  const half = Math.min(b - a, d - c) / 2;
  const top = eaves + 0.16 + half * pitch;
  const long = b - a > d - c;
  const [p, q]: P[] = long ? [[a + half, (c + d) / 2, top], [b - half, (c + d) / 2, top]] : [[(a + b) / 2, c + half, top], [(a + b) / 2, d - half, top]];
  const h = eaves + 0.16;
  const slope = Math.hypot(half, half * pitch);
  // One side: its eaves from x to y, and the ridge above, as long or a point.
  const side = (x: P, y: P, e: P, f: P) => {
    const [l, in0] = [Math.hypot(y[0] - x[0], y[1] - x[1]), half];
    const up = slope / 2;
    if (e === f) kit.tri(look.tiles, x, y, e, 0xffffff, [0, 0, l / 2, 0, in0 / 2, up]);
    else { kit.tri(look.tiles, x, y, e, 0xffffff, [0, 0, l / 2, 0, (l - in0) / 2, up]); kit.tri(look.tiles, x, e, f, 0xffffff, [0, 0, (l - in0) / 2, up, in0 / 2, up]); }
  };
  const [A, B, C, D]: P[] = [[a, c, h], [b, c, h], [b, d, h], [a, d, h]];
  if (long) { side(A, B, q, p); side(B, C, q, q); side(C, D, p, q); side(D, A, p, p); } else { side(A, B, p, p); side(B, C, q, p); side(C, D, q, q); side(D, A, p, q); }
  for (const [x, y] of [[p, q], [A, p], [D, p], [B, q], [C, q]] as [P, P][]) { const [e, f] = long || y === q || x === p ? [x, y] : [x, y]; if (x !== y) kit.bar(look.tiles, [e[0], e[1], e[2] + 0.03], [f[0], f[1], f[2] + 0.03], 0.24, 0xd8c6bc, 0.16); }
  kit.box(look.plain, [a, b], [c, d], [eaves - 0.05, h], HUE.terracotta);
  kit.box(look.plain, [a - 0.1, b + 0.1], [c - 0.1, d + 0.1], [h - 0.1, h + 0.03], HUE.brown);
}

/** The brick depot of 1935: a hall with three arches under a roof of clay tiles, lower wings, the long annex and a low front of glass along the platform. */
export function* depot(site: Site, look: Look): Making {
  const kit = new Kit(site.level(-20, 18));
  const { foot, hall, wings, wing, annex, concourse } = DEPOT;
  const box = ([u0, u1]: Span, [v0, v1]: Span, top: number) => {
    kit.ring(look.brick, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [foot, top], 0xffffff, { tile: TILE });
    // A foot of pale stone.
    kit.ring(look.panel, [[u0 - 0.06, v0 - 0.06], [u1 + 0.06, v0 - 0.06], [u1 + 0.06, v1 + 0.06], [u0 - 0.06, v1 + 0.06]], [foot, 0.55], 0xd9c4b2, { tile: 6 });
    kit.floor(look.panel, [u0 - 0.06, u1 + 0.06], [v0 - 0.06, v1 + 0.06], 0.55, 1, 0xd9c4b2);
  };
  const on = (piece: Piece, u: number, v: number, wide: number, h: Span, front: 1 | -1, options = {}) => kit.wall(look.sheet, [u - wide / 2, u + wide / 2], v + front * (piece === 'door' ? 0.08 : 0.03), h, front, 0xffffff, uv(piece, options));
  const sill = (u: number, v: number, wide: number, h: number, front: 1 | -1) => kit.box(look.plain, [u - wide / 2 - 0.12, u + wide / 2 + 0.12], front > 0 ? [v, v + 0.14] : [v - 0.14, v], [h - 0.12, h], HUE.terracotta);

  box(hall.u, hall.v, hall.eaves);
  const mid = (hall.u[0] + hall.u[1]) / 2;
  for (const front of [1, -1] as const) {
    const v = front > 0 ? hall.v[1] : hall.v[0];
    for (const [du, wide] of [[-8.3, 2.5], [0, 3.5], [8.3, 2.5]]) {
      on('arch', mid + du, v, wide, front > 0 ? [4.75, 9] : [du ? 1 : 4.2, 9], front);
      sill(mid + du, v, wide, front > 0 ? 4.75 : du ? 1 : 4.2, front);
    }
    // Pilasters, the band of zigzags and a cornice.
    for (const du of [-12.6, -4.1, 4.1, 12.6]) {
      kit.box(look.brick, [mid + du - 0.42, mid + du + 0.42], front > 0 ? [v, v + 0.16] : [v - 0.16, v], [0.55, hall.eaves - 1.15], 0xf0e4dc, TILE);
      kit.box(look.plain, [mid + du - 0.5, mid + du + 0.5], front > 0 ? [v, v + 0.22] : [v - 0.22, v], [hall.eaves - 1.15, hall.eaves - 0.1], HUE.terracotta);
    }
    for (const [a, b] of cuts(hall.u, 4)) kit.wall(look.sheet, [a, b], v + front * 0.04, [hall.eaves - 1.05, hall.eaves - 0.05], front, 0xffffff, uv('frieze'));
  }
  for (const [u, front] of [[hall.u[0], -1], [hall.u[1], 1]] as const) for (const [a, b] of cuts(hall.v, 4)) kit.cross(look.sheet, u + front * 0.04, [a, b], [hall.eaves - 1.05, hall.eaves - 0.05], front, 0xffffff, uv('frieze'));
  hip(kit, look, hall.u, hall.v, hall.eaves, 0.4, 0.75);
  yield;

  for (const { u, v } of wings) {
    box(u, v, wing);
    hip(kit, look, u, v, wing, 0.36, 0.55);
    const m = (u[0] + u[1]) / 2;
    for (const front of [1, -1] as const) for (const du of [-3.4, 0, 3.4]) for (const h of front > 0 ? [4.75] : [1.2, 4.6]) {
      on('window', m + du, front > 0 ? v[1] : v[0], 1.3, [h, h + 1.75], front); sill(m + du, front > 0 ? v[1] : v[0], 1.3, h, front);
    }
    const end = u[0] > 0 ? u[1] : u[0];
    for (const o of [-2.8, 1.2]) for (const h of [1.2, 4.6]) kit.cross(look.sheet, end + Math.sign(end) * 0.03, [o - 0.65, o + 0.65], [h, h + 1.75], Math.sign(end) as 1 | -1, 0xffffff, uv('window'));
  }
  // The roof over the doors towards the street, hung on rods.
  kit.box(look.plain, [mid - 5.2, mid + 5.2], [hall.v[0] - 3.3, hall.v[0]], [3.45, 3.95], HUE.terracotta);
  for (const [a, b] of [[mid - 4.2, mid + 4.2]]) kit.wall(look.sheet, [a, b], hall.v[0] - 3.33, [3.5, 3.9], -1, 0xffffff, uv('marquee'));
  for (const du of [-4.4, 4.4]) kit.bar(look.plain, [mid + du, hall.v[0] - 3, 3.95], [mid + du, hall.v[0], 6.1], 0.04, HUE.dark);
  for (const du of [-1.3, 1.3]) on('door', mid + du, hall.v[0], 2.5, [-0.65, 2.3], -1);
  yield;

  // The annex with the baggage room, along the platform.
  box(annex.u, annex.v, annex.eaves);
  hip(kit, look, annex.u, annex.v, annex.eaves, 0.36, 0.5);
  const doors = [-76, -71.4, -52, -47.4];
  for (const u of doors) on('door', u, annex.v[1], 2.9, [-0.0, 3.1], 1);
  for (let u = -91; u < -24; u += 4.6) {
    if (!doors.some((d) => Math.abs(d - u) < 2.6)) { on('window', u, annex.v[1], 1.5, [1.25, 3.3], 1); sill(u, annex.v[1], 1.5, 1.25, 1); }
    on('window', u, annex.v[0], 1.5, [1.25, 3.3], -1); sill(u, annex.v[0], 1.5, 1.25, -1);
  }
  for (const o of [8.4, 11.6, 14.8]) kit.cross(look.sheet, annex.u[0] - 0.03, [o - 0.75, o + 0.75], [1.25, 3.3], -1, 0xffffff, uv('window'));
  for (const s of [-1, 1] as const) { const v = s > 0 ? annex.v[1] : annex.v[0]; kit.box(look.plain, annex.u, s > 0 ? [v, v + 0.07] : [v - 0.07, v], [4.15, 4.4], HUE.terracotta); }
  for (const [u, v, w] of [[-84, 9, 0.5], [-60, 14, 0.4], [-34, 10, 0.6]]) kit.box(look.brick, [u - w, u + w], [v - 0.4, v + 0.4], [6, 8.3], 0xffffff, TILE);
  yield;

  // A low front of glass and steel, where people wait and go down to the subway.
  const { u, v, top } = concourse;
  kit.ring(look.panel, [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]], [foot, top], 0xb7a797, { tile: 4 });
  for (const [a, b] of cuts(u, 3.2)) { kit.wall(look.sheet, [a, b], v[1] + 0.03, [0.2, 3.55], 1, 0xffffff, uv('glazing')); kit.box(look.plain, [a - 0.06, a + 0.06], [v[1], v[1] + 0.1], [0.2, 3.7], HUE.brown); }
  for (const [a, b] of cuts(v, 3.2)) kit.cross(look.sheet, u[1] + 0.03, [a, b], [0.2, 3.55], 1, 0xffffff, uv('glazing'));
  kit.box(look.plain, [u[0] - 0.15, u[1] + 0.35], [v[0], v[1] + 0.35], [3.7, 4.15], HUE.brown);
  kit.floor(look.paving, [u[0], u[1]], [v[0], v[1]], 4.2, 1, 0x8f8b82, undefined, 7);
  for (const [a, b, c, d] of [[u[0], u[1] + 0.2, v[1], v[1] + 0.2], [u[1], u[1] + 0.2, v[0], v[1]]]) kit.box(look.plain, [a, b], [c, d], [4.15, top + 0.05], HUE.terracotta);
  for (const x of [-14, 4, 12]) kit.box(look.plain, [x, x + 1.8], [10, 11.6], [4.2, top + 0.7], HUE.zinc);
  yield* meshes(kit, 'San Jose depot', [look.sheet]);
}

/** Two old huts of boards beside the yard, where those who cleaned the coaches had their tools. */
export function* huts(site: Site, look: Look): Making {
  for (const { u, v, eaves, ridge } of HUTS) {
    const kit = new Kit(site.level(-122, 20));
    const c = (v[0] + v[1]) / 2;
    const foot = -1;
    kit.ring(look.plain, [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]], [foot, eaves], HUE.ochre);
    for (const [x, s] of [[u[0], -1], [u[1], 1]] as const) {
      if (s > 0) kit.tri(look.plain, [x, v[0], eaves], [x, v[1], eaves], [x, c, ridge], HUE.ochre); else kit.tri(look.plain, [x, v[1], eaves], [x, v[0], eaves], [x, c, ridge], HUE.ochre);
      for (let y = v[0] + 0.02; y < v[1]; y += 0.36) kit.box(look.plain, [x - 0.03, x + 0.03], [y - 0.025, y + 0.025], [foot, eaves + (ridge - eaves) * (1 - Math.abs(y - c) / (v[1] - c)) - 0.02], HUE.ochreDark);
      kit.box(look.plain, s > 0 ? [x, x + 0.06] : [x - 0.06, x], [c - 0.45, c + 0.45], [eaves + 0.15, eaves + 0.55], HUE.trim);
    }
    for (let x = u[0]; x < u[1]; x += 0.36) for (const y of v) kit.box(look.plain, [x - 0.025, x + 0.025], [y - 0.03, y + 0.03], [foot, eaves], HUE.ochreDark);
    for (const y of v) for (const x of u) kit.box(look.plain, [x - 0.09, x + 0.09], [y - 0.09, y + 0.09], [foot, eaves], HUE.trim);
    // Roof of shingles, with a little thickness.
    const out = 0.45;
    const low = eaves - (out * (ridge - eaves)) / (v[1] - c);
    for (const s of [1, -1]) {
      const e = s > 0 ? v[1] + out : v[0] - out;
      const [a, b] = s > 0 ? [u[1] + out, u[0] - out] : [u[0] - out, u[1] + out];
      kit.quad(look.tiles, [a, e, low + 0.1], [b, e, low + 0.1], [b, c, ridge + 0.1], [a, c, ridge + 0.1], SHINGLE, [0, 0, (u[1] - u[0]) / 1.6, 2]);
      kit.quad(look.plain, [b, e, low], [a, e, low], [a, c, ridge], [b, c, ridge], HUE.trim);
      for (const x of [a, b]) kit.bar(look.plain, [x, e, low + 0.05], [x, c, ridge + 0.05], 0.05, HUE.trim, 0.13);
      kit.bar(look.plain, [a, e, low + 0.05], [b, e, low + 0.05], 0.05, HUE.trim, 0.13);
    }
    for (let x = u[0] + 1.3; x < u[1] - 0.8; x += 2.9) for (const s of [1, -1] as const) kit.wall(look.sheet, [x - 0.42, x + 0.42], (s > 0 ? v[1] : v[0]) + s * 0.045, [0.9, 2.2], s, 0xffffff, uv('window'));
    yield* meshes(kit, 'San Jose huts', [look.sheet]);
  }
}
/** The red of the tiles turned into the grey of old shingles */
const SHINGLE = new THREE.Color(0.55, 1.15, 1.7);

/** The black water tank beside Park Avenue, on twelve legs of latticed steel. */
export function* tank(site: Site, look: Look): Making {
  const { u, v, legs, high, radius, inner, outer } = TANK;
  const kit = new Kit(site.level(u, v));
  const { ground } = TANK;
  const from = ground - 1.2;
  const base = ground + 0.35;
  const under = base + legs;
  const feet: [number, number][] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) feet.push([a * inner, b * inner]);
  for (const s of [-1, 1]) for (const e of [-1, 1]) feet.push([s * outer, e * inner], [e * inner, s * outer]);
  for (const [du, dv] of feet) {
    const [x, y] = [u + du, v + dv];
    kit.box(look.paving, [x - 0.4, x + 0.4], [y - 0.4, y + 0.4], [from, base], 0xd8d4c8);
    for (const e of [-0.15, 0.15]) kit.box(look.plain, [x + e - 0.025, x + e + 0.025], [y - 0.1, y + 0.1], [base, under], HUE.black);
    for (let i = 0; i < 10; i++) kit.bar(look.plain, [x + (i % 2 ? 0.15 : -0.15), y, base + (legs * i) / 10], [x + (i % 2 ? -0.15 : 0.15), y, base + (legs * (i + 1)) / 10], 0.035, HUE.black);
  }
  // Ties half way up, crossed rods, and the beams below the tank.
  for (const h of [base + legs * 0.5, under - 0.15]) for (const o of [-outer, -inner, inner, outer]) {
    const far = Math.abs(o) === outer ? inner : outer;
    kit.bar(look.plain, [u - far, v + o, h], [u + far, v + o, h], 0.09, HUE.black, h > under - 1 ? 0.3 : 0.12);
    kit.bar(look.plain, [u + o, v - far, h], [u + o, v + far, h], 0.09, HUE.black, h > under - 1 ? 0.3 : 0.12);
  }
  for (const o of [-inner, inner]) for (const [h0, h1] of [[base, base + legs / 2], [base + legs / 2, under - 0.3]]) for (const s of [1, -1]) {
    kit.bar(look.plain, [u - s * inner, v + o, h0], [u + s * inner, v + o, h1], 0.03, HUE.black);
    kit.bar(look.plain, [u + o, v - s * inner, h0], [u + o, v + s * inner, h1], 0.03, HUE.black);
  }
  round(kit, look.plain, [u, v, ground], [u, v, under], 0.16, HUE.black, 8);
  const sides = 24;
  const at = (i: number, r: number, h: number): P => [u + Math.cos((i / sides) * 2 * Math.PI) * r, v + Math.sin((i / sides) * 2 * Math.PI) * r, h];
  for (let i = 0; i < sides; i++) {
    for (let k = 0; k < 3; k++) kit.quad(look.tank, at(i, radius, under + (high * k) / 3), at(i + 1, radius, under + (high * k) / 3), at(i + 1, radius, under + (high * (k + 1)) / 3), at(i, radius, under + (high * (k + 1)) / 3), 0xffffff, [i / 4, k, (i + 1) / 4, k + 1]);
    for (const h of [0, 1, 2, 3]) kit.bar(look.plain, at(i, radius + 0.03, under + (high * h) / 3), at(i + 1, radius + 0.03, under + (high * h) / 3), 0.05, HUE.black, 0.09);
    kit.tri(look.plain, at(i, radius + 0.1, under), [u, v, under], at(i + 1, radius + 0.1, under), HUE.black);
    kit.tri(look.tank, at(i, radius, under + high), at(i + 1, radius, under + high), [u, v, under + high + 0.7], 0xbdbab6);
  }
  const ladder = v - radius - 0.16;
  for (const e of [-0.2, 0.2]) kit.box(look.plain, [u + e - 0.02, u + e + 0.02], [ladder - 0.02, ladder + 0.02], [base, under + high + 0.5], HUE.black);
  for (let h = base + 0.3; h < under + high + 0.4; h += 0.34) kit.box(look.plain, [u - 0.2, u + 0.2], [ladder - 0.012, ladder + 0.012], [h, h + 0.025], HUE.black);
  yield* meshes(kit, 'San Jose water tank');
}
