import * as THREE from 'three';
import { share } from './free';

const UP = new THREE.Vector3(0, 1, 0);
/** Numbers kept for each box: where it stands, and its colour */
const [PLACE, COLOR] = [16, 3];

/** One box for all bars of a world, and what it is painted with. Each world needs its own: once it is on the graphics card the page lets go of its points (`keepOnCard`), and it is freed with the world. */
export const barBox = () => ({ shape: share(new THREE.BoxGeometry(1, 1, 1)), paint: new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }) });

/**
 * Collects small boxes, such as the bars of railings and the slats of benches, which are all drawn as copies of one: 76 bytes for
 * each instead of the 1,584 that a box of its own takes in a `Builder`.
 */
export class Bars {
  private readonly place: number[] = [];
  private readonly color: number[] = [];
  readonly tint = new THREE.Color();

  constructor(private readonly box: ReturnType<typeof barBox>) {}

  get empty() { return this.place.length === 0; }
  get count() { return this.place.length / PLACE; }

  /** An upright box centred on (x, y), turned so that its length follows `angle`, in route coordinates. As in `Builder`. */
  post(x: number, y: number, angle: number, along: number, across: number, z0: number, z1: number) {
    const [c, s, h] = [Math.cos(angle), Math.sin(angle), z1 - z0];
    this.place.push(c * along, 0, -s * along, 0, 0, h, 0, 0, s * across, 0, c * across, 0, x, (z0 + z1) / 2, -y, 1);
    this.color.push(this.tint.r, this.tint.g, this.tint.b);
  }

  /** A bar through the middle between two points of the scene, also up or down a slope */
  beam(a: THREE.Vector3, b: THREE.Vector3, wide: number, high: number) {
    const way = b.clone().sub(a);
    const side = new THREE.Vector3().crossVectors(way, UP).setLength(wide);
    const up = new THREE.Vector3().crossVectors(side, way).setLength(high);
    this.place.push(way.x, way.y, way.z, 0, up.x, up.y, up.z, 0, side.x, side.y, side.z, 0, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 1);
    this.color.push(this.tint.r, this.tint.g, this.tint.b);
  }

  /** All of them, there up to `seen` metres from the nearest */
  mesh(seen: number) {
    const { shape, paint } = this.box;
    const n = this.count;
    const m = new THREE.InstancedMesh(shape, paint, n);
    // Large coordinates lose precision on the GPU, so store them relative to the first.
    const origin = new THREE.Vector3(this.place[12], this.place[13], this.place[14]).round();
    for (let i = 0; i < this.place.length; i += PLACE) { this.place[i + 12] -= origin.x; this.place[i + 13] -= origin.y; this.place[i + 14] -= origin.z; }
    m.instanceMatrix.array.set(this.place);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.color), COLOR);
    m.position.copy(origin);
    m.computeBoundingSphere();
    m.userData.centre = m.boundingSphere!.center.clone().add(origin);
    m.userData.reach = seen + m.boundingSphere!.radius;
    return m;
  }
}
