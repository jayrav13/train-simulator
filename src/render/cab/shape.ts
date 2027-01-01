import * as THREE from 'three';
import type { P } from './plan';

/** Into the coordinates of the locomotive's model, where the front is +z and so the right side is -x */
export const place = ([right, up, ahead]: P) => new THREE.Vector3(-right, up, ahead);

export interface Finish {
  hue: number;
  /** How much of the light from the windows reaches it, 0 to 1, or by place */
  open?: number | ((p: THREE.Vector3) => number);
  /** How much it mirrors, 0 to 1 */
  gloss?: number;
  /** Whether it is bare or anodised metal, 0 to 1 */
  metal?: number;
}

/** Collects painted shapes into one, with what the light of the cab needs to know at each corner. */
export class Shape {
  private readonly pos: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly light: number[] = [];
  private readonly part: number[] = [];
  private readonly index: number[] = [];
  /** Which of the things that move the next shapes belong to, from 1. Nothing else moves. */
  moves = 0;
  private readonly ink = new THREE.Color();

  private corner(p: THREE.Vector3, n: THREE.Vector3, { hue, open = 1, gloss = 0.1, metal = 0 }: Finish) {
    this.ink.setHex(hue);
    this.pos.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.color.push(this.ink.r, this.ink.g, this.ink.b);
    this.light.push(typeof open === 'number' ? open : open(p), gloss, metal);
    this.part.push(this.moves);
  }

  /** A surface through rows of points, smooth in both directions. Its front does not matter: both sides are drawn. */
  sheet(rows: THREE.Vector3[][], finish: Finish) {
    const start = this.pos.length / 3;
    const [h, w] = [rows.length, rows[0].length];
    const [a, b, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    rows.forEach((row, i) => row.forEach((p, j) => {
      a.subVectors(rows[i][Math.min(j + 1, w - 1)], rows[i][Math.max(j - 1, 0)]);
      b.subVectors(rows[Math.min(i + 1, h - 1)][j], rows[Math.max(i - 1, 0)][j]);
      this.corner(p, n.crossVectors(a, b).normalize(), finish);
      if (i && j) {
        const k = start + i * w + j;
        this.index.push(k - w - 1, k - 1, k, k - w - 1, k, k - w);
      }
    }));
  }

  /** The same with a sharp fold at each row. */
  folded(rows: THREE.Vector3[][], finish: Finish) {
    for (let i = 1; i < rows.length; i++) this.sheet([rows[i - 1], rows[i]], finish);
  }

  /** One of the shapes that come with three.js, moved into place. It is thrown away afterwards. */
  add(g: THREE.BufferGeometry, at: THREE.Matrix4, finish: Finish) {
    const start = this.pos.length / 3;
    const turn = new THREE.Matrix3().getNormalMatrix(at);
    const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
    for (let i = 0; i < p.count; i++) this.corner(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(at), new THREE.Vector3().fromBufferAttribute(n, i).applyMatrix3(turn).normalize(), finish);
    const { index } = g;
    for (let i = 0; i < (index?.count ?? p.count); i++) this.index.push(start + (index ? index.getX(i) : i));
    g.dispose();
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('light', new THREE.Float32BufferAttribute(this.light, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.index);
    return g;
  }
}
