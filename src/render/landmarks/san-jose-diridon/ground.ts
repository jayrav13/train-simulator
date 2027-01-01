import * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { BACK, PLATFORMS, TOP, WAY, WAYS, type Span } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** Ends of pieces of about `every` metres, with cuts where something begins or ends */
export function cuts([from, to]: Span, every: number, also: number[] = []): Span[] {
  const at = [from, ...also.filter((u) => u > from + 0.05 && u < to - 0.05), to].sort((a, b) => a - b);
  return at.slice(1).flatMap((b, i) => {
    const a = at[i];
    const n = Math.max(Math.round((b - a) / every), 1);
    return Array.from({ length: n }, (_, k): Span => [a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n]);
  });
}

/** Level surface between two edges that may bend, its picture laid on the ground rather than along the edges */
function sheet(kit: Kit, m: THREE.Material, [u0, u1]: Span, low: Span, high: Span, h: number, tint: THREE.ColorRepresentation, tile: number) {
  const on = kit.on(m, tint);
  const corner = (u: number, v: number) => kit.space(u, v, h);
  const [a, b, c, d]: [number, number][] = [[u0, low[0]], [u1, low[1]], [u1, high[1]], [u0, high[0]]];
  for (const three of [[a, b, c], [a, c, d]]) on.tri(corner(...three[0]), corner(...three[1]), corner(...three[2]), three.flatMap(([u, v]) => [u / tile, v / tile]));
}

export const way = (k: number) => WAYS.find((w) => w.platform === k);

/** Five low platforms: concrete in fields, an edge, the yellow strip and the line behind it, worn words, and the ways down to the subway. */
export function* platforms(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const [k, { u, tracks: [right] }] of PLATFORMS.entries()) {
    const w = way(k);
    const c = w ? site.middle(k, WAY.deep[0]) : 0;
    const also = [...(w ? [w.north, w.south, ...WAY.deep] : []), ...(right ? [] : BACK.map(([a]) => a))];
    for (const [a, b] of cuts(u, 6, also)) {
      const [[lo0, hi0], [lo1, hi1]] = [site.edges(k, a), site.edges(k, b)];
      const mid = (a + b) / 2;
      const open = w && ((mid > WAY.deep[1] && mid < w.north) || (mid < WAY.deep[0] && mid > w.south));
      const tint = k > 2 ? 0xd9d7d0 : k ? 0xffffff : 0xf2ead9;
      const inner = WAY.half - WAY.wall;
      if (open) {
        sheet(kit, look.paving, [a, b], [lo0, lo1], [c - inner, c - inner], TOP, tint, 6);
        sheet(kit, look.paving, [a, b], [c + inner, c + inner], [hi0, hi1], TOP, tint, 6);
      } else sheet(kit, look.paving, [a, b], [lo0, lo1], [hi0, hi1], TOP, tint, 6);
      // Towards each track: the face, a rim of concrete, domes, and the yellow line with a pale one beside it.
      for (const s of right ? [1, -1] : [-1]) {
        const e = (x: number): Span => (s > 0 ? [lo0 + x, lo1 + x] : [hi0 - x, hi1 - x]);
        const band = (m: THREE.Material, x: number, wide: number, h: number, colour: number, tile: number) => { const [p, q] = [e(x), e(x + wide)]; if (s > 0) sheet(kit, m, [a, b], p, q, h, colour, tile); else sheet(kit, m, [a, b], q, p, h, colour, tile); };
        const [p, q] = e(0);
        const face: P[] = s > 0 ? [[b, q, -1], [a, p, -1], [a, p, TOP], [b, q, TOP]] : [[a, p, -1], [b, q, -1], [b, q, TOP], [a, p, TOP]];
        // Seen from the track: on the right of the platform it faces right, and the other way round.
        if (s > 0) kit.quad(look.paving, face[1], face[0], face[3], face[2], 0x98948a, [a / 6, 0, b / 6, 0.2]);
        else kit.quad(look.paving, face[1], face[0], face[3], face[2], 0x98948a, [b / 6, 0, a / 6, 0.2]);
        const on = kit.on(look.domes, 0xffffff);
        const [d0, d1] = [e(0.06), e(0.66)];
        const at = (x: number, y: number) => kit.space(x, y, TOP + 0.022);
        if (s > 0) on.quad(at(a, d0[0]), at(b, d0[1]), at(b, d1[1]), at(a, d1[0]), [a / 0.6, 0, b / 0.6, 1]);
        else on.quad(at(a, d1[0]), at(b, d1[1]), at(b, d0[1]), at(a, d0[0]), [a / 0.6, 1, b / 0.6, 0]);
        band(look.paving, 0.92, 0.13, TOP + 0.02, 0xf0b23a, 6);
        band(look.paving, 1.12, 0.06, TOP + 0.02, 0xeeece4, 6);
      }
      if (!right) {
        // Away from the track the ground lies lower.
        kit.quad(look.paving, [a, lo0, mid > 130 ? -4 : -1.9], [b, lo1, mid > 130 ? -4 : -1.9], [b, lo1, TOP], [a, lo0, TOP], 0xa5a196);
      }
    }
    for (const [at, front] of [[u[0], -1], [u[1], 1]] as const) {
      const [lo, hi] = site.edges(k, at);
      kit.cross(look.paving, at, [lo, hi], [-1.2, TOP], front, 0x98948a);
      // Domes across the end, a little above those along the edges.
      const [a, b]: Span = front > 0 ? [at - 0.66, at - 0.06] : [at + 0.06, at + 0.66];
      kit.floor(look.domes, [a, b], [lo + 0.06, hi - 0.06], TOP + 0.042, 1, 0xffffff, [0, 0, 1, (hi - lo) / 0.6]);
    }
    // Words, read from the platform towards the track.
    for (const s of right ? [1, -1] : [-1]) for (let at = u[0] + 14; at < u[1] - 8; at += 29) {
      const [lo, hi] = [site.edges(k, at - 1.9), site.edges(k, at + 1.9)];
      const [p, q] = s > 0 ? [lo[0], hi[0]] : [lo[1], hi[1]];
      const h = TOP + 0.022;
      const pic = uv('words');
      if (s > 0) kit.quad(look.sheet, [at + 1.9, q + 1.95, h], [at - 1.9, p + 1.95, h], [at - 1.9, p + 1.32, h], [at + 1.9, q + 1.32, h], 0xffffff, pic);
      else kit.quad(look.sheet, [at - 1.9, p - 1.95, h], [at + 1.9, q - 1.95, h], [at + 1.9, q - 1.32, h], [at - 1.9, p - 1.32, h], 0xffffff, pic);
    }
    yield;
  }
  yield* ways(site, look, kit);
  yield* meshes(kit, 'San Jose platforms', [look.sheet, look.domes, look.paving]);
}

/** Walls with sunken fields around each way down; the floor goes as deep as the land lets it, and is dark there. */
function* ways(site: Site, look: Look, kit: Kit): Making {
  for (const { platform, north, south, steps } of WAYS) {
    const c = site.middle(platform, WAY.deep[0]);
    const { half, wall, high, floor } = WAY;
    const inner = half - wall;
    const top = TOP + high;
    for (const [deep, mouth, stair] of [[WAY.deep[1], north, false], [WAY.deep[0], south, steps]] as const) {
      const way = Math.sign(mouth - deep);
      const long = Math.abs(mouth - deep);
      const at = (d: number) => mouth - way * d;
      const order = (a: number, b: number): Span => (a < b ? [a, b] : [b, a]);
      const grey = (d: number, k = 1) => new THREE.Color().setScalar(Math.max((1 - (d / Math.min(long, 9.5)) * 1.02) * k, 0.02));
      const pieces = Math.round(long / 1.2);
      // How deep it is, so far from the mouth
      const depth = (d: number) => (stair ? floor : Math.max(TOP - d * 0.11, floor));
      if (stair) {
        const rise = (TOP - floor) / 5;
        for (let i = 0; i < 5; i++) {
          const [d0, d1] = [0.3 + i * 0.32, 0.3 + (i + 1) * 0.32];
          const h = TOP - rise * (i + 1);
          kit.cross(look.paving, at(d0), [c - inner, c + inner], [h, h + rise], -way as 1 | -1, grey(d0, 0.75));
          kit.floor(look.paving, order(at(d0), at(d1)), [c - inner, c + inner], h, 1, grey(d0 * 1.2));
          kit.floor(look.plain, order(at(d0), at(d0) - way * 0.05), [c - inner, c + inner], h + rise + 0.012, 1, HUE.yellow);
        }
        kit.floor(look.paving, order(at(0), at(0.3)), [c - inner, c + inner], TOP, 1);
      }
      for (let i = 0; i < pieces; i++) {
        const [d0, d1] = [(long * i) / pieces, (long * (i + 1)) / pieces];
        /** Behind the last step */
        const f0 = stair ? Math.max(d0, 1.85) : d0;
        const ground = order(at(f0), at(d1));
        const span = order(at(d0), at(d1));
        const [h0, h1] = way > 0 ? [depth(d1), depth(f0)] : [depth(f0), depth(d1)];
        if (f0 < d1) kit.quad(look.paving, [ground[0], c - inner, h0], [ground[1], c - inner, h1], [ground[1], c + inner, h1], [ground[0], c + inner, h0], grey((d0 + d1) / 2), [0, 0, 0.2, 0.4]);
        // Inside, paler strips between grooves, darker the deeper.
        for (const s of [1, -1] as const) {
          kit.wall(look.panel, span, c - s * inner, [floor - 0.1, TOP], s, grey(d1, 0.8), [0.1, 0.3, 0.2, 0.5]);
          kit.wall(look.panel, span, c - s * inner, [TOP, top], s, grey(d0 * 0.35, 0.95), [0.1, 0.25, 0.2, 0.7]);
          kit.bar(look.plain, [at(d0), c - s * (inner - 0.07), Math.max(depth(d0), floor) + 0.9], [at(d1), c - s * (inner - 0.07), Math.max(depth(d1), floor) + 0.9], 0.045, HUE.zinc);
        }
      }
      // The dark of the subway.
      kit.cross(look.plain, deep, [c - inner, c + inner], [floor - 0.1, TOP + 0.02], way as 1 | -1, 0x0a0b0b);
      kit.cross(look.panel, deep, [c - inner, c + inner], [TOP + 0.02, top], way as 1 | -1, 0xb9b4a6, [0.1, 0.2, 0.9, 0.9]);
    }
    // Outside, all around: one wall on each side, and one across at either end of the closed middle.
    for (const s of [1, -1] as const) for (const [a, b] of cuts([south, north], 2.4)) kit.wall(look.panel, [a, b], c + s * half, [TOP, top], s, 0xffffff, [0, 0, 1, 1]);
    for (const s of [1, -1]) {
      for (const [a, b] of cuts([south, north], 12)) kit.box(look.panel, [a, b], s > 0 ? [c + inner - 0.03, c + half + 0.04] : [c - half - 0.04, c - inner + 0.03], [top, top + 0.09], 0xe9e4d6, 9);
      for (const u of [south, north]) {
        kit.box(look.panel, u === north ? [u - 0.05, u + 0.33] : [u - 0.33, u + 0.05], s > 0 ? [c + inner - 0.06, c + half + 0.07] : [c - half - 0.07, c - inner + 0.06], [TOP, top + 0.16], 0xf1ece0, 12);
        kit.box(look.panel, u === north ? [u - 0.08, u + 0.36] : [u - 0.36, u + 0.08], s > 0 ? [c + inner - 0.09, c + half + 0.1] : [c - half - 0.1, c - inner + 0.09], [top + 0.16, top + 0.22], 0xe2dccd, 12);
      }
    }
    // A lid of concrete over the middle, as high as the walls.
    kit.floor(look.paving, [WAY.deep[0], WAY.deep[1]], [c - inner, c + inner], top + 0.03, 1, 0xd8d4c8);
    for (const s of [1, -1] as const) kit.wall(look.sheet, [south + 4, south + 4.62], c + s * (half + 0.02), [0.62, 1.14], s, 0xffffff, uv('caution'));
    yield;
  }
}

/** The black railing where the first platform stands above the street's side. Its bars are thin and many, so it is there only from nearby, and without a shadow. */
export function* railing(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const runs: Span[] = [[-144, -106.5], [26.2, 53.6], [53.95, 205]];
  for (const run of runs) {
    for (const [a, b] of cuts(run, 2.4, BACK.map(([u]) => u))) {
      const [p, q] = [site.edges(0, a)[0] + 0.14, site.edges(0, b)[0] + 0.14];
      kit.box(look.plain, [a - 0.03, a + 0.03], [p - 0.03, p + 0.03], [TOP, TOP + 1.1], HUE.black);
      for (const h of [1.08, 0.12]) kit.bar(look.plain, [a, p, TOP + h], [b, q, TOP + h], 0.045, HUE.black);
      for (let i = 1; i < 12; i++) { const t = i / 12; const [u, v] = [a + (b - a) * t, p + (q - p) * t]; kit.bar(look.plain, [u, v, TOP + 0.12], [u, v, TOP + 1.08], 0.018, HUE.black); }
    }
    yield;
  }
  for (const h of [1.08, 0.6, 0.12]) kit.bar(look.plain, [53.7, 18.42, TOP + h], [53.9, 21.04, TOP + h], 0.045, HUE.black);
  for (const u of [-143.9, 204.9]) {
    const [lo, hi] = site.edges(0, u);
    for (const h of [1.08, 0.6, 0.12]) kit.bar(look.plain, [u, lo + 0.14, TOP + h], [u, hi - 0.9, TOP + h], 0.045, HUE.black);
    for (const v of [lo + 0.14, hi - 0.9]) kit.box(look.plain, [u - 0.03, u + 0.03], [v - 0.03, v + 0.03], [TOP, TOP + 1.1], HUE.black);
  }
  yield* meshes(kit, 'San Jose railing', [look.plain]);
}
