import * as THREE from 'three';
import type { Rails } from '../../../route-file';
import { Builder, toScene } from '../../geometry';
import type { WorldData } from '../../load';

/**
 * The station is described in its own axes: `u` metres along the Northeast Corridor towards New York,
 * `v` metres to the left of that (roughly north), from the point of track 2 where the game marks the station.
 */
const ORIGIN: [number, number] = [57031.955, 60592.423];
const AXIS: [number, number] = [0.8576759598578703, 0.5141905754502711];
/** Turn about the upright axis that lays a model's x along `u` */
export const TURN = Math.atan2(AXIS[1], AXIS[0]);

export const toRoute = (u: number, v: number): [number, number] => [ORIGIN[0] + u * AXIS[0] - v * AXIS[1], ORIGIN[1] + u * AXIS[1] + v * AXIS[0]];
export const toLocal = (x: number, y: number): [number, number] => {
  const [dx, dy] = [x - ORIGIN[0], y - ORIGIN[1]];
  return [dx * AXIS[0] + dy * AXIS[1], dy * AXIS[0] - dx * AXIS[1]];
};
export const at = (u: number, v: number, z: number) => toScene(...toRoute(u, v), z);
/** Where to put a model: its x along `u` turned by `turn` to the left, its y up. */
export const place = (u: number, v: number, z: number, turn = 0, scale = 1) =>
  new THREE.Matrix4().compose(at(u, v, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), TURN + turn), new THREE.Vector3(scale, scale, scale));

/** Heights, m above sea level as the route has them */
export const LEVEL = {
  /** Foot of everything that stands on the marsh; the ground is a little above it */
  ground: 1.2,
  /** Underside of the wings over the lower platforms */
  wing: 9.9,
  /** Underside of the building over the upper tracks: the wires hang from it */
  soffit: 16.2,
  /** Floor of the concourse */
  floor: 17,
  /** Eaves and ridge of the long arm */
  eaves: 25, ridge: 28.6,
  /** Flat roof of the cross arm */
  cross: 28.4,
  /** Rotunda: top of its walls, of its metal roof, and of the skylight */
  drum: 32.6, cap: 39.6, sky: 42.6,
};

/** The plan, in station axes */
export const PLAN = {
  /** Upper platforms, from the open Newark end to the New York end */
  west: -68, east: 301,
  /** The building over the upper tracks */
  face: 10.4, end: 297.2,
  /** Outer faces of its long walls, and how thick they are */
  south: -9.3, north: 38.6, wall: 0.4,
  /** The cross arm over the lower tracks */
  cross: [32, 83.6] as const, wings: [-52.5, 66.3] as const,
  /** Middle of the rotunda and half its width */
  rotunda: [57.8, 14.6, 18] as const,
  /** Lower platforms, from south to north */
  lower: [-117, 133] as const,
  /** From the middle of a track to a platform edge */
  edge: 1.72,
};

/** Bays of the long arm, from the cross arm to its New York end */
export const BAYS = 22;
export const BAY = (PLAN.end - PLAN.cross[1]) / BAYS;
export const bayAt = (k: number) => PLAN.cross[1] + k * BAY;
/** Where the columns of the upper level stand between the lower tracks */
export const POSTS = [21.2, 34.4, 46.5, 63.5, 77.6];

/** A track seen in station axes: offset and rail height at `u`. */
export type Line = (u: number) => { v: number; z: number };
function lineOf(t: Rails, swap = false): Line & { from: number; to: number } {
  const pts: [number, number, number][] = [];
  for (let i = 0; i < t.x.length; i++) {
    const [u, v] = toLocal(t.x[i], t.y[i]);
    if (Math.abs(u) < 700 && Math.abs(v) < 400) pts.push(swap ? [v, u, t.z[i]] : [u, v, t.z[i]]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const f = (u: number) => {
    if (!pts.length) return { v: 0, z: 0 };
    let [lo, hi] = [0, pts.length - 1];
    if (u <= pts[0][0]) return { v: pts[0][1], z: pts[0][2] };
    if (u >= pts[hi][0]) return { v: pts[hi][1], z: pts[hi][2] };
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][0] <= u) lo = mid; else hi = mid;
    }
    const w = (u - pts[lo][0]) / (pts[hi][0] - pts[lo][0] || 1);
    return { v: pts[lo][1] + (pts[hi][1] - pts[lo][1]) * w, z: pts[lo][2] + (pts[hi][2] - pts[lo][2]) * w };
  };
  return Object.assign(f, { from: pts[0]?.[0] ?? 0, to: pts.at(-1)?.[0] ?? 0 });
}

/** The tracks of both levels, found in the route's own data so that platforms follow the rails exactly. */
export function tracksOf({ file, line }: Pick<WorldData, 'file' | 'line'>) {
  const main = (name: string, v: number): Line => (file.tracks[name] ? lineOf(file.tracks[name]) : () => ({ v, z: 9.61 }));
  const sides = line.sides.map((t) => lineOf(t)).filter((l) => l.from < -60 && l.to > 280);
  const side = (v: number): Line => sides.filter((l) => Math.abs(l(100).v - v) < 2)[0] ?? (() => ({ v, z: 9.58 }));
  // The lower tracks run across: for them `u` and `v` change places.
  const across = line.sides.map((t) => lineOf(t, true)).filter((l) => l.from < -100 && l.to > 100 && l(0).z < 6 && l(0).v > 30 && l(0).v < 80)
    .sort((a, b) => a(0).v - b(0).v);
  const lower: Line[] = [40.5, 52.6, 57.3, 69.6].map((u, i) => across.length === 4 ? across[i] : () => ({ v: u, z: 2.55 }));
  return { two: main('2', 0), a: side(4.4), b: side(19.9), three: main('3', 28.4), lower, platform: file.look.platformHeight };
}
export type Tracks = ReturnType<typeof tracksOf>;

type Flat = [number, number];

/** Walls, slabs and roofs in station axes, gathered into one shape. */
export class Mass {
  readonly b = new Builder();

  get empty() { return this.b.empty; }

  paint(color: number | THREE.Color, shade = 1) {
    this.b.tint = new THREE.Color(color).multiplyScalar(shade);
    return this;
  }

  /** An upright wall from a to b, seen from the right of that way. `uv` is in tiles; without it the texture repeats every `tile` metres. */
  wall(a: Flat, b: Flat, z0: number, z1: number, uv?: [number, number, number, number], tile = 4.8) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.b.quad(at(a[0], a[1], z0), at(b[0], b[1], z0), at(b[0], b[1], z1), at(a[0], a[1], z1), uv ?? [0, z0 / tile, length / tile, z1 / tile]);
  }

  /** A wall in bays of a picture: each bay shows the picture once across, and its whole height. */
  bays(a: Flat, b: Flat, z0: number, z1: number, bay: number, from = 0, to = 1) {
    const n = Math.max(Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / bay), 1);
    this.wall(a, b, z0, z1, [0, from, n, to]);
  }

  /** Any four corners, anticlockwise from the front. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, uv?: [number, number, number, number]) {
    this.b.quad(a, b, c, d, uv ?? [0, 0, a.distanceTo(b) / 2, a.distanceTo(d) / 2]);
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uv?: number[]) { this.b.tri(a, b, c, uv); }

  /** A box with its sides along the station's axes. */
  box(u0: number, u1: number, v0: number, v1: number, z0: number, z1: number, tile = 3) {
    const ring = (z: number) => [at(u0, v0, z), at(u1, v0, z), at(u1, v1, z), at(u0, v1, z)];
    this.b.box(ring(z0), ring(z1), tile);
  }

  /** A level surface; the outline may run either way round. */
  flat(p: Flat[], z: number, up = true, tile = 3) {
    const pts = p.map(([u, v]) => new THREE.Vector2(u, v));
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      if (THREE.ShapeUtils.isClockWise(f.map((i) => pts[i])) === up) f.reverse();
      this.b.tri(at(pts[f[0]].x, pts[f[0]].y, z), at(pts[f[1]].x, pts[f[1]].y, z), at(pts[f[2]].x, pts[f[2]].y, z), f.flatMap((i) => [pts[i].x / tile, pts[i].y / tile]));
    }
  }

  /** Walls around an outline, facing out. */
  ring(p: Flat[], z0: number, z1: number, tile = 4.8) {
    const pts = THREE.ShapeUtils.isClockWise(p.map(([u, v]) => new THREE.Vector2(u, v))) ? p.toReversed() : p;
    pts.forEach((a, i) => this.wall(a, pts[(i + 1) % pts.length], z0, z1, undefined, tile));
  }

  mesh(material: THREE.Material, shadows = true) { return this.b.mesh(material, shadows); }
}

/** Mark something small, so that the world hides it when the camera is far. */
export function near<T extends THREE.Object3D>(o: T, u: number, v: number, z: number, reach: number): T {
  o.userData.reach = reach;
  o.userData.centre = at(u, v, z);
  return o;
}

/** Many copies of one shape. */
export function copies(shape: THREE.BufferGeometry, material: THREE.Material, where: THREE.Matrix4[], shadows = false) {
  const m = new THREE.InstancedMesh(shape, material, where.length);
  where.forEach((x, i) => m.setMatrixAt(i, x));
  m.castShadow = shadows;
  m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}
