import * as THREE from 'three';
import type { Making } from '../../geometry';
import type { Look } from './look';
import { EDGE } from './paint';
import { at, TURN, BAY, bayAt, BAYS, LEVEL, Mass, PLAN, POSTS, type Line, type Tracks } from './site';

/** Where the upper tracks stand on bridges over the lower ones, and the platforms with them */
const SPAN = [-32, 85] as const;
/** Size of a pillar on the island platform, along and across; the posters hang on its long sides */
export const PILLAR = { along: 1.7, across: 0.8, v: 12 };
/** The columns between tracks B and 3 */
export const COLUMN = { size: 0.9, v: 24.2 };

/** Where a pillar and a column stand in line with the piers of the walls: `u` */
export const LINES = [PLAN.face + 0.6, ...POSTS, ...Array.from({ length: BAYS + 1 }, (_, k) => bayAt(k)).filter((u) => u < PLAN.end - 1)];

/** An upper platform: its two long edges, and whether a track runs along each. */
export interface Deck { name: 'south' | 'island' | 'north'; low: (u: number) => number; high: (u: number) => number; tracks: [boolean, boolean] }

export function decksOf(t: Tracks): Deck[] {
  const { edge, south, north, wall } = PLAN;
  const off = (l: Line, by: number) => (u: number) => l(u).v + by;
  return [
    { name: 'south', low: () => south + wall, high: off(t.two, -edge), tracks: [false, true] },
    { name: 'island', low: off(t.a, edge), high: off(t.b, -edge), tracks: [true, true] },
    { name: 'north', low: off(t.three, edge), high: () => north - wall, tracks: [true, false] },
  ];
}

/** Height of the upper platforms at `u`. */
export const topOf = (t: Tracks) => (u: number) => t.two(u).z + t.platform;

/** The upper level: three platforms, the walls and ceiling of the hall they stand in, and what holds it all up. */
export function* upper(look: Look, t: Tracks): Making {
  const { west, east, face, end, south, north, wall, cross } = PLAN;
  const { ground, soffit } = LEVEL;
  const [slab, strip, body, hall, rooms, ceiling, walk] = Array.from({ length: 7 }, () => new Mass());
  const top = topOf(t);
  const STEP = 4;
  const us = Array.from({ length: Math.round((east - west) / STEP) + 1 }, (_, i) => west + i * STEP);

  for (const d of decksOf(t)) {
    for (let i = 0; i + 1 < us.length; i++) {
      const [a, b] = [us[i], us[i + 1]];
      const [za, zb] = [top(a), top(b)];
      const [la, lb, ha, hb] = [d.low(a), d.low(b), d.high(a), d.high(b)];
      slab.quad(at(a, la, za), at(b, lb, zb), at(b, hb, zb), at(a, ha, za), [a / 2.4, la / 2.4, b / 2.4, ha / 2.4]);
      // The yellow edge and its words, read from the platform.
      const lift = 0.015;
      if (d.tracks[0]) strip.quad(at(b, lb + EDGE, zb + lift), at(a, la + EDGE, za + lift), at(a, la, za + lift), at(b, lb, zb + lift), [-b / 9.6, 0, -a / 9.6, 1]);
      if (d.tracks[1]) strip.quad(at(a, ha - EDGE, za + lift), at(b, hb - EDGE, zb + lift), at(b, hb, zb + lift), at(a, ha, za + lift), [a / 9.6, 0, b / 9.6, 1]);
      // Its sides: down to the ground, or only as deep as the slab where it bridges the lower tracks.
      const bridged = a >= SPAN[0] && b <= SPAN[1];
      const foot = (track: boolean) => (bridged ? za - 1.35 : track ? za - 2.3 : ground);
      body.wall([a, la], [b, lb], foot(d.tracks[0]), za);
      body.wall([b, hb], [a, ha], foot(d.tracks[1]), za);
      if (bridged) body.quad(at(a, ha, za - 1.35), at(b, hb, zb - 1.35), at(b, lb, zb - 1.35), at(a, la, za - 1.35));
    }
    for (const [u, turn] of [[west, 1], [east, -1]]) {
      const [l, h] = [d.low(u), d.high(u)];
      if (turn > 0) body.wall([u, h], [u, l], ground, top(u));
      else body.wall([u, l], [u, h], ground, top(u));
    }
    // Piers under it, where it is a bridge.
    for (const u of [-12, 7, 26.5, 46, 65.5]) {
      const [l, h] = [d.low(u) + 0.5, d.high(u) - 0.5];
      body.box(u - 0.6, u + 0.6, l, h, ground, top(u) - 1.35, 3);
    }
    yield;
  }

  // Inside the building. The ceiling is as high as the wires need.
  ceiling.flat([[face, south + wall], [end, south + wall], [end, north - wall], [face, north - wall]], soffit, false, 2.4);
  // Under the cross arm, the long walls are the fronts of the waiting rooms.
  const front = top(50) + 5.3;
  rooms.bays([cross[1], south + wall], [cross[0], south + wall], top(50), front, 10.3);
  rooms.bays([cross[0], north - wall], [cross[1], north - wall], top(50), front, 10.3);
  hall.wall([cross[1], south + wall], [cross[0], south + wall], front, soffit);
  hall.wall([cross[0], north - wall], [cross[1], north - wall], front, soffit);
  yield;

  // Pillars on the island platform and columns between tracks B and 3, in line with the piers of the walls.
  for (const u of LINES) {
    const z = top(u);
    const deep = u > SPAN[0] && u < SPAN[1] ? ground : z - 2.5;
    hall.box(u - PILLAR.along / 2, u + PILLAR.along / 2, PILLAR.v - PILLAR.across / 2, PILLAR.v + PILLAR.across / 2, deep, soffit, 4.8);
    // A dark base, where shoes and bags have been.
    body.paint(0x6e5148).box(u - PILLAR.along / 2 - 0.04, u + PILLAR.along / 2 + 0.04, PILLAR.v - PILLAR.across / 2 - 0.04, PILLAR.v + PILLAR.across / 2 + 0.04, z, z + 0.35, 3);
    body.paint(0xffffff);
    hall.box(u - COLUMN.size / 2, u + COLUMN.size / 2, COLUMN.v - COLUMN.size / 2, COLUMN.v + COLUMN.size / 2, deep, soffit, 4.8);
  }
  yield;

  // The walkway of steel grating between tracks B and 3.
  for (let i = 0; i + 1 < us.length; i++) {
    const [a, b] = [us[i], us[i + 1]];
    if (a < SPAN[1] || b > end + 2) continue;
    const z = t.three(a).z + 0.25;
    walk.quad(at(a, t.b(a).v + 2.1, z), at(b, t.b(b).v + 2.1, z), at(b, t.three(b).v - 2.1, z), at(a, t.three(a).v - 2.1, z), [a / 1.2, 0, b / 1.2, 4]);
  }
  yield;

  // Strip lights in rows along the ceiling.
  const light = new THREE.BoxGeometry(1.5, 0.07, 0.16);
  const lights: THREE.Matrix4[] = [];
  for (let u = face + 3; u < end - 1; u += BAY / 2) {
    for (const v of [-6.8, -3.6, 8.2, 15.8, 31.8, 35.4]) lights.push(new THREE.Matrix4().setPosition(at(u, v, soffit - 0.05)).multiply(new THREE.Matrix4().makeRotationY(TURN)));
  }
  const glow = new THREE.InstancedMesh(light, look.strip, lights.length);
  lights.forEach((m, i) => glow.setMatrixAt(i, m));
  glow.computeBoundingSphere();
  yield glow;

  for (const [mass, material] of [
    [slab, look.paving], [body, look.beton], [hall, look.inside], [rooms, look.waiting], [ceiling, look.ceiling], [walk, look.grating],
  ] as const) {
    if (!mass.empty) yield mass.mesh(material);
  }
  const lines2 = strip.mesh(look.edge, false);
  yield lines2;
}
