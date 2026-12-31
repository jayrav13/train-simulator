import type { Making } from '../../geometry';
import type { Kit } from './kit';
import { room } from './layout';
import type { RGB } from './lamps';
import { plain, strip, type Painter } from './painter';
import { BAY, BOX, EAST, FAN, H, LOW, PORTALS, SLOT, WALLS } from './plan';
import { Site, type P } from './site';

/** The tunnels from New Jersey, as tunnels.ts makes them: half their width, where the arch springs, and its top, m */
const [TUBE, SPRING, CROWN] = [2.7, 3.9, 7.2];
/** The opening in the wall where they end is this much smaller, and its collar reaches this far into them, m */
const [LIP, COLLAR] = [0.1, 2];
/** The tunnel between them and the fan is a box, this high */
const ROOF = 7.3;
/** The tunnels to Long Island behind the east wall: how high, and how far they are made */
const [MOUTH, DEEP] = [5, 16];

const DIRT: RGB = [0.2, 0.175, 0.15];
const SOOT: RGB = [0.19, 0.175, 0.15];
const BLACK: RGB = [0.11, 0.1, 0.09];
const CONCRETE: RGB = [0.75, 0.75, 0.75];
const VOID: RGB = [0.012, 0.012, 0.014];

/**
 * Places along the station from one to another: every `step`, and at each of `breaks`, where the walls jump.
 * Pieces of floor and ceiling meet exactly there: with the smallest gap between them, daylight shows as a bright line.
 */
export function cuts(from: number, to: number, step: number, breaks: number[] = []): number[] {
  const at = [from, to, ...new Set(breaks.filter((b) => b > from && b < to))];
  for (let u = Math.ceil((from + 0.5) / step) * step; u < to - 0.5; u += step) if (at.every((b) => Math.abs(b - u) > 0.05)) at.push(u);
  return at.sort((a, b) => a - b);
}

/** A floor or ceiling between two lines across the station, each from one side to another, in `parts`. */
function sheet(p: Painter, u0: number, [a0, b0]: [number, number], u1: number, [a1, b1]: [number, number], h: number, up: boolean, tint: RGB, parts: number) {
  for (let j = 0; j < parts; j++) {
    const at = (u: number, a: number, b: number, k: number): P => [u, a + ((b - a) * k) / parts, h];
    const [a, b, c, d] = [at(u0, a0, b0, j), at(u0, a0, b0, j + 1), at(u1, a1, b1, j + 1), at(u1, a1, b1, j)];
    if (up) p.quad(a, d, c, b, plain(a, d, c, b), tint);
    else p.quad(a, b, c, d, plain(a, b, c, d), tint);
  }
}

/** A wall from one place to another, seen from the left of that way, with the picture of a wall or of rock on it. */
function wall(kit: Kit, fine: Painter, [au, av]: [number, number], [bu, bv]: [number, number], h0: number, h1: number, rock = 0, tint: RGB = [1, 1, 1]) {
  const length = Math.hypot(bu - au, bv - av);
  const parts = Math.max(Math.ceil(length / BAY), 1);
  const lifts = rock ? [h0, rock, h1] : [h0, (h0 + h1) / 2, h1];
  for (let i = 0; i < parts; i++) {
    const at = (k: number, h: number): P => [au + ((bu - au) * k) / parts, av + ((bv - av) * k) / parts, h];
    const [s0, s1] = [(length * i) / parts + au + av, (length * (i + 1)) / parts + au + av];
    lifts.slice(1).forEach((top, k) => {
      const low = lifts[k];
      const skin = rock && !k ? strip(kit.band.rock, s0, s1) : strip(kit.band.wall, s0, s1, (low - h0) / (h1 - h0), (top - h0) / (h1 - h0));
      // Anticlockwise from inside the room: the far end first.
      fine.quad(at(i + 1, low), at(i, low), at(i, top), at(i + 1, top), skin.map((x, n) => (n % 2 ? x : -x)) as typeof skin, tint);
    });
  }
}

/** The box tunnel from where the two tubes end to Tenth Avenue, where it opens into the yard. */
export function* box(kit: Kit): Making {
  const { site } = kit;
  const { rough, fine } = kit.painters();
  const us = cuts(site.start, FAN, 6);
  for (let i = 1; i < us.length; i++) {
    const [u0, u1] = [us[i - 1], us[i]];
    const [r0, r1] = [room(site, u0), room(site, u1)];
    sheet(rough, u0, r0, u1, r1, H.floor, true, DIRT, 3);
    sheet(rough, u0, r0, u1, r1, ROOF, false, SOOT, 3);
    wall(kit, fine, [u0, r0[0]], [u1, r1[0]], H.floor, ROOF, 0, [0.8, 0.8, 0.8]);
    wall(kit, fine, [u1, r1[1]], [u0, r0[1]], H.floor, ROOF, 0, [0.8, 0.8, 0.8]);
    if (i % 8 === 0) yield;
  }
  // The wall where the tubes end: between them, beside them and over their arches.
  const u = site.start;
  const [lo, hi] = room(site, u);
  const tubes = [lo + BOX, hi - BOX];
  const inner = room(site, u - COLLAR);
  const deeper = [inner[0] - lo, inner[1] - hi];
  const face = (a: [number, number], b: [number, number], c: [number, number], d: [number, number]) => {
    const q = ([v, h]: [number, number]): P => [u, v, h];
    // Seen from the east
    fine.quad(q(a), q(b), q(c), q(d), strip(kit.band.wall, a[0], b[0], 0.2, 0.9), [0.7, 0.7, 0.7]);
  };
  const open = TUBE - LIP;
  face([lo, H.floor], [tubes[0] - open, H.floor], [tubes[0] - open, ROOF], [lo, ROOF]);
  face([tubes[0] + open, H.floor], [tubes[1] - open, H.floor], [tubes[1] - open, ROOF], [tubes[0] + open, ROOF]);
  face([tubes[1] + open, H.floor], [hi, H.floor], [hi, ROOF], [tubes[1] + open, ROOF]);
  tubes.forEach((t, n) => {
    const arch = Array.from({ length: 13 }, (_, k): [number, number] => {
      const a = Math.PI * (1 - k / 12);
      return [t + Math.cos(a) * open, SPRING + (CROWN - LIP - SPRING) * Math.sin(a)];
    });
    for (let k = 1; k < arch.length; k++) face(arch[k - 1], arch[k], [arch[k][0], ROOF], [arch[k - 1][0], ROOF]);
    // The tubes end square to their own tracks and this wall does not, so a collar reaches into them and closes the gap.
    const edge: [number, number][] = [[t - open, H.floor], ...arch, [t + open, H.floor]];
    for (let k = 1; k < edge.length; k++) {
      const [[v0, h0], [v1, h1]] = [edge[k - 1], edge[k]];
      const [a, b, c, d]: P[] = [[u, v0, h0], [u, v1, h1], [u - COLLAR, v1 + deeper[n], h1], [u - COLLAR, v0 + deeper[n], h0]];
      fine.both(a, b, c, d, strip(kit.band.wall, 0, COLLAR, 0.4, 0.6), [0.7, 0.7, 0.7]);
    }
  });
  yield rough.mesh(kit.rough, true);
  yield fine.mesh(kit.fine, true);
}

/** The yard between Tenth and Ninth Avenues, where two tracks become more than twenty, under the decks of the buildings above. */
export function* yard(kit: Kit): Making {
  const { site } = kit;
  const { rough, fine } = kit.painters();
  const breaks = WALLS.map(([u]) => u);
  const us = cuts(FAN, LOW, BAY, breaks);
  for (let i = 1; i < us.length; i++) {
    const [u0, u1] = [us[i - 1], us[i]];
    // Just inside, as the walls may jump at either end.
    const [r0, r1] = [room(site, u0 + 0.001), room(site, u1 - 0.001)];
    const parts = Math.ceil((r0[1] - r0[0]) / 5);
    sheet(rough, u0, r0, u1, r1, H.floor, true, DIRT, parts);
    sheet(rough, u0, r0, u1, r1, H.deck, false, BLACK, Math.ceil(parts / 2));
    // Girders across, every other bay
    if (Math.round(u0 / BAY) % 2 === 0 && Math.abs(u0 / BAY - Math.round(u0 / BAY)) < 0.01) beam(kit, rough, fine, u0, r0[0], r0[1], H.girder, H.deck, 0.5, Math.ceil(parts / 2));
    if (i % 6 === 0) yield;
  }
  walls(kit, fine, (u) => u <= LOW, H.deck, 3.4);
  // Around the mouth of the box tunnel
  const [lo, hi] = room(site, FAN - 0.01);
  const [south, north] = room(site, FAN + 0.01);
  wall(kit, fine, [FAN, lo], [FAN, south], H.floor, H.deck, 3.4);
  wall(kit, fine, [FAN, north], [FAN, hi], H.floor, H.deck, 3.4);
  wall(kit, fine, [FAN, hi], [FAN, lo], ROOF, H.deck);
  // Where the low ceiling begins, at Ninth Avenue: the face of what stands on it, with gaps for our wires.
  header(kit, fine);
  yield rough.mesh(kit.rough, true);
  yield fine.mesh(kit.fine);
}

/** The walls of the wide room whose both ends are on one side of Ninth Avenue. Those that cross it are cut there. */
function walls(kit: Kit, fine: Painter, here: (u: number) => boolean, top: number, rock = 0) {
  WALLS.forEach((a, i) => {
    let b = WALLS[(i + 1) % WALLS.length];
    if (i === WALLS.length - 1) return; // the west wall, with the mouth of the tunnel
    let from = a;
    if ((a[0] - LOW) * (b[0] - LOW) < 0) {
      const cut: [number, number] = [LOW, a[1] + ((b[1] - a[1]) * (LOW - a[0])) / (b[0] - a[0])];
      if (here(a[0])) b = cut; else from = cut;
    } else if (!here((a[0] + b[0]) / 2)) return;
    if (from[0] === EAST && b[0] === EAST) return; // the east wall, with the tunnels to Long Island
    wall(kit, fine, from, b, H.floor, top, rock);
  });
}

/** A beam across the station at `u`, from one side to another: its underside and both faces. */
function beam(kit: Kit, rough: Painter, fine: Painter, u: number, from: number, to: number, h0: number, h1: number, wide: number, parts: number) {
  const [w, e] = [u - wide / 2, u + wide / 2];
  for (let j = 0; j < parts; j++) {
    const [a, b] = [from + ((to - from) * j) / parts, from + ((to - from) * (j + 1)) / parts];
    const under: P[] = [[w, a, h0], [w, b, h0], [e, b, h0], [e, a, h0]];
    rough.quad(under[0], under[1], under[2], under[3], plain(under[0], under[1], under[2], under[3]), [0.24, 0.215, 0.18]);
    fine.quad([w, b, h0], [w, a, h0], [w, a, h1], [w, b, h1], strip(kit.band.girder, b, a));
    fine.quad([e, a, h0], [e, b, h0], [e, b, h1], [e, a, h1], strip(kit.band.girder, a, b));
  }
}

/** The edges of the ceiling across the station at a place: wall, the slot over our northbound track, that over the southbound one, wall. */
function edges(site: Site, u: number): number[] {
  const [lo, hi] = room(site, u);
  const [n, s] = [Site.at(site.north, u), Site.at(site.south, u)];
  return [lo, n - SLOT, n + SLOT, s - SLOT, s + SLOT, hi].map((v) => Math.min(Math.max(v, lo), hi));
}

function header(kit: Kit, fine: Painter) {
  const e = edges(kit.site, LOW);
  for (let k = 0; k < 5; k++) {
    const low = k % 2 ? H.slot : H.beam;
    const parts = Math.max(Math.ceil((e[k + 1] - e[k]) / 6), 1);
    for (let j = 0; j < parts; j++) {
      const [a, b] = [e[k] + ((e[k + 1] - e[k]) * j) / parts, e[k] + ((e[k + 1] - e[k]) * (j + 1)) / parts];
      if (b - a > 0.01) fine.quad([LOW, b, low], [LOW, a, low], [LOW, a, H.deck], [LOW, b, H.deck], strip(kit.band.wall, b, a, 0.45, 0.95), [0.5, 0.5, 0.5]);
    }
  }
}

/** The station itself, from Ninth Avenue to the wall below Seventh: floor, walls, the low ceiling with its beams, and the tunnels that go on east. */
export function* hall(kit: Kit): Making {
  const { site } = kit;
  const breaks = WALLS.map(([u]) => u);
  const us = cuts(LOW, EAST, BAY / 2, breaks);
  let [rough, fine] = [kit.painters().rough, kit.painters().fine];
  let made = 0;
  for (let i = 1; i < us.length; i++) {
    const [u0, u1] = [us[i - 1], us[i]];
    const [r0, r1] = [room(site, u0 + 0.001), room(site, u1 - 0.001)];
    sheet(rough, u0, r0, u1, r1, H.floor, true, DIRT, Math.ceil((r0[1] - r0[0]) / 6));
    const [e0, e1] = [edges(site, u0 + 0.001), edges(site, u1 - 0.001)];
    const onGrid = Math.abs(u0 / (BAY / 2) - Math.round(u0 / (BAY / 2))) < 0.01;
    for (let k = 0; k < 5; k++) {
      const width = Math.max(e0[k + 1] - e0[k], e1[k + 1] - e1[k]);
      if (width < 0.02) continue;
      const parts = Math.max(Math.ceil(width / 7), 1);
      sheet(rough, u0, [e0[k], e0[k + 1]], u1, [e1[k], e1[k + 1]], k % 2 ? H.slot : H.slab, false, k % 2 ? VOID : SOOT, parts);
      if (k % 2 === 0 && onGrid && e0[k + 1] - e0[k] > 0.3) beam(kit, rough, fine, u0, e0[k], e0[k + 1], H.beam, H.slab, 0.36, parts);
    }
    // The sides of the slots are girders that run along the tracks.
    for (const k of [1, 2, 3, 4]) {
      if (e0[k] <= e0[0] + 0.01 || e0[k] >= e0[5] - 0.01) continue;
      const [a, b]: [P, P] = k % 2 ? [[u1, e1[k], H.beam], [u0, e0[k], H.beam]] : [[u0, e0[k], H.beam], [u1, e1[k], H.beam]];
      fine.quad(a, b, [b[0], b[1], H.slab], [a[0], a[1], H.slab], strip(kit.band.girder, a[0], b[0]));
      fine.quad([a[0], a[1], H.slab], [b[0], b[1], H.slab], [b[0], b[1], H.slot], [a[0], a[1], H.slot], strip(kit.band.white, 0, 1), VOID, true);
      // Their underside, a hand wide, and the face that looks away from the slot
      const out = k % 2 ? -0.3 : 0.3;
      const [c, d]: [P, P] = k % 2 ? [[u0, e0[k] + out, H.beam], [u1, e1[k] + out, H.beam]] : [[u1, e1[k] + out, H.beam], [u0, e0[k] + out, H.beam]];
      fine.quad(c, d, [d[0], d[1], H.slab], [c[0], c[1], H.slab], strip(kit.band.girder, c[0], d[0]));
      const under: P[] = k % 2 ? [[u0, e0[k] + out, H.beam], [u0, e0[k], H.beam], [u1, e1[k], H.beam], [u1, e1[k] + out, H.beam]] : [[u0, e0[k], H.beam], [u0, e0[k] + out, H.beam], [u1, e1[k] + out, H.beam], [u1, e1[k], H.beam]];
      rough.quad(under[0], under[1], under[2], under[3], plain(under[0], under[1], under[2], under[3]), [0.24, 0.215, 0.18]);
    }
    if (i % 4 === 0) yield;
    // In pieces, so that what is behind the camera is not drawn.
    if (++made % 40 === 0) {
      yield rough.mesh(kit.rough, true);
      yield fine.mesh(kit.fine);
      [rough, fine] = [kit.painters().rough, kit.painters().fine];
    }
  }
  walls(kit, fine, (u) => u >= LOW, H.slab);
  // The east wall, and the tunnels that go on below 32nd and 33rd Streets.
  let from = WALLS.find(([u]) => u === EAST)![1];
  const end = WALLS.findLast(([u]) => u === EAST)![1];
  for (const [a, b] of PORTALS) {
    wall(kit, fine, [EAST, from], [EAST, a], H.floor, H.slab);
    wall(kit, fine, [EAST, a], [EAST, b], MOUTH, H.slab);
    const [p, q, r, s]: [number, number][] = [[EAST, a], [EAST + DEEP, a], [EAST + DEEP, b], [EAST, b]];
    wall(kit, fine, p, q, H.floor, MOUTH, 0, [0.5, 0.5, 0.5]);
    wall(kit, fine, q, r, H.floor, MOUTH, 0, [0.3, 0.3, 0.3]);
    wall(kit, fine, r, s, H.floor, MOUTH, 0, [0.5, 0.5, 0.5]);
    sheet(rough, EAST, [a, b], EAST + DEEP, [a, b], H.floor, true, DIRT, 2);
    sheet(rough, EAST, [a, b], EAST + DEEP, [a, b], MOUTH, false, BLACK, 2);
    from = b;
  }
  wall(kit, fine, [EAST, from], [EAST, end], H.floor, H.slab);
  if (!rough.empty) yield rough.mesh(kit.rough, true);
  yield fine.mesh(kit.fine);
}

export { CONCRETE };
