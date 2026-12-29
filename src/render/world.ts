import * as THREE from 'three';
import { bridges, fences } from './bridges';
import { buildings } from './buildings';
import { catenary } from './catenary';
import { Ground } from './ground';
import type { WorldData } from './load';
import { platforms } from './platforms';
import { track } from './track';
import { Trees } from './trees';

/** Everything that does not move: land, track, wires, bridges, buildings, stations and trees. */
export class World {
  readonly group = new THREE.Group();
  private readonly detail: THREE.Object3D[] = [];

  static async create(data: WorldData, renderer: THREE.WebGLRenderer) {
    return new World(data, renderer, await Ground.create(data, renderer));
  }

  readonly resize: (height: number) => void;
  private readonly trees: Trees;

  private constructor(data: WorldData, renderer: THREE.WebGLRenderer, private readonly ground: Ground) {
    this.trees = new Trees(data, renderer);
    const wires = catenary(data);
    this.resize = wires.resize;
    const still = new THREE.Group();
    still.add(track(data), wires.group, bridges(data), fences(data), buildings(data, ground), platforms(data), ground.group);
    still.updateMatrixWorld(true);
    still.traverse((o) => {
      o.matrixAutoUpdate = false;
      if (o.userData.reach) this.detail.push(o);
    });
    this.group.add(still, this.trees.group);
  }

  /** `subject` is the distance to what the camera must not lose behind trees, or 0. */
  update(eye: THREE.Vector3, subject: number) {
    // Hide fine detail that is too far away to see.
    for (const o of this.detail) o.visible = (o.userData.centre as THREE.Vector3).distanceTo(eye) < o.userData.reach + 250;
    this.ground.update(eye);
    this.trees.update(eye, subject);
  }
}
