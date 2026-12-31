import type * as THREE from 'three';
import type { Making } from '../../geometry';
import { FRAMES, Kit, NORTH, SOUTH, type Frame, type P } from './frame';
import { SHADE, type Look } from './look';
import { BELL, EAST, H, HOUSE, LOBBY, SLOT, STREET, UPPER, WEST, belled, section, type Section } from './plan';

/** Thickness of the long walls, m */
const WALL = 0.55;

/** The curved foot of a bell, from the flat roof up to the shoulder where the glass begins: distance from its middle, and height. */
const FOOT: [number, number][] = [[BELL.foot, H.roof], [3.5, H.roof + 0.1], [2.9, H.roof + 0.3], [2.5, H.roof + 0.55], [BELL.shoulder, H.shoulder]];

/** Places along the hall where the long walls and the roof are cut: the ends, and every frame. */
const CUTS = [SOUTH, ...FRAMES, NORTH];

/** The openings in an end wall, from east to west: where trains pass, and how high. */
export function mouths(f: Frame, s: number): { from: number; to: number; top: number }[] {
  const { t } = section(f, s);
  return [
    { from: t.A - 2.4, to: t[1] + 2.4, top: H.beam },
    { from: SLOT.east - 0.15, to: SLOT.west + 0.15, top: 4.5 },
    { from: -2.4, to: t[3] + 2.4, top: H.beam },
    { from: t[4] - 2.4, to: t[5] + 2.4, top: H.beam },
  ];
}

/** A riveted girder between two places at the same height: its two sides, and its underside. */
export function girder(kit: Kit, look: Look, a: P, b: P, deep: number, wide: number, tint: THREE.ColorRepresentation = SHADE.steel) {
  const along = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]);
  const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const side = (by: number): [P, P] => (along
    ? [[a[0], a[1] + by, a[2]], [b[0], b[1] + by, b[2]]]
    : [[a[0] + by, a[1], a[2]], [b[0] + by, b[1], b[2]]]);
  const up = (p: P): P => [p[0], p[1], p[2] + deep];
  const [l, r] = [side(wide / 2), side(-wide / 2)];
  const uv: [number, number, number, number] = [0, 0, length / 4, 1];
  // Which side is seen from where depends on the way the girder runs: both are drawn, each facing out.
  const flip = along ? a[0] > b[0] : a[1] < b[1];
  const face = (p: P, q: P, out: boolean) => (out ? kit.quad(look.girder, q, p, up(p), up(q), uv, tint) : kit.quad(look.girder, p, q, up(q), up(p), uv, tint));
  face(l[0], l[1], !flip);
  face(r[0], r[1], flip);
  const under: [P, P, P, P] = flip ? [r[0], r[1], l[1], l[0]] : [l[0], l[1], r[1], r[0]];
  kit.quad(look.paint, ...under, [0, 0, length / 2, wide / 2], tint);
}

/** The long walls, the end walls with their mouths, the roof with its glass, the bells, Platform H on top and the lobby across. */
export function* shell(f: Frame, look: Look): Making {
  const kit = new Kit(f);
  const sections = new Map<number, Section>(CUTS.map((s) => [s, section(f, s)]));
  const at = (s: number) => sections.get(s)!;

  // The long walls, bay by bay. The picture of a bay begins and ends at a frame.
  for (let k = 0; k < CUTS.length - 1; k++) {
    const [s0, s1] = [CUTS[k], CUTS[k + 1]];
    const u = [(s0 - FRAMES[0]) / 8, (s1 - FRAMES[0]) / 8];
    for (const side of [1, -1] as const) {
      const line = side > 0 ? WEST : EAST;
      const [o0, o1] = [line(s0), line(s1)];
      const [i0, i1] = [o0 - side * WALL, o1 - side * WALL];
      // Inside: brick and the bright windows, from the platform to the roof.
      kit.wall(look.bayInside, [s0, s1], [i0, i1], [1.22, H.deck], -side as 1 | -1, [u[side > 0 ? 0 : 1], 0, u[side > 0 ? 1 : 0], 1], SHADE.wall);
      // The parapet above the roof, and its coping.
      kit.wall(look.brick, [s0, s1], [i0, i1], [H.roof, H.parapet], -side as 1 | -1, [s0 / 4, 0, s1 / 4, 0.2]);
      kit.floor(look.stone, [s0, s1], side > 0 ? [i0, o0, i1, o1] : [o0, i0, o1, i1], H.parapet, 1, [s0 / 4.8, 0, s1 / 4.8, 0.25]);
      // Outside. Along the station house there is none.
      const [a, b] = side > 0 ? [[s0, Math.min(s1, HOUSE.from)], [Math.max(s0, HOUSE.to), s1]] : [[s0, s1], [0, 0]];
      for (const [from, to] of [a, b]) {
        if (to <= from) continue;
        const [p, q] = [line(from), line(to)];
        const v = [(from - FRAMES[0]) / 8, (to - FRAMES[0]) / 8];
        kit.wall(look.bayOutside, [from, to], [p, q], [H.parapet - 8, H.parapet], side, [v[side > 0 ? 1 : 0], 0, v[side > 0 ? 0 : 1], 1]);
        kit.wall(look.brick, [from, to], [p, q], [-2.2, H.parapet - 8], side, [from / 4, 0, to / 4, 2.5 / 4]);
        kit.wall(look.stone, [from, to], [p, q], [H.foot, -2.2], side, [from / 4.8, 0, to / 4.8, 2]);
      }
    }
    yield;
  }

  // The roof, bay by bay, from the Ironbound side to the city side.
  for (let k = 0; k < CUTS.length - 1; k++) {
    const [s0, s1] = [CUTS[k], CUTS[k + 1]];
    const [a, b] = [at(s0), at(s1)];
    const s: [number, number] = [s0, s1];
    const lobby = s0 >= LOBBY[0] && s1 <= LOBBY[1];
    const flat = (from: [number, number], to: [number, number], tint: number, top = true) => {
      const o: [number, number, number, number] = [from[0], to[0], from[1], to[1]];
      if (top) kit.floor(look.tar, s, o, H.roof, 1, [o[0] / 8, s0 / 8, o[1] / 8, s1 / 8]);
      kit.floor(look.soffit, s, o, H.deck, -1, [s0 / 4, o[0] / 4, s1 / 4, o[1] / 4], tint);
    };
    const glass = (from: [number, number], to: [number, number]) => {
      const o: [number, number, number, number] = [from[0], to[0], from[1], to[1]];
      kit.floor(look.glassAbove, s, o, H.roof + 0.04, 1, [s0 / 4, 0, s1 / 4, (o[1] - o[0]) / 2]);
      kit.floor(look.glassBelow, s, o, H.deck + 0.05, -1, [s1 / 4, 0, s0 / 4, (o[1] - o[0]) / 2]);
      // The bars that carry it throw a ladder of shadow on the rails.
      for (let c = s0; c < s1 - 0.5; c += 2) {
        const w = (c - s0) / (s1 - s0);
        const [p, q] = [from[0] + (from[1] - from[0]) * w, to[0] + (to[1] - to[0]) * w];
        kit.box(look.paint, [c - 0.09, c + 0.09], [p, q], [H.deck - 0.12, H.deck + 0.06], 2, SHADE.steel);
      }
      for (const [p, q] of [[from[0], from[1]], [to[0], to[1]]]) kit.box(look.paint, s, [p - 0.1, p + 0.1, q - 0.1, q + 0.1], [H.deck - 0.2, H.deck + 0.06], 2, SHADE.steel);
    };
    const pair = (x: (c: Section) => number): [number, number] => [x(a), x(b)];
    const wall = (side: 1 | -1) => pair((c) => (side > 0 ? c.west - WALL : c.east + WALL));
    flat(wall(-1), pair((c) => c.glass.east[0]), SHADE.roof);
    glass(pair((c) => c.glass.east[0]), pair((c) => c.glass.east[1]));
    flat(pair((c) => c.glass.east[1]), pair((c) => c.b - BELL.foot), SHADE.roof);
    bell(kit, look, s, pair((c) => c.b));
    flat(pair((c) => c.b + BELL.foot), [UPPER.east, UPPER.east], SHADE.deep);
    // The darkest part: over tracks 2 and 3, where the trains of the simulator stop.
    flat([UPPER.west, UPPER.west], pair((c) => c.d - BELL.foot), SHADE.deep, !lobby);
    if (belled(s0)) bell(kit, look, s, pair((c) => c.d));
    else flat(pair((c) => c.d - BELL.foot), pair((c) => c.d + BELL.foot), SHADE.deep, false);
    flat(pair((c) => c.d + BELL.foot), pair((c) => c.glass.west[0]), SHADE.roof, !lobby);
    if (lobby) flat(pair((c) => c.glass.west[0]), pair((c) => c.glass.west[1]), SHADE.deep, false);
    else glass(pair((c) => c.glass.west[0]), pair((c) => c.glass.west[1]));
    flat(pair((c) => c.glass.west[1]), wall(1), SHADE.roof, !lobby);
    yield;
  }
  // The ends of the bells, above the end walls.
  for (const [s, front] of [[SOUTH, -1], [NORTH, 1]] as const) {
    for (const m of [at(s).b, at(s).d]) {
      for (const side of [1, -1]) {
        const p: [P, P, P] = [[s, m, H.roof], [s, m + side * BELL.foot, H.roof], [s, m, H.peak]];
        // Glass in the gable, seen against the sky from inside.
        const [out, back]: [P, P, P][] = side * front > 0 ? [p, [p[1], p[0], p[2]]] : [[p[1], p[0], p[2]], p];
        kit.tri(look.glassAbove, ...out, [0, 0, 1, 0, 0, 1]);
        kit.tri(look.glassBelow, ...back, [0, 0, 1, 0, 0, 1]);
      }
    }
  }

  yield* upper(kit, look);
  yield* ends(kit, look, f);

  // The floor of the hall where it is a bridge: over Raymond Boulevard and on to the river, the bank of earth has ended.
  for (let s = 88; s < NORTH; s += 8) {
    const to = Math.min(s + 8, NORTH + 1.4);
    kit.floor(look.slab, [s, to], [EAST(s), WEST(s), EAST(to), WEST(to)], -0.98, 1, [s / 4, 0, to / 4, 20], SHADE.deep);
  }

  // Sunlight has to be kept out by the roof and the walls, and let in by the glass.
  const open = new Set<THREE.Material>([look.glassAbove, look.glassBelow]);
  yield* kit.meshes((m) => !open.has(m));
}

/** One bay of a bell: the curved foot in roofing, and glass up to the peak. */
function bell(kit: Kit, look: Look, s: [number, number], middle: [number, number]) {
  for (const side of [1, -1]) {
    const o = (x: number): [number, number] => [middle[0] + side * x, middle[1] + side * x];
    const strip = (m: THREE.Material, x0: number, h0: number, x1: number, h1: number, up: boolean, uv: [number, number, number, number], tint?: number) => {
      // From the lower, outer edge to the upper, inner one.
      const [[a0, a1], [b0, b1]] = [o(x0), o(x1)];
      const p: [P, P, P, P] = [[s[0], a0, h0], [s[1], a1, h0], [s[1], b1, h1], [s[0], b0, h1]];
      if ((side > 0) !== up) kit.quad(m, p[0], p[1], p[2], p[3], uv, tint);
      else kit.quad(m, p[1], p[0], p[3], p[2], uv, tint);
    };
    for (let i = 0; i < FOOT.length - 1; i++) {
      const [[x0, h0], [x1, h1]] = [FOOT[i], FOOT[i + 1]];
      strip(look.tar, x0, h0, x1, h1, true, [0, x0 / 8, 1, x1 / 8]);
      strip(look.soffit, x0, h0 - 0.2, x1, h1 - 0.2, false, [0, x0 / 4, 2, x1 / 4], SHADE.roof);
    }
    strip(look.glassAbove, BELL.shoulder, H.shoulder, 0, H.peak, true, [0, 0, 2, 1.5]);
    strip(look.glassBelow, BELL.shoulder, H.shoulder - 0.05, 0, H.peak - 0.05, false, [0, 0, 2, 1.5]);
  }
}

/** Platform H: a long brick room on top of the hall, over platform C, with the lobby that leads from it to the station house. */
function* upper(kit: Kit, look: Look): Making {
  const { east, west } = UPPER;
  const middle = (east + west) / 2;
  for (let k = 0; k < CUTS.length - 1; k++) {
    const s: [number, number] = [CUTS[k], CUTS[k + 1]];
    const uv = (v: number): [number, number, number, number] => [s[0] / 4, 0, s[1] / 4, v];
    kit.floor(look.soffit, s, [east, west], H.under, -1, [s[0] / 4, east / 4, s[1] / 4, west / 4], SHADE.deep);
    for (const side of [1, -1] as const) {
      const o = side > 0 ? west : east;
      // Seen from the tracks: the girder that carries it, and brick up to the low roof.
      kit.wall(look.girder, s, o, [H.under, H.girder], side, side > 0 ? [s[1] / 4, 0, s[0] / 4, 1] : uv(1), SHADE.steel);
      kit.wall(look.brick, s, o, [H.girder, H.deck], side, uv(0.2), SHADE.wall);
      // Above the roof: brick, a band of windows, and the eaves.
      kit.wall(look.brick, s, o, [H.roof, H.eaves], side, uv((H.eaves - H.roof) / 4));
      kit.wall(look.glassAbove, [s[0] + 1.2, s[1] - 1.2], o + side * 0.03, [8.7, 10.3], side, [0, 0, 1.4, 0.8]);
      kit.quad(look.tar, ...((side > 0
        ? [[s[1], o, H.eaves], [s[0], o, H.eaves], [s[0], middle + side * 1.2, H.ridge], [s[1], middle + side * 1.2, H.ridge]]
        : [[s[0], o, H.eaves], [s[1], o, H.eaves], [s[1], middle + side * 1.2, H.ridge], [s[0], middle + side * 1.2, H.ridge]]) as [P, P, P, P]), [0, 0, 1, 0.7], 0x9a9a94);
      // The small raised skylight along the ridge.
      kit.wall(look.glassAbove, s, middle + side * 1.2, [H.ridge, H.lantern - 0.15], side, [0, 0, 2, 0.4]);
    }
    kit.floor(look.tar, s, [middle - 1.35, middle + 1.35], H.lantern, 1, [0, 0, 0.3, 1], 0x8c8c86);
    if (k % 6 === 5) yield;
  }
  for (const [s, front] of [[SOUTH, -1], [NORTH, 1]] as const) {
    kit.cross(look.brick, s, [east, west], [H.parapet, H.eaves], front, [0, 0, (west - east) / 4, (H.eaves - H.parapet) / 4]);
    const gable: [P, P, P] = [[s, east, H.eaves], [s, west, H.eaves], [s, middle, H.ridge + 0.35]];
    if (front > 0) kit.tri(look.brick, gable[0], gable[1], gable[2], [0, 0, 3, 0, 1.5, 0.5]);
    else kit.tri(look.brick, gable[1], gable[0], gable[2], [0, 0, 3, 0, 1.5, 0.5]);
    // In truth the PATH trains come in here from New York, and go on to their sidings at the other end. Their
    // tracks are not in the game yet, and an opening high up with no track to it looked like a hole, so there are windows.
    for (let x = middle - 4.25; x < middle + 2; x += 3) kit.cross(look.glassAbove, s + front * 0.03, [x, x + 2.5], [8.7, 10.3], front, [0, 0, 0.625, 0.8]);
  }

  // The lobby: a brick box on the low roof, from Platform H to the station house.
  const [from, to] = LOBBY;
  for (const [s, front] of [[from, -1], [to, 1]] as const) {
    const o: [number, number] = [west, WEST(s)];
    kit.cross(look.brick, s, o, [H.roof, H.lobby], front, [0, 0, (o[1] - o[0]) / 4, (H.lobby - H.roof) / 4]);
    for (let x = o[0] + 2; x < o[1] - 4; x += 4.4) kit.cross(look.glassAbove, s + front * 0.03, [x, x + 3.2], [8.7, 10.3], front, [0, 0, 0.8, 0.8]);
  }
  kit.floor(look.tar, [from, to], [west, WEST(from), west, WEST(to)], H.lobby, 1, [0, 0, 3, 4]);
}

/** The two end walls: brick piers, and a steel girder across each mouth. */
function* ends(kit: Kit, look: Look, f: Frame): Making {
  for (const [s, front] of [[SOUTH, -1], [NORTH, 1]] as const) {
    const [east, west] = [EAST(s), WEST(s)];
    const thick: [number, number] = front > 0 ? [s - 0.8, s] : [s, s + 0.8];
    const open = mouths(f, s);
    let from = east;
    for (const m of [...open, { from: west, to: west, top: 0 }]) {
      // A pier, from below the street to the top of the wall.
      if (m.from > from) {
        kit.box(look.brick, thick, [from, m.from], [H.foot, H.parapet], 4);
        // The same pier from inside, in the shade of the roof.
        kit.cross(look.brick, front > 0 ? thick[0] - 0.02 : thick[1] + 0.02, [from, m.from], [-1, H.deck], -front as 1 | -1, [from / 4, 0, m.from / 4, 2], SHADE.wall);
      }
      if (m.to > m.from) {
        // Over a mouth: the girder, with brick above it. Lower mouths have a wall of brick over them.
        const top = Math.max(m.top, H.beam);
        if (m.top < H.beam) kit.box(look.brick, thick, [m.from, m.to], [m.top, top], 4);
        const mid = (thick[0] + thick[1]) / 2;
        girder(kit, look, [mid, m.from, top], [mid, m.to, top], 1, 0.8, 0xffffff);
        kit.box(look.brick, thick, [m.from, m.to], [top + 1, H.parapet], 4);
        // Below the rails, where the hall is a bridge.
        if (front > 0) kit.box(look.stone, thick, [m.from, m.to], [H.foot, -0.98], 4.8);
      }
      from = m.to;
    }
    kit.floor(look.stone, thick, [east, west], H.parapet + 0.01, 1, [0, 0, 16, 0.2]);
    yield;
  }
}

export { STREET };
