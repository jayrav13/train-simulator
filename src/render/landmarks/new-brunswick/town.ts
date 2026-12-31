import * as THREE from 'three';
import { SHAPES, shape } from '../../cars';
import type { Making } from '../../geometry';
import { random } from '../../textures';
import { HUE, type Look } from './look';
import { CHURCH, OFFICE, PARK, PARK_TOP, skew, TOWN } from './plan';
import { uv } from './sheet';
import { copies, Kit, place, type Flat, type Site, type Space } from './site';

/** The church of 1856 with its tower and four pinnacles, in brown stone. Described from the middle of its front along the nave. */
export function* church(site: Site, look: Look): Making {
  const c = CHURCH;
  const at = skew(c);
  const level = site.level(0);
  const space: Space = (x, y, h) => level(...at(x, y), h);
  const kit = new Kit(space);
  const { foot, half, long, eaves, ridge, tower } = c;
  const { stone, slate, plain } = look;
  const box = (x: Flat, y: Flat, h: Flat, tint = 0xffffff) => kit.box(stone, x, y, h, tint, 2.8);
  // `lancets` on a wall along the nave, or across it.
  const lancet = (x: number, y: number, h: Flat, wide: number, way: 1 | -1, piece: 'lancet' | 'belfry' | 'portal' = 'lancet') => kit.wall(look.sheet, [x - wide / 2, x + wide / 2], y + way * 0.03, h, way, 0xffffff, uv(piece));
  const gable = (y: number, x: number, h: Flat, wide: number, way: 1 | -1, piece: 'lancet' | 'belfry' | 'portal' = 'lancet') => kit.cross(look.sheet, x + way * 0.03, [y - wide / 2, y + wide / 2], h, way, 0xffffff, uv(piece));
  /** A roof with two slopes over part of the nave's axis */
  const roof = (x: Flat, y: number, low: number, high: number) => {
    const s = Math.hypot(y, high - low) / 3;
    const l = (x[1] - x[0]) / 3;
    kit.quad(slate, [x[0], -y, low], [x[1], -y, low], [x[1], 0, high], [x[0], 0, high], 0x8d9298, [0, 0, l, s]);
    kit.quad(slate, [x[1], y, low], [x[0], y, low], [x[0], 0, high], [x[1], 0, high], 0x8d9298, [0, 0, l, s]);
  };
  box([0.6, long], [-half, half], [foot - 2, eaves]);
  roof([0.3, long + 0.2], half + 0.35, eaves - 0.15, ridge);
  for (const [x, way] of [[0.6, -1], [long, 1]] as const) {
    const [p, q]: [number, number, number][] = [[x, -half, eaves], [x, half, eaves]];
    if (way > 0) kit.tri(stone, p, q, [x, 0, ridge + 0.1], 0xffffff, [0, 0, 6.3, 0, 3.15, 2.9]); else kit.tri(stone, q, p, [x, 0, ridge + 0.1], 0xffffff, [0, 0, 6.3, 0, 3.15, 2.9]);
  }
  for (let k = 0; k <= 7; k++) {
    const x = 1.6 + k * 5.35;
    for (const way of [1, -1] as const) {
      const y: Flat = way > 0 ? [half, half + 0.9] : [-half - 0.9, -half];
      box([x - 0.45, x + 0.45], y, [foot - 2, eaves - 3], 0xe8dcd2);
      box([x - 0.38, x + 0.38], way > 0 ? [half, half + 0.5] : [-half - 0.5, -half], [eaves - 3, eaves - 0.6], 0xe8dcd2);
      if (k < 7) lancet(x + 2.7, way * half, [foot + 3.2, eaves - 1.2], 1.9, way);
    }
  }
  yield;
  // The gable towards the tracks: a pair of windows, a small pinnacle at each corner, and the low sacristies in front of it.
  gable(-4.6, long, [foot + 7, eaves + 1], 1.7, 1); gable(4.6, long, [foot + 7, eaves + 1], 1.7, 1);
  gable(0, long, [eaves + 1.6, ridge - 2.6], 1.5, 1);
  const spire = (x: number, y: number, low: number, high: number, w: number) => {
    box([x - w, x + w], [y - w, y + w], [low, low + (high - low) * 0.45], 0xd8ccc2);
    const h = low + (high - low) * 0.45;
    const v = w * 1.25;
    const ring: Flat[] = [[x - v, y - v], [x + v, y - v], [x + v, y + v], [x - v, y + v]];
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4]; kit.tri(stone, [...p, h], [...q, h], [x, y, high], 0xb8aca2, [0, 0, 0.3, 0, 0.15, 0.7]); });
    kit.box(plain, [x - v, x + v], [y - v, y + v], [h - 0.15, h], 0x6e5c50);
  };
  for (const y of [-half, half]) for (const x of [0.6, long - 0.3]) spire(x, y, eaves - 1, eaves + 4.4, 0.45);
  for (const [x, y, top, peak] of [[[long, long + 6], [-3.6, 3.6], foot + 6.6, foot + 10.8], [[long - 2, long + 5], [3.6, 10.6], foot + 5.4, foot + 9]] as [Flat, Flat, number, number][]) {
    box(x, y, [foot - 2, top], 0xf4e6da);
    const [mx, my] = [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2];
    const ring: Flat[] = [[x[0] - 0.3, y[0] - 0.3], [x[1] + 0.3, y[0] - 0.3], [x[1] + 0.3, y[1] + 0.3], [x[0] - 0.3, y[1] + 0.3]];
    ring.forEach((p, i) => { const q = ring[(i + 1) % 4]; kit.tri(slate, [...p, top], [...q, top], [mx, my, peak], 0x8d9298, [0, 0, 2.3, 0, 1.15, 1.6]); });
    gable(my, x[1], [foot + 2.2, foot + 4.6], 1.1, 1);
  }
  yield;

  // The tower, in three steps, with a crown of battlements and four pinnacles.
  const t = 3.5;
  const stage = (grow: number, h: Flat) => box([-1.4 - grow, 5.6 + grow], [-t - grow, t + grow], h, 0xf0e4da);
  stage(0.55, [foot - 2, eaves + 1]);
  stage(0.25, [eaves + 1, eaves + 7.5]);
  stage(0, [eaves + 7.5, tower]);
  kit.box(plain, [-1.75, 5.95], [-t - 0.35, t + 0.35], [tower - 0.3, tower], 0x7c685a);
  for (let k = 0; k < 4; k++) for (const e of [-1, 1]) {
    const y = -t + 0.6 + (k * (2 * t - 1.2)) / 3;
    box([2.1 + e * (t + 0.05) - 0.25, 2.1 + e * (t + 0.05) + 0.25], [y - 0.45, y + 0.45], [tower, tower + 1]);
    const x = -1.4 + 0.6 + (k * 5.8) / 3;
    box([x - 0.45, x + 0.45], [e * (t + 0.05) - 0.25, e * (t + 0.05) + 0.25], [tower, tower + 1]);
  }
  kit.box(look.slate, [-1.2, 5.4], [-t + 0.2, t - 0.2], [tower - 0.1, tower + 0.1], 0x8d9298);
  for (const x of [-1.4, 5.6]) for (const y of [-t, t]) { spire(x, y, tower - 0.4, tower + 6, 0.5); box([x - 0.55, x + 0.55], [y - 0.55, y + 0.55], [eaves + 1, tower - 0.4], 0xe2d6cc); }
  for (const e of [-1.35, 1.35]) {
    gable(e, -1.4, [tower - 6.2, tower - 1.2], 1.5, -1, 'belfry'); gable(e, 5.6, [tower - 6.2, tower - 1.2], 1.5, 1, 'belfry');
    for (const way of [1, -1] as const) lancet(2.1 + e, way * t, [tower - 6.2, tower - 1.2], 1.5, way, 'belfry');
  }
  kit.cross(look.sheet, -1.4 - 0.29, [-1.3, 1.3], [eaves + 3.4, eaves + 6], -1, 0xffffff, uv('rose'));
  gable(0, -1.95, [foot + 6.4, eaves + 0.4], 2.4, -1);
  gable(0, -1.96, [foot, foot + 4.8], 3, -1, 'portal');
  for (const y of [-6.4, 6.4]) { gable(y, 0.6, [foot, foot + 4], 1.9, -1, 'portal'); gable(y, 0.6, [foot + 5.4, foot + 9], 1.5, -1); }
  yield;
  yield* kit.meshes(() => true, 'New Brunswick church');
}

/** An outline with its corners cut off, for each step of the office block. */
export const step = (l: number, d: number, cut = 5): Flat[] => [[-l, -d + cut], [-l + cut, -d], [l - cut, -d], [l, -d + cut], [l, d - cut], [l - cut, d], [-l + cut, d], [-l, d - cut]];

/** The white office block in steps on its brick car park, whose upper deck is as high as the platform beside it, with some cars, and a lunch truck. */
export function* office(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const top = PARK_TOP;
  kit.ring(look.brick, PARK, [-10, top], 0xb98a78, { tile: 2.4 });
  // In short pieces, as it rises and falls with the line like all that stands and is painted on it.
  kit.flat(look.paving, PARK, top, 0xa8a69f, 9.8, 6);
  // A white wall around the deck, seen from both sides.
  kit.ring(look.plain, PARK, [top - 0.35, top + 1], 0xd8d5cc);
  const outline = THREE.ShapeUtils.isClockWise(PARK.map(([u, o]) => new THREE.Vector2(u, o))) ? PARK.toReversed() : PARK;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nu, no] = [((b[1] - a[1]) / -l) * 0.25, ((b[0] - a[0]) / l) * 0.25];
    kit.quad(look.plain, [b[0] + nu, b[1] + no, top], [a[0] + nu, a[1] + no, top], [a[0] + nu, a[1] + no, top + 1], [b[0] + nu, b[1] + no, top + 1], 0xc9c5bb);
    kit.quad(look.plain, [a[0], a[1], top + 1], [b[0], b[1], top + 1], [b[0] + nu, b[1] + no, top + 1], [a[0] + nu, a[1] + no, top + 1], 0xe2dfd6);
  });
  for (const o of [-30, -39]) kit.box(look.plain, [-48.7, -46.5], [o - 2.8, o + 2.8], [-7.4, -3], 0x8c8e8c);

  // Bays on the deck beside the platform, two rows with a lane between, and cars in some of them.
  const cars: { m: THREE.Matrix4; colour: number }[][] = [[], []];
  const r = random(410);
  const paint = [0xd9dad8, 0x15161a, 0x6b6f73, 0x24416b, 0xa9adb0, 0x7d1a1c, 0xd9dad8, 0x33483a];
  for (const [o, face] of [[-11.2, 1], [-22.6, -1]]) for (let u = -33; u < 70; u += 2.75) {
    if (o < -20 && u > 30) continue;
    kit.box(look.plain, [u - 0.06, u + 0.06], [o - 2.6, o + 2.6], [top + 0.012, top + 0.016], 0xe8e6de);
    // The truck needs four of them, and drivers leave the ones beside it free.
    if (r() < (u > 40 ? 0.35 : 0.55) && !(o > -20 && u > 50)) cars[r() < 0.5 ? 0 : 1].push({ m: place(site.at, u + 1.37, o + (r() - 0.5) * 0.5, top + 0.02, (face * Math.PI) / 2 + (r() - 0.5) * 0.04), colour: paint[Math.floor(r() * paint.length)] });
  }
  for (const u of [-20, 12, 60]) {
    kit.box(look.plain, [u - 0.3, u + 0.3], [-17.2, -16.6], [top, top + 0.8], 0xc79a2a);
    kit.box(look.plain, [u - 0.07, u + 0.07], [-16.97, -16.83], [top, top + 8], HUE.black);
    kit.box(look.plain, [u - 0.25, u + 0.25], [-17.9, -15.9], [top + 7.9, top + 8.1], HUE.black);
  }
  yield;

  // The block itself. Each step is a little smaller than the one below.
  const at = skew(OFFICE);
  const base = site.level(OFFICE.u);
  const own = new Kit((x, y, h) => { const [u, o] = at(x, y); return base(u - OFFICE.u, o, h); });
  let h = top - 0.2;
  for (const [storeys, l, d] of OFFICE.steps) {
    const next = h + storeys * OFFICE.storey;
    const p = step(l, d);
    own.ring(look.office, p, [h, next], storeys > 1 || l > 10 ? 0xffffff : 0xb8b8b4, { bay: 7.4, storey: OFFICE.storey });
    own.flat(look.plain, p, next, 0xcfcdc6);
    own.ring(look.plain, step(l + 0.06, d + 0.06), [next - 0.5, next + 0.35], 0xe6e6e2);
    h = next;
  }
  yield;
  yield* kit.meshes((m) => m !== look.paving, 'New Brunswick car park');
  yield* own.meshes(() => true, 'New Brunswick office');
  for (const [i, list] of cars.entries()) {
    if (list.length) yield copies(shape(SHAPES[i]), look.car, list.map((c) => c.m), true, list.map((c) => c.colour));
  }
}

/** The larger buildings around, as far as they are seen from the train. */
export function* town(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const { p, h, look: name, bay, storey, tint } of TOWN) {
    const middle = p.reduce((s, q) => s + q[0], 0) / p.length;
    const base = site.level(middle);
    kit.space = (u, o, z) => base(u - middle, o, z);
    kit.ring(look[name], p, h, tint, { bay, storey });
    kit.flat(look.plain, p, h[1], HUE.tar);
    // A parapet, which also ends the picture cleanly.
    kit.ring(look.plain, p.map(([u, o]) => { const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); const l = Math.hypot(u - c[0], o - c[1]); return [u + ((u - c[0]) / l) * 0.12, o + ((o - c[1]) / l) * 0.12] as Flat; }), [h[1] - 0.6, h[1] + 0.5], name === 'glass' ? 0x9aa4ab : 0xd2ccc0);
    yield;
  }
  yield* kit.meshes(() => true, 'New Brunswick town');
}

/** A lunch truck with its window lit, on the upper deck of the car park behind the platform: where the campus once kept its own. */
export function* truck(site: Site, look: Look): Making {
  const base = site.level(63);
  const kit = new Kit((x, y, h) => base(x, y - 12.4, h + PARK_TOP));
  const { plain } = look;
  kit.box(plain, [-3.1, 2.1], [-1.15, 1.15], [0.55, 3.05], 0xead9b0);
  kit.box(plain, [2.1, 3.7], [-1.1, 1.1], [0.55, 2.35], 0xb1402c);
  kit.box(plain, [2.3, 3.74], [-0.95, 0.95], [1.45, 2.2], 0x2a343b);
  kit.box(plain, [-3.14, 2.12], [-1.19, 1.19], [0.75, 1], 0xb1402c);
  kit.box(plain, [-1, 0.4], [-0.5, 0.5], [3.05, 3.35], 0x9a9c9a);
  for (const x of [-1.9, 2.6]) for (const y of [-1.1, 1.1]) kit.bar(plain, [x, y - 0.12, 0.45], [x, y + 0.12, 0.45], 0.8, 0x17181a, 0.8);
  kit.wall(look.lit, [-2.7, 1.5], 1.17, [1.05, 2.98], 1, 0xffffff, uv('hatch'));
  // The flap over the window, a shelf below it, and the board with the prices leaning beside.
  kit.quad(plain, [1.4, 1.2, 2.7], [-2.6, 1.2, 2.7], [-2.6, 2.3, 3.15], [1.4, 2.3, 3.15], 0xb1402c);
  kit.quad(plain, [-2.6, 1.2, 2.68], [1.4, 1.2, 2.68], [1.4, 2.3, 3.13], [-2.6, 2.3, 3.13], 0xf2e4c4);
  kit.box(plain, [-2.5, 1.3], [1.2, 1.5], [1.32, 1.38], 0x8d8474);
  kit.quad(look.sheet, [3.5, 1.75, 0.05], [2.3, 1.75, 0.05], [2.3, 1.45, 1.25], [3.5, 1.45, 1.25], 0xffffff, uv('menu'));
  // A string of bulbs between two poles.
  for (const x of [-4, 4.4]) kit.box(plain, [x - 0.04, x + 0.04], [2.3, 2.38], [0, 3.6], HUE.black);
  for (let k = 0; k <= 14; k++) {
    const x = -4 + (k * 8.4) / 14;
    const h = 3.55 - 0.5 * Math.sin((k * Math.PI) / 14);
    kit.box(look.lamp, [x - 0.06, x + 0.06], [2.28, 2.4], [h - 0.14, h]);
  }
  yield* kit.meshes((m) => m === plain, 'New Brunswick truck');
}
