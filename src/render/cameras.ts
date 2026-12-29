import * as THREE from 'three';
import type { Route } from '../sim/route';
import type { Train } from '../sim/train';
import { clearOrbit, orbitPlace, type Orbit, type Place, type Sight } from './sight';
import { at, type TrainView } from './train-view';

/** Beyond this the chase view is an overview, and is left where the player put it, m. */
const FAR = 120;

export type CameraMode = 'chase' | 'front' | 'trackside';

export class Cameras {
  mode: CameraMode = 'chase';
  /** Distance to the train that must stay in view, m; 0 when looking along the line */
  subject = 0;
  /** The chase view the player chose, the one in use while something is in the way, and the one drawn */
  private readonly wanted: Orbit = { yaw: 0.35, pitch: 0.22, distance: 38 };
  private target = this.wanted;
  private shown = { ...this.wanted };
  private changeAt = Infinity;
  private last = 0;
  /** Take the first view of a trip at once */
  private fresh = true;
  private spot: { s: number; position: THREE.Vector3 } | null = null;
  private readonly focus = new THREE.Vector3();

  /** Chainages of the wire supports, in order */
  private masts: number[] = [];
  private sight: Sight | null = null;

  constructor(readonly camera: THREE.PerspectiveCamera, el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => el.setPointerCapture(e.pointerId));
    el.addEventListener('pointermove', (e) => {
      if (!e.buttons) return;
      this.turn({ yaw: this.wanted.yaw - e.movementX * 0.005, pitch: THREE.MathUtils.clamp(this.wanted.pitch + e.movementY * 0.005, 0.03, 1.5) });
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.turn({ distance: THREE.MathUtils.clamp(this.wanted.distance * Math.exp(e.deltaY * 0.001), 12, 600) });
    }, { passive: false });
  }

  /** The player moved the view: follow at once, unless it is being held clear of something. */
  private turn(change: Partial<Orbit>) {
    Object.assign(this.wanted, change);
    if (this.target === this.wanted) Object.assign(this.shown, change);
    else this.changeAt = 0;
  }

  /** Keep the locomotive in sight. Waits a moment, so passing under something at speed does not jolt the view. */
  private chase(focus: Place, behind: [number, number]): Orbit {
    const now = performance.now() / 1000;
    const dt = Math.min(now - this.last, 0.1);
    this.last = now;
    const best = this.wanted.distance > FAR || !this.sight ? this.wanted : clearOrbit(this.sight, focus, behind, this.wanted);
    const same = (Object.keys(best) as (keyof Orbit)[]).every((k) => best[k] === this.target[k]);
    if (same) this.changeAt = Infinity;
    else if (this.changeAt === Infinity) this.changeAt = now + 0.5;
    if (now >= this.changeAt || this.fresh) {
      this.target = best;
      this.changeAt = Infinity;
    }
    if (this.fresh) Object.assign(this.shown, this.target);
    this.fresh = false;
    const share = 1 - Math.exp(-4 * dt);
    for (const k of ['yaw', 'pitch', 'distance'] as const) this.shown[k] += (this.target[k] - this.shown[k]) * share;
    return this.shown;
  }

  /** Start again beside another train. */
  begin(masts: number[], sight: Sight) {
    this.sight = sight;
    this.mode = 'chase';
    this.masts = masts;
    this.spot = null;
    this.fresh = true;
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
      // Route coordinates: north is -z.
      const focus: Place = [this.focus.x, -this.focus.z, this.focus.y];
      const flat = Math.hypot(heading.x, heading.z);
      const behind: [number, number] = [-heading.x / flat, heading.z / flat];
      const orbit = this.chase(focus, behind);
      const [x, y, z] = orbitPlace(focus, behind, orbit);
      camera.position.set(x, z, -y);
      camera.lookAt(this.focus);
      this.subject = orbit.distance;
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
