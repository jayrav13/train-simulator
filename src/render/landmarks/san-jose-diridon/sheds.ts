import * as THREE from 'three';
import type { Making } from '../../geometry';
import { random } from '../../textures';
import { Kit, meshes, type P } from '../san-francisco/kit';
import { cuts, way } from './ground';
import { HUE, type Look } from './look';
import { ROOF, ROOFS, TOP, WAY, type Span } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** Where the columns of a roof stand, and whether there are two, on the walls of a way down */
export function columns(site: Site, n: number): { u: number; v: number[] }[] {
  const { platform, u: [from, to], every, lean } = ROOFS[n];
  const w = way(platform);
  const count = Math.round((to - from - 2.4) / every);
  return Array.from({ length: count + 1 }, (_, i) => {
    const u = from + 1.2 + ((to - from - 2.4) * i) / count;
    if (lean) return { u, v: [LEAN.column] };
    const c = site.middle(platform, WAY.deep[0]);
    const on = WAY.half - WAY.wall / 2;
    return { u, v: w && u > w.south - 0.5 && u < w.north + 0.5 ? [c - on, c + on] : [valley(site, n, u)] };
  });
}
/** The middle between two columns nearest to a place, so that nothing stands or hangs in one. Where there is no roof, the place itself. */
export function free(site: Site, platform: number, u: number) {
  const n = ROOFS.findIndex((r) => r.platform === platform && u > r.u[0] && u < r.u[1]);
  if (n < 0) return u;
  const posts = columns(site, n);
  return posts.slice(1).map((p, i) => (p.u + posts[i].u) / 2).reduce((a, b) => (Math.abs(b - u) < Math.abs(a - u) ? b : a));
}
/** The picture of the deck is red-brown; its upper side is weathered, grey and brown */
const WEATHERED = new THREE.Color(0.8, 2.1, 3);
const LEAN = { column: 25.3, low: 3.95 };
/** Where the roof is lowest: above the columns */
const valley = (site: Site, n: number, u: number) => { const [a, b] = site.roof(n, u); return (a + b) / 2; };

/** The underside of a roof across: places and heights, from right to left */
function section(site: Site, n: number, u: number): [v: number, h: number][] {
  const [a, b] = site.roof(n, u);
  return ROOFS[n].lean ? [[a, LEAN.low], [b, ROOF.edge]] : [[a, ROOF.edge], [(a + b) / 2, ROOF.valley], [b, ROOF.edge]];
}

/** A lamp: a tube of its own light, whatever part of the sheet a box would take */
function tube(kit: Kit, look: Look, [a, b]: Span, v: number, h: number, tint: number) {
  const pic = uv('white');
  kit.box(look.plain, [a - 0.05, b + 0.05], [v - 0.07, v + 0.07], [h + 0.055, h + 0.11], HUE.white);
  kit.floor(look.lit, [a, b], [v - 0.05, v + 0.05], h, -1, tint, pic);
  for (const s of [1, -1] as const) kit.wall(look.lit, [a, b], v + s * 0.05, [h, h + 0.055], s, tint, pic);
  for (const [u, s] of [[a, -1], [b, 1]] as const) kit.cross(look.lit, u, [v - 0.05, v + 0.05], [h, h + 0.055], s, tint, pic);
}

/** The red-brown sheds: a deck of corrugated sheet on purlins, tapered arms from a row of columns, and long lamps. */
export function* sheds(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const r = random(150);
  for (const [n, roof] of ROOFS.entries()) {
    const [main, deep] = n < 2 || roof.lean ? [HUE.rust, HUE.rustDark] : [HUE.rustNew, HUE.rust];
    const posts = columns(site, n);
    const bays = cuts(roof.u, 99, posts.map(({ u }) => u));
    bays.forEach(([a, b], bay) => {
      const [p, q] = [section(site, n, a), section(site, n, b)];
      const thick = 0.09;
      for (let i = 1; i < p.length; i++) {
        const quad = (m: THREE.Material, up: number, below: boolean, tint: THREE.ColorRepresentation, uvs: [number, number, number, number]) => {
          const [c0, c1, c2, c3]: P[] = [[a, p[i - 1][0], p[i - 1][1] + up], [b, q[i - 1][0], q[i - 1][1] + up], [b, q[i][0], q[i][1] + up], [a, p[i][0], p[i][1] + up]];
          if (below) kit.quad(m, c1, c0, c3, c2, tint, [uvs[2], uvs[1], uvs[0], uvs[3]]); else kit.quad(m, c0, c1, c2, c3, tint, uvs);
        };
        const across = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
        quad(look.deck, 0, true, 0xffffff, [a / 0.8, 0, b / 0.8, across / 1.6]);
        quad(look.deck, thick, false, WEATHERED, [a / 0.8, 0, b / 0.8, across / 1.6]);
        // Purlins, and a lamp below every other field.
        for (const t of [0.3, 0.64]) {
          const on = (s: [number, number][]): [number, number] => [s[i - 1][0] + (s[i][0] - s[i - 1][0]) * t, s[i - 1][1] + (s[i][1] - s[i - 1][1]) * t - 0.07];
          kit.bar(look.plain, [a, ...on(p)], [b, ...on(q)], 0.07, main, 0.14);
        }
        if (b - a > 3) {
          const t = roof.lean ? 0.72 : i === 1 ? 0.34 : 0.66;
          const m = (a + b) / 2;
          const s = section(site, n, m);
          const v = s[i - 1][0] + (s[i][0] - s[i - 1][0]) * t;
          const h = s[i - 1][1] + (s[i][1] - s[i - 1][1]) * t - 0.27;
          const x = r();
          // By day they burn all the same: some are out, some warmer than others.
          tube(kit, look, [m - 0.75, m + 0.75], v, h, x < 0.1 ? 0x4c4c4a : x < 0.3 ? 0xe8d9b8 : 0xe6ece6);
        }
      }
      // A beam with a gutter along each outer edge.
      for (const [k, s] of [[0, -1], [p.length - 1, 1]] as const) {
        const [v0, v1, h0, h1] = [p[k][0], q[k][0], p[k][1], q[k][1]];
        kit.bar(look.plain, [a, v0 - s * 0.05, h0 - 0.02], [b, v1 - s * 0.05, h1 - 0.02], 0.1, main, 0.24);
        kit.bar(look.plain, [a, v0 - s * 0.13, h0 + 0.09], [b, v1 - s * 0.13, h1 + 0.09], 0.16, deep, 0.05);
      }
      if (!roof.lean) kit.bar(look.plain, [a, p[1][0], p[1][1] - 0.12], [b, q[1][0], q[1][1] - 0.12], 0.16, deep, 0.24);
      void bay;
    });
    yield;

    posts.forEach(({ u, v }, i) => {
      const s = section(site, n, u);
      const half = ROOF.column;
      const head = (x: number) => { let k = 1; while (k < s.length - 1 && s[k][0] < x) k++; return s[k - 1][1] + ((s[k][1] - s[k - 1][1]) * (x - s[k - 1][0])) / (s[k][0] - s[k - 1][0]); };
      for (const x of v) {
        const foot = v.length > 1 ? TOP + WAY.high + 0.09 : TOP;
        const top = head(x) - 0.12;
        for (const e of [-1, 1]) kit.box(look.plain, [u - half, u + half], [x + e * half - 0.012, x + e * half + 0.012], [foot, top], main);
        kit.box(look.plain, [u - 0.012, u + 0.012], [x - half, x + half], [foot, top], deep);
        kit.box(look.plain, [u - half - 0.06, u + half + 0.06], [x - half - 0.06, x + half + 0.06], [foot, foot + 0.03], HUE.dark);
        if (i % 4 === 2) kit.bar(look.plain, [u + half + 0.06, x, foot], [u + half + 0.06, x, top], 0.08, deep);
      }
      // Arms, deep at the column and thin at the edge.
      const arm = (v0: number, v1: number, d0: number, d1: number) => {
        const [h0, h1] = [head(v0) - 0.13, head(v1) - 0.13];
        const way = Math.sign(v1 - v0);
        for (const e of [1, -1]) {
          const q: P[] = [[u + e * 0.05, v0, h0 - d0], [u + e * 0.05, v1, h1 - d1], [u + e * 0.05, v1, h1], [u + e * 0.05, v0, h0]];
          if (e * way > 0) kit.quad(look.plain, q[0], q[1], q[2], q[3], main); else kit.quad(look.plain, q[1], q[0], q[3], q[2], main);
        }
        kit.bar(look.plain, [u, v0, h0 - d0], [u, v1, h1 - d1], 0.17, main, 0.025);
      };
      const [lo, hi] = [v[0], v[v.length - 1]];
      arm(lo, s[0][0] + 0.06, 0.34, 0.07);
      arm(hi, s[s.length - 1][0] - 0.06, 0.34, 0.07);
      if (v.length > 1) { arm(lo, s[1][0], 0.3, 0.3); arm(hi, s[1][0], 0.3, 0.3); kit.bar(look.plain, [u, lo, 3.42], [u, hi, 3.42], 0.1, main, 0.18); }
    });
    // The ends, closed by a beam that follows the roof.
    for (const u of roof.u) {
      const s = section(site, n, u);
      for (let i = 1; i < s.length; i++) kit.bar(look.plain, [u, s[i - 1][0], s[i - 1][1] + 0.03], [u, s[i][0], s[i][1] + 0.03], 0.08, main, 0.2);
    }
    yield;
  }
  yield* meshes(kit, 'San Jose sheds', [look.lit]);
}
