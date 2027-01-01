import type * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { AMBER, LAMP, LAMPS, NAMES, PLATFORMS, ROOF, ROOFS, SHELTERS, TOP, WAY, WAYS, type Span } from './plan';
import { columns, free } from './sheds';
import { uv } from './sheet';
import type { Site } from './site';

/** A board across the platform with a dark frame, its picture on both sides */
function across(kit: Kit, look: Look, m: THREE.Material, u: number, v: Span, h: Span, picture: [number, number, number, number]) {
  kit.box(look.plain, [u - 0.055, u + 0.055], [v[0] - 0.03, v[1] + 0.03], [h[0] - 0.03, h[1] + 0.03], HUE.black);
  kit.cross(m, u - 0.078, v, h, -1, 0xffffff, picture);
  kit.cross(m, u + 0.078, v, h, 1, 0xffffff, picture);
}

/** A bench of punched steel, its back away from `front` */
function bench(kit: Kit, look: Look, u: number, v: number, front: 1 | -1, tint: number) {
  const span = (x: number, y: number): Span => [Math.min(v + front * x, v + front * y), Math.max(v + front * x, v + front * y)];
  kit.box(look.plain, [u - 0.95, u + 0.95], span(-0.18, 0.28), [TOP + 0.42, TOP + 0.46], tint);
  kit.bar(look.plain, [u - 0.95, v - front * 0.24, TOP + 0.68], [u + 0.95, v - front * 0.24, TOP + 0.68], 0.03, tint, 0.38);
  for (const x of [u - 0.93, u, u + 0.93]) {
    kit.box(look.plain, [x - 0.025, x + 0.025], span(-0.22, 0.26), [TOP + 0.37, TOP + 0.42], HUE.black);
    for (const y of [-0.2, 0.2]) kit.box(look.plain, [x - 0.025, x + 0.025], span(y - 0.025, y + 0.025), [TOP, TOP + (y < 0 ? 0.85 : 0.42)], HUE.black);
  }
}

/** All that stands on the platforms or hangs below their roofs. */
export function* furniture(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const post = (u: number, v: number, h: Span, half = 0.035, tint = HUE.black) => kit.box(look.plain, [u - half, u + half], [v - half, v + half], h, tint);

  for (const { platform, u: near } of NAMES.hung) {
    const u = free(site, platform, near);
    const c = site.middle(platform, u);
    for (const o of [-1.05, 1.05]) post(u, c + o, [3.42, ROOF.edge - 0.3], 0.02);
    across(kit, look, look.sheet, u, [c - 1.28, c + 1.28], [2.94, 3.42], uv('name'));
  }
  for (const { platform, u: near } of AMBER) {
    const u = free(site, platform, near);
    const c = site.middle(platform, u);
    for (const o of [-0.7, 0.7]) post(u, c + o, [3.4, ROOF.edge - 0.35], 0.02);
    // Another text on each side, as trains go both ways.
    kit.box(look.plain, [u - 0.1, u + 0.1], [c - 1.04, c + 1.04], [2.91, 3.43], HUE.black);
    for (const s of [1, -1] as const) kit.cross(look.lit, u + s * 0.12, [c - 1, c + 1], [2.94, 3.4], s, 0xe8e8e8, uv('led', { part: s > 0 ? 0 : 1, rows: 2 }));
  }
  for (const { platform, u } of NAMES.posts) {
    const c = site.middle(platform, u);
    const half = Math.min((site.edges(platform, u)[1] - site.edges(platform, u)[0]) / 2 - 1.15, 1.15);
    for (const o of [-half - 0.07, half + 0.07]) { post(u, c + o, [TOP, 2.72], 0.04); kit.box(look.plain, [u - 0.1, u + 0.1], [c + o - 0.1, c + o + 0.1], [TOP, TOP + 0.03], HUE.dark); }
    kit.box(look.plain, [u - 0.03, u + 0.03], [c - half - 0.07, c + half + 0.07], [2.66, 2.72], HUE.black);
    across(kit, look, look.sheet, u, [c - half, c + half], [2.62 - half * 0.375, 2.62], uv('name'));
    for (const s of [1, -1] as const) kit.cross(look.plain, u + s * 0.05, [c + half + 0.03, c + half + 0.11], [2.36, 2.62], s, HUE.signal);
  }
  yield;

  // Plates with the number of the track on columns, one for each side; "use subway" on others; no smoking.
  for (const [n, { platform }] of ROOFS.entries()) {
    const posts = columns(site, n);
    const [right, left] = PLATFORMS[platform].tracks;
    posts.forEach(({ u, v }, i) => {
      const x = v.length === 1 ? v[0] : null;
      if (x === null) return;
      if (platform && i % 4 === 1) {
        for (const [t, s] of [[right, -1], [left, 1]] as const) {
          const o: Span = s > 0 ? [x + 0.15, x + 0.62] : [x - 0.62, x - 0.15];
          kit.box(look.plain, [u - 0.02, u + 0.02], [Math.min(x, o[0]), Math.max(x, o[1])], [2.56, 2.6], HUE.zinc);
          kit.box(look.plain, [u - 0.012, u + 0.012], o, [2.42, 3.02], HUE.zinc);
          const picture = uv('tracks', { part: t - 2, of: 8 });
          // The arrow shows to its track from both sides, so it is turned round on the other.
          kit.cross(look.sheet, u - 0.03, o, [2.42, 3.02], -1, 0xffffff, picture);
          kit.cross(look.sheet, u + 0.03, o, [2.42, 3.02], 1, 0xffffff, uv('tracks', { part: t - 2, of: 8 }));
        }
      }
      if (!platform && i % 3 === 1) for (const s of [1, -1] as const) kit.cross(look.sheet, u + s * 0.125, [x - 0.2, x + 0.2], [2.2, 2.6], s, 0xffffff, uv('smoke'));
      if (i % 5 === 3) { // A loudspeaker each way
        for (const s of [1, -1]) { kit.box(look.plain, [u + s * 0.3 - 0.13, u + s * 0.3 + 0.13], [x - 0.13, x + 0.13], [3.2, 3.42], HUE.pale); kit.bar(look.plain, [u, x, 3.31], [u + s * 0.2, x, 3.31], 0.03, HUE.zinc); }
      }
    });
  }
  yield;

  for (const { platform: k, north, south } of WAYS) for (const u of [free(site, k, north + 5), free(site, k, south - 5)]) {
    const c = site.middle(k, u);
    for (const o of [-0.5, 0.5]) post(u, c + o, [3.2, ROOF.edge - 0.35], 0.018);
    across(kit, look, look.sheet, u, [c - 0.69, c + 0.69], [2.74, 3.2], uv('subway'));
  }
  const seats: [platform: number, u: number][] = [[1, -80], [1, -62], [1, -46], [1, 10], [1, 20], [1, 36], [2, -84], [2, -66], [2, -44], [2, 9], [2, 22], [2, 38], [2, -150], [3, -70], [3, -44], [3, 12], [3, 30], [4, -62], [4, -44], [4, 12], [4, 30]];
  seats.forEach(([k, near], i) => { const u = free(site, k, near); const c = site.middle(k, u); bench(kit, look, u, c + 0.36, 1, i % 3 ? HUE.blue : HUE.brown); bench(kit, look, u, c - 0.36, -1, i % 3 ? HUE.blue : HUE.brown); });
  for (const u of [-66, -56, -42, 6, 26, 40]) bench(kit, look, u, 19.1, 1, HUE.brown);
  for (const [k, near] of [[1, -70], [1, 3.5], [1, 30], [2, -74], [2, 3.5], [2, 30], [3, -58], [3, 5], [4, -58], [4, 5]]) {
    const u = free(site, k, near) + 1.7;
    const c = site.middle(k, u);
    round(kit, look.plain, [u, c, TOP], [u, c, TOP + 0.86], 0.28, HUE.dark, 12); round(kit, look.plain, [u, c, TOP + 0.86], [u, c, TOP + 0.93], 0.3, HUE.black, 12);
    kit.box(look.plain, [u - 0.2, u + 0.2], [c - 0.2, c + 0.2], [TOP + 0.9, TOP + 0.925], HUE.black);
  }
  // Readers for fare cards before the ways down, and machines for tickets beside them.
  for (const { platform: k, north, south } of WAYS) {
    const c = site.middle(k, WAY.deep[0]);
    for (const [u, s] of [[north + 2.2, 1], [south - 2.2, -1]] as const) for (const o of [-0.8, 0.8]) {
      kit.box(look.plain, [u - 0.11, u + 0.11], [c + o - 0.17, c + o + 0.17], [TOP, TOP + 1.25], 0x59646b);
      kit.cross(look.sheet, u + s * 0.13, [c + o - 0.16, c + o + 0.16], [TOP + 0.72, TOP + 1.22], s, 0xffffff, uv('card'));
      kit.cross(look.sheet, u - s * 0.13, [c + o - 0.16, c + o + 0.16], [TOP + 0.72, TOP + 1.22], -s as 1 | -1, 0xffffff, uv('card'));
    }
  }
  for (const u of [-58.5, 8, 9.2, 33]) { kit.box(look.plain, [u - 0.45, u + 0.45], [18.5, 19.2], [TOP, TOP + 1.8], 0x59646b); kit.wall(look.sheet, [u - 0.42, u + 0.42], 19.22, [TOP + 0.35, TOP + 1.75], 1, 0xffffff, uv('tickets')); }
  yield;

  // Cases with the trains of the day, facing both ways.
  for (const [k, u] of [[1, 56], [1, -101], [2, 56], [2, -101], [0, 57], [3, 46], [4, 46]]) {
    const c = k ? site.middle(k, u) : 23.2;
    for (const o of [-0.5, 0.5]) post(u, c + o, [TOP, 2.25]);
    across(kit, look, look.sheet, u, [c - 0.44, c + 0.44], [1, 2.18], uv('map'));
  }
  // Lamps with two arms and oval heads, and a few with one.
  for (const { platform: k, u: all } of LAMPS) for (const [i, u] of all.entries()) {
    const [lo, hi] = site.edges(k, u);
    const c = k ? (lo + hi) / 2 : lo + 0.5;
    round(kit, look.plain, [u, c, TOP], [u, c, TOP + 0.5], 0.13, HUE.lampGrey, 8);
    round(kit, look.plain, [u, c, TOP + 0.5], [u, c, LAMP.high], 0.055, HUE.lampGrey, 8);
    for (const s of k ? [-1, 1] : [1]) {
      const tip = c + s * 1.15;
      kit.bar(look.plain, [u, c, LAMP.high - 0.06], [u, tip, LAMP.high + 0.06], 0.05, HUE.lampGrey);
      const ring = (r: number, h: number) => Array.from({ length: 10 }, (_, j): P => [u + Math.cos(j * 0.6283) * r * 0.5, tip + Math.sin(j * 0.6283) * r, h]);
      const [lower, upper] = [ring(0.42, LAMP.high), ring(0.3, LAMP.high + 0.14)];
      lower.forEach((p, j) => { const q = (j + 1) % 10; kit.quad(look.plain, p, lower[q], upper[q], upper[j], HUE.lampGrey); kit.tri(look.plain, upper[j], upper[q], [u, tip, LAMP.high + 0.16], HUE.lampGrey); });
      const [x0, y0, x1, y1] = uv('white');
      const white = [0, 1, 2].flatMap(() => [(x0 + x1) / 2, (y0 + y1) / 2]);
      lower.forEach((p, j) => kit.tri(i % 5 === 3 ? look.plain : look.lit, lower[(j + 1) % 10], p, [u, tip, LAMP.high + 0.001], i % 5 === 3 ? 0x77756c : 0xd9d6c8, white));
    }
  }
  yield;

  for (const { platform: k, u } of SHELTERS) {
    const c = site.middle(k, u);
    for (const a of [-1.9, 1.9]) for (const b of [-0.95, 0.95]) post(u + a, c + b, [TOP, 2.65], 0.05, HUE.rust);
    const [lo, hi, h]: [P, P, number] = [[u - 2.4, c - 1.4, 2.65], [u + 2.4, c + 1.4, 2.65], 3.45];
    const [A, B, C, D]: P[] = [lo, [hi[0], lo[1], lo[2]], hi, [lo[0], hi[1], lo[2]]];
    const [p, q]: P[] = [[u - 1, c, h], [u + 1, c, h]];
    for (const f of [[A, B, q, p], [C, D, p, q]]) kit.quad(look.plain, f[0], f[1], f[2], f[3], HUE.rust);
    kit.tri(look.plain, B, C, q, HUE.rust); kit.tri(look.plain, D, A, p, HUE.rust);
    kit.box(look.plain, [lo[0], hi[0]], [lo[1], hi[1]], [2.55, 2.655], HUE.rustDark);
    for (const s of [-1, 1] as const) kit.cross(look.glass, u + s * 1.9, [c - 0.9, c + 0.9], [0.5, 2.4], 1);
    kit.wall(look.glass, [u - 1.85, u + 1.85], c, [0.9, 2.4], 1);
    kit.box(look.plain, [u - 1.9, u + 1.9], [c - 0.03, c + 0.03], [0.82, 0.9], HUE.rust); kit.box(look.plain, [u - 1.9, u + 1.9], [c - 0.03, c + 0.03], [2.4, 2.48], HUE.rust);
    bench(kit, look, u, c + 0.4, 1, HUE.blue); bench(kit, look, u, c - 0.4, -1, HUE.blue);
  }
  {
    // An old wooden pole at the south end of the second platform, which carries nothing any more.
    const [u, c] = [-262, site.middle(2, -262)];
    round(kit, look.plain, [u, c, -0.5], [u + 0.12, c, 9.4], 0.14, 0x5d4a38, 9);
    kit.box(look.plain, [u + 0.02, u + 0.18], [c - 0.9, c + 0.9], [8.5, 8.62], 0x5d4a38);
    for (const o of [-0.8, -0.4, 0.4, 0.8]) round(kit, look.plain, [u + 0.1, c + o, 8.62], [u + 0.1, c + o, 8.8], 0.04, 0x7d9a94, 6);
  }
  yield;
  baggage(kit, look);
  yield* meshes(kit, 'San Jose furniture', [look.sheet, look.lit, look.glass]);
}

/** An old wagon for baggage by the doors of the annex, still loaded with crates of fruit, which once left here by the train. */
function baggage(kit: Kit, look: Look) {
  const [u, v] = [-64.5, 20];
  const bed = TOP + 0.72;
  kit.box(look.plain, [u - 1.35, u + 1.35], [v - 0.5, v + 0.5], [bed - 0.08, bed], HUE.wood);
  for (const x of [-0.85, 0.85]) for (const s of [-1, 1]) {
    const rim = (r: number, i: number): P => [u + x + Math.cos(i * 0.5236) * r, v + s * 0.44, TOP + 0.31 + Math.sin(i * 0.5236) * r];
    for (let i = 0; i < 12; i++) { kit.bar(look.plain, rim(0.29, i), rim(0.29, i + 1), 0.045, HUE.dark); if (i % 2) kit.bar(look.plain, [u + x, v + s * 0.44, TOP + 0.31], rim(0.28, i), 0.025, HUE.signal); }
  }
  for (const x of [-0.85, 0.85]) kit.bar(look.plain, [u + x, v - 0.44, TOP + 0.31], [u + x, v + 0.44, TOP + 0.31], 0.05, HUE.dark);
  for (const y of [-0.45, 0.45]) kit.box(look.plain, [u + 1.28, u + 1.33], [v + y - 0.03, v + y + 0.03], [bed, bed + 0.85], HUE.wood);
  for (const h of [0.35, 0.8]) kit.box(look.plain, [u + 1.29, u + 1.32], [v - 0.45, v + 0.45], [bed + h - 0.04, bed + h + 0.04], HUE.wood);
  const crate = (x: number, y: number, h: number, turn = 0) => {
    const [a, b] = [0.3, 0.19];
    const at = (p: number, q: number, z: number): P => [u + x + p * Math.cos(turn) - q * Math.sin(turn), v + y + p * Math.sin(turn) + q * Math.cos(turn), bed + h + z];
    const pic = uv('crate');
    const [c0, c1, c2, c3]: [number, number][] = [[-a, -b], [a, -b], [a, b], [-a, b]];
    for (const [p, q] of [[c0, c1], [c1, c2], [c2, c3], [c3, c0]]) kit.quad(look.sheet, at(...p, 0), at(...q, 0), at(...q, 0.36), at(...p, 0.36), 0xffffff, pic);
    kit.quad(look.plain, at(...c0, 0.36), at(...c1, 0.36), at(...c2, 0.36), at(...c3, 0.36), 0x94754a);
  };
  for (const x of [-0.95, -0.28, 0.4]) for (const y of [-0.22, 0.22]) crate(x, y, 0.005);
  crate(-0.85, 0.05, 0.366, 0.12); crate(-0.1, -0.02, 0.366, -0.2);
}
