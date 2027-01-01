import * as THREE from 'three';
import type { Making } from '../../geometry';
import type { Look } from './look';
import { TALL } from './paint';
import { at, BAY, bayAt, BAYS, LEVEL, Mass, PLAN, POSTS } from './site';

/** Openings of the band at platform level: how high the wall below them stands above the platform, and how high they are */
export const [SILL, OPENING] = [1, 3.5];
/** Half the width of a pier between two openings */
export const PIER = 1.3;
/** The entrance from the bus side, and the clock tower at its corner */
export const ENTRANCE = { u: [PLAN.cross[1], PLAN.cross[1] + BAY + PIER] as const, v: -44, top: 17.6 };
export const TOWER = { u: [86.4, 94.4] as const, v: [-52, -44] as const, shaft: 29.6, clock: 32.3, top: 35, cap: 38.6 };

/** What is solid, for the cameras: outline in station axes, and from which height to which. `roof` is what stands
 *  over the tracks, with the walls and wings that hang from it: the chase camera goes in below that with the train. */
export const SOLIDS: { p: [number, number][]; z: number; top: number; roof?: boolean }[] = (() => {
  const box = (u0: number, u1: number, v0: number, v1: number, z: number, top: number) => ({ p: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as [number, number][], z, top });
  const { face, end, south, north, wall, cross, wings, rotunda: [cu, cv, half] } = PLAN;
  return [
    { ...box(face, end, south, north, LEVEL.soffit, LEVEL.ridge), roof: true },
    { ...box(face, end, south, south + wall, 10.8, LEVEL.soffit), roof: true },
    { ...box(face, end, north - wall, north, 10.8, LEVEL.soffit), roof: true },
    { ...box(cross[0], cross[1], wings[0], south + wall, LEVEL.wing, LEVEL.cross), roof: true },
    { ...box(cross[0], cross[1], north - wall, wings[1], LEVEL.wing, LEVEL.cross), roof: true },
    { ...box(cu - half, cu + half, cv - half, cv + half, LEVEL.cross, LEVEL.sky), roof: true },
    box(ENTRANCE.u[0], ENTRANCE.u[1], ENTRANCE.v, south, LEVEL.ground, ENTRANCE.top),
    box(TOWER.u[0], TOWER.u[1], TOWER.v[0], TOWER.v[1], LEVEL.ground, TOWER.cap),
  ];
})();

/** The building from outside: walls, roofs, the rotunda and the clock tower. `platform` is the height of the upper platforms. */
export function* shell(look: Look, platform: number): Making {
  const { face, end, south, north, wall, cross, wings, rotunda: [cu, cv, half] } = PLAN;
  const { ground, soffit, eaves, ridge, wing } = LEVEL;
  const [plain, pink, arm, tall, roof, glass, under, tower, flatRoof] = Array.from({ length: 9 }, () => new Mass());
  const [sill, lintel] = [platform + SILL, platform + SILL + OPENING];
  const mid = (south + north) / 2;

  // The long arm above the platforms: a row of arched windows on either side.
  arm.bays([face, south], [cross[0], south], soffit, eaves, BAY);
  arm.bays([cross[1], south], [end, south], soffit, eaves, BAY);
  arm.bays([end, north], [cross[1], north], soffit, eaves, BAY);
  arm.bays([cross[0], north], [face, north], soffit, eaves, BAY);
  // Its ends, over the mouths that the trains run through.
  plain.wall([face, north], [face, south], soffit, eaves);
  plain.wall([end, south], [end, north], soffit, eaves);
  yield;

  // The band of square openings at platform level, and the wall down to the ground below it.
  const band = (u0: number, u1: number, piers: number[], v: number, inward: number) => {
    const [v0, v1] = [Math.min(v, v + inward * wall), Math.max(v, v + inward * wall)];
    pink.box(u0, u1, v0, v1, ground, 4.6, 4.8);
    plain.box(u0, u1, v0, v1, 4.6, sill, 4.8);
    plain.box(u0, u1, v0, v1, lintel, soffit, 4.8);
    for (const p of piers) plain.box(Math.max(p - PIER, u0), Math.min(p + PIER, u1), v0, v1, sill, lintel, 4.8);
  };
  const piers = Array.from({ length: BAYS + 1 }, (_, k) => bayAt(k));
  // The first bay on the south side is the entrance from the buses, and has no opening.
  band(cross[1], end, [cross[1] + BAY / 2, ...piers], south, 1);
  band(cross[1], end, piers, north, -1);
  const first = [face, (face + cross[0]) / 2, cross[0]];
  band(face, cross[0], first, south, 1);
  band(face, cross[0], first, north, -1);
  yield;

  // The hipped roof of the long arm.
  const over = 0.9;
  const e = { u0: face - over, u1: end + over, v0: south - over, v1: north + over };
  const run = (north - south) / 2 + over;
  const [r0, r1] = [at(e.u0 + run, mid, ridge), at(e.u1 - run, mid, ridge)];
  roof.quad(at(e.u0, e.v0, eaves), at(e.u1, e.v0, eaves), r1, r0);
  roof.quad(at(e.u1, e.v1, eaves), at(e.u0, e.v1, eaves), r0, r1);
  roof.tri(at(e.u1, e.v0, eaves), at(e.u1, e.v1, eaves), r1, [0, 0, 24, 0, 12, 12]);
  roof.tri(at(e.u0, e.v1, eaves), at(e.u0, e.v0, eaves), r0, [0, 0, 24, 0, 12, 12]);
  // Eaves: a pale band under the edge of the roof.
  plain.paint(0xf1e8d2);
  plain.box(e.u0, e.u1, e.v0, south, eaves - 0.35, eaves);
  plain.box(e.u0, e.u1, north, e.v1, eaves - 0.35, eaves);
  plain.box(e.u0, face, south, north, eaves - 0.35, eaves);
  plain.box(end, e.u1, south, north, eaves - 0.35, eaves);
  plain.paint(0xffffff);
  yield;

  // The cross arm: two wings on stilts over the lower platforms, and its top across the long arm.
  const share = (z: number) => (z - wing) / TALL;
  const top = LEVEL.cross;
  const wingWalls = (v0: number, v1: number) => {
    tall.bays([cross[0], v1], [cross[0], v0], wing, top, 8.6);
    tall.bays([cross[1], v0], [cross[1], v1], wing, top, 8.6);
  };
  wingWalls(wings[0], south);
  wingWalls(north, wings[1]);
  tall.bays([cross[0], wings[0]], [cross[1], wings[0]], wing, top, 8.6);
  tall.bays([cross[1], wings[1]], [cross[0], wings[1]], wing, top, 8.6);
  // Above the roof of the long arm it shows on both sides.
  for (const [u, a, b] of [[cross[0], north, south], [cross[1], south, north]]) tall.bays([u, a], [u, b], eaves - 0.4, top, 8.6, share(eaves - 0.4), 1);
  under.flat([[cross[0], wings[0]], [cross[1], wings[0]], [cross[1], south + wall], [cross[0], south + wall]], wing, false);
  under.flat([[cross[0], north - wall], [cross[1], north - wall], [cross[1], wings[1]], [cross[0], wings[1]]], wing, false);
  // Its flat roof, behind a parapet.
  flatRoof.paint(0xb9b6ad);
  flatRoof.flat([[cross[0], wings[0]], [cross[1], wings[0]], [cross[1], wings[1]], [cross[0], wings[1]]], top - 0.5);
  plain.paint(0xf1e8d2);
  for (const [u0, u1, v0, v1] of [
    [cross[0], cross[1], wings[0], wings[0] + 0.5], [cross[0], cross[1], wings[1] - 0.5, wings[1]],
    [cross[0], cross[0] + 0.5, wings[0], wings[1]], [cross[1] - 0.5, cross[1], wings[0], wings[1]],
  ]) plain.box(u0, u1, v0, v1, top - 0.5, top + 0.12);
  plain.paint(0xffffff);
  yield;

  // Stilts under the wings. Those that stand on the lower platforms are placed between the tracks.
  under.paint(0xffffff);
  for (const u of [cross[0] + 2.2, POSTS[2], POSTS[3], cross[1] - 2.2]) {
    for (const v of [-50.4, -38, -25.6, -13.2, 42.6, 53.4, 64.2]) under.box(u - 0.55, u + 0.55, v - 0.55, v + 0.55, ground, wing, 3);
  }
  yield;

  // The rotunda: a square drum, a metal roof with a glazed gable on each side, and the skylight.
  const side = (k: number) => {
    const [nu, nv] = [[0, -1], [1, 0], [0, 1], [-1, 0]][k];
    // Along the wall, with the outside on the right.
    const [tu, tv] = [-nv, nu];
    return (x: number, d: number, z: number) => at(cu + tu * x + nu * d, cv + tv * x + nv * d, z);
  };
  const { drum, cap, sky } = LEVEL;
  const [wide, apex, lip] = [10.5, cap - 1, half + 1];
  const pitch = (cap - drum) / (lip - 8.6);
  for (let k = 0; k < 4; k++) {
    const p = side(k);
    const base = top - 0.5;
    plain.quad(p(-half, half, base), p(-wide, half, base), p(-wide, half, drum), p(-half, half, drum), [0, 0, (half - wide) / 4.8, (drum - base) / 4.8]);
    plain.quad(p(wide, half, base), p(half, half, base), p(half, half, drum), p(wide, half, drum), [0, 0, (half - wide) / 4.8, (drum - base) / 4.8]);
    plain.quad(p(-wide, half, base), p(wide, half, base), p(wide, half, base + 1.1), p(-wide, half, base + 1.1), [0, 0, (2 * wide) / 4.8, 1.1 / 4.8]);
    // The glazed gable, flush with the wall.
    const g = (x: number, z: number) => [(x + wide) / 2.4, (z - base) / 2.4];
    glass.quad(p(-wide, half, base + 1.1), p(wide, half, base + 1.1), p(wide, half, drum), p(-wide, half, drum), [0, g(0, base + 1.1)[1], (2 * wide) / 2.4, g(0, drum)[1]]);
    glass.tri(p(-wide, half, drum), p(wide, half, drum), p(0, half, apex), [...g(-wide, drum), ...g(wide, drum), ...g(0, apex)]);
    // The roof: a pyramid with its top cut off.
    roof.quad(p(-lip, lip, drum), p(lip, lip, drum), p(8.6, 8.6, cap), p(-8.6, 8.6, cap), [0, 0, lip / 1.2, 5]);
    // The little roof over the gable runs back into it.
    const back = lip - (apex - drum) / pitch;
    const eave = wide + 0.7;
    roof.tri(p(0, half + 0.5, apex), p(-eave, half + 0.5, drum - 0.25), p(0, back, apex), [0, 3, 4, 0, 0, 0]);
    roof.tri(p(0, half + 0.5, apex), p(0, back, apex), p(eave, half + 0.5, drum - 0.25), [0, 3, 0, 0, 4, 0]);
    // Curb and glass of the skylight.
    plain.quad(p(-8.6, 8.6, cap), p(8.6, 8.6, cap), p(8.6, 8.6, cap + 0.6), p(-8.6, 8.6, cap + 0.6), [0, 0, 3.6, 0.12]);
    glass.tri(p(-8.6, 8.6, cap + 0.6), p(8.6, 8.6, cap + 0.6), p(0, 0, sky), [0, 0, 7, 0, 3.5, 4.5]);
  }
  yield;

  // The entrance from the bus side, and the clock tower at its corner.
  const [eu0, eu1] = ENTRANCE.u;
  pink.ring([[eu0, ENTRANCE.v], [eu1, ENTRANCE.v], [eu1, south], [eu0, south]], ground, 4.6);
  plain.ring([[eu0, ENTRANCE.v], [eu1, ENTRANCE.v], [eu1, south], [eu0, south]], 4.6, ENTRANCE.top);
  flatRoof.flat([[eu0, ENTRANCE.v], [eu1, ENTRANCE.v], [eu1, south], [eu0, south]], ENTRANCE.top - 0.4);
  const [tu0, tu1] = TOWER.u;
  const [tv0, tv1] = TOWER.v;
  const square = (grow: number): [number, number][] => [[tu0 - grow, tv0 - grow], [tu1 + grow, tv0 - grow], [tu1 + grow, tv1 + grow], [tu0 - grow, tv1 + grow]];
  pink.ring(square(0.15), ground, 4.6);
  for (const [a, b] of square(0).map((q, i, all) => [q, all[(i + 1) % 4]])) tower.wall(a, b, 4.6, TOWER.shaft, [0, 0, 1, (TOWER.shaft - 4.6) / 12]);
  plain.paint(0xf1e8d2);
  plain.box(tu0 - 0.5, tu1 + 0.5, tv0 - 0.5, tv1 + 0.5, TOWER.shaft, TOWER.shaft + 0.7);
  plain.box(tu0 - 0.7, tu1 + 0.7, tv0 - 0.7, tv1 + 0.7, TOWER.top - 0.7, TOWER.top);
  plain.paint(0xffffff);
  plain.ring(square(0), TOWER.shaft + 0.7, TOWER.top - 0.7);
  const tip = at((tu0 + tu1) / 2, (tv0 + tv1) / 2, TOWER.cap);
  square(0.7).forEach((q, i, all) => {
    const n = all[(i + 1) % 4];
    roof.tri(at(q[0], q[1], TOWER.top), at(n[0], n[1], TOWER.top), tip, [0, 0, 4, 0, 2, 3]);
  });
  yield;

  for (const [mass, material] of [
    [plain, look.precast], [pink, look.pink], [arm, look.arm], [tall, look.cross], [tower, look.tower], [roof, look.roof], [flatRoof, look.flatRoof], [under, look.beton],
  ] as const) {
    if (!mass.empty) yield mass.mesh(material);
  }
  const panes = glass.mesh(look.glass, false);
  panes.renderOrder = 2;
  yield panes;
}

/** Where the hands of the tower's clocks turn: middle of each face, and the way it looks. */
export const CLOCKS = [0, 1, 2, 3].map((k) => {
  const [nu, nv] = [[0, -1], [1, 0], [0, 1], [-1, 0]][k];
  const [cu, cv] = [(TOWER.u[0] + TOWER.u[1]) / 2, (TOWER.v[0] + TOWER.v[1]) / 2];
  return { u: cu + nu * 4.06, v: cv + nv * 4.06, z: (TOWER.shaft + 0.7 + TOWER.top - 0.7) / 2, turn: Math.atan2(nv, nu) + Math.PI / 2, facing: new THREE.Vector2(nu, nv) };
});
