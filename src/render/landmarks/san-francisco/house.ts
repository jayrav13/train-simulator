import type { Making } from '../../geometry';
import { Kit, meshes, round } from './kit';
import { HUE, type Look } from './look';
import { write } from './letters';
import { FOOT, HOUSE, NAME, TOP } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** The two halves of the picture of the glass wall: a bay of glass, and one with doors. A little inside, so that neither shows in the other. */
const BAY = { glass: [0.004, 0, 0.496, 1], doors: [0.504, 0, 0.996, 1] } as const satisfies Record<string, [number, number, number, number]>;

/** What the cameras may not look through: the front part and the old one with its roof, as [u, v, from and to above the rails] */
export const SOLID: { u: [number, number]; v: [number, number]; h: [number, number] }[] = [
  { u: [HOUSE.front, HOUSE.back], v: HOUSE.v, h: [FOOT, HOUSE.roof[1]] },
  { u: [HOUSE.old.u[0], HOUSE.old.u[1] + HOUSE.old.out], v: [HOUSE.old.v[0] - HOUSE.old.out, HOUSE.old.v[1] + HOUSE.old.out], h: [FOOT, HOUSE.old.top] },
];

/**
 * The station of 1975 and its front of glass: yellow frames and red doors between pale green columns, under a roof of
 * sheet, across all twelve tracks. Behind it on the Townsend half the old part, of beige ribbed panels under a flat
 * roof that stands out far. It stands level, on a base of concrete down to the street.
 */
export function* house(site: Site, look: Look): Making {
  const kit = new Kit(site.level);
  const { front, back, v, glass, beam, roof, over, old, bays } = HOUSE;
  const wide = (v[1] - v[0]) / bays;
  const middles = Array.from({ length: 6 }, (_, k) => site.platform(k, 0)[0]);
  for (let i = 0; i < bays; i++) {
    const o: [number, number] = [v[0] + i * wide, v[0] + (i + 1) * wide];
    // Doors where a platform ends.
    const doors = middles.some((m) => m >= o[0] && m < o[1]);
    kit.cross(look.glass, front, o, [TOP - 0.12, glass], -1, undefined, doors ? BAY.doors : BAY.glass);
  }
  // A green beam over the glass, and a column at every bay.
  kit.box(look.plain, [front - 0.12, front + 0.12], v, [glass, beam], HUE.green);
  for (let i = 0; i <= bays; i++) {
    const o = v[0] + i * wide;
    round(kit, look.plain, [front - 0.42, o, TOP], [front - 0.42, o, beam], 0.14, HUE.green, 10);
    round(kit, look.plain, [front - 0.42, o, TOP], [front - 0.42, o, TOP + 0.28], 0.146, 0x93957c, 10);
    kit.bar(look.plain, [front - 0.42, o, beam + 0.02], [front - over + 0.05, o, roof[0] - 0.12], 0.1, HUE.green, 0.18);
  }
  yield;

  // The roof of sheet falls towards the platforms and stands out over the paving.
  const [u0, u1] = [front - over, back];
  const [o0, o1] = [v[0] - 0.4, v[1] + 0.4];
  kit.quad(look.ribs, [u0, o0, roof[0]], [u1, o0, roof[1]], [u1, o1, roof[1]], [u0, o1, roof[0]], HUE.sheet, [0, 0, (o1 - o0) / 1.2, 3], 1.2);
  kit.quad(look.ribs, [u1, o0, roof[1] - 0.1], [u0, o0, roof[0] - 0.1], [u0, o1, roof[0] - 0.1], [u1, o1, roof[1] - 0.1], HUE.cream, [0, 0, (o1 - o0) / 1.2, 3], 1.2);
  kit.box(look.plain, [u0 - 0.06, u0 + 0.02], [o0, o1], [roof[0] - 0.24, roof[0] + 0.03], HUE.green);
  // The name along its edge, on two rails that small posts hold up. Not known from the real one (#249).
  const name = { ...NAME, u: u0 + 0.1, h: roof[0] + NAME.clear };
  const half = write(kit, look.plain, 'SAN FRANCISCO', name) / 2;
  for (const h of [name.h + 0.14, name.h + NAME.high - 0.3]) kit.bar(look.plain, [name.u + NAME.deep + 0.03, name.v - half, h], [name.u + NAME.deep + 0.03, name.v + half, h], 0.06, HUE.greenDark);
  for (let i = 0; i <= 6; i++) {
    const o = name.v + half * (i / 3 - 1) * 0.97;
    kit.bar(look.plain, [name.u + NAME.deep + 0.09, o, roof[0]], [name.u + NAME.deep + 0.09, o, name.h + NAME.high - 0.27], 0.06, HUE.greenDark);
  }
  yield;
  // Its two ends, and its back where the corner square lies behind it: glass as well.
  for (const [o, face] of [[v[0], -1], [v[1], 1]] as const) {
    kit.wall(look.glass, [front, back], o, [TOP - 0.12, glass], face, undefined, [0.004, 0, 0.74, 1]);
    kit.wall(look.plain, [front, back], o, [glass, roof[1]], face, HUE.green);
  }
  const square = Math.round((old.v[0] - v[0]) / wide);
  for (let i = 0; i < square; i++) {
    const o: [number, number] = [v[0] + (i * (old.v[0] - v[0])) / square, v[0] + ((i + 1) * (old.v[0] - v[0])) / square];
    kit.cross(look.glass, back, o, [TOP - 0.12, glass], 1, undefined, i === 2 ? BAY.doors : BAY.glass);
  }
  kit.cross(look.plain, back, [v[0], old.v[0]], [glass, roof[1]], 1, HUE.green);
  yield;

  // The old part: ribbed panels, and a flat roof with a deep dark edge.
  const outline: [number, number][] = [[old.u[0], old.v[0]], [old.u[1], old.v[0]], [old.u[1], old.v[1]], [old.u[0], old.v[1]]];
  kit.ring(look.ribs, outline, [TOP, old.wall], HUE.beige, { tile: 1.2 });
  kit.box(look.plain, [old.u[0], old.u[1] + old.out], [old.v[0] - old.out, old.v[1] + old.out], [old.wall, old.top], HUE.fascia);
  kit.floor(look.plain, [old.u[0] + 0.3, old.u[1] + old.out - 0.3], [old.v[0] - old.out + 0.3, old.v[1] + old.out - 0.3], old.top + 0.02, 1, HUE.tar);
  // Square columns of concrete under its edge, towards 4th Street and Townsend Street.
  for (let o = old.v[0] - old.out + 0.6; o < old.v[1] + old.out; o += 7.3) kit.box(look.plain, [old.u[1] + old.out - 0.9, old.u[1] + old.out - 0.4], [o - 0.25, o + 0.25], [FOOT, old.wall], HUE.concrete);
  for (let u = old.u[0] + 3; u < old.u[1]; u += 7.3) kit.box(look.plain, [u - 0.25, u + 0.25], [old.v[1] + old.out - 0.9, old.v[1] + old.out - 0.4], [FOOT, old.wall], HUE.concrete);
  // The way in from 4th Street, and the name over it. The real one carries the name of the railroad.
  // Between two of the columns.
  const door = old.v[0] - old.out + 0.6 + 3.5 * 7.3;
  for (let i = -1; i <= 1; i++) kit.cross(look.glass, old.u[1] + 0.03, [door + i * wide - wide / 2, door + i * wide + wide / 2], [TOP, glass], 1, undefined, i ? BAY.glass : BAY.doors);
  kit.cross(look.sheet, old.u[1] + 0.05, [door - 3.3, door + 3.3], [glass + 0.15, glass + 0.69], 1, undefined, uv('station'));
  yield;

  // The base: the rails lie higher than the streets around, so everything stands on concrete.
  const base: [number, number][] = [[front, v[0]], [back, v[0]], [back, old.v[0]], [old.u[1], old.v[0]], [old.u[1], old.v[1]], [old.u[0], old.v[1]], [front, v[1]]];
  kit.ring(look.plain, base, [FOOT, TOP], HUE.concrete);
  // Three steps down to 4th Street, as wide as the way in.
  for (let i = 0; i < 4; i++) kit.box(look.plain, [old.u[1], old.u[1] + 0.5 + i * 0.4], [door - 9, door + 9], [FOOT, TOP - i * 0.22], HUE.pale);
  yield* meshes(kit, 'San Francisco station', [look.sheet]);
}
