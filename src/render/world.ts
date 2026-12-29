import * as THREE from 'three';
import { bridges, fences } from './bridges';
import { buildings } from './buildings';
import { catenary } from './catenary';
import { free, keepOnCard } from './free';
import { Ground } from './ground';
import type { WorldData } from './load';
import { platforms } from './platforms';
import { track } from './track';
import { Trees } from './trees';

/** Everything that does not move: land, track, wires, bridges, buildings, stations and trees. */
export class World {
  readonly group = new THREE.Group();
  private readonly detail: THREE.Object3D[] = [];

  /** Built in parts, with a pause after each so that the page can show `progress`, 0 to 1. */
  static async create(data: WorldData, renderer: THREE.WebGLRenderer, progress: (share: number) => Promise<void>) {
    const ground = await Ground.create(data, renderer);
    await progress(0.25);
    const rails = track(data);
    await progress(0.5);
    const wires = catenary(data);
    await progress(0.65);
    const trees = new Trees(data, renderer);
    await progress(0.8);
    const parts = [rails, wires.group, bridges(data), fences(data), buildings(data, ground), platforms(data), ground.group];
    return new World(parts, ground, trees, wires.resize);
  }

  private constructor(
    parts: THREE.Object3D[], private readonly ground: Ground, private readonly trees: Trees,
    readonly resize: (height: number) => void,
  ) {
    const still = new THREE.Group().add(...parts);
    keepOnCard(still);
    still.updateMatrixWorld(true);
    still.traverse((o) => {
      o.matrixAutoUpdate = false;
      if (o.userData.reach) this.detail.push(o);
    });
    this.group.add(still, this.trees.group);
  }

  /** Whether the ground around the last camera position is as sharp as it gets. */
  get sharp() { return this.ground.sharp; }

  /** Free all memory. The world cannot be used again. */
  dispose() {
    this.group.removeFromParent();
    free(this.group);
    this.ground.dispose();
    this.trees.dispose();
  }

  /** `subject` is the distance to what the camera must not lose behind trees, or 0. */
  update(eye: THREE.Vector3, subject: number) {
    // Hide fine detail that is too far away to see.
    for (const o of this.detail) o.visible = (o.userData.centre as THREE.Vector3).distanceTo(eye) < o.userData.reach + 250;
    this.ground.update(eye);
    this.trees.update(eye, subject);
  }
}
