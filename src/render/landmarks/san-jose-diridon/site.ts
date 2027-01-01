import * as THREE from 'three';
import type { Rails } from '../../../route-file';
import type { WorldData } from '../../load';
import { BACK, EDGE, PLATFORMS, ROOF, ROOFS } from './plan';

export type Space = (u: number, v: number, h: number) => THREE.Vector3;

/** The station's point on the map, in route coordinates, and the way its platforms run, as the long roofs do on the map */
const ANCHOR = [0, 0];
const [DX, DY] = [-0.074611, 0.997213];
/** Tracks are followed this far from the point, m */
const REACH = 440;

/** A track by `u`, every metre: where it is across, and how high */
interface Track { v: Float64Array; z: Float64Array; main: boolean }

const between = (list: [number, number][], u: number) => {
  let i = 1;
  while (i < list.length - 1 && list[i][0] < u) i++;
  const [[a, p], [b, q]] = [list[i - 1], list[i]];
  return p + (q - p) * Math.min(Math.max((u - a) / (b - a), 0), 1);
};

/**
 * The station in its own straight measure. All tracks are read from the route, so that a new map takes platforms,
 * poles and wires along. Counted as in reality from the depot: those that trains of the game use are 2 and 3.
 */
export class Site {
  readonly tracks: Track[];

  constructor({ file, line }: Pick<WorldData, 'file' | 'line'>) {
    const found: { at: number; track: Track }[] = [];
    const main = Object.values(file.tracks);
    for (const t of [...main, ...line.sides] as Rails[]) {
      const [v, z] = [new Float64Array(2 * REACH + 1).fill(NaN), new Float64Array(2 * REACH + 1)];
      let any = false;
      for (let i = 1; i < t.x.length; i++) {
        if (Math.abs(t.x[i] - ANCHOR[0]) + Math.abs(t.y[i] - ANCHOR[1]) > 700) continue;
        const [[u0, v0], [u1, v1]] = [this.where(t.x[i - 1], t.y[i - 1]), this.where(t.x[i], t.y[i])];
        for (let u = Math.ceil(Math.min(u0, u1)); u <= Math.max(u0, u1); u++) {
          if (Math.abs(u) > REACH || u1 === u0) continue;
          const w = (u - u0) / (u1 - u0);
          [v[u + REACH], z[u + REACH], any] = [v0 + (v1 - v0) * w, t.z[i - 1] + (t.z[i] - t.z[i - 1]) * w, true];
        }
      }
      const at = v[REACH];
      if (any && at > 20 && at < 100) found.push({ at, track: { v, z, main: main.includes(t as never) } });
    }
    this.tracks = found.sort((a, b) => a.at - b.at).map(({ track }) => track);
    if (this.tracks.length !== 9) throw new Error(`San Jose Diridon has 9 tracks, the route has ${this.tracks.length} there`);
    // One that ends or leaves within reach goes on straight.
    for (const { v, z } of this.tracks) for (const way of [1, -1]) for (let i = REACH + way; i >= 0 && i < v.length; i += way) if (isNaN(v[i])) [v[i], z[i]] = [v[i - way], z[i - way]];
  }

  flat(u: number, v: number): [number, number] { return [ANCHOR[0] + DX * u - DY * v, ANCHOR[1] + DY * u + DX * v]; }
  where(x: number, y: number): [number, number] {
    const [ex, ey] = [x - ANCHOR[0], y - ANCHOR[1]];
    return [ex * DX + ey * DY, ey * DX - ex * DY];
  }

  private read(list: Float64Array, u: number) {
    const f = Math.min(Math.max(u + REACH, 0), list.length - 1.001);
    const i = Math.floor(f);
    return list[i] + (list[i + 1] - list[i]) * (f - i);
  }

  /** Where track `n`, from 1, is across */
  across(n: number, u: number) { return this.read(this.tracks[n - 1].v, u); }

  /** Height of the rails at a place, or a height between those of the tracks on both sides */
  rail(u: number, v: number) {
    let [va, za, vb, zb] = [Infinity, NaN, -Infinity, NaN];
    for (const t of this.tracks) {
      const o = this.read(t.v, u);
      if (o >= v && o < va) [va, za] = [o, this.read(t.z, u)];
      if (o < v && o > vb) [vb, zb] = [o, this.read(t.z, u)];
    }
    if (isNaN(za)) return zb;
    return isNaN(zb) ? za : zb + ((za - zb) * (v - vb)) / (va - vb);
  }

  readonly at: Space = (u, v, h) => {
    const [x, y] = this.flat(u, v);
    return new THREE.Vector3(x, this.rail(u, v) + h, -y);
  };

  /** For what stands level: above the rails at one place */
  level(u0: number, v0: number): Space {
    const z = this.rail(u0, v0);
    return (u, v, h) => { const [x, y] = this.flat(u, v); return new THREE.Vector3(x, z + h, -y); };
  }

  /** The edges of a platform */
  edges(k: number, u: number): [right: number, left: number] {
    const [a, b] = PLATFORMS[k].tracks;
    return [a ? this.across(a, u) + EDGE : between(BACK, u), this.across(b, u) - EDGE];
  }
  middle(k: number, u: number) { const [a, b] = this.edges(k, u); return (a + b) / 2; }

  /** The edges of a roof, as on the map, and never nearer to a track than a train needs */
  roof(n: number, u: number): [right: number, left: number] {
    const { platform, v: [a, b] = [-Infinity, Infinity] } = ROOFS[n];
    const [p, q] = PLATFORMS[platform].tracks;
    return [p ? Math.max(a, this.across(p, u) + ROOF.clear) : a, Math.min(b, this.across(q, u) - ROOF.clear)];
  }
}
