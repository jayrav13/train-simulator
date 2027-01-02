import * as THREE from 'three';
import type { Route } from '../sim/route';
import type { Train } from '../sim/train';
import type { TrainModels } from './models';
import { toScene } from './geometry';

interface Car {
  body: THREE.Object3D;
  trucks: THREE.Object3D[];
  axles: { node: THREE.Object3D; radius: number }[];
  /** Distance from the vehicle centre to each truck centre in the model, m */
  offset: number;
}

/** Lamps on the models, in metres from the middle of the vehicle at rail height; brighter than daylight, so they glow. */
const LAMPS = {
  head: { at: [[-0.128, 3.37, 8.64], [0.128, 3.37, 8.64], [-0.947, 1.672, 9.4], [0.947, 1.672, 9.4]], disc: new THREE.CircleGeometry(0.06, 16), material: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.93, 0.8).multiplyScalar(60) }) },
  tail: { at: [[-1.043, 2.857, -12.55], [1.043, 2.857, -12.55]], disc: new THREE.CircleGeometry(0.055, 16).rotateY(Math.PI), material: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.03, 0.015).multiplyScalar(9) }) },
};
/** The red lamps at the end of a train, also of one that only stands there */
export const TAIL = LAMPS.tail;

function addLamps(body: THREE.Object3D, { at, disc, material }: (typeof LAMPS)['head']) {
  for (const [x, y, z] of at) {
    const m = new THREE.Mesh(disc, material);
    m.position.set(x, y, z);
    body.add(m);
  }
}

export class TrainView {
  readonly group = new THREE.Group();
  private readonly cars: Car[];
  private time: number;

  constructor(private readonly train: Train, models: TrainModels) {
    this.time = train.time;
    this.cars = train.vehicles.map((_, i) => {
      const model = i ? models.coach : models.loco;
      // Clones share geometry and materials.
      const body = model.body.clone();
      const trucks = model.trucks.map((t) => t.clone());
      const axles = trucks.flatMap((t, k) => [0, 1].map((a) => {
        const node = t.getObjectByName(`axle${2 * k + a}`)!;
        return { node, radius: node.userData.radius as number };
      }));
      if (!i) addLamps(body, LAMPS.head);
      if (i === train.vehicles.length - 1) addLamps(body, LAMPS.tail);
      this.group.add(body, ...trucks);
      return { body, trucks, axles, offset: model.trucks[0].position.z };
    });
  }

  /** `ahead` is the time since the last simulation step, used to extrapolate. */
  update(ahead: number) {
    const { route, vehicles, time } = this.train;
    const elapsed = time - this.time;
    this.time = time;
    vehicles.forEach((u, i) => {
      const s = u.s + u.v * ahead;
      const { body, trucks, axles, offset } = this.cars[i];
      const front = at(route, s + offset);
      const back = at(route, s - offset);
      body.position.lerpVectors(back, front, 0.5);
      body.lookAt(front);
      [front, back].forEach((p, k) => {
        trucks[k].position.copy(p);
        trucks[k].lookAt(at(route, s + (k ? -offset : offset) + 1.3));
      });
      // Wheels turn with the rim, so slips and slides are visible.
      axles.forEach((a, k) => {
        a.node.rotation.x = (a.node.rotation.x + (u.rim[k] * elapsed) / a.radius) % (2 * Math.PI);
      });
    });
  }

  /** Point and heading at the nose of the train. */
  nose(ahead: number) {
    const { route, front, speed } = this.train;
    const s = front + speed * ahead;
    return { position: at(route, s), ahead: at(route, s + 30) };
  }

  /** The locomotive's body, whose own coordinates are metres from its middle at the height of the rails, with the front at +z */
  get loco() { return this.cars[0].body; }

  centre(target: THREE.Vector3) { return target.copy(this.cars[0].body.position); }
}

export function at(route: Route, s: number) {
  const p = route.position(s);
  return toScene(p.x, p.y, p.z);
}
