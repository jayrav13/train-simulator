import * as THREE from 'three';
import type { Route } from '../sim/route';
import type { Train } from '../sim/train';
import { toScene } from './world';

const FLOOR = 0.95;

/** Placeholder boxes until the real models are prepared. */
function body(length: number, loco: boolean): THREE.Group {
  const g = new THREE.Group();
  const box = (w: number, h: number, l: number, y: number, z: number, color: number, metalness = 0.1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l),
      new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.45 }));
    m.position.set(0, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const l = length - 0.6;
  if (loco) {
    box(2.98, 2.7, l, FLOOR + 1.35, 0, 0xc3c7ca, 0.5);
    box(2.9, 0.35, l - 2, FLOOR + 2.87, 0, 0x1d5f9e);
    box(3.0, 0.12, l + 0.02, FLOOR + 0.3, 0, 0xc0282d);
    for (const e of [-1, 1]) box(2.5, 0.85, 0.1, FLOOR + 2.05, (e * l) / 2, 0x0c0f12);
  } else {
    box(3.05, 2.75, l, FLOOR + 1.4, 0, 0xb9bdc0, 0.6);
    box(3.07, 0.55, l - 4, FLOOR + 1.75, 0, 0x14181c);
  }
  return g;
}

export class TrainView {
  readonly group = new THREE.Group();
  private readonly cars: { body: THREE.Group; trucks: THREE.Mesh[] }[];

  constructor(private readonly train: Train) {
    const shape = new THREE.BoxGeometry(2.3, 0.75, 3.4);
    const material = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.9 });
    this.cars = train.vehicles.map((u, i) => {
      const b = body(u.spec.length, i === 0);
      const trucks = [0, 1].map(() => {
        const m = new THREE.Mesh(shape, material);
        m.castShadow = true;
        return m;
      });
      this.group.add(b, ...trucks);
      return { body: b, trucks };
    });
  }

  /** `ahead` is the time since the last simulation step, used to extrapolate. */
  update(ahead: number) {
    const { route, vehicles } = this.train;
    vehicles.forEach((u, i) => {
      const s = u.s + u.v * ahead;
      const half = u.spec.truckSpacing / 2;
      const front = at(route, s + half);
      const back = at(route, s - half);
      const car = this.cars[i];
      car.body.position.lerpVectors(back, front, 0.5);
      car.body.lookAt(front);
      [front, back].forEach((p, k) => {
        car.trucks[k].position.copy(p).y += 0.5;
        car.trucks[k].lookAt(at(route, s + (k ? -half : half) + 2).setY(p.y + 0.5));
      });
    });
  }

  /** Point and heading at the nose of the train. */
  nose(ahead: number) {
    const { route, front, speed } = this.train;
    const s = front + speed * ahead;
    return { position: at(route, s), ahead: at(route, s + 30) };
  }

  centre(target: THREE.Vector3) { return target.copy(this.cars[0].body.position); }
}

export function at(route: Route, s: number) {
  const p = route.position(s);
  return toScene(p.x, p.y, p.z);
}
