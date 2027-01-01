import * as THREE from 'three';
import type { RouteFile } from '../../../route-file';
import { along, Builder } from '../../geometry';

/**
 * The station is described in its own measure, which bends with the line: `u` metres towards New York along
 * track 1 from the station's point, `o` metres to the left of that track (north-west, the side of the church),
 * and `h` metres above its rails.
 */
export type P = [u: number, o: number, h: number];
/** Puts a place in some measure into the scene */
export type Space = (u: number, o: number, h: number) => THREE.Vector3;

/** The station's point on track 1, in route coordinates. Everything is measured from here, also after the line is built anew. */
const ANCHOR = [26041.2, 31063.4];
/** The measure is known this far from that point, m */
const REACH = 700;

export class Site {
  /** Chainage of the point along track 1 */
  readonly s0: number;
  /** `anchor`: a point on track 1, for another station with such a measure */
  constructor(private readonly file: Pick<RouteFile, 'tracks' | 'step'>, anchor = ANCHOR) {
    const { x, y } = file.tracks['1'];
    let [best, found] = [Infinity, 0];
    for (let i = 0; i < x.length; i++) {
      const d = Math.hypot(x[i] - anchor[0], y[i] - anchor[1]);
      if (d < best) [best, found] = [d, i];
    }
    // Between two points of the track, as they are 5 m apart.
    const p = along(file.tracks['1'], found * file.step, file.step);
    this.s0 = found * file.step + (anchor[0] - p.x) * p.dx + (anchor[1] - p.y) * p.dy;
  }

  /** Route coordinates of a place in the station's measure. */
  route(u: number, o: number, h: number): [number, number, number] {
    const { x, y, z, dx, dy } = along(this.file.tracks['1'], this.s0 + u, this.file.step);
    return [x - dy * o, y + dx * o, z + h];
  }

  readonly at: Space = (u, o, h) => {
    const [x, y, z] = this.route(u, o, h);
    return new THREE.Vector3(x, z, -y);
  };

  /** The same for a building, which neither bends nor slopes: its own `u` counts from `u0`, along the track there. */
  level(u0: number): Space {
    const p = this.at(u0, 0, 0);
    const forward = this.at(u0 + 8, 0, 0).sub(this.at(u0 - 8, 0, 0)).setY(0).normalize();
    const left = new THREE.Vector3(forward.z, 0, -forward.x);
    return (u, o, h) => p.clone().addScaledVector(forward, u).addScaledVector(left, o).setY(p.y + h);
  }

  /** Station measure of a place in route coordinates. */
  where(px: number, py: number): [number, number] {
    let u = 0;
    let o = 0;
    for (let k = 0; k < 6; k++) {
      const [x, y] = this.route(u, 0, 0);
      const [a, b] = [this.route(u - 2, 0, 0), this.route(u + 2, 0, 0)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      u += (px - x) * dx + (py - y) * dy;
      o = (py - y) * dx - (px - x) * dy;
      if (Math.abs(u) > REACH) return [u, o];
    }
    return [u, o];
  }
}

/** Where to put a model made around its own middle: its x along `u`, turned to the left by `turn`, its y up. */
export function place(space: Space, u: number, o: number, h: number, turn = 0) {
  const p = space(u, o, h);
  const x = space(u + 1, o, h).sub(p).setY(0).normalize();
  const y = new THREE.Vector3(0, 1, 0);
  return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).setPosition(p).multiply(new THREE.Matrix4().makeRotationY(turn));
}

type Span = [number, number];
type Uv = [number, number, number, number];
export type Flat = [number, number];

/** A triangle in pieces that are at most so long along the track, each without dents */
function strips(t: Flat[], every: number): Flat[][] {
  if (every === Infinity) return [t];
  const cut = (p: Flat[], u: number, side: 1 | -1) => p.flatMap((a, i): Flat[] => {
    const b = p[(i + 1) % p.length];
    const [da, db] = [(a[0] - u) * side, (b[0] - u) * side];
    const between: Flat[] = da * db < 0 ? [[u, a[1] + ((b[1] - a[1]) * da) / (da - db)]] : [];
    return da >= 0 ? [a, ...between] : between;
  });
  const us = t.map(([u]) => u);
  const pieces: Flat[][] = [];
  for (let k = Math.floor(Math.min(...us) / every); k * every < Math.max(...us); k++) {
    const piece = cut(cut(t, k * every, 1), (k + 1) * every, -1);
    if (piece.length > 2) pieces.push(piece);
  }
  return pieces;
}

/** Collects the faces of many things by what they are made of, so that each material is drawn in one go. */
export class Kit {
  private readonly builders = new Map<THREE.Material, Builder>();
  /** `shade`: how much of the light reaches a place, kept in the colours */
  constructor(public space: Space, private readonly shade?: (p: THREE.Vector3) => number) {}

  on(m: THREE.Material, tint: THREE.ColorRepresentation = 0xffffff) {
    if (!this.builders.has(m)) this.builders.set(m, new Builder());
    const b = this.builders.get(m)!;
    b.tint.set(tint);
    b.shade = this.shade;
    return b;
  }

  /** Corners anticlockwise as seen from the front. The picture runs from a to b, and up from a to d. */
  quad(m: THREE.Material, a: P, b: P, c: P, d: P, tint?: THREE.ColorRepresentation, uv?: Uv, tile = 3) {
    const [p, q, r, s] = [a, b, c, d].map((x) => this.space(...x));
    this.on(m, tint).quad(p, q, r, s, uv ?? [0, 0, p.distanceTo(q) / tile, p.distanceTo(s) / tile]);
  }

  tri(m: THREE.Material, a: P, b: P, c: P, tint?: THREE.ColorRepresentation, uv = [0, 0, 1, 0, 0.5, 1]) {
    this.on(m, tint).tri(this.space(...a), this.space(...b), this.space(...c), uv);
  }

  /** A block between two places along the track. */
  box(m: THREE.Material, u: Span, o: Span, h: Span, tint?: THREE.ColorRepresentation, tile = 3) {
    const ring = (z: number) => [this.space(u[0], o[0], z), this.space(u[1], o[0], z), this.space(u[1], o[1], z), this.space(u[0], o[1], z)];
    this.on(m, tint).box(ring(h[0]), ring(h[1]), tile);
  }

  /** A bar with square ends from one place to another. */
  bar(m: THREE.Material, a: P, b: P, wide: number, tint?: THREE.ColorRepresentation, high = wide) {
    const [p, q] = [this.space(...a), this.space(...b)];
    const d = q.clone().sub(p).normalize();
    const side = Math.abs(d.y) > 0.99 ? this.space(a[0] + 1, a[1], a[2]).sub(p).normalize() : new THREE.Vector3(-d.z, 0, d.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, d).normalize();
    const ring = (c: THREE.Vector3) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => c.clone().addScaledVector(side, (x * wide) / 2).addScaledVector(up, (y * high) / 2));
    const [from, to] = [ring(p), ring(q)];
    const on = this.on(m, tint);
    from.forEach((v, i) => { const j = (i + 1) % 4; on.quad(v, to[i], to[j], from[j], [0, 0, p.distanceTo(q) / 3, wide / 3]); });
    on.quad(from[0], from[1], from[2], from[3]);
    on.quad(to[3], to[2], to[1], to[0]);
  }

  /** An upright picture seen from one side: along the track from u[0] to u[1], facing left (1) or right (-1) of it. */
  wall(m: THREE.Material, u: Span, o: number, h: Span, front: 1 | -1, tint?: THREE.ColorRepresentation, uv?: Uv, tile = 3) {
    const [a, b] = front > 0 ? [u[1], u[0]] : u;
    this.quad(m, [a, o, h[0]], [b, o, h[0]], [b, o, h[1]], [a, o, h[1]], tint, uv, tile);
  }

  /** The same across the track, facing back (-1) or on towards New York (1). */
  cross(m: THREE.Material, u: number, o: Span, h: Span, front: 1 | -1, tint?: THREE.ColorRepresentation, uv?: Uv, tile = 3) {
    const [a, b] = front > 0 ? o : [o[1], o[0]];
    this.quad(m, [u, a, h[0]], [u, b, h[0]], [u, b, h[1]], [u, a, h[1]], tint, uv, tile);
  }

  /** A level face, seen from above (1) or below (-1). */
  floor(m: THREE.Material, u: Span, o: Span, h: number, front: 1 | -1 = 1, tint?: THREE.ColorRepresentation, uv?: Uv, tile = 3) {
    const [a, b, c, d]: P[] = [[u[0], o[0], h], [u[1], o[0], h], [u[1], o[1], h], [u[0], o[1], h]];
    if (front > 0) this.quad(m, a, b, c, d, tint, uv, tile);
    else this.quad(m, b, a, d, c, tint, uv, tile);
  }

  /** A level face with any outline, seen from above. Cut every `every` metres along the track, it follows the rise of the line. */
  flat(m: THREE.Material, p: Flat[], h: number, tint?: THREE.ColorRepresentation, tile = 3, every = Infinity) {
    const pts = p.map(([u, o]) => new THREE.Vector2(u, o));
    const on = this.on(m, tint);
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      if (THREE.ShapeUtils.isClockWise(f.map((i) => pts[i]))) f.reverse();
      for (const piece of strips(f.map((i) => [pts[i].x, pts[i].y]), every)) {
        for (let k = 2; k < piece.length; k++) {
          const three = [piece[0], piece[k - 1], piece[k]];
          const [a, b, c] = three.map(([u, o]) => this.space(u, o, h));
          on.tri(a, b, c, three.flatMap(([u, o]) => [u / tile, o / tile]));
        }
      }
    }
  }

  /** Walls around an outline, facing out. With `bay` and `storey` the picture is one bay wide and one storey high, and only whole ones are drawn. */
  ring(m: THREE.Material, p: Flat[], h: Span, tint?: THREE.ColorRepresentation, { tile = 3, bay = 0, storey = 0 } = {}) {
    const pts = THREE.ShapeUtils.isClockWise(p.map(([u, o]) => new THREE.Vector2(u, o))) ? p.toReversed() : p;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const uv: Uv | undefined = bay ? [0, 0, Math.max(Math.round(long / bay), long > bay / 2 ? 1 : 0.02), Math.round((h[1] - h[0]) / storey)] : undefined;
      this.quad(m, [a[0], a[1], h[0]], [b[0], b[1], h[0]], [b[0], b[1], h[1]], [a[0], a[1], h[1]], tint, uv, tile);
    });
  }

  /** What has been collected, as one mesh for each material. */
  *meshes(shadows: (m: THREE.Material) => boolean = () => true, name = 'New Brunswick') {
    for (const [m, b] of this.builders) {
      if (b.empty) continue;
      const mesh = b.mesh(m, false);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.castShadow = shadows(m);
      yield mesh;
    }
    this.builders.clear();
  }
}

/** Many copies of one shape. */
export function copies(shape: THREE.BufferGeometry, material: THREE.Material, where: THREE.Matrix4[], shadows = true, colours?: number[]) {
  const m = new THREE.InstancedMesh(shape, material, where.length);
  where.forEach((x, i) => m.setMatrixAt(i, x));
  colours?.forEach((c, i) => m.setColorAt(i, new THREE.Color(c)));
  m.name = 'New Brunswick';
  m.castShadow = shadows;
  m.receiveShadow = true;
  m.computeBoundingSphere();
  return m;
}
