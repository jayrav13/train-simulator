import * as THREE from 'three';
import type { Simulation } from '../../sim/simulation';
import { shapes, standing } from './build';
import { faces } from './faces';
import { paint, places, print } from './light';
import { CONTROLS, PANELS, PLATES, type Part } from './plan';
import { readings } from './readings';
import { show, Slate } from './slate';

/** What sounds because the driver wants it to. The simulation does not know of it. */
export interface Calls { horn: boolean; bell: boolean }

const PARTS = Object.keys(CONTROLS) as Part[];

/** What the driver sees around the windscreen. It is made once and kept, for every trip and region. */
export class Interior {
  readonly group = new THREE.Group();
  private readonly slate = new Slate(150);
  /** Where each control stands, as a share of its way */
  private readonly stand = Object.fromEntries(PARTS.map((name) => [name, name === 'reverser' ? 1 : 0])) as Record<Part, number>;
  private said = '';

  /** In steps, each of them short */
  static *make(): Generator<undefined, Interior> {
    const { still, moving } = yield* shapes();
    const map = yield* faces();
    return new Interior(still, moving, map);
  }

  private constructor(still: THREE.BufferGeometry, moving: THREE.BufferGeometry, map: THREE.Texture) {
    const add = (name: string, g: THREE.BufferGeometry, m: THREE.ShaderMaterial) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name;
      // It is always in the picture, and is drawn first, as it hides much of the world.
      mesh.frustumCulled = mesh.matrixAutoUpdate = false;
      mesh.renderOrder = -1;
      this.group.add(mesh);
    };
    this.group.name = 'cab';
    this.group.matrixAutoUpdate = this.group.visible = false;
    add('cab shell', still, paint());
    // All that moves is drawn at once: the shader knows where each part stands.
    add('cab controls', moving, paint());
    for (const name of PARTS) this.turn(name);
    const fixed = new Slate(Object.keys(PANELS).length + Object.keys(PLATES).length);
    for (const name of Object.keys(PANELS) as (keyof typeof PANELS)[]) fixed.face(name, name === 'signal' ? 0.6 : 0.85);
    for (const name of Object.keys(PLATES) as (keyof typeof PLATES)[]) fixed.face(name, 0);
    fixed.done();
    add('cab screens', fixed.geometry, print(map, false));
    add('cab readings', this.slate.geometry, print(map, true));
  }

  private turn(name: Part) { standing(name, this.stand[name], places[PARTS.indexOf(name) + 1]); }

  /** Says whether anything looks different now: controls take a moment to follow, also while the trip is paused. */
  update(sim: Simulation, { horn, bell }: Calls, dt: number): boolean {
    const r = readings(sim);
    // Only what can be read on a screen makes a difference.
    const said = Object.values(r).map((v) => (typeof v === 'number' ? v.toFixed(1) : v)).join();
    let changed = said !== this.said;
    if (changed) {
      this.said = said;
      show(this.slate, r);
    }
    const { controls: c, penalty } = sim.train;
    const set: Record<Part, number> = {
      throttle: c.throttle, brake: c.emergency || penalty ? 1 : c.brake, independent: c.independent,
      reverser: (c.reverser + 1) / 2, horn: Number(horn), bell: Number(bell),
    };
    for (const name of PARTS) {
      const most = dt / CONTROLS[name].takes;
      const by = THREE.MathUtils.clamp(set[name] - this.stand[name], -most, most);
      if (!by) continue;
      changed = true;
      this.stand[name] += by;
      this.turn(name);
    }
    return changed;
  }
}
