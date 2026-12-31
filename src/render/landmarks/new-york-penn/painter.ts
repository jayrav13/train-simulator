import * as THREE from 'three';
import { toScene } from '../../geometry';
import type { Lamps, RGB } from './lamps';
import type { Band } from './paint';
import type { P, Site } from './site';

export const WHITE: RGB = [1, 1, 1];

/** Texture coordinates of the four corners of a quad */
export type Skin = [number, number, number, number, number, number, number, number];

/** For plain concrete, which repeats every `size` metres: flat faces by their place, upright ones by the way along them and their height. */
export function plain(a: P, b: P, c: P, d: P, size = 3): Skin {
  const flat = Math.abs(a[2] - d[2]) < 0.05 && Math.abs(a[2] - b[2]) < 0.05 && Math.abs(a[2] - c[2]) < 0.05;
  const at = (p: P): [number, number] => (flat ? [p[0] / size, p[1] / size] : [(p[0] + p[1]) / size, p[2] / size]);
  return [...at(a), ...at(b), ...at(c), ...at(d)];
}

/** For a strip of the picture: from `s0` to `s1` metres along it between a and b, its lower edge at a and b. */
export const strip = ({ v0, v1, tile }: Band, s0: number, s1: number, low = 0, high = 1): Skin => {
  const [l, h] = [v0 + (v1 - v0) * low, v0 + (v1 - v0) * high];
  return [s0 / tile, l, s1 / tile, l, s1 / tile, h, s0 / tile, h];
};

/** Collects four-cornered faces in the station's coordinates, and lights each corner once, for good. */
export class Painter {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly colour: number[] = [];
  private readonly index: number[] = [];
  private origin: THREE.Vector3 | null = null;

  constructor(private readonly site: Site, private readonly lamps: Lamps) {}

  get empty() { return this.index.length === 0; }

  /** Corners anticlockwise as seen from the side that is lit. A face that `glows` has its colour as it is. */
  quad(a: P, b: P, c: P, d: P, skin: Skin, tint: RGB = WHITE, glows = false) {
    const [e, f] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]];
    const n: P = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const first = this.pos.length / 3;
    [a, b, c, d].forEach((p, i) => {
      const at = toScene(...this.site.place(p));
      this.origin ??= at.clone().round();
      this.pos.push(at.x - this.origin.x, at.y - this.origin.y, at.z - this.origin.z);
      this.uv.push(skin[2 * i], skin[2 * i + 1]);
      const light = glows ? WHITE : this.lamps.shade(p, n);
      this.colour.push(tint[0] * light[0], tint[1] * light[1], tint[2] * light[2]);
    });
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** A face seen from both sides. */
  both(a: P, b: P, c: P, d: P, skin: Skin, tint: RGB = WHITE, glows = false) {
    this.quad(a, b, c, d, skin, tint, glows);
    this.quad(b, a, d, c, [skin[2], skin[3], skin[0], skin[1], skin[6], skin[7], skin[4], skin[5]], tint, glows);
  }

  /** An upright box on the ground plan, with a top if `closed`. Sides are skinned by `side`, given the metres along and the corners. */
  box(u: number, v: number, along: number, across: number, h0: number, h1: number, side: (from: number, to: number, a: P, b: P, c: P, d: P) => Skin, tint: RGB = WHITE, closed = true, top?: Skin) {
    const [x0, x1, y0, y1] = [u - along / 2, u + along / 2, v - across / 2, v + across / 2];
    const ring: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    let s = 0;
    ring.forEach(([pu, pv], i) => {
      const [qu, qv] = ring[(i + 1) % 4];
      const len = Math.hypot(qu - pu, qv - pv);
      const [a, b, c, d]: P[] = [[pu, pv, h0], [qu, qv, h0], [qu, qv, h1], [pu, pv, h1]];
      this.quad(a, b, c, d, side(s, s + len, a, b, c, d), tint);
      s += len;
    });
    if (!closed) return;
    const [a, b, c, d]: P[] = [[x0, y0, h1], [x1, y0, h1], [x1, y1, h1], [x0, y1, h1]];
    this.quad(a, b, c, d, top ?? plain(a, b, c, d), tint);
  }

  mesh(material: THREE.Material, shadows = false): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    g.setIndex(this.index);
    const m = new THREE.Mesh(g, material);
    m.position.copy(this.origin ?? new THREE.Vector3());
    m.castShadow = shadows;
    return m;
  }
}
