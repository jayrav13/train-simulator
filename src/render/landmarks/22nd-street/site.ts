import * as THREE from 'three';
import type { RouteFile } from '../../../route-file';
import { Site as Bent } from '../new-brunswick/site';
import { ANCHOR, at, EAST, OVER, RAMP, SLOT, WEST, type Along } from './plan';

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** The measure of the station, which bends with track 1 as the one of New Brunswick does, and the light in it. */
export class Site extends Bent {
  /** Where track 2 lies along track 1 */
  private readonly other: Along;
  /** The same measure, near enough for light: from a straight line, and how far track 1 lies beside it */
  private readonly line: { x: number; z: number; dx: number; dz: number; off: Along };
  constructor(file: Pick<RouteFile, 'tracks' | 'step'>) {
    super(file, ANCHOR);
    const { x, y } = file.tracks['2'];
    this.other = x.flatMap((v, i): [number, number][] => (Math.hypot(v - ANCHOR[0], y[i] - ANCHOR[1]) < 320 ? [this.where(v, y[i])] : [])).sort((a, b) => a[0] - b[0]);
    const p = this.at(0, 0, 0);
    const d = this.at(20, 0, 0).sub(this.at(-20, 0, 0)).setY(0).normalize();
    const off: [number, number][] = [];
    for (let u = -260; u <= 260; u += 20) {
      const q = this.at(u, 0, 0).sub(p);
      off.push([q.x * d.x + q.z * d.z, q.x * d.z - q.z * d.x]);
    }
    this.line = { x: p.x, z: p.z, dx: d.x, dz: d.z, off };
  }

  /** The middle of track 2 */
  second(u: number) { return at(this.other, u); }

  /** Height of the rails above the sea */
  rail(u: number) { return this.route(u, 0, 0)[2]; }

  /** A place with its height above the sea */
  up(u: number, o: number, z: number) { return this.at(u, o, 0).setY(z); }

  /** Route coordinates on the map alone */
  flat(u: number, o: number): [number, number] { const [x, y] = this.route(u, o, 0); return [x, y]; }

  /**
   * How much of the light of the sky reaches a place, worked out from the openings around it: the sides of the
   * freeway, its slot and its ends. Darkest in the middle and towards 22nd Street, as in reality.
   */
  readonly shade = (p: THREE.Vector3) => {
    const { x, z, dx, dz, off } = this.line;
    const [a, b] = [p.x - x, p.z - z];
    const u = a * dx + b * dz;
    const o = a * dz - b * dx - at(off, u);
    if (u < OVER.from - 20 || u > OVER.to + 20) return 1;
    const east = u < RAMP.to ? at(RAMP.east, u) : at(EAST, u);
    const [west, slot] = [at(WEST, u), at(SLOT, u)];
    const open = (away: number, much: number, far: number) => much * Math.exp(-Math.max(away, 0) / far);
    const light = 0.36 - 0.07 * clamp(u / 100, 0, 1)
      + open(west - o, 0.62, 9) + open(o - east, 0.55, 8)
      + open(Math.abs(o - slot) - 1, 0.24, 4.5)
      + open(u - OVER.from, 0.6, 16) + open(OVER.to - u, 0.6, 16);
    return clamp(light, 0, 1);
  };
}
