import * as THREE from 'three';
import type { Simulation } from '../../sim/simulation';
import { SUN } from '../haze';
import type { Calls, Interior } from './interior';
import { light } from './light';

/** Stands in for the locomotive's own skin while one looks out from inside it: it is not seen, but its shadow stays. */
const UNSEEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** The light outside, for the cab */
export interface Outside { sun: THREE.Color; sky: THREE.Color; /** From 0 in the open to 1 deep in a tunnel */ deep: number }

/** The cab's script is asked for again after so long, ms, as a connection is often gone for a moment only. After the last time, the plain view stays: the script of an older publish may be gone for good. */
const AGAIN = [3000, 15_000, 60_000];

/** The driver's cab for camera 2: fetched and built when first wanted, a little in each frame, then kept. */
export class Cab {
  private interior: Interior | null = null;
  private work: Generator<undefined, Interior> | null = null;
  private asked = false;
  private tries = 0;
  private readonly skin = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  /** `compile` makes the programs that draw something; `failed` hears once why there is no cab. */
  constructor(private readonly scene: THREE.Scene, private readonly compile: (o: THREE.Object3D) => Promise<unknown>, private readonly failed: (e: unknown) => void,
    private readonly load: () => Promise<{ Interior: Pick<typeof Interior, 'make'> }> = () => import('./interior')) {}

  get ready() { return this.interior !== null; }

  /** Do a little more of the work. Without a cab, the view from the front stays as it was. */
  prepare() {
    if (this.interior) return;
    if (!this.asked) {
      this.asked = true;
      this.load().then(({ Interior: I }) => { this.work = I.make(); }).catch((e: unknown) => {
        const wait = AGAIN[this.tries++];
        if (wait === undefined) this.failed(e);
        else setTimeout(() => { this.asked = false; }, wait);
      });
    }
    if (!this.work) return;
    try {
      const { done, value } = this.work.next();
      if (!done) return;
      this.work = null;
      value.group.add(new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), UNSEEN));
      const ready = () => { this.scene.add(value.group); this.interior = value; };
      this.compile(value.group).then(ready, ready);
    } catch (e) {
      this.work = null;
      this.failed(e);
    }
  }

  /** `loco` is the body of the locomotive one looks out of, or null from anywhere else. Says whether a control or a screen changed. */
  update(loco: THREE.Object3D | null, sim: Simulation, calls: Calls, outside: Outside, dt: number): boolean {
    if (!this.interior) return false;
    const { group } = this.interior;
    group.visible = loco !== null;
    for (const [mesh, material] of this.skin) if (!loco || !within(mesh, loco)) { mesh.material = material; this.skin.delete(mesh); }
    if (!loco) return false;
    if (!this.skin.size) loco.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      this.skin.set(o, o.material);
      o.material = UNSEEN;
    });
    loco.updateWorldMatrix(true, false);
    group.matrix.copy(loco.matrixWorld);
    group.matrixWorldNeedsUpdate = true;
    const { deep, sun, sky } = outside;
    light.sun.value.copy(SUN).transformDirection(group.matrix.clone().invert());
    light.sunlight.value.copy(sun).multiplyScalar(Math.max(1 - 2.5 * deep, 0));
    light.sky.value.copy(sky);
    light.screens.value = 1 - 0.55 * deep;
    light.lamp.value = 0.24 * deep;
    return this.interior.update(sim, calls, dt);
  }
}

function within(o: THREE.Object3D, root: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === root) return true;
  return false;
}
