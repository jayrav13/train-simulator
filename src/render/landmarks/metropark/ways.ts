import * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { BRIDGE, FOOT, LIFT, LINK, STAIRS, TOP, TOWER, TURN, type Flat } from './plan';
import { frame } from './platforms';
import { uv } from './sheet';
import type { Site } from './site';

/**
 * The covered ways of the station, all alike: an arched roof of red ribbed metal on a frame of dark steel. Each follows a
 * line of places along its middle, and `side` is the way across it, to the left of who walks along.
 */
type Walk = { at: P[]; half: number };

const leftOf = (a: P, b: P): Flat => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
const shift = ([u, o, h]: P, [x, y]: Flat, d: number, up = 0): P => [u + x * d, o + y * d, h + up];

/** An arch of red sheet over a piece of a way, its underside pale. `high`: the foot of the arch above the floor. */
function vault(kit: Kit, look: Look, a: P, b: P, half: number, high: number, rise: number) {
  const side = leftOf(a, b);
  const n = 8;
  const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const ring = (t: number, wide: number, lift: number): [number, number] => { const x = -Math.cos((t / n) * Math.PI); return [x * wide, high + lift + Math.sin((t / n) * Math.PI) ** 0.85 * rise]; };
  for (let i = 0; i < n; i++) {
    const [d0, h0] = ring(i, half + 0.16, 0.06);
    const [d1, h1] = ring(i + 1, half + 0.16, 0.06);
    // The ribs run over the arch: the picture goes along the way, its seams across it.
    kit.quad(look.ribs, shift(a, side, d0, h0), shift(b, side, d0, h0), shift(b, side, d1, h1), shift(a, side, d1, h1), 0xffffff, [0, i / 4, Math.max(Math.round((long / 1.2) * 4), 1) / 4, (i + 1) / 4]);
    const [e0, g0] = ring(i, half + 0.1, 0);
    const [e1, g1] = ring(i + 1, half + 0.1, 0);
    kit.quad(look.plain, shift(b, side, e0, g0), shift(a, side, e0, g0), shift(a, side, e1, g1), shift(b, side, e1, g1), 0xbfc0bc);
  }
}
/** The red band around the open end of an arch. `way`: 1 if it is seen by who stands beyond `b`. */
function lip(kit: Kit, look: Look, a: P, b: P, half: number, high: number, rise: number, way: 1 | -1) {
  const side = leftOf(a, b);
  const p = way > 0 ? b : a;
  const n = 8;
  for (let i = 0; i < n; i++) {
    const at = (t: number, wide: number, lift: number): P => { const x = -Math.cos((t / n) * Math.PI); return shift(p, side, x * wide, high + lift + Math.sin((t / n) * Math.PI) ** 0.85 * rise); };
    const q = [at(i, half + 0.02, -0.14), at(i + 1, half + 0.02, -0.14), at(i + 1, half + 0.17, 0.08), at(i, half + 0.17, 0.08)];
    if (way > 0) kit.quad(look.plain, q[0], q[1], q[2], q[3], HUE.red); else kit.quad(look.plain, q[1], q[0], q[3], q[2], HUE.red);
  }
}

/** The end of an arch where a way turns, closed with red, seen by who stands before `a` */
function close(kit: Kit, look: Look, a: P, b: P, half: number, high: number, rise: number) {
  const side = leftOf(a, b);
  const at = (t: number): P => { const x = -Math.cos((t / 8) * Math.PI); return shift(a, side, x * (half + 0.16), high + 0.06 + Math.sin((t / 8) * Math.PI) ** 0.85 * rise); };
  for (let i = 0; i < 8; i++) { const [p, q, m] = [at(i), at(i + 1), shift(a, side, 0, high)]; kit.tri(look.plain, m, p, q, HUE.red); kit.tri(look.plain, m, q, p, 0xbfc0bc); }
}

/** Glass in dark frames along both sides of a way, upright and a little above the floor */
function sides(kit: Kit, look: Look, a: P, b: P, half: number, high: number) {
  const side = leftOf(a, b);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (const s of [half, -half]) frame(kit, look, [shift(a, side, s), shift(b, side, s)], [0.12, high * 0.38, high * 0.7, high], Math.max(Math.round(long / 1.35), 1), look.glass, { thick: 0.085 });
}

/** Steps or a level floor between two places, with white walls beside them */
function floor(kit: Kit, look: Look, a: P, b: P, half: number, deep = 0.34) {
  const side = leftOf(a, b);
  const drop = a[2] - b[2];
  const edge = (p: P, s: number, up: number) => shift(p, side, s, up);
  const n = Math.round(Math.abs(drop) / 0.168);
  if (n) {
    const at = (t: number, h: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, h];
    for (let i = 0; i < n; i++) {
      const [t0, t1] = [i / n, (i + 1) / n];
      const h = a[2] - (drop * (i + 1)) / n;
      const [p, q] = [at(t0, h), at(t1, h)];
      kit.quad(look.plain, edge(p, -half, 0), edge(q, -half, 0), edge(q, half, 0), edge(p, half, 0), 0xb0aea7);
      kit.quad(look.plain, edge(p, -half, 0), edge(p, half, 0), edge(p, half, drop / n), edge(p, -half, drop / n), 0x85837d);
    }
    // A black handrail down the middle.
    kit.bar(look.plain, [a[0], a[1], a[2] + 0.92], [b[0], b[1], b[2] + 0.92], 0.05, HUE.black);
    for (const t of [0.04, 0.5, 0.96]) { const p = at(t, a[2] - drop * t); kit.box(look.plain, [p[0] - 0.02, p[0] + 0.02], [p[1] - 0.02, p[1] + 0.02], [p[2] - 0.1, p[2] + 0.92], HUE.black); }
  } else kit.quad(look.paving, edge(a, -half, 0), edge(b, -half, 0), edge(b, half, 0), edge(a, half, 0), 0xe8e8e4, undefined, 6.1);
  for (const [s, way] of [[half, 1], [-half, -1]] as const) {
    const out = s + way * 0.12;
    const [p, q] = way > 0 ? [b, a] : [a, b];
    kit.quad(look.plain, edge(p, out, -deep), edge(q, out, -deep), edge(q, out, 0.16), edge(p, out, 0.16), HUE.wall);
    kit.quad(look.plain, edge(q, s, -deep * 0.5), edge(p, s, -deep * 0.5), edge(p, s, 0.16), edge(q, s, 0.16), HUE.wall);
    const [r, t] = way > 0 ? [a, b] : [b, a];
    kit.quad(look.plain, edge(r, s, 0.16), edge(t, s, 0.16), edge(t, out, 0.16), edge(r, out, 0.16), 0xd4d2ca);
  }
  kit.quad(look.plain, edge(a, half + 0.12, -deep), edge(b, half + 0.12, -deep), edge(b, -half - 0.12, -deep), edge(a, -half - 0.12, -deep), 0x6f6d68);
}

const [HIGH, RISE] = [2.3, 0.72];
/** A covered way with all of this, with posts down to the land where it hangs over it */
function covered(kit: Kit, look: Look, { at, half }: Walk, land: number, open: [boolean, boolean] = [false, true], [high, rise] = [HIGH, RISE]) {
  at.slice(1).forEach((b, i) => {
    const a = at[i];
    floor(kit, look, a, b, half);
    sides(kit, look, a, b, half, high);
    vault(kit, look, a, b, half, high, rise);
    if (i === 0 && open[0]) lip(kit, look, a, b, half, high, rise, -1);
    if (i === at.length - 2 && open[1]) lip(kit, look, a, b, half, high, rise, 1);
  });
  // Posts of steel below the landings.
  for (const p of at.slice(1, -1)) for (const s of [half, -half]) {
    const h = p[2];
    const q = shift(p, leftOf(at[0], at[1]), s);
    if (h - land > 1.4) kit.box(look.plain, [q[0] - 0.1, q[0] + 0.1], [q[1] - 0.1, q[1] + 0.1], [Math.max(land - 0.5, h - 4.6), h - 0.3], HUE.steel);
  }
}

/** Three stairs from the platform towards New York down the bank, and the one that turns beside the clock tower. */
export function* stairs(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const { u, half, path } of STAIRS) { covered(kit, look, { at: path.map(([o, h]): P => [u, o, h]), half }, FOOT); yield; }
  const { down, half, first, half1, along, middle, half2, to, last, at, foot } = TURN;
  covered(kit, look, { at: [[down, first[0], TOP], [down, first[1], half1]], half }, FOOT, [false, false]);
  // The corner, the second flight along the platform, and the landing under the lift's bridge.
  kit.box(look.paving, [down - half - 0.1, along[0]], [middle - half, first[1]], [half1 - 0.3, half1], 0xe8e8e4, 6.1);
  vault(kit, look, [down - half, middle, half1], [along[0], middle, half1], half, HIGH, RISE);
  close(kit, look, [down - half, middle, half1], [along[0], middle, half1], half, HIGH, RISE);
  frame(kit, look, [[down - half, middle - half, half1], [along[0], middle - half, half1]], [0.12, 0.9, 1.6, HIGH], 2, look.glass, { thick: 0.085 });
  frame(kit, look, [[down - half, first[1], half1], [down - half, middle - half, half1]], [0.12, 0.9, 1.6, HIGH], 2, look.glass, { thick: 0.085 });
  covered(kit, look, { at: [[along[0], middle, half1], [along[1], middle, half2], [to, middle, half2]], half }, FOOT, [false, false], [1.95, 0.3]);
  for (const u of [down - half, along[1], 127.5, to - 0.2]) for (const o of [middle - half, middle + half]) kit.box(look.plain, [u - 0.1, u + 0.1], [o - 0.1, o + 0.1], [FOOT - 0.3, half2 - 0.2], HUE.steel);
  covered(kit, look, { at: [[at, last[0], half2], [at, last[1], foot]], half: 1.5 }, FOOT);
  yield;
  yield* meshes(kit, 'Metropark stairs', [look.glass]);
}

/** The bridges to the garages: walls of beige concrete, mesh above them, an arched roof; and the glass one to the lift. */
export function* bridges(site: Site, look: Look): Making {
  const kit = new Kit(site.at);
  for (const { from, to, half, floor: [h0, h1], posts } of [BRIDGE, LINK]) {
    const a: P = [from[0], from[1], h0];
    const b: P = [to[0], to[1], h1];
    const side = leftOf(a, b);
    const mid = (t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const long = Math.abs(b[1] - a[1]);
    const n = Math.round(long / 6.2);
    for (let i = 0; i < n; i++) {
      const [p, q] = [mid(i / n), mid((i + 1) / n)];
      const l = long / n / 6;
      const edge = (x: P, s: number, up: number) => shift(x, side, s, up);
      kit.quad(look.paving, edge(p, -half, 0), edge(q, -half, 0), edge(q, half, 0), edge(p, half, 0), 0xd6d6d2, undefined, 6.1);
      kit.quad(look.plain, edge(p, half + 0.25, -0.62), edge(q, half + 0.25, -0.62), edge(q, -half - 0.25, -0.62), edge(p, -half - 0.25, -0.62), 0x8a8172);
      for (const [s, way] of [[half, 1], [-half, -1]] as const) {
        const out = s + way * 0.25;
        const [x, y] = way > 0 ? [q, p] : [p, q];
        kit.quad(look.cast, edge(x, out, -0.62), edge(y, out, -0.62), edge(y, out, 1.06), edge(x, out, 1.06), 0xffffff, [0, 0, l, 1]);
        kit.quad(look.cast, edge(y, s, 0), edge(x, s, 0), edge(x, s, 1.06), edge(y, s, 1.06), 0xf2eee4, [0, 0.2, l, 0.8]);
        const [r, t] = way > 0 ? [p, q] : [q, p];
        kit.quad(look.plain, edge(r, s, 1.06), edge(t, s, 1.06), edge(t, out, 1.06), edge(r, out, 1.06), 0xc8bca4);
        frame(kit, look, [edge(p, s + way * 0.12, 1.06), edge(q, s + way * 0.12, 1.06)], [0.03, 1.3], 3, null, { thick: 0.08 });
        kit.quad(look.mesh, edge(p, s + way * 0.12, 1.08), edge(q, s + way * 0.12, 1.08), edge(q, s + way * 0.12, 2.36), edge(p, s + way * 0.12, 2.36), 0x303234, [0.03, 0, 2.5, 0.8]);
      }
      vault(kit, look, p, q, half + 0.12, 2.38, 0.85);
      const m = mid((i + 0.5) / n);
      kit.box(look.lamp, [m[0] - 0.07, m[0] + 0.07], [m[1] - 1.1, m[1] + 1.1], [m[2] + 3, m[2] + 3.05]);
    }
    lip(kit, look, mid(0), mid(1), half + 0.12, 2.38, 0.85, -1);
    // Twin pillars of the same concrete, and a beam on them.
    for (const o of posts) {
      const t = (o - a[1]) / (b[1] - a[1]);
      const [u, , h] = mid(t);
      for (const s of [-1.05, 1.05]) kit.box(look.cast, [u + s - 0.36, u + s + 0.36], [o - 0.36, o + 0.36], [FOOT - 0.5, h - 1.1], 0xffffff, 6);
      kit.box(look.cast, [u - half - 0.1, u + half + 0.1], [o - 0.45, o + 0.45], [h - 1.15, h - 0.6], 0xffffff, 6);
    }
    yield;
  }
  // To the lift: level, all glass, below a roof of red sheet that slopes to one side.
  const { u, o } = LIFT;
  const high = [0.1, 1, 1.9, 2.75];
  kit.box(look.paving, u, [o[1], o[0]], [TOP - 0.3, TOP], 0xe8e8e4, 6.1);
  for (const x of u) frame(kit, look, [[x, o[0], TOP], [x, o[1], TOP]], high, 8, look.glass, { thick: 0.085 });
  for (const x of u) for (const y of [-9.8, -13.6, -17.7]) kit.box(look.plain, [x - 0.11, x + 0.11], [y - 0.11, y + 0.11], [FOOT - 0.3, TOP + 2.8], HUE.steel);
  const roof = (up: number): P[] => [[u[0] - 0.25, o[1], TOP + 2.85 + up], [u[1] + 0.25, o[1], TOP + 3.15 + up], [u[1] + 0.25, o[0] - 0.55, TOP + 3.15 + up], [u[0] - 0.25, o[0] - 0.55, TOP + 2.85 + up]];
  const [top, low] = [roof(0.12), roof(0)];
  kit.quad(look.seams, top[1], top[2], top[3], top[0], 0xffffff, [0, 0, 7, 2.6]);
  kit.quad(look.plain, low[3], low[2], low[1], low[0], 0xbfc0bc);
  for (const [i, j] of [[0, 1], [1, 2], [3, 0]]) kit.quad(look.plain, low[i], low[j], top[j], top[i], HUE.red);
  yield;
  yield* meshes(kit, 'Metropark bridges', [look.glass, look.mesh, look.lamp]);
}

/** The clock tower, which is the lift: brick, and a cage of steel bars with a clock on each side. */
export function* tower(site: Site, look: Look, clocks: Clocks): Making {
  const kit = new Kit(site.level((TOWER.u[0] + TOWER.u[1]) / 2));
  const { brick, cage } = TOWER;
  const [w, d] = [(TOWER.u[1] - TOWER.u[0]) / 2, (TOWER.o[1] - TOWER.o[0]) / 2];
  const o = (TOWER.o[0] + TOWER.o[1]) / 2;
  kit.box(look.brick, [-w, w], [o - d, o + d], [FOOT - 0.5, brick], 0xffffff, 1.6);
  kit.box(look.plain, [-w - 0.07, w + 0.07], [o - d - 0.07, o + d + 0.07], [brick, brick + 0.14], 0x8f887a);
  const c: [number, number][] = [[-w, o - d], [w, o - d], [w, o + d], [-w, o + d]];
  const mid = (brick + 0.14 + cage) / 2;
  c.forEach(([x, y], i) => {
    const [p, q] = c[(i + 1) % 4];
    kit.bar(look.plain, [x, y, brick], [x, y, cage], 0.14, HUE.steel);
    for (const h of [brick + 0.22, cage]) kit.bar(look.plain, [x, y, h], [p, q, h], 0.13, HUE.steel);
    // From each corner a bar runs towards the ring around the clock.
    const at = (t: number, h: number): P => [x + (p - x) * t, y + (q - y) * t, h];
    for (const [t, h, s, k] of [[0, brick + 0.2, 0.26, -0.68], [1, brick + 0.2, 0.74, -0.68], [0, cage, 0.26, 0.68], [1, cage, 0.74, 0.68], [0, mid, 0.2, 0], [1, mid, 0.8, 0], [0.5, brick + 0.2, 0.5, -0.92], [0.5, cage, 0.5, 0.92]]) kit.bar(look.plain, at(t, h), at(s, mid + k), 0.07, HUE.steel);
  });
  // Bars across the top and in the middle, which one sees from below.
  for (const h of [cage, brick + 0.22]) { kit.bar(look.plain, [c[0][0], c[0][1], h], [c[2][0], c[2][1], h], 0.08, HUE.steel); kit.bar(look.plain, [c[1][0], c[1][1], h], [c[3][0], c[3][1], h], 0.08, HUE.steel); }
  // The faces, each in front of its side of the cage, with a dark drum behind it.
  const faces: Parameters<Clocks['make']>[1] = [];
  for (const [u, v, nu, nv] of [[0, o - d, 0, -1], [0, o + d, 0, 1], [-w, o, -1, 0], [w, o, 1, 0]] as const) {
    const at = (x: number, y: number, out: number): P => [u + nu * out - nv * x, v + nv * out + nu * x, mid + y];
    const r = TOWER.face;
    const n = 28;
    for (let i = 0; i < n; i++) {
      const [s, t] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
      const [a, b] = [at(Math.cos(s) * r, Math.sin(s) * r, 0.1), at(Math.cos(t) * r, Math.sin(t) * r, 0.1)];
      const pic = uv('clock');
      const spot = (x: number, y: number) => [(pic[0] + pic[2]) / 2 + ((pic[2] - pic[0]) / 2) * x, (pic[1] + pic[3]) / 2 + ((pic[3] - pic[1]) / 2) * y];
      kit.tri(look.lit, at(0, 0, 0.1), a, b, 0xbdbdbd, [...spot(0, 0), ...spot(Math.cos(s), Math.sin(s)), ...spot(Math.cos(t), Math.sin(t))]);
      const [c0, c1] = [at(Math.cos(s) * r, Math.sin(s) * r, -0.12), at(Math.cos(t) * r, Math.sin(t) * r, -0.12)];
      kit.quad(look.plain, c0, c1, b, a, HUE.black);
      kit.tri(look.plain, at(0, 0, -0.12), c1, c0, 0x2c2f30);
    }
    faces.push({ middle: kit.space(...at(0, 0, 0.1)), out: kit.space(...at(0, 0, 1.1)) });
  }
  yield* meshes(kit, 'Metropark clock tower', [look.lit]);
  yield* clocks.make(look, faces);
}

/** The hands on the four faces, turned to the time of day where the player is. */
export class Clocks {
  private hands: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];
  private shown = -1;

  /** Makes them anew: the middle of each face, and a place straight in front of it */
  *make(look: Look, faces: { middle: THREE.Vector3; out: THREE.Vector3 }[]): Making {
    this.hands = [];
    this.shown = -1;
    const hand = (long: number, wide: number, up: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wide, long, 0.012).translate(0, long * 0.36, up), look.black);
      m.name = 'Metropark clock';
      return m;
    };
    for (const { middle, out } of faces) {
      const z = out.clone().sub(middle).setY(0).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const face = new THREE.Group();
      face.name = 'Metropark clock';
      face.position.copy(middle);
      face.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, z), up, z));
      const pair = { hour: hand(0.62, 0.085, 0.025), minute: hand(0.95, 0.055, 0.045) };
      face.add(pair.hour, pair.minute);
      this.hands.push(pair);
      this.shown = -1;
      yield face;
    }
  }

  /** Says whether the hands moved. */
  update(eye: THREE.Vector3, centre: THREE.Vector3): boolean {
    if (!this.hands.length || Math.abs(eye.x - centre.x) > 600 || Math.abs(eye.z - centre.z) > 600) return false;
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
