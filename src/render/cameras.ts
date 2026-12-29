import * as THREE from 'three';
import type { Route } from '../sim/route';
import type { Train } from '../sim/train';
import { at, type TrainView } from './train-view';

export type CameraMode = 'chase' | 'front' | 'trackside';

export class Cameras {
  mode: CameraMode = 'chase';
  /** Distance to the train that must stay in view, m; 0 when looking along the line */
  subject = 0;
  private yaw = 0.35;
  private pitch = 0.22;
  private distance = 38;
  private spot: { s: number; position: THREE.Vector3 } | null = null;
  private readonly focus = new THREE.Vector3();

  /** Chainages of the wire supports, in order */
  private masts: number[] = [];

  constructor(readonly camera: THREE.PerspectiveCamera, el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => el.setPointerCapture(e.pointerId));
    el.addEventListener('pointermove', (e) => {
      if (!e.buttons) return;
      this.yaw -= e.movementX * 0.005;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * 0.005, 0.03, 1.5);
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.distance = THREE.MathUtils.clamp(this.distance * Math.exp(e.deltaY * 0.001), 12, 600);
    }, { passive: false });
  }

  /** Start again beside another train. */
  begin(masts: number[]) {
    this.mode = 'chase';
    this.masts = masts;
    this.spot = null;
  }

  update(train: Train, view: TrainView, ahead: number) {
    const { camera } = this;
    const nose = view.nose(ahead);
    const heading = nose.ahead.clone().sub(nose.position).normalize();
    let fov = 50;
    this.subject = 0;
    if (this.mode === 'front') {
      camera.position.copy(nose.position).addScaledVector(heading, 0.4).y += 2.9;
      camera.lookAt(nose.ahead.setY(nose.ahead.y + 2.6));
      fov = 60;
    } else if (this.mode === 'chase') {
      view.centre(this.focus).y += 2.5;
      const angle = Math.atan2(-heading.x, -heading.z) + this.yaw;
      const flat = Math.cos(this.pitch) * this.distance;
      camera.position.set(
        this.focus.x + Math.sin(angle) * flat,
        this.focus.y + Math.sin(this.pitch) * this.distance,
        this.focus.z + Math.cos(angle) * flat);
      camera.lookAt(this.focus);
      this.subject = this.distance;
    } else {
      const s = train.front;
      if (!this.spot || s > this.spot.s + train.length + 60 || s < this.spot.s - 400) this.spot = place(train.route, s + 180, this.masts);
      camera.position.copy(this.spot.position);
      view.centre(this.focus).y += 2;
      camera.lookAt(this.focus);
      fov = THREE.MathUtils.clamp(2400 / camera.position.distanceTo(this.focus), 12, 55);
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}

function place(route: Route, near: number, masts: number[]) {
  // Midway between two masts.
  const i = Math.max(masts.findIndex((m) => m > near), 1);
  const s = (masts[i - 1] + masts[i]) / 2;
  const p = at(route, s);
  const d = at(route, s + 5).sub(p).normalize();
  // To the right of the player track, clear of the masts.
  return { s, position: p.add(new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(11)).setY(p.y + 3) };
}
