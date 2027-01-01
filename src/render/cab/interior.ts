import * as THREE from 'three';
import type { Simulation } from '../../sim/simulation';
import { shapes } from './build';
import { faces } from './faces';
import { paint, print } from './light';
import { LEVERS, PANELS, PLATES } from './plan';
import { readings } from './readings';
import { place } from './shape';
import { show, Slate } from './slate';

/** Levers follow what the player does at this rate, as shares of their way in a second, and faster in an emergency */
const SWIFT = 3;

/** What the driver sees around the windscreen. It is made once and kept, for every trip and region. */
export class Interior {
  readonly group = new THREE.Group();
  private readonly slate = new Slate(150);
  private readonly levers: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; name: keyof typeof LEVERS; at: number }[] = [];
  private said = '';

  /** In steps, each of them short */
  static *make(): Generator<undefined, Interior> {
    const { still, levers } = yield* shapes();
    const map = yield* faces();
    return new Interior(still, levers, map);
  }

  private constructor(still: THREE.BufferGeometry, levers: Record<keyof typeof LEVERS, THREE.BufferGeometry>, map: THREE.Texture) {
    const add = (name: string, g: THREE.BufferGeometry, m: THREE.ShaderMaterial) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name;
      // It is always in the picture, and is drawn first, as it hides much of the world.
      mesh.frustumCulled = mesh.matrixAutoUpdate = false;
      mesh.renderOrder = -1;
      this.group.add(mesh);
      return mesh;
    };
    this.group.name = 'cab';
    this.group.matrixAutoUpdate = this.group.visible = false;
    add('cab shell', still, paint());
    for (const name of Object.keys(LEVERS) as (keyof typeof LEVERS)[]) this.levers.push({ mesh: add(`cab ${name}`, levers[name], paint()), name, at: 0 });
    const fixed = new Slate(Object.keys(PANELS).length + Object.keys(PLATES).length);
    for (const name of Object.keys(PANELS) as (keyof typeof PANELS)[]) fixed.face(name, name === 'signal' ? 0.6 : 0.85);
    for (const name of Object.keys(PLATES) as (keyof typeof PLATES)[]) fixed.face(name, 0);
    fixed.done();
    add('cab screens', fixed.geometry, print(map, false));
    add('cab readings', this.slate.geometry, print(map, true));
  }

  /** Says whether anything looks different now: levers take a moment to follow, also while the trip is paused. */
  update(sim: Simulation, dt: number): boolean {
    const r = readings(sim);
    // Only what can be read on a screen makes a difference.
    const said = Object.values(r).map((v) => (typeof v === 'number' ? v.toFixed(1) : v)).join();
    let changed = said !== this.said;
    if (changed) {
      this.said = said;
      show(this.slate, r);
    }
    const { controls: c } = sim.train;
    const set = { throttle: c.throttle, brake: c.emergency || sim.train.penalty ? 1 : c.brake, independent: c.independent };
    for (const l of this.levers) {
      const { at, from, to } = LEVERS[l.name];
      const by = THREE.MathUtils.clamp(set[l.name] - l.at, -SWIFT * dt, SWIFT * dt);
      if (by) changed = true;
      l.at += by;
      (l.mesh.material.uniforms.lever.value as THREE.Matrix4).makeRotationX(from + (to - from) * l.at).setPosition(place(at));
    }
    return changed;
  }
}
