import * as THREE from 'three';
import type { Rails } from '../../../route-file';
import { Builder } from '../../geometry';
import type { WorldData } from '../../load';

/**
 * The station is described in its own measure, which bends with the line as the real hall does:
 * `s` metres towards New York along track 2 from the station's point, `o` metres to the left of
 * that track (the city side), and `h` metres above its rails.
 */
export type P = [s: number, o: number, h: number];

/** The station's point on the map, in route coordinates. Everything is measured from here, also after the line is built anew. */
const ANCHOR = [49653.0, 57586.5];

/** Ends of the hall, m. OpenStreetMap has 365 m, as the survey has 1,200 ft. */
export const [SOUTH, NORTH] = [-240, 121];
/** From one steel frame to the next, m. The plan of 1977 reads as about 8.6; 8 puts the trackside views in the middle of a bay. */
export const BAY = 8;
/** Where the frames stand: the first is just inside the south wall. */
export const FRAMES = Array.from({ length: 45 }, (_, k) => SOUTH + 2 + k * BAY);
/** Ends of the platforms, as mapped, m */
export const [FIRST, LAST] = [-178, 114.5];

/** The six tracks of the main level, from the Ironbound side to the city side */
export type Track = 'A' | '1' | '2' | '3' | '4' | '5';

export class Frame {
  readonly s0: number;
  private readonly main: Rails;
  private readonly step: number;
  /** For every metre from SOUTH - 40 to NORTH + 40: where each track lies across the hall */
  private readonly across: Record<Track, Float32Array>;

  constructor({ file, line }: Pick<WorldData, 'file' | 'line'>) {
    this.main = file.tracks[file.main];
    this.step = file.step;
    const { x, y } = this.main;
    let [best, at] = [Infinity, 0];
    for (let i = 0; i < x.length; i++) {
      const d = Math.hypot(x[i] - ANCHOR[0], y[i] - ANCHOR[1]);
      if (d < best) [best, at] = [d, i];
    }
    this.s0 = at * this.step;

    const [from, to] = [SOUTH - 40, NORTH + 40];
    const n = to - from + 1;
    /** Where a line of rails crosses each metre of the hall, if it does, nearest to where it is expected */
    const cross = (rails: Rails[], expected: (i: number) => number, within: number) => {
      const out = new Float32Array(n).fill(NaN);
      for (const t of rails) {
        let last: [number, number] | null = null;
        for (let i = 0; i < t.x.length; i++) {
          if (Math.abs(t.x[i] - ANCHOR[0]) > 500 || Math.abs(t.y[i] - ANCHOR[1]) > 500) { last = null; continue; }
          const here = this.where(t.x[i], t.y[i]);
          if (last && here[0] !== last[0]) {
            // Side tracks are mapped in either direction.
            const [a, b] = here[0] > last[0] ? [last, here] : [here, last];
            for (let k = Math.max(Math.ceil(a[0]), from); k <= Math.min(b[0], to); k++) {
              const o = a[1] + ((b[1] - a[1]) * (k - a[0])) / (b[0] - a[0]);
              const [e, was] = [expected(k - from), out[k - from]];
              if (Math.abs(o - e) < within && !(Math.abs(was - e) < Math.abs(o - e))) out[k - from] = o;
            }
          }
          last = here;
        }
      }
      return out;
    };
    const exact = (name: string) => cross([file.tracks[name]], () => 0, 100);
    const [t1, t3, t4] = [exact('1'), exact('3'), exact('4')];
    // The outer tracks are not part of the line: where the map has none beside it, one is taken to lie a track's width away.
    const beside = (inner: Float32Array, by: number) => {
      const found = cross(line.sides, (i) => inner[i] + by, 2.2);
      return found.map((o, i) => (Number.isNaN(o) ? inner[i] + by : o));
    };
    this.across = { A: beside(t1, -4.2), 1: t1, 2: new Float32Array(n), 3: t3, 4: t4, 5: beside(t4, 4.1) };
    for (const list of Object.values(this.across)) {
      // Gaps at the ends are filled from the nearest known place.
      for (let i = 1; i < n; i++) if (Number.isNaN(list[i])) list[i] = list[i - 1];
      for (let i = n - 2; i >= 0; i--) if (Number.isNaN(list[i])) list[i] = list[i + 1];
    }
  }

  /** Station measure of a place in route coordinates, level with the rails. */
  where(x: number, y: number): [number, number] {
    const { main, step } = this;
    const near = Math.round(this.s0 / step);
    let [best, at] = [Infinity, near];
    for (let i = near - 110; i <= near + 110; i++) {
      const d = Math.hypot(main.x[i] - x, main.y[i] - y);
      if (d < best) [best, at] = [d, i];
    }
    let found: [number, number] = [0, 0];
    best = Infinity;
    for (const k of [at - 1, at]) {
      const [dx, dy] = [main.x[k + 1] - main.x[k], main.y[k + 1] - main.y[k]];
      const l = Math.hypot(dx, dy);
      const u = ((x - main.x[k]) * dx + (y - main.y[k]) * dy) / l;
      const o = ((y - main.y[k]) * dx - (x - main.x[k]) * dy) / l;
      const d = Math.hypot(u - Math.min(Math.max(u, 0), l), o);
      if (d < best) [best, found] = [d, [k * step + (u * step) / l - this.s0, o]];
    }
    return found;
  }

  /** Route coordinates of a place in the station's measure. */
  route(s: number, o: number, h: number): [number, number, number] {
    const { main, step } = this;
    const at = (c: number) => {
      const f = Math.min(Math.max((this.s0 + c) / step, 0), main.x.length - 1.001);
      const i = Math.floor(f);
      const w = f - i;
      return [main.x[i] + (main.x[i + 1] - main.x[i]) * w, main.y[i] + (main.y[i + 1] - main.y[i]) * w, main.z[i] + (main.z[i + 1] - main.z[i]) * w];
    };
    const [x, y, z] = at(s);
    // The direction is taken over 10 m, so that walls far from the track have no kinks.
    const [a, b] = [at(s - 5), at(s + 5)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return [x - dy * o, y + dx * o, z + h];
  }

  /** The same in three.js. */
  at(s: number, o: number, h: number) {
    const [x, y, z] = this.route(s, o, h);
    return new THREE.Vector3(x, z, -y);
  }

  /** Where a thing made around its own middle goes: x across to the city side, y up, z along towards New York. */
  place(s: number, o: number, h: number, turn = 0) {
    const origin = this.at(s, o, h);
    const along = this.at(s + 1, o, h).sub(origin).setY(0).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, along), up, along).setPosition(origin);
    return turn ? m.multiply(new THREE.Matrix4().makeRotationY(turn)) : m;
  }

  /** How far to the left of track 2 a track lies. */
  track(name: Track, s: number) {
    const list = this.across[name];
    const f = Math.min(Math.max(s - (SOUTH - 40), 0), list.length - 1.001);
    const i = Math.floor(f);
    return list[i] + (list[i + 1] - list[i]) * (f - i);
  }

  /** Northbound chainage along the line, as line.json counts it. */
  chainage(s: number) { return this.s0 + s; }
}

/** Collects the faces of many things by what they are made of, so that each material is drawn in one go. */
export class Kit {
  private readonly builders = new Map<THREE.Material, Builder>();
  constructor(readonly f: Frame) {}

  on(m: THREE.Material) {
    if (!this.builders.has(m)) this.builders.set(m, new Builder());
    return this.builders.get(m)!;
  }

  private v = (p: P) => this.f.at(p[0], p[1], p[2]);

  /** Corners anticlockwise as seen from the front. The picture runs from a to b, and up from a to d. */
  quad(m: THREE.Material, a: P, b: P, c: P, d: P, uv?: [number, number, number, number], tint?: THREE.ColorRepresentation) {
    const on = this.on(m);
    on.tint.set(tint ?? 0xffffff);
    on.quad(this.v(a), this.v(b), this.v(c), this.v(d), uv);
  }

  tri(m: THREE.Material, a: P, b: P, c: P, uv?: number[], tint?: THREE.ColorRepresentation) {
    const on = this.on(m);
    on.tint.set(tint ?? 0xffffff);
    on.tri(this.v(a), this.v(b), this.v(c), uv);
  }

  /** A block between two places along the hall, which may differ in where its sides are. Textures repeat every `tile` metres. */
  box(m: THREE.Material, s: [number, number], o: [number, number] | [number, number, number, number], h: [number, number], tile = 3, tint?: THREE.ColorRepresentation) {
    const on = this.on(m);
    on.tint.set(tint ?? 0xffffff);
    const [o0, o1, o2, o3] = o.length === 4 ? o : [o[0], o[1], o[0], o[1]];
    const ring = (z: number) => [this.v([s[0], o0, z]), this.v([s[0], o1, z]), this.v([s[1], o3, z]), this.v([s[1], o2, z])];
    // Anticlockwise from above: o grows to the left, so the ring runs right, left, left, right.
    on.box(ring(h[0]).reverse(), ring(h[1]).reverse(), tile);
  }

  /** A wall of no thickness, seen from one side: along the hall from s[0] to s[1], and `front` says which way it faces across. */
  wall(m: THREE.Material, s: [number, number], o: number | [number, number], h: [number, number], front: 1 | -1, uv?: [number, number, number, number], tint?: THREE.ColorRepresentation) {
    const [o0, o1] = typeof o === 'number' ? [o, o] : o;
    const [a, b]: [P, P] = front > 0 ? [[s[1], o1, h[0]], [s[0], o0, h[0]]] : [[s[0], o0, h[0]], [s[1], o1, h[0]]];
    this.quad(m, a, b, [b[0], b[1], h[1]], [a[0], a[1], h[1]], uv, tint);
  }

  /** A wall across the hall, facing south (-1) or north (1). */
  cross(m: THREE.Material, s: number, o: [number, number], h: [number, number], front: 1 | -1, uv?: [number, number, number, number], tint?: THREE.ColorRepresentation) {
    const [a, b]: [P, P] = front > 0 ? [[s, o[0], h[0]], [s, o[1], h[0]]] : [[s, o[1], h[0]], [s, o[0], h[0]]];
    this.quad(m, a, b, [b[0], b[1], h[1]], [a[0], a[1], h[1]], uv, tint);
  }

  /** A level face, seen from above (1) or below (-1). */
  floor(m: THREE.Material, s: [number, number], o: [number, number] | [number, number, number, number], h: number | [number, number], front: 1 | -1, uv?: [number, number, number, number], tint?: THREE.ColorRepresentation) {
    const [o0, o1, o2, o3] = o.length === 4 ? o : [o[0], o[1], o[0], o[1]];
    const [h0, h1] = typeof h === 'number' ? [h, h] : h;
    // h0 is the height on the right, h1 on the left.
    const [a, b, c, d]: P[] = [[s[0], o0, h0], [s[1], o2, h0], [s[1], o3, h1], [s[0], o1, h1]];
    if (front > 0) this.quad(m, a, b, c, d, uv, tint);
    else this.quad(m, b, a, d, c, uv, tint);
  }

  /** What has been collected, as one mesh for each material. */
  *meshes(shadows: (m: THREE.Material) => boolean = () => true) {
    for (const [m, b] of this.builders) {
      if (b.empty) continue;
      const mesh = b.mesh(m, false);
      mesh.receiveShadow = true;
      mesh.castShadow = shadows(m);
      yield mesh;
    }
    this.builders.clear();
  }
}
