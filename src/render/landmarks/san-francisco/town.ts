import type { Making } from '../../geometry';
import { Kit, meshes } from './kit';
import { HUE, type Look } from './look';
import { BLOCK, FOOT, OFFICE, TOWER, TRAM } from './plan';
import type { Site } from './site';

const corners = (u: [number, number], v: [number, number], out = 0): [number, number][] => [[u[0] - out, v[0] - out], [u[1] + out, v[0] - out], [u[1] + out, v[1] + out], [u[0] - out, v[1] + out]];

/**
 * The block of flats across 4th Street, which a train sees straight ahead: a white bar of eight floors on a dark
 * base, a taller corner of glass at King Street and a beige tower behind. The map gives the whole block one height;
 * its fronts here are our own, in the manner of the real ones.
 */
export function* block(site: Site, look: Look): Making {
  const kit = new Kit(site.level);
  const tints = { white: 0xffffff, glass: 0x7f97a6, beige: 0xe0cfae };
  for (const { u, v, top, kind } of BLOCK) {
    const outline = corners(u, v);
    // Two floors of shops and glass below, dark.
    kit.ring(look.flats, outline, [FOOT + 0.2, FOOT + 6.6], 0x596169, { bay: 4, storey: 3.2 });
    // Whole storeys above that, as near to its height above the street as they come, and the parapet and the roof on top of them.
    const walls = FOOT + 6.6 + Math.round((top - 6.6) / 3.2) * 3.2;
    kit.ring(look.flats, outline, [FOOT + 6.6, walls], tints[kind], { bay: 4, storey: 3.2 });
    kit.ring(look.plain, corners(u, v, 0.15), [walls - 0.4, walls + 0.7], kind === 'glass' ? 0xcbbf9f : HUE.pale);
    kit.flat(look.plain, outline, walls + 0.3, HUE.tar);
    yield;
  }
  yield* meshes(kit, 'San Francisco flats across 4th Street');
}

/** What the cameras may not look through there */
export const TOWN = [...BLOCK.map(({ u, v, top }) => ({ u, v, h: [FOOT, FOOT + top + 1] as [number, number], at: [64, 0] as [number, number] })),
  { u: TOWER.u, v: TOWER.v, h: [-2, TOWER.roof] as [number, number], at: [TOWER.u[0], TOWER.v[0]] as [number, number] },
  { u: OFFICE.u, v: OFFICE.v, h: [-2, OFFICE.top] as [number, number], at: [TOWER.u[0], TOWER.v[0]] as [number, number] }];

/** The yard tower beside the throat: a shaft of beige ribbed sheet, a cab of glass that stands out on all sides under a flat white roof, and the long office at its foot. */
export function* tower(site: Site, look: Look): Making {
  const kit = new Kit(site.levelAt(TOWER.u[0], TOWER.v[0]));
  const { u, v, shaft, sill, glass, roof, out } = TOWER;
  kit.ring(look.ribs, corners(u, v), [-2, shaft], HUE.beige, { tile: 1.2 });
  kit.floor(look.plain, [u[0] - out, u[1] + out], [v[0] - out, v[1] + out], shaft, -1, HUE.pale);
  kit.ring(look.plain, corners(u, v, out), [shaft, sill], HUE.white);
  kit.ring(look.plain, corners(u, v, out - 0.05), [sill, glass], HUE.glassDark);
  // Posts at the corners of the glass, and one in the middle of each side.
  for (const [a, b] of corners(u, v, out)) kit.box(look.plain, [a - 0.09, a + 0.09], [b - 0.09, b + 0.09], [sill, glass], HUE.white);
  for (const a of [(u[0] + u[1]) / 2]) for (const b of [v[0] - out, v[1] + out]) kit.box(look.plain, [a - 0.06, a + 0.06], [b - 0.06, b + 0.06], [sill, glass], HUE.white);
  for (const b of [(v[0] + v[1]) / 2]) for (const a of [u[0] - out, u[1] + out]) kit.box(look.plain, [a - 0.06, a + 0.06], [b - 0.06, b + 0.06], [sill, glass], HUE.white);
  kit.box(look.plain, [u[0] - out - 0.6, u[1] + out + 0.6], [v[0] - out - 0.6, v[1] + out + 0.6], [glass, roof], HUE.white);
  // Rust runs down the edge of the roof.
  kit.ring(look.ribs, corners(u, v, out + 0.62), [glass + 0.05, roof - 0.05], 0xd9d2c0, { tile: 0.6 });
  yield;
  kit.ring(look.ribs, corners(OFFICE.u, OFFICE.v), [-2, OFFICE.top], HUE.beige, { tile: 1.2 });
  kit.box(look.plain, [OFFICE.u[0] - 0.4, OFFICE.u[1] + 0.4], [OFFICE.v[0] - 0.4, OFFICE.v[1] + 0.4], [OFFICE.top, OFFICE.top + 0.25], HUE.white);
  // Doors and a window towards the tracks.
  for (const a of [OFFICE.u[0] + 9, OFFICE.u[0] + 21]) kit.wall(look.plain, [a, a + 1.8], OFFICE.v[0] - 0.02, [-1, 1.2], -1, HUE.pale);
  kit.wall(look.plain, [OFFICE.u[0] + 13, OFFICE.u[0] + 15], OFFICE.v[0] - 0.02, [0, 1.2], -1, HUE.glassDark);
  yield* meshes(kit, 'San Francisco yard tower');
}

/**
 * The tram stop in the middle of King Street, seen across the last tracks: a platform with three shelters and the masts of
 * its wires. Plain shapes; no tram comes.
 */
export function* tram(site: Site, look: Look): Making {
  const kit = new Kit(site.level);
  const { u, v, top, shelters, roof } = TRAM;
  kit.box(look.plain, u, v, [FOOT, top], HUE.concrete);
  // A ramp down to the street at either end.
  for (const [a, b] of [[u[0], u[0] - 9], [u[1], u[1] + 9]]) {
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    kit.quad(look.plain, [lo, v[0], a < b ? top : FOOT], [hi, v[0], a < b ? FOOT : top], [hi, v[1], a < b ? FOOT : top], [lo, v[1], a < b ? top : FOOT], HUE.concrete);
    // Its sides, seen from either way.
    for (const o of v) for (const [p, q] of [[a, b], [b, a]]) kit.tri(look.plain, [p, o, FOOT], [q, o, FOOT], [a, o, top], HUE.concrete);
  }
  // A yellow edge towards each track.
  for (const o of [v[0], v[1]]) kit.floor(look.plain, u, o < -59 ? [o + 0.05, o + 0.5] : [o - 0.5, o - 0.05], top + 0.02, 1, HUE.step);
  const mid = (v[0] + v[1]) / 2;
  for (const [a, b] of shelters) {
    kit.box(look.plain, [a, b], [v[0] + 0.25, v[1] - 0.25], [top + roof, top + roof + 0.12], HUE.pale);
    kit.box(look.plain, [a + 0.1, b - 0.1], [mid - 0.1, mid + 0.1], [top + roof - 0.22, top + roof], HUE.steel);
    const n = Math.max(Math.round((b - a) / 5.5), 1);
    for (let i = 0; i <= n; i++) {
      const o = a + 0.4 + ((b - a - 0.8) * i) / n;
      kit.box(look.plain, [o - 0.07, o + 0.07], [mid - 0.07, mid + 0.07], [top, top + roof - 0.22], HUE.steel);
      kit.bar(look.plain, [o, v[0] + 0.35, top + roof - 0.04], [o, v[1] - 0.35, top + roof - 0.04], 0.07, HUE.steel);
    }
    // A pane of glass behind the seats, at the middle.
    kit.box(look.plain, [a + 1.5, Math.min(a + 7, b - 1.5)], [mid - 0.03, mid + 0.03], [top + 0.25, top + 2.0], HUE.glassDark);
  }
  yield;
  // Masts with an arm over each track of the tram, every 30 m or so.
  for (let o = u[0] + 4; o < u[1]; o += 31) {
    kit.box(look.plain, [o - 0.11, o + 0.11], [mid - 0.11, mid + 0.11], [top, top + 7.6], HUE.zinc);
    kit.bar(look.plain, [o, v[0] - 2.4, top + 6.4], [o, v[1] + 2.4, top + 6.4], 0.08, HUE.zinc);
  }
  yield* meshes(kit, 'San Francisco tram stop');
}
