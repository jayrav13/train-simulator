import * as THREE from 'three';
import type { Rails } from '../../../route-file';
import type { WorldData } from '../../load';

/**
 * The station's measure: `u` metres along the platforms from the row of buffers, towards 4th Street; `v` metres
 * to the left, towards Townsend Street; `h` metres above the rails there. The twelve tracks are read from the
 * route, so that a new map moves the station with them.
 */
export type Space = (u: number, v: number, h: number) => THREE.Vector3;

/** The buffer of track 6 on the map, in route coordinates: the row of buffers is u = 0, and track 6 is v = 0 */
const ANCHOR = [-43944.59, 49141.96];
/** Tracks are followed this far out from the buffers, m */
const REACH = 330;

/** One track as the station sees it: where it is across, and how high its rails are, along `u` */
export interface Track { u: number[]; v: number[]; z: number[]; end: number; /** One that trains of the game run on, with a wire hung by rule */ main: boolean }

const value = (t: Track, list: number[], u: number) => {
  const n = t.u.length;
  if (u <= t.u[0]) return list[0];
  if (u >= t.u[n - 1]) return list[n - 1];
  let [a, b] = [0, n - 1];
  while (b - a > 1) { const m = (a + b) >> 1; if (t.u[m] <= u) a = m; else b = m; }
  return list[a] + ((list[b] - list[a]) * (u - t.u[a])) / (t.u[b] - t.u[a]);
};

export class Site {
  private readonly dx: number;
  private readonly dy: number;
  /** Tracks 1 to 12, from Townsend Street to King Street */
  readonly tracks: Track[];
  /** The height of the rails at the buffers, which the station stands level on */
  readonly datum: number;

  constructor({ file, line }: Pick<WorldData, 'file' | 'line'>) {
    // The way the main track runs in its last 60 m.
    const main = file.tracks[file.main];
    const [n, back] = [main.x.length - 1, Math.round(60 / file.step)];
    const l = Math.hypot(main.x[n] - main.x[n - back], main.y[n] - main.y[n - back]);
    [this.dx, this.dy] = [(main.x[n] - main.x[n - back]) / l, (main.y[n] - main.y[n - back]) / l];

    const found: Track[] = [];
    for (const t of [...Object.values(file.tracks), ...line.sides] as Rails[]) {
      const last = t.x.length - 1;
      for (const [i, step] of [[0, 1], [last, -1]] as const) {
        const [u, v] = this.where(t.x[i], t.y[i]);
        if (u < -20 || u > 6 || Math.abs(v) > 42) continue;
        const track: Track = { u: [], v: [], z: [], end: u, main: Object.values(file.tracks).includes(t as never) };
        for (let k = i; k >= 0 && k <= last; k += step) {
          const [a, b] = this.where(t.x[k], t.y[k]);
          if (a < -REACH) break;
          track.u.unshift(a); track.v.unshift(b); track.z.unshift(t.z[k]);
        }
        if (track.u.length > 2) found.push(track);
      }
    }
    this.tracks = found.sort((a, b) => b.v[b.v.length - 1] - a.v[a.v.length - 1]);
    if (this.tracks.length !== 12) throw new Error(`San Francisco has 12 tracks, the route has ${this.tracks.length} at its buffers`);
    this.datum = Math.max(...this.tracks.map((t) => t.z[t.z.length - 1]));
  }

  /** Route coordinates, east and north */
  flat(u: number, v: number): [number, number] {
    return [ANCHOR[0] + this.dx * u - this.dy * v, ANCHOR[1] + this.dy * u + this.dx * v];
  }

  where(x: number, y: number): [number, number] {
    const [ex, ey] = [x - ANCHOR[0], y - ANCHOR[1]];
    return [ex * this.dx + ey * this.dy, ey * this.dx - ex * this.dy];
  }

  /** Where track `n`, from 1, is across at `u` */
  across(n: number, u: number) { const t = this.tracks[n - 1]; return value(t, t.v, u); }

  /** The height of the rails at a place: those of the track there, or between two tracks a height between theirs */
  rail(u: number, v: number) {
    let [above, below]: (Track | undefined)[] = [undefined, undefined];
    let [va, vb] = [Infinity, -Infinity];
    for (const t of this.tracks) {
      const o = value(t, t.v, u);
      if (o >= v && o < va) [above, va] = [t, o];
      if (o < v && o > vb) [below, vb] = [t, o];
    }
    const [za, zb] = [above && value(above, above.z, u), below && value(below, below.z, u)];
    if (za === undefined || zb === undefined) return za ?? zb ?? this.datum;
    return zb + ((za - zb) * (v - vb)) / (va - vb);
  }

  /** A place above the rails */
  readonly at: Space = (u, v, h) => {
    const [x, y] = this.flat(u, v);
    return new THREE.Vector3(x, this.rail(u, v) + h, -y);
  };

  /** A place in a building, which stands level: above the rails at the buffers */
  readonly level: Space = (u, v, h) => {
    const [x, y] = this.flat(u, v);
    return new THREE.Vector3(x, this.datum + h, -y);
  };

  /** Level too, above the rails at some other place along the line */
  levelAt(u0: number, v0: number): Space {
    const z = this.rail(u0, v0);
    return (u, v, h) => { const [x, y] = this.flat(u, v); return new THREE.Vector3(x, z + h, -y); };
  }

  /** The middle of platform `k`, from 0, and half its width, at `u` */
  platform(k: number, u: number): [middle: number, half: number] {
    const [a, b] = [this.across(2 * k + 1, u), this.across(2 * k + 2, u)];
    return [(a + b) / 2, (a - b) / 2];
  }
}
