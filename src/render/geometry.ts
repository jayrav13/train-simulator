import * as THREE from 'three';
import type { Rails } from '../route-file';

/** Builds part of the world a little at a time: gives each thing as it is done, or nothing for a pause. */
export type Making = Generator<THREE.Object3D | undefined, void>;

/**
 * Something costly that several parts of the world need, made in steps by the first that asks for it. If that one
 * is taken away half way, the next goes on where it stopped.
 */
export function stepwise<T>(steps: () => Generator<void, T>) {
  let work: Generator<void, T> | null = null;
  let made: { it: T } | null = null;
  return function* (): Generator<undefined, T> {
    while (!made) {
      let step;
      // After an error it is begun again, as a generator that threw is over.
      try { step = (work ??= steps()).next(); } catch (e) { work = null; throw e; }
      if (step.done) made = { it: step.value };
      else yield;
    }
    return made.it;
  };
}
/** A piece of the line, made from what is known of the whole line. */
export interface Stretch { centre: THREE.Vector3; make: () => Making }

/** Route coordinates (x east, y north, z up) to three.js. */
export const toScene = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

/** Collects quads and triangles into one geometry with flat normals. Points are in scene coordinates. */
export class Builder {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];
  tint = new THREE.Color(1, 1, 1);
  /** How much of the light reaches a place, if that is worked out once and kept in the colours */
  shade?: (p: THREE.Vector3) => number;

  get empty() { return this.pos.length === 0; }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, uv: number[] = [0, 0, 0, 0, 0, 0]) {
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      const light = this.shade?.(p) ?? 1;
      this.color.push(this.tint.r * light, this.tint.g * light, this.tint.b * light);
    }
    this.uv.push(...uv);
  }

  /** Corners anticlockwise as seen from the front. Texture runs u0..u1 from a to b, v0..v1 from a to d. */
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, [u0, v0, u1, v1] = [0, 0, 1, 1]) {
    this.tri(a, b, c, [u0, v0, u1, v0, u1, v1]);
    this.tri(a, c, d, [u0, v0, u1, v1, u0, v1]);
  }

  /** A box from the eight corners of two quads: `low` anticlockwise from above, and `high` over it. Texture in metres / `tile`. */
  box(low: THREE.Vector3[], high: THREE.Vector3[], tile = 3) {
    low.forEach((a, i) => {
      const j = (i + 1) % low.length;
      this.quad(a, low[j], high[j], high[i], [0, 0, a.distanceTo(low[j]) / tile, a.distanceTo(high[i]) / tile]);
    });
    const [w, l] = [high[0].distanceTo(high[1]) / tile, high[1].distanceTo(high[2]) / tile];
    this.quad(high[0], high[1], high[2], high[3], [0, 0, w, l]);
    this.quad(low[3], low[2], low[1], low[0], [0, 0, w, l]);
  }

  /** An upright box centred on (x, y), turned so that its length follows `angle`, in route coordinates. */
  post(x: number, y: number, angle: number, along: number, across: number, z0: number, z1: number, tile = 3) {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const corner = (a: number, b: number, z: number) => toScene(x + c * a - s * b, y + s * a + c * b, z);
    const ring = (z: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => corner((a * along) / 2, (b * across) / 2, z));
    this.box(ring(z0), ring(z1), tile);
  }

  mesh(material: THREE.Material, shadows = true) {
    // Large coordinates lose precision on the GPU, so store them relative to the first point.
    const origin = new THREE.Vector3(this.pos[0], this.pos[1], this.pos[2]).round();
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] -= origin.x; this.pos[i + 1] -= origin.y; this.pos[i + 2] -= origin.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material);
    m.position.copy(origin);
    m.castShadow = m.receiveShadow = shadows;
    return m;
  }
}

/** Point on a track at chainage s, and its direction, in route coordinates. */
export function along(t: Rails, s: number, step: number) {
  const f = Math.min(Math.max(s / step, 0), t.x.length - 1.001);
  const i = Math.floor(f);
  const w = f - i;
  const [dx, dy] = [t.x[i + 1] - t.x[i], t.y[i + 1] - t.y[i]];
  const l = Math.hypot(dx, dy);
  return { x: t.x[i] + dx * w, y: t.y[i] + dy * w, z: t.z[i] + (t.z[i + 1] - t.z[i]) * w, dx: dx / l, dy: dy / l };
}
