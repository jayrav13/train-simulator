import type * as THREE from 'three';
import { CONTACT } from '../../catenary';
import type { Making } from '../../geometry';
import type { WorldData } from '../../load';
import { Wires } from '../../wires';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { steps } from './cut';
import { HUE, type Look } from './look';
import { AMBER, at, BENCHES, COLUMNS, LAMPS, NAMES, NORTH, POLE, POLES, SHELTER, SHELTERS, STREET, STREET_LAMPS, TOP, WALL } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** From where to where the station holds the wires */
const HELD = [-57, 100];
/** Supports of the route that the station takes the place of, as northbound chainages */
export function hung(site: Site, line: WorldData['line']): [number, number][] {
  const own = line.supports.filter(([s, x, y]) => Math.abs(s - site.s0) < 400 && Math.abs(x - site.flat(0, 0)[0]) < 400 && within(site.where(x, y)[0]));
  return own.length ? [[own[0][0] - 1, own.at(-1)![0] + 1]] : [];
}
const within = (u: number) => u > HELD[0] && u < HELD[1];

/** Single black poles with their arms. The wires themselves are the route's: each arm reaches to where they hang there. */
export function* poles(site: Site, look: Look, line: WorldData['line'], material: THREE.ShaderMaterial): Making {
  const kit = new Kit(site.at, site.shade);
  const w = new Wires(site.at(0, 0, 0).round());
  const held = line.supports.flatMap(([s, x, y], n): [number, number][] => (Math.abs(s - site.s0) < 400 ? [[site.where(x, y)[0], n % 2 ? 0.2 : -0.2]] : []));
  for (const { u, o, track } of POLES) {
    const half = POLE.wide / 2;
    kit.box(look.plain, [u - half, u + half], [o - half, o + half], [TOP, POLE.high], HUE.black);
    kit.box(look.plain, [u - 0.3, u + 0.3], [o - 0.3, o + 0.3], [TOP, TOP + 0.05], HUE.dark);
    for (const [a, b] of [[-0.24, -0.24], [0.24, -0.24], [0.24, 0.24], [-0.24, 0.24]]) kit.box(look.plain, [u + a - 0.03, u + a + 0.03], [o + b - 0.03, o + b + 0.03], [TOP, TOP + 0.12], HUE.zinc);
    const middle = track === 1 ? 0 : site.second(u);
    const way = Math.sign(middle - o);
    const at3 = (away: number, h: number) => site.at(u, o + way * away, h);
    const reach = Math.abs(middle - o);
    const stagger = at(held, u) * way;
    // A tube up to the upper wire, a stay above it, and a thin arm that pulls the lower one to its side.
    w.segment(at3(half, CONTACT - 0.1), at3(reach, CONTACT + 0.52), 0.03);
    w.segment(at3(half, CONTACT + 1.25), at3(reach, CONTACT + 0.52), 0.022);
    w.segment(at3(half + 0.7, CONTACT + 0.14), at3(reach + stagger, CONTACT + 0.03), 0.018);
    for (const h of [CONTACT - 0.08, CONTACT + 1.2]) {
      kit.box(look.plain, [u - 0.09, u + 0.09], [o + way * half - 0.05, o + way * half + 0.05], [h - 0.12, h + 0.12], HUE.dark);
      const [p, q]: P[] = [[u, o + way * (half + 0.12), h + 0.02], [u, o + way * (half + 0.5), h + (h > CONTACT ? -0.07 : 0.1)]];
      for (const t of [0, 0.34, 0.67]) round(kit, look.plain, [u, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], [u, p[1] + (q[1] - p[1]) * (t + 0.2), p[2] + (q[2] - p[2]) * (t + 0.2)], 0.075, HUE.insulator, 8);
    }
  }
  yield* meshes(kit, '22nd Street wire poles');
  const mesh = w.mesh(material);
  mesh.name = '22nd Street wires';
  yield mesh;
}

/** A picture with a dark back, across the platform, seen from both sides */
function across(kit: Kit, look: Look, m: THREE.Material, u: number, o: [number, number], h: [number, number], picture: [number, number, number, number], tint = 0xffffff) {
  kit.box(look.plain, [u - 0.06, u + 0.06], [o[0] - 0.03, o[1] + 0.03], [h[0] - 0.03, h[1] + 0.03], HUE.black);
  kit.cross(m, u - 0.085, o, h, -1, tint, picture);
  kit.cross(m, u + 0.085, o, h, 1, tint, picture);
}

/** All that stands on the platforms, the fence between the tracks, and the lamps. */
export function* furniture(site: Site, look: Look): Making {
  const kit = new Kit(site.at, site.shade);
  const post = (u: number, o: number, h: [number, number], half = 0.04, tint = HUE.black) => kit.box(look.plain, [u - half, u + half], [o - half, o + half], h, tint);

  // The fence between the tracks, in panels, with a small sign on every fourth.
  const middle = (u: number) => site.second(u) / 2;
  steps(-56, 90, 3).forEach(([u, v], i) => {
    const [low, high] = [-0.28, 0.95];
    const [a, b] = [middle(u), middle(v)];
    kit.on(look.mesh, 0xa4a9a8).quad(site.at(u, a, low), site.at(v, b, low), site.at(v, b, high), site.at(u, a, high), [0, 0, 1, 0.7]);
    kit.bar(look.plain, [u, a, high], [v, b, high], 0.035, HUE.zinc);
    kit.bar(look.plain, [u, a, low + 0.03], [v, b, low + 0.03], 0.025, HUE.zinc);
    post(u, a, [-0.7, high + 0.02], 0.025, HUE.zinc);
    if (i % 4 !== 1) return;
    const [c, d] = [(u + v) / 2 - 0.2, (u + v) / 2 + 0.2];
    const o = (a + b) / 2;
    for (const s of [1, -1] as const) kit.wall(look.sheet, [c, d], o + s * 0.03, [0.3, 0.84], s, 0xffffff, uv(i % 8 === 1 ? 'danger' : 'notice'));
  });
  yield;

  for (const { u: [a, b], ticket } of SHELTERS) {
    const [front, back] = SHELTER.o;
    const h = SHELTER.h;
    for (const u of [a, b]) for (const o of [front + 0.25, back]) post(u, o, [TOP, o === back ? h : h - 0.1], 0.045, HUE.frame);
    for (const o of [front + 0.25, back]) kit.box(look.plain, [a - 0.05, b + 0.05], [o - 0.05, o + 0.05], [h - 0.12, h], HUE.frame);
    kit.box(look.plain, [a, b], [back - 0.03, back + 0.03], [TOP + 0.3, TOP + 0.38], HUE.frame);
    kit.wall(look.glass, [a, b], back, [TOP + 0.38, h - 0.12], -1);
    for (const u of [a, b]) kit.cross(look.glass, u, [front + 0.9, back], [TOP + 0.38, h - 0.12], -1);
    // A roof bent like a leaf, of ribbed sheet: from behind over the front.
    const bend = (t: number): [number, number] => [back + 0.25 - t * (back - front + 0.55), h + 0.02 + Math.sin(0.35 + t * 2.1) * 0.34 - 0.1];
    for (let k = 0; k < 6; k++) {
      const [[o0, h0], [o1, h1]] = [bend(k / 6), bend((k + 1) / 6)];
      kit.quad(look.plain, [a - 0.3, o1, h1], [b + 0.3, o1, h1], [b + 0.3, o0, h0], [a - 0.3, o0, h0], HUE.roof);
      kit.quad(look.plain, [b + 0.3, o1, h1 - 0.05], [a - 0.3, o1, h1 - 0.05], [a - 0.3, o0, h0 - 0.05], [b + 0.3, o0, h0 - 0.05], HUE.frame);
      for (const [u, s] of [[a - 0.3, -1], [b + 0.3, 1]] as const) {
        const q: P[] = [[u, o1, h1 - 0.05], [u, o0, h0 - 0.05], [u, o0, h0], [u, o1, h1]];
        if (s > 0) kit.quad(look.plain, q[0], q[1], q[2], q[3], HUE.frame); else kit.quad(look.plain, q[1], q[0], q[3], q[2], HUE.frame);
      }
    }
    const [[o0, h0], [o1, h1]] = [bend(0), bend(1)];
    kit.wall(look.plain, [a - 0.3, b + 0.3], o0, [h0 - 0.05, h0], 1, HUE.frame);
    kit.wall(look.plain, [a - 0.3, b + 0.3], o1, [h1 - 0.05, h1], -1, HUE.frame);
    if (ticket) for (const u of [a + 0.5, a + 1.7]) {
      kit.box(look.plain, [u, u + 0.85], [back - 0.65, back - 0.1], [TOP, TOP + 1.75], 0x54606a);
      kit.wall(look.sheet, [u + 0.06, u + 0.79], back - 0.67, [TOP + 0.75, TOP + 1.7], -1, 0xffffff, uv('info'));
    } else bench(kit, look, (a + b) / 2, back - 0.5, -1, HUE.brown);
    // The name on a plate at the front.
    kit.wall(look.sheet, [(a + b) / 2 - 0.6, (a + b) / 2 + 0.6], front + 0.18, [h - 0.2, h + 0.1], -1, 0xffffff, uv('plate'));
  }
  BENCHES.east.forEach((u, i) => bench(kit, look, u, -8.8, 1, i % 2 ? HUE.brown : HUE.blue));
  BENCHES.west.forEach((u, i) => bench(kit, look, u, 9.9, -1, i % 2 ? HUE.blue : HUE.brown));
  for (const [u, o] of [[46.2, -8.95], [-9.6, -8.95], [43.4, 9.8], [16.4, 9.9], [-39.8, 9.9], [58, 11.2]]) {
    kit.box(look.slab, [u - 0.3, u + 0.3], [o - 0.3, o + 0.3], [TOP, TOP + 0.85], HUE.bin, 1.3);
    kit.box(look.plain, [u - 0.33, u + 0.33], [o - 0.33, o + 0.33], [TOP + 0.85, TOP + 0.95], HUE.dark);
  }
  yield;

  // Racks for bicycles: a tube in waves.
  for (const [u, o] of [[52.2, 11.8], [55, 11.8], [51.6, -8.95]]) {
    const wave = Array.from({ length: 13 }, (_, i): P => [u - 0.9 + i * 0.15, o, TOP + 0.5 + Math.cos(i * (Math.PI / 2)) * -0.38]);
    wave.forEach((p, i) => { if (i) round(kit, look.plain, wave[i - 1], p, 0.035, HUE.black, 6); });
    for (const p of [wave[0], wave[12]]) round(kit, look.plain, [p[0], p[1], TOP - 0.05], p, 0.035, HUE.black, 6);
  }
  for (const [u, o] of [[59.6, -7], [60.6, 11.6], [56.8, 10.9]]) {
    post(u, o, [TOP, TOP + 1.1], 0.05);
    kit.box(look.plain, [u - 0.1, u + 0.1], [o - 0.14, o + 0.14], [TOP + 0.95, TOP + 1.42], HUE.dark);
    for (const s of [-1, 1] as const) kit.cross(look.sheet, u + s * 0.12, [o - 0.13, o + 0.13], [TOP + 0.97, TOP + 1.4], s, 0xffffff, uv('card'));
  }
  // The case with the map, on the wall.
  kit.box(look.plain, [56.4, 57.8], [NORTH.back, NORTH.back + 0.14], [TOP + 0.75, TOP + 2.35], HUE.black);
  kit.wall(look.sheet, [56.46, 57.74], NORTH.back + 0.16, [TOP + 0.8, TOP + 2.3], 1, 0xffffff, uv('info'));

  // Amber boards on a black post like an L on its head.
  AMBER.forEach(({ u, o }, i) => {
    const s = Math.sign(o);
    post(u, o + s * 1, [TOP, 3.35], 0.06);
    kit.box(look.plain, [u - 0.05, u + 0.05], [Math.min(o - s * 0.9, o + s), Math.max(o - s * 0.9, o + s)], [3.27, 3.37], HUE.black);
    for (const a of [-0.6, 0.55]) post(u, o + a - s * 0.1, [3.05, 3.3], 0.02);
    across(kit, look, look.lit, u, [o - s * 0.1 - 0.78, o - s * 0.1 + 0.78], [2.62, 3.06], uv('led', { part: o > 0 ? 1 : 0, rows: 2 }), i === 2 ? 0xd8c8b8 : 0xffffff);
  });
  for (const { u, o } of NAMES) {
    for (const a of [-1.05, 1.05]) post(u, o + a, [TOP, 3.24], 0.045);
    across(kit, look, look.sheet, u, [o - 1.2, o + 1.2], [2.7, 3.19], uv('name'));
  }
  yield;

  // Small plates with the name on some columns beside the trains, as in reality: one towards the track, one each way.
  for (const c of COLUMNS) {
    if (c.foot !== 0 || ![-31.2, 26.3, 83.4].includes(c.u)) continue;
    const towards = c.o < 0 ? 1 : -1;
    const o = c.o + towards * (c.r + 0.03);
    kit.wall(look.sheet, [c.u - 0.42, c.u + 0.42], o, [2.36, 2.57], towards, 0xffffff, uv('plate'));
    kit.box(look.plain, [c.u - 0.4, c.u + 0.4], [Math.min(o - towards * 0.02, o - towards * 0.11), Math.max(o - towards * 0.02, o - towards * 0.11)], [2.38, 2.55], HUE.dark);
    for (const s of [-1, 1] as const) {
      const u = c.u + s * (c.r + 0.03);
      kit.cross(look.sheet, u, [c.o - 0.42, c.o + 0.42], [2.36, 2.57], s, 0xffffff, uv('plate'));
      kit.box(look.plain, [Math.min(u - s * 0.02, u - s * 0.11), Math.max(u - s * 0.02, u - s * 0.11)], [c.o - 0.4, c.o + 0.4], [2.38, 2.55], HUE.dark);
    }
  }
  // Where a train of six coaches stops.
  for (const [u, o] of [[93, -5.9], [-70, 8.6]]) { post(u, o, [TOP, 2.5], 0.03, HUE.zinc); across(kit, look, look.sheet, u, [o - 0.3, o + 0.3], [1.95, 2.55], uv('six')); }

  // Lamps: some are out, one is colder than the others.
  LAMPS.forEach((u, i) => {
    const o = 10.2;
    post(u, o, [TOP, 4.3], 0.05);
    kit.box(look.plain, [u - 0.06, u + 0.06], [o - 1.1, o + 0.05], [4.26, 4.36], HUE.black);
    kit.box(look.plain, [u - 0.14, u + 0.14], [o - 1.5, o - 0.85], [4.26, 4.38], HUE.dark);
    if (i !== 3) kit.floor(look.lit, [u - 0.1, u + 0.1], [o - 1.45, o - 0.9], 4.24, -1, i === 1 ? 0xdfe8f0 : 0xffdca0, uv('white'));
    else kit.floor(look.plain, [u - 0.1, u + 0.1], [o - 1.45, o - 0.9], 4.24, -1, 0x55534c);
  });
  for (const u of STREET_LAMPS) {
    const [o, base] = [WALL.kerb + 0.5, at(STREET, u)];
    round(kit, look.plain, [u, o, base - 0.1], [u, o, base + 6.2], 0.08, 0x59615f, 8);
    const arm = Array.from({ length: 7 }, (_, k): P => { const a = (k / 6) * 1.5; return [u, o - 1.5 * (1 - Math.cos(a)), base + 6.2 + 1.3 * Math.sin(a)]; });
    arm.forEach((p, k) => { if (k) round(kit, look.plain, arm[k - 1], p, 0.05, 0x59615f, 6); });
    const end = arm.at(-1)!;
    kit.box(look.plain, [u - 0.14, u + 0.14], [end[1] - 0.6, end[1] + 0.05], [end[2] - 0.07, end[2] + 0.07], 0x59615f);
  }
  yield* meshes(kit, '22nd Street furniture', [look.mesh, look.glass, look.lit, look.sheet]);
}

/** A bench of punched sheet with arms, its back away from `front` */
function bench(kit: Kit, look: Look, u: number, o: number, front: 1 | -1, tint: number) {
  const [a, b] = [u - 0.95, u + 0.95];
  const span = (x: number, y: number): [number, number] => [Math.min(o + front * x, o + front * y), Math.max(o + front * x, o + front * y)];
  kit.box(look.plain, [a, b], span(-0.18, 0.3), [TOP + 0.42, TOP + 0.46], tint);
  kit.bar(look.plain, [a, o - front * 0.24, TOP + 0.66], [b, o - front * 0.24, TOP + 0.66], 0.03, tint, 0.4);
  for (const x of [a, u, b]) {
    kit.box(look.plain, [x - 0.025, x + 0.025], span(-0.22, 0.28), [TOP + 0.38, TOP + 0.42], HUE.black);
    for (const y of [-0.2, 0.22]) kit.box(look.plain, [x - 0.025, x + 0.025], span(y - 0.025, y + 0.025), [TOP, TOP + (y < 0 ? 0.84 : 0.64)], HUE.black);
    kit.box(look.plain, [x - 0.025, x + 0.025], span(-0.2, 0.26), [TOP + 0.62, TOP + 0.66], HUE.black);
  }
}
