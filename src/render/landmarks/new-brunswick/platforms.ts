import * as THREE from 'three';
import type { Making } from '../../geometry';
import { HUE, type Look } from './look';
import { ANNEX, BAY, CLEAR, EDGE, FOUR, HOUSE, LIFT, ONE, ROOF, TOP, TWO } from './plan';
import { uv } from './sheet';
import { copies, Kit, place, type Site } from './site';

/** The two platforms as the same thing seen from their own track: `out` metres from its middle towards the back. */
export const SIDES = {
  one: { ...ONE, roof: ROOF.one, across: (out: number) => -out, deep: -ONE.back },
  two: { ...TWO, roof: ROOF.two, across: (out: number) => FOUR + out, deep: TWO.back - FOUR },
};
export type Side = (typeof SIDES)[keyof typeof SIDES];

/** Everything between two places across, whichever way round that platform has them */
const span = (s: Side, a: number, b: number): [number, number] => { const [x, y] = [s.across(a), s.across(b)]; return x < y ? [x, y] : [y, x]; };
/** The way its track lies, seen from the platform: towards larger or smaller `o` */
const facing = (s: Side): 1 | -1 => (s.across(1) < s.across(0) ? 1 : -1);

/** How far back the floor reaches: to the doors of the house, and around the lift. */
export function depth(s: Side, u: number) {
  if (s.back === ONE.back) return u > ANNEX.u[0] - 0.4 && u < HOUSE.middle + HOUSE.half + 4 ? -HOUSE.track : s.deep;
  return u > LIFT.u[0] - 1.5 && u < LIFT.u[1] + 4 ? LIFT.o[1] - FOUR : s.deep;
}

/** Floors on concrete piers, with a worn yellow strip and an edge of planks, open and dark below. */
export function* platforms(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const s of Object.values(SIDES)) {
    const cuts = new Set<number>([s.from, s.to]);
    for (let u = s.roof.from; u > s.from; u -= BAY) cuts.add(u);
    for (let u = s.roof.from; u < s.to; u += BAY) cuts.add(u);
    for (const u of s === SIDES.one ? [ANNEX.u[0] - 0.4, HOUSE.middle + HOUSE.half + 4] : [LIFT.u[0] - 1.5, LIFT.u[1] + 4]) cuts.add(u);
    const at = [...cuts].sort((a, b) => a - b);
    for (let i = 1; i < at.length; i++) {
      const u: [number, number] = [at[i - 1], at[i]];
      const back = depth(s, (u[0] + u[1]) / 2);
      const l = u[1] - u[0];
      kit.floor(look.paving, u, span(s, EDGE + 0.9, back), TOP, 1, undefined, undefined, 4.9);
      // The dots are on the side of the track.
      const [o0, o1] = span(s, EDGE + 0.12, EDGE + 0.9);
      kit.floor(look.strip, u, [o0, o1], TOP, 1, undefined, facing(s) > 0 ? [0, 1, l / 1.2, 0] : [0, 0, l / 1.2, 1]);
      kit.floor(look.plain, u, span(s, EDGE, EDGE + 0.12), TOP, 1, HUE.wood);
      // Two planks along the edge, the slab above the piers, and the dark behind them.
      kit.wall(look.plain, u, s.across(EDGE), [TOP - 0.34, TOP], facing(s), HUE.wood);
      kit.floor(look.plain, u, span(s, EDGE, EDGE + 1.9), TOP - 0.34, -1, HUE.dark);
      kit.wall(look.plain, u, s.across(EDGE + 1.9), [-1.4, TOP - 0.34], facing(s), HUE.dark);
      kit.wall(look.plain, u, s.across(back), [TOP - 1.9, TOP], -facing(s) as 1 | -1, HUE.concrete);
      kit.box(look.plain, [u[0] - 0.42, u[0] + 0.42], span(s, EDGE + 0.3, EDGE + 1.7), [-1.5, TOP - 0.34], HUE.concrete);
      if (i % 8 === 0) yield;
    }
    for (const [u, front] of [[s.from, -1], [s.to, 1]] as const) kit.cross(look.plain, u, span(s, EDGE, depth(s, u)), [-1.5, TOP], front, HUE.concrete);
    yield;
  }
  yield* kit.meshes((m) => m !== look.strip && m !== look.paving);
}

/** The roofs: a row of steel posts with arms, a band of red-brown along the edge, ribbed metal above and below. */
export function* roofs(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  const { low, deep, fall, front, posts } = ROOF;
  for (const s of Object.values(SIDES)) {
    const n = Math.round((s.roof.to - s.roof.from) / BAY);
    // By the house the roof is a wide porch that touches it.
    const back = (u: number) => (s === SIDES.one && u > HOUSE.middle - HOUSE.half - 1 && u < HOUSE.middle + HOUSE.half + 1 ? -HOUSE.track : s.deep);
    const under = (out: number) => low - (fall * (out - front)) / (s.deep - front);
    for (let i = 0; i < n; i++) {
      const u: [number, number] = [s.roof.from + i * BAY, s.roof.from + (i + 1) * BAY];
      const b = back((u[0] + u[1]) / 2);
      const [a0, a1] = span(s, front, b);
      const [h0, h1] = facing(s) > 0 ? [under(b), low] : [low, under(b)];
      const l = BAY / 1.2;
      const w = (b - front) / 1.2;
      // Above it lies pale metal, a little lower than the band around it.
      const top = deep - 0.06;
      kit.quad(look.ribs, [u[0], a0, h0 + top], [u[1], a0, h0 + top], [u[1], a1, h1 + top], [u[0], a1, h1 + top], 0xf2f0ea, [0, 0, l, w]);
      kit.quad(look.ribs, [u[1], a0, h0 + 0.12], [u[0], a0, h0 + 0.12], [u[0], a1, h1 + 0.12], [u[1], a1, h1 + 0.12], 0x8d8478, [0, 0, l, w]);
      const band = (out: number, hh: number, way: 1 | -1) => {
        const o = s.across(out);
        kit.box(look.plain, u, o < s.across(out + 1) ? [o, o + 0.1] : [o - 0.1, o], [hh, hh + deep], HUE.band);
        kit.wall(look.plain, u, o + way * 0.012, [hh + deep - 0.09, hh + deep], way, 0x96606a);
      };
      band(front, low, facing(s));
      if (b === s.deep) band(b - 0.1, under(b), -facing(s) as 1 | -1);
      // Pipes and a tray of wires, all along.
      for (const [out, wide] of [[front + 0.7, 0.07], [front + 0.95, 0.05], [posts + 0.5, 0.16]]) kit.box(look.plain, u, span(s, out, out + wide), [low - 0.06, low + 0.02], 0x6c6662);
    }
    // What hangs below: an arm across at each post, a post, and a brace on either side of it.
    for (let i = 0; i <= n; i++) {
      const u = s.roof.from + i * BAY;
      const b = back(Math.min(u, s.roof.to - 1));
      const o = s.across(posts);
      kit.bar(look.plain, [u, s.across(front + 0.12), low - 0.02], [u, s.across(b), under(b) - 0.02], 0.13, HUE.post, 0.26);
      kit.box(look.plain, [u - 0.12, u + 0.12], [o - 0.12, o + 0.12], [TOP, under(posts)], HUE.post);
      kit.box(look.plain, [u - 0.2, u + 0.2], [o - 0.2, o + 0.2], [TOP, TOP + 0.12], HUE.post);
      for (const [du, d] of [[0, 0.95], [0, -0.95], [0.95, 0], [-0.95, 0]] as const) {
        if ((i === 0 && du < 0) || (i === n && du > 0)) continue;
        kit.bar(look.plain, [u, o, low - 1.05], [u + du, o + d, low - 0.12], 0.11, HUE.post, 0.16);
      }
      if (b !== s.deep) kit.box(look.plain, [u - 0.08, u + 0.08], span(s, s.deep - 0.1, s.deep + 0.06), [TOP, under(s.deep)], HUE.post);
    }
    kit.box(look.plain, [s.roof.from, s.roof.to], span(s, posts - 0.09, posts + 0.09), [low - 0.14, low + 0.1], HUE.post);
    // The ends of the roof.
    for (const [u, way] of [[s.roof.from, -1], [s.roof.to, 1]] as const) {
      kit.box(look.plain, way > 0 ? [u, u + 0.08] : [u - 0.08, u], span(s, front, back(u - way)), [low - fall, low + deep], HUE.band);
    }
    yield;
  }
  yield* kit.meshes();
}

/** Where posters hang on the fence at the back, as pairs of a place and how many. Seeded by hand, as they are in life: in clusters. */
const POSTERS = { one: [-61, -57.6, -47, -34, -31.4, -28.8, -12, 5, 8, 22, 45, 48, 66, 82], two: [-50, -47, -12, 8, 24, 27, 30, 52, 55, 78, 96] };

/** The hands of the station clock, on both of its faces. They are turned to the time of day where the player is. */
export class Clock {
  private hands: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];
  private shown = -1;

  /** Makes them anew, at the middle of each face */
  *make(site: Site, look: Look, u: number, o: number, h: number): Making {
    this.hands = [];
    this.shown = -1;
    const hand = (long: number, wide: number, up: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wide, long, 0.01).translate(0, long * 0.4, up), look.black);
      m.name = 'New Brunswick clock';
      return m;
    };
    for (const front of [1, -1] as const) {
      const middle = site.at(u + front * 0.075, o, h);
      const out = site.at(u + front, o, h).sub(site.at(u, o, h)).setY(0).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const face = new THREE.Group();
      face.name = 'New Brunswick clock';
      face.position.copy(middle);
      face.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, out), up, out));
      const pair = { hour: hand(0.27, 0.05, 0.014), minute: hand(0.38, 0.032, 0.026) };
      face.add(pair.hour, pair.minute);
      this.hands.push(pair);
      this.shown = -1;
      yield face;
    }
  }

  /** Says whether the hands moved. */
  update(eye: THREE.Vector3, centre: THREE.Vector3): boolean {
    if (!this.hands.length || Math.abs(eye.x - centre.x) > 400 || Math.abs(eye.z - centre.z) > 400) return false;
    const now = new Date();
    const minute = now.getMinutes();
    if (minute === this.shown) return false;
    this.shown = minute;
    for (const { hour, minute: long } of this.hands) {
      long.rotation.z = (-minute / 30) * Math.PI;
      hour.rotation.z = -((now.getHours() % 12) / 6 + minute / 360) * Math.PI;
      // Things in the world keep their place unless told.
      for (const h of [long, hour]) { h.updateMatrix(); h.matrixWorldNeedsUpdate = true; }
    }
    return true;
  }
}

/** What hangs, stands and is fixed on the platforms: boards, fences, posters, benches, lamps. */
export function* furniture(site: Site, look: Look, hands = new Clock()): Making {
  const kit = new Kit(site.at);
  const benches: THREE.Matrix4[] = [];
  const bins: THREE.Matrix4[] = [];
  const lights: THREE.Matrix4[] = [];
  const { low } = ROOF;

  /** A board across the platform, read from both ends of it. */
  const across = (u: number, o: [number, number], h: [number, number], piece: 'one' | 'two' | 'slogan', stands: number | null) => {
    for (const front of [1, -1] as const) kit.cross(look.sheet, u + front * 0.055, o, h, front, 0xffffff, uv(piece));
    kit.box(look.plain, [u - 0.045, u + 0.045], [o[0] - 0.03, o[1] + 0.03], [h[0] - 0.03, h[1] + 0.03], HUE.black);
    for (const x of [o[0] + 0.3, o[1] - 0.3]) kit.box(look.plain, [u - 0.03, u + 0.03], [x - 0.03, x + 0.03], stands === null ? [TOP, h[0]] : [h[1], stands], HUE.post);
  };
  /** And along it, read from the trains. */
  const beside = (u: number, o: number, h: [number, number], long: number, piece: 'one' | 'two', from: number) => {
    const span: [number, number] = [u - long / 2, u + long / 2];
    for (const front of [1, -1] as const) kit.wall(look.sheet, span, o + front * 0.055, h, front, 0xffffff, uv(piece));
    kit.box(look.plain, [span[0] - 0.03, span[1] + 0.03], [o - 0.045, o + 0.045], [h[0] - 0.03, h[1] + 0.03], HUE.black);
    for (const x of [span[0] + 0.4, span[1] - 0.4]) kit.box(look.plain, [x - 0.025, x + 0.025], [o - 0.025, o + 0.025], [h[1], from], HUE.post);
  };

  for (const [key, s] of Object.entries(SIDES) as ['one' | 'two', Side][]) {
    const { roof } = s;
    const n = Math.round((roof.to - roof.from) / BAY);
    for (let i = 0; i < n; i++) {
      const u = roof.from + (i + 0.5) * BAY;
      for (const out of [ROOF.front + 0.75, 5.1]) lights.push(place(site.at, u, s.across(out), low - 0.02));
      // As the real ones hang: along the platform, from the front of the roof. And, our own, across it.
      if (i % 5 === 2) beside(u, s.across(ROOF.front + 0.3), [low - 0.72, low - 0.1], 3.17, key, low);
      if (i % 5 === 4) across(u, span(s, 2.75, 5.95), [low - 0.8, low - 0.175], key, low);
      if (i % 3 === 1 && !(s === SIDES.one && u < HOUSE.middle + HOUSE.half)) benches.push(place(site.at, u, s.across(5.75), TOP, facing(s) > 0 ? Math.PI : 0));
      if (i % 6 === 3) bins.push(place(site.at, u + 1.6, s.across(5.3), TOP));
    }
    // The open ends: the name on two posts, close to where the front of a train stops, and lamps.
    for (const u of key === 'one' ? [57, 77.5, -107] : [-79, -98.5, 26, 58, 90]) across(u, span(s, 2.75, 5.95), [TOP + 2.05, TOP + 2.675], key, null);
    for (let u = roof.to + 10; u < s.to - 2; u += 14) lamp(kit, s, u, look);
    for (let u = roof.from - 9; u > s.from + 2; u -= 14) lamp(kit, s, u, look);
    if (key === 'one') for (const u of [50, 67]) benches.push(place(site.at, u, s.across(6.1), TOP, Math.PI));
    else for (const u of [16, 44, 70]) benches.push(place(site.at, u, s.across(5.7), TOP));

    fence(kit, s, look);
    POSTERS[key].forEach((u, i) => {
      // In front of the rails of the fence, and never where the lift is.
      if (key === 'two' && u > LIFT.u[0] - 2 && u < LIFT.u[1] + 2) return;
      const o = s.across(depth(s, u) - 0.17);
      const half = 0.62;
      kit.box(look.plain, [u - half - 0.04, u + half + 0.04], o < s.across(0) ? [o - 0.06, o - 0.01] : [o + 0.01, o + 0.06], [TOP + 0.66, TOP + 2.44], HUE.black);
      kit.wall(look.sheet, [u - half, u + half], o, [TOP + 0.7, TOP + 2.4], facing(s), 0xffffff, uv('posters', { part: (i * 3 + (key === 'two' ? 1 : 0)) % 8, of: 8 }));
    });
    yield;
  }

  // The clock hangs below the roof towards Trenton, as in photographs. The line beside it, from a newspaper of 1928, is our own.
  const clock = SIDES.two.roof.from + 8 * BAY + 1.2;
  const h: [number, number] = [low - 1.12, low - 0.1];
  const [near, face, far] = [2.98, 4, 6].map((out) => SIDES.two.across(out));
  for (const front of [1, -1] as const) {
    kit.cross(look.sheet, clock + front * 0.075, [near, face], h, front, 0xffffff, uv('clock'));
    kit.cross(look.sheet, clock + front * 0.075, [face, far], h, front, 0xffffff, uv('slogan'));
  }
  kit.box(look.plain, [clock - 0.06, clock + 0.06], [near - 0.04, far + 0.04], [h[0] - 0.04, h[1] + 0.04], HUE.black);
  yield* hands.make(site, look, clock, (near + face) / 2, (h[0] + h[1]) / 2);
  // Ticket machine by the door, in the only bright colour of the platform.
  const m = HOUSE.middle - 5;
  kit.box(look.plain, [m - 0.45, m + 0.45], [-7.9, -7.25], [TOP, TOP + 1.95], HUE.orange);
  kit.wall(look.sheet, [m - 0.45, m + 0.45], -7.235, [TOP + 0.1, TOP + 1.95], 1, 0xffffff, uv('machine'));
  // The big board that greets those who come home, on the other platform across from the end of the house.
  const w = SIDES.two.across(depth(SIDES.two, -36) - 0.15);
  kit.box(look.plain, [-39.6, -32.4], [w, w + 0.12], [TOP + 0.55, TOP + 3.35], HUE.post);
  kit.wall(look.lit, [-39.5, -32.5], w - 0.012, [TOP + 0.62, TOP + 3.25], -1, 0x9a9a9a, uv('welcome'));
  yield;

  // Low panels of mesh between the two fast tracks.
  for (let u = -138; u < 62; u += 3.4) {
    const o = 5.68;
    for (const x of [u, u + 3.25]) kit.box(look.plain, [x - 0.03, x + 0.03], [o - 0.03, o + 0.03], [-0.5, 1.02], 0x6c675f);
    for (const y of [0.05, 0.95]) kit.box(look.plain, [u, u + 3.25], [o - 0.02, o + 0.02], [y, y + 0.045], 0x6c675f);
    kit.wall(look.mesh, [u, u + 3.25], o, [0.08, 0.95], 1, 0xb0aca4, [0, 0.05, 1.1, 0.35]);
  }
  yield;
  yield* kit.meshes((m) => m === look.plain, 'New Brunswick furniture');
  yield copies(bench(), look.plain, benches);
  yield copies(new THREE.CylinderGeometry(0.29, 0.26, 1.05, 10).translate(0, 0.525, 0), look.black, bins);
  // A few of the lamps are out.
  yield copies(new THREE.CylinderGeometry(0.17, 0.2, 0.1, 10).translate(0, -0.05, 0), look.lamp, lights, false, lights.map((_, i) => (i % 17 === 6 ? 0x2a2724 : 0xffffff)));
}

/** A lamp on a red-brown post at the back of the open platform. */
function lamp(kit: Kit, s: Side, u: number, look: Look) {
  const o = s.across(depth(s, u) - 0.45);
  const front = facing(s);
  kit.box(look.plain, [u - 0.06, u + 0.06], [o - 0.06, o + 0.06], [TOP, TOP + 4.6], HUE.post);
  kit.box(look.plain, [u - 0.045, u + 0.045], front > 0 ? [o, o + 1.1] : [o - 1.1, o], [TOP + 4.52, TOP + 4.6], HUE.post);
  const end = o + front * 1.2;
  kit.box(look.plain, [u - 0.2, u + 0.2], [end - 0.32, end + 0.32], [TOP + 4.44, TOP + 4.62], HUE.post);
  kit.floor(look.lamp, [u - 0.15, u + 0.15], [end - 0.26, end + 0.26], TOP + 4.42, -1);
}

/** Red-brown rails with mesh behind them, along the back of a platform. */
function fence(kit: Kit, s: Side, look: Look) {
  const post = (u: number, o: number) => kit.box(look.plain, [u - 0.05, u + 0.05], [o - 0.05, o + 0.05], [TOP, TOP + 1.32], HUE.post);
  const from = s === SIDES.one ? HOUSE.middle + HOUSE.half + 4 : s.from + 5.5;
  const skip = (u: number) => s === SIDES.two && ((u > LIFT.u[0] - 1 && u < LIFT.u[1] + 1) || (u > -82.5 && u < -77.5));
  for (let u = from; u < s.to - 0.1; u += BAY / 2) {
    const to = Math.min(u + BAY / 2, s.to);
    if (skip((u + to) / 2)) continue;
    const o = s.across(depth(s, (u + to) / 2) - 0.08);
    post(u, o);
    for (const y of [0.55, 1.2]) kit.box(look.plain, [u, to], [o - 0.035, o + 0.035], [TOP + y, TOP + y + 0.12], HUE.band);
    kit.wall(look.mesh, [u, to], o - facing(s) * 0.06, [TOP + 0.08, TOP + 1.9], facing(s), 0xffffff, [0, 0, 0.8, 1]);
  }
  // The ends are closed with a rail.
  for (const u of [s.from + 0.06, s.to - 0.06]) {
    const [a, b] = span(s, CLEAR + 0.35, depth(s, u));
    for (const o of [a, (a + b) / 2, b]) post(u, o);
    for (const y of [0.55, 1.2]) kit.box(look.plain, [u - 0.035, u + 0.035], [a, b], [TOP + y, TOP + y + 0.12], HUE.band);
  }
}

/** A bench of dark slats on cast legs, looking the way its z points. */
function bench() {
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const kit = new Kit((u, o, h) => at(u, h, -o));
  const plain = new THREE.MeshBasicMaterial();
  for (let k = 0; k < 4; k++) kit.box(plain, [-1.1, 1.1], [-0.24 + k * 0.13, -0.14 + k * 0.13], [0.42, 0.46], HUE.black);
  for (let k = 0; k < 4; k++) kit.box(plain, [-1.1, 1.1], [0.26 + k * 0.02, 0.29 + k * 0.02], [0.52 + k * 0.12, 0.61 + k * 0.12], HUE.black);
  for (const x of [-1, 0, 1]) { kit.box(plain, [x - 0.03, x + 0.03], [-0.24, 0.3], [0, 0.42], HUE.black); kit.box(plain, [x - 0.03, x + 0.03], [-0.24, 0.26], [0.62, 0.66], HUE.black); }
  const [mesh] = [...kit.meshes()];
  plain.dispose();
  return mesh.geometry.translate(mesh.position.x, mesh.position.y, mesh.position.z);
}
