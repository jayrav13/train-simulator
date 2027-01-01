import type { Making } from '../../geometry';
import { Kit, meshes, round, type P } from './kit';
import { HUE, type Look } from './look';
import { EDGE, FOOT, HEAD, HOUSE, LAMPS, PLATFORM, ROOF, TOP } from './plan';
import { uv } from './sheet';
import type { Site } from './site';
import { ends } from './wires';

/** How long a piece of platform is, so that it follows the rails up and down, m */
const PIECE = 8;
const cuts = (from: number, to: number, every = PIECE) => {
  const n = Math.max(Math.round((to - from) / every), 1);
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

/** The two edges of platform `k` at `u`: towards Townsend Street and towards King Street */
const edges = (site: Site, k: number, u: number): [number, number] => {
  const [m, half] = site.platform(k, u);
  return [m + half - EDGE, m - half + EDGE];
};

/** The beds of the tracks at the buffers, as the platforms leave them: from and to across, and the tracks in each */
export function beds(site: Site, u: number) {
  const out: { v: [number, number]; tracks: number[] }[] = [];
  for (let k = 0; k <= 6; k++) {
    const low = k < 6 ? edges(site, k, u)[0] : site.across(12, u) - EDGE - 0.9;
    const high = k > 0 ? edges(site, k - 1, u)[1] : site.across(1, u) + EDGE + 0.9;
    out.push({ v: [low, high], tracks: k === 0 ? [1] : k === 6 ? [12] : [2 * k, 2 * k + 1] });
  }
  return out;
}

/** Lamps of one colour each: all of a shape takes the white corner of the sheet, whatever part of a box it is. */
function* glow(lit: Kit, name: string) {
  const [x0, y0, x1, y1] = uv('white');
  for (const mesh of lit.meshes(() => false, name)) {
    const at = mesh.geometry.getAttribute('uv');
    for (let i = 0; i < at.count; i++) at.setXY(i, (x0 + x1) / 2, (y0 + y1) / 2);
    yield mesh;
  }
}

/** Six low platforms of cracked concrete, each with a yellow strip of domes and a painted line along both edges. */
export function* platforms(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const { from, ramp, strip } = PLATFORM;
  for (let k = 0; k < 6; k++) {
    const at = cuts(from, HEAD.paving);
    for (let i = 1; i < at.length; i++) {
      const [u0, u1] = [at[i - 1], at[i]];
      const [[a0, b0], [a1, b1]] = [edges(site, k, u0), edges(site, k, u1)];
      const l = (u1 - u0) / 1.2;
      // The middle, and a strip along either edge with its domes towards the track.
      kit.quad(look.paving, [u0, b0 + strip, TOP], [u1, b1 + strip, TOP], [u1, a1 - strip, TOP], [u0, a0 - strip, TOP], undefined, [u0 / 6, 0, u1 / 6, (a0 - b0 - 2 * strip) / 6]);
      kit.quad(look.strip, [u0, a0 - strip, TOP], [u1, a1 - strip, TOP], [u1, a1, TOP], [u0, a0, TOP], undefined, [0, 0, l, 1]);
      kit.quad(look.strip, [u0, b0, TOP], [u1, b1, TOP], [u1, b1 + strip, TOP], [u0, b0 + strip, TOP], undefined, [0, 1, l, 0]);
      kit.quad(look.plain, [u1, a1, FOOT], [u0, a0, FOOT], [u0, a0, TOP], [u1, a1, TOP], HUE.dark);
      kit.quad(look.plain, [u0, b0, FOOT], [u1, b1, FOOT], [u1, b1, TOP], [u0, b0, TOP], HUE.dark);
    }
    // A short ramp down to the ballast at the far end.
    const [a, b] = edges(site, k, from);
    kit.quad(look.paving, [from - ramp, b, -0.05], [from, b, TOP], [from, a, TOP], [from - ramp, a, -0.05], 0xd8d6cc, [0, 0, 0.5, (a - b) / 6]);
    kit.tri(look.plain, [from, a, -0.05], [from - ramp, a, -0.05], [from, a, TOP], HUE.dark);
    kit.tri(look.plain, [from - ramp, b, -0.05], [from, b, -0.05], [from, b, TOP], HUE.dark);
    yield;
  }
  yield* meshes(kit, 'San Francisco platforms', [look.paving, look.strip]);
}

/**
 * The head of the station: the paving before the doors, a buffer of dark red steel beyond the end of each track, and
 * what stands between them. Each buffer is where its track ends in the route.
 */
export function* head(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const to = HOUSE.front + 0.1;
  // Paving from behind the buffers to the glass, with a drain across it.
  // As wide as the station, and as the outer beds and the poles behind their buffers, which stand on it.
  const outer = [...beds(site, 0).flatMap((b) => b.v), ...ends(site).flatMap(({ v }) => [v - 0.8, v + 0.8])];
  const across = cuts(Math.min(HOUSE.v[0] - 1.2, ...outer), Math.max(HOUSE.v[1] + 1.2, ...outer), 6);
  for (let i = 1; i < across.length; i++) {
    const [v0, v1] = [across[i - 1], across[i]];
    kit.quad(look.paving, [HEAD.paving, v0, TOP], [to, v0, TOP], [to, v1, TOP], [HEAD.paving, v1, TOP], 0xf0eee6, [0, v0 / 6, (to - HEAD.paving) / 6, v1 / 6]);
    kit.quad(look.plain, [HEAD.drain, v0, TOP + 0.02], [HEAD.drain + 0.32, v0, TOP + 0.02], [HEAD.drain + 0.32, v1, TOP + 0.02], [HEAD.drain, v1, TOP + 0.02], 0x3c3d3c);
  }
  for (const v of [across[0], across[across.length - 1]]) kit.wall(look.plain, [HEAD.paving, to], v, [FOOT, TOP], v > 0 ? 1 : -1, HUE.dark);
  yield;

  const gaps = beds(site, 0);
  for (const bed of gaps) {
    const [v0, v1] = bed.v;
    // Gravel where the rails have ended, each track's own half of the bed, so that a track which ends early leaves its neighbour alone;
    // then the wall of the paving behind it, and a railing on top.
    const split = bed.tracks.length === 2 ? (site.across(bed.tracks[0], 0) + site.across(bed.tracks[1], 0)) / 2 : v0;
    bed.tracks.forEach((n, i) => {
      const e = site.tracks[n - 1].end;
      const [a, b] = bed.tracks.length === 1 ? [v0, v1] : i === 0 ? [split, v1] : [v0, split];
      kit.quad(look.paving, [e, a, -0.16], [HEAD.paving, a, -0.16], [HEAD.paving, b, -0.16], [e, b, -0.16], 0x8a8780, [0, 0, (HEAD.paving - e) / 5, 0.6]);
    });
    kit.quad(look.plain, [HEAD.paving, v1, FOOT], [HEAD.paving, v0, FOOT], [HEAD.paving, v0, TOP], [HEAD.paving, v1, TOP], HUE.dark);
    const rail = HEAD.paving + 0.12;
    for (const h of [TOP + 0.55, TOP + 1.05]) kit.bar(look.plain, [rail, v0 + 0.1, h], [rail, v1 - 0.1, h], 0.05, HUE.steel);
    for (const v of cuts(v0 + 0.1, v1 - 0.1, 1.6)) kit.bar(look.plain, [rail, v, TOP], [rail, v, TOP + 1.05], 0.05, HUE.steel);
    for (const n of bed.tracks) {
      const e = site.tracks[n - 1].end;
      const v = site.across(n, e);
      const paint = n % 5 === 3 ? HUE.rust : HUE.buffer;
      for (const s of [-0.72, 0.72]) {
        // Two legs that lean together, bolted to the last of the rails.
        kit.bar(look.plain, [e + 0.12, v + s, 0.02], [e + 0.78, v + s, 1.08], 0.17, paint);
        kit.bar(look.plain, [e + HEAD.buffer - 0.1, v + s, 0.02], [e + 0.86, v + s, 1.08], 0.17, paint);
        kit.box(look.plain, [e + 0.02, e + HEAD.buffer], [v + s - 0.04, v + s + 0.04], [-0.17, 0.0], 0x4a3a30);
        kit.bar(look.plain, [e + 0.1, v + s * 0.9, 0.09], [e + HEAD.buffer - 0.05, v + s * 0.9, 0.09], 0.1, paint);
      }
      kit.box(look.plain, [e + 0.66, e + 0.98], [v - 0.86, v + 0.86], [0.9, 1.22], paint);
      kit.box(look.plain, [e + 0.5, e + 0.66], [v - 0.42, v + 0.42], [0.82, 1.3], 0x3b2f2b);
    }
    yield;
  }

  // Between two tracks that share a bed: a grey cabinet for power with two red lamps, and a steel box on wooden posts.
  const lit = new Kit(site.at);
  gaps.filter((b) => b.tracks.length === 2).forEach((bed, i) => {
    const v = (bed.v[0] + bed.v[1]) / 2 - 0.9;
    const u: [number, number] = [HEAD.paving + 0.35, HEAD.paving + 1.0];
    kit.box(look.plain, u, [v - 0.45, v + 0.45], [TOP, TOP + 1.25], HUE.cabinet);
    kit.cross(look.sheet, u[0] - 0.02, [v - 0.26, v + 0.12], [TOP + 0.45, TOP + 0.95], -1, undefined, uv('danger'));
    for (const o of [-0.22, 0.22]) {
      kit.box(look.plain, [u[0] + 0.25, u[0] + 0.39], [v + o - 0.07, v + o + 0.07], [TOP + 1.25, TOP + 1.33], HUE.black);
      lit.box(look.lit, [u[0] + 0.26, u[0] + 0.38], [v + o - 0.06, v + o + 0.06], [TOP + 1.33, TOP + 1.52], i === 3 && o > 0 ? 0x401410 : 0xd02418);
    }
    if (i % 2) return;
    const w = v + 1.7;
    for (const o of [-0.3, 0.3]) kit.box(look.plain, [u[0] + 0.05, u[0] + 0.15], [w + o - 0.05, w + o + 0.05], [TOP, TOP + 1.0], HUE.wood);
    kit.box(look.plain, [u[0] - 0.12, u[0] + 0.2], [w - 0.4, w + 0.4], [TOP + 0.55, TOP + 1.35], HUE.steel);
  });
  yield* meshes(kit, 'San Francisco buffers', [look.paving]);
  yield* glow(lit, 'San Francisco red lamps');
}

/** Where the columns of a roof stand */
export const columns = (k: number) => {
  const [from, to] = [ROOF.from[k] + 0.9, HOUSE.front - 1.4];
  const n = Math.round((to - from) / ROOF.bay);
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

/** Low hipped roofs of ribbed sheet, each on one row of round pale green columns with tapered arms. */
export function* roofs(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const lit = new Kit(site.at);
  const { half, eaves, ridge, band } = ROOF;
  const to = HOUSE.front - HOUSE.over + 0.5;
  let lamp = 0;
  for (let k = 0; k < 6; k++) {
    const from = ROOF.from[k];
    const posts = columns(k);
    const at = [from, from + half, ...posts.filter((u) => u > from + half + 0.5 && u < to - 0.5), to];
    for (let i = 1; i < at.length; i++) {
      const [u0, u1] = [at[i - 1], at[i]];
      const [m0, m1] = [site.platform(k, u0)[0], site.platform(k, u1)[0]];
      // Sheets of several ages: most weathered alike, one sooty, one put in new.
      const sheet = (i + k * 3) % 7 === 3 ? 0xb6bcbd : (i + k) % 5 === 1 ? 0x868e91 : HUE.sheet;
      for (const s of [1, -1]) {
        const [e0, e1]: P[] = [[u0, m0 + s * half, eaves], [u1, m1 + s * half, eaves]];
        const [r0, r1]: P[] = [[u0, m0, i === 1 ? eaves : ridge], [u1, m1, ridge]];
        const under = (p: P): P => [p[0], p[1], p[2] - 0.09];
        const uvs: [number, number, number, number] = [u0 / 1.2, 0, u1 / 1.2, 1.4];
        if (i === 1) {
          // The hip at the outer end: a triangle on either side and one across.
          kit.tri(look.ribs, ...(s > 0 ? [e0, r1, e1] : [e1, r1, e0]) as [P, P, P], sheet, [0, 0, 1.4, 0, 0, 1.4]);
          kit.tri(look.ribs, ...(s > 0 ? [under(e1), under(r1), under(e0)] : [under(e0), under(r1), under(e1)]) as [P, P, P], HUE.cream, [0, 0, 1.4, 0, 0, 1.4]);
        } else if (s > 0) {
          kit.quad(look.ribs, r0, r1, e1, e0, sheet, uvs);
          kit.quad(look.ribs, under(r1), under(r0), under(e0), under(e1), HUE.cream, uvs);
        } else {
          kit.quad(look.ribs, e0, e1, r1, r0, sheet, uvs);
          kit.quad(look.ribs, under(e1), under(e0), under(r0), under(r1), HUE.cream, uvs);
        }
        // A green band along the edge.
        const o = m0 + s * half;
        kit.box(look.plain, [u0, u1], s > 0 ? [o - 0.05, o + 0.03] : [o - 0.03, o + 0.05], [eaves - band, eaves + 0.03], HUE.green);
      }
      if (i === 1) {
        const [a, b, c]: P[] = [[u0, m0 - half, eaves], [u0, m0 + half, eaves], [u1, m1, ridge]];
        kit.tri(look.ribs, a, c, b, sheet, [0, 0, 0.7, 1.4, 1.4, 0]);
        kit.tri(look.ribs, [b[0], b[1], b[2] - 0.09], [c[0], c[1], c[2] - 0.09], [a[0], a[1], a[2] - 0.09], HUE.cream, [0, 0, 0.7, 1.4, 1.4, 0]);
        kit.box(look.plain, [u0 - 0.03, u0 + 0.05], [m0 - half, m0 + half], [eaves - band, eaves + 0.03], HUE.green);
      }
    }
    // A beam along the middle, and at each column the arms that carry the sheet.
    const first = posts[0];
    const m = (u: number) => site.platform(k, u)[0];
    kit.box(look.plain, [first, to], [m(first) - 0.08, m(first) + 0.08], [ridge - 0.5, ridge - 0.22], HUE.greenDark);
    for (const u of posts) {
      const c = m(u);
      round(kit, look.plain, [u, c, TOP], [u, c, ridge - 0.5], ROOF.column, HUE.green, 10);
      kit.box(look.plain, [u - 0.2, u + 0.2], [c - 0.2, c + 0.2], [TOP, TOP + 0.06], HUE.greenDark);
      // Rust creeps up from the foot.
      round(kit, look.plain, [u, c, TOP + 0.06], [u, c, TOP + 0.3], ROOF.column + 0.004, k % 2 ? 0x8f9a86 : 0x9a8f78, 10);
      for (const s of [1, -1]) {
        kit.bar(look.plain, [u, c, ridge - 0.36], [u, c + s * (half - 0.12), eaves - 0.16], 0.09, HUE.green, 0.2);
        // A tube lamp under each arm. One is out, one has a warmer tube.
        lamp++;
        const o = c + s * 0.85;
        kit.box(look.plain, [u + 0.12, u + 1.42], [o - 0.07, o + 0.07], [eaves - 0.06, eaves + 0.02], HUE.pale);
        lit.box(look.lit, [u + 0.17, u + 1.37], [o - 0.045, o + 0.045], [eaves - 0.1, eaves - 0.06], lamp % 19 === 7 ? 0x3a3935 : lamp % 11 === 4 ? 0xffd9a0 : 0xf4f7ff);
      }
    }
    yield;
  }
  yield* meshes(kit, 'San Francisco roofs');
  yield* glow(lit, 'San Francisco tube lamps');
}

/** Where the lamp posts of the open part of platform `k` stand */
export const lamps = (k: number) => {
  const out: number[] = [];
  for (let u = LAMPS.first + (k % 2) * 6; u < ROOF.from[k] - 8; u += LAMPS.every) out.push(u);
  return out;
};

/** Boards across the platform, with the name on both faces: where along, and how high their lower edge hangs */
export const boards = (k: number): { u: number; h: number; thick?: number }[] => [
  { u: ROOF.from[k] + 0.25, h: 2.72 },
  { u: columns(k).at(-3)! + 0.3, h: 2.72 },
  ...lamps(k).filter((_, i) => i % 2 === 0).map((u) => ({ u, h: 2.9, thick: 0.1 })),
];

/** Names, track numbers, the boards with amber lights, lamps on the open platforms, and what is left standing about. */
export function* furniture(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const lit = new Kit(site.at);
  const name = uv('name');
  const white = uv('white');
  const dot: [number, number, number, number] = [(white[0] + white[2]) / 2, (white[1] + white[3]) / 2, (white[0] + white[2]) / 2, (white[1] + white[3]) / 2];
  for (let k = 0; k < 6; k++) {
    const m = (u: number) => site.platform(k, u)[0];
    const posts = columns(k);
    // The name hangs across the platform, to be read from a train: under the roof's outer end, near where the cab stops, and on lamp posts.
    for (const { u, h, thick = 0.03 } of boards(k)) {
      // On a lamp post a plate on either side of it, so that the post stands behind both.
      const c = m(u);
      kit.cross(look.sheet, u - thick, [c - 1.2, c + 1.2], [h, h + 0.48], -1, undefined, name);
      kit.cross(look.sheet, u + thick, [c - 1.2, c + 1.2], [h, h + 0.48], 1, undefined, name);
      kit.box(look.plain, [u - thick + 0.02, u + thick - 0.02], [c - 1.22, c + 1.22], [h - 0.02, h + 0.5], HUE.pale);
      // Somebody sits on the board that the cab of an arriving train stops before.
      if (k === 2 && u === posts.at(-3)! + 0.3) kit.cross(look.sheet, u, [c + 0.62, c + 0.92], [h + 0.49, h + 0.79], -1, undefined, uv('pigeon'));
      if (thick < 0.05) for (const o of [-0.9, 0.9]) kit.bar(look.plain, [u, c + o, h + 0.5], [u, c + o, h + 0.78], 0.03, HUE.zinc);
    }
    // Small plates along the track, as the real ones, on every third column.
    posts.forEach((u, i) => {
      if (i % 3 !== 1) return;
      const c = m(u);
      for (const s of [1, -1] as const) kit.wall(look.sheet, [u - 0.62, u + 0.62], c + s * (ROOF.column + 0.02), [2.25, 2.5], s, undefined, name);
    });
    // The numbers of the two tracks, at the first column from the doors and at the outer end, on both faces.
    for (const u of [posts.at(-1)! - 0.2, posts[0] - 0.2]) {
      const c = m(u);
      [2 * k + 1, 2 * k + 2].forEach((n, i) => {
        const o = c + (i ? -0.42 : 0.42);
        kit.cross(look.sheet, u - 0.02, [o - 0.25, o + 0.25], [2.85, 3.35], -1, undefined, uv('tracks', { part: n - 1, of: 8, rows: 2 }));
        kit.cross(look.sheet, u + 0.02, [o - 0.25, o + 0.25], [2.85, 3.35], 1, undefined, uv('tracks', { part: n - 1, of: 8, rows: 2 }));
      });
      kit.cross(look.sheet, u - 0.02, [c - 0.17, c + 0.17], [2.15, 2.65], -1, undefined, uv('help'));
    }
    // A black board with amber lights hangs from the second column.
    const b = posts.at(-2)! + 0.4;
    const c = m(b);
    kit.box(look.plain, [b - 0.09, b + 0.09], [c - 0.95, c + 0.95], [2.78, 3.22], HUE.black);
    for (const face of [-1, 1] as const) lit.cross(look.lit, b + face * 0.11, [c - 0.88, c + 0.88], [2.83, 3.17], face, undefined, uv('led', { part: (k + (face > 0 ? 1 : 0)) % 3, of: 1, rows: 3 }));
    // The blue box on the floor.
    const box = uv('assist');
    kit.quad(look.sheet, [-6.2, c - 0.75, TOP + 0.02], [-3.2, c - 0.75, TOP + 0.02], [-3.2, c + 0.75, TOP + 0.02], [-6.2, c + 0.75, TOP + 0.02], undefined, box);

    // Slim lamp posts on the open part, each on a foot of concrete, with a name plate.
    lamps(k).forEach((u, i) => {
      const o = m(u);
      kit.box(look.plain, [u - 0.2, u + 0.2], [o - 0.2, o + 0.2], [TOP, TOP + 0.45], HUE.pale);
      round(kit, look.plain, [u, o, TOP + 0.45], [u, o, LAMPS.high], 0.07, HUE.zinc, 6);
      kit.box(look.plain, [u - 0.16, u + 0.16], [o - 0.3, o + 0.3], [LAMPS.high, LAMPS.high + 0.12], HUE.zinc);
      lit.quad(look.lit, [u + 0.13, o - 0.26, LAMPS.high - 0.01], [u - 0.13, o - 0.26, LAMPS.high - 0.01], [u - 0.13, o + 0.26, LAMPS.high - 0.01], [u + 0.13, o + 0.26, LAMPS.high - 0.01], (i + k) % 7 === 3 ? 0x403e38 : 0xf2f4ff, dot);
      for (const s of [1, -1] as const) kit.wall(look.sheet, [u - 0.5, u + 0.5], o + s * 0.09, [2.3, 2.5], s, undefined, name);
    });

    // Red carts, yellow steps, and bins where the roof begins.
    const cart = ROOF.from[k] - 6 - k * 3;
    const o = m(cart);
    kit.box(look.plain, [cart, cart + 0.8], [o - 0.3, o + 0.3], [TOP + 0.18, TOP + 1.05], HUE.cart);
    kit.box(look.plain, [cart + 0.05, cart + 0.75], [o - 0.33, o + 0.33], [TOP + 0.05, TOP + 0.18], HUE.black);
    kit.bar(look.plain, [cart + 0.8, o - 0.25, TOP + 1.15], [cart + 0.8, o + 0.25, TOP + 1.15], 0.04, HUE.black);
    const step = ROOF.from[k] - 14 - k * 5;
    const q = m(step);
    kit.box(look.plain, [step, step + 0.7], [q - 0.3, q + 0.3], [TOP, TOP + 0.22], HUE.step);
    kit.box(look.plain, [step + 0.35, step + 0.7], [q - 0.3, q + 0.3], [TOP + 0.22, TOP + 0.44], HUE.step);
    for (const s of [-0.3, 0.3]) {
      kit.bar(look.plain, [step + 0.68, q + s, TOP], [step + 0.68, q + s, TOP + 1.3], 0.035, HUE.step);
      kit.bar(look.plain, [step + 0.05, q + s, TOP + 0.95], [step + 0.68, q + s, TOP + 1.3], 0.035, HUE.step);
    }
    const bin = posts[1] + 1.1;
    const w = m(bin);
    kit.box(look.plain, [bin, bin + 0.55], [w - 0.58, w - 0.03], [TOP, TOP + 1.0], HUE.blue);
    kit.box(look.plain, [bin, bin + 0.55], [w + 0.03, w + 0.58], [TOP, TOP + 1.0], HUE.binGreen);
    yield;
  }
  yield* meshes(kit, 'San Francisco signs', [look.sheet]);
  yield* lit.meshes(() => false, 'San Francisco lights');
}
