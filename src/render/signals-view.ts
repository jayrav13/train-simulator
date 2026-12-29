import * as THREE from 'three';
import type { Lamp, Signals } from '../sim/signals';
import type { Route } from '../sim/route';
import { at } from './train-view';

const COLORS = { red: 0xff2a1a, yellow: 0xffb400, green: 0x19e06a };
/** Lamps outshine a sunlit wall, so they glow. */
const BRIGHT = 7;
const LIT: Record<Lamp, (keyof typeof COLORS)[]> = {
  red: ['red'], yellow: ['yellow'], 'yellow-green': ['yellow', 'green'], green: ['green'],
};
const ORDER = ['green', 'yellow', 'red'] as const;

/** Colour light signals to the right of the player track. */
export class SignalsView {
  readonly group = new THREE.Group();
  private readonly lamps: Record<string, THREE.Mesh>[] = [];
  private readonly lit: Record<string, THREE.Material>;
  private readonly dark = new THREE.MeshStandardMaterial({ color: 0x151515 });

  constructor(route: Route, private readonly signals: Signals) {
    this.lit = Object.fromEntries(ORDER.map((k) => [k, new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS[k]).multiplyScalar(BRIGHT), fog: false })]));
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.8 });
    const post = new THREE.BoxGeometry(0.16, 5.2, 0.16).translate(0, 1.9, 0);
    const head = new THREE.BoxGeometry(0.6, 1.7, 0.2);
    const lens = new THREE.CircleGeometry(0.15, 20);
    for (const site of signals.sites) {
      const g = new THREE.Group();
      const p = at(route, site.s);
      const d = at(route, site.s + 5).sub(p).setY(0).normalize();
      g.position.copy(p).add(new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(3.1));
      // Face back down the line, towards the approaching train.
      g.lookAt(g.position.clone().sub(d));
      const h = new THREE.Mesh(head, steel);
      h.position.y = 4.6;
      const set: Record<string, THREE.Mesh> = {};
      ORDER.forEach((k, i) => {
        const m = new THREE.Mesh(lens, this.dark);
        m.position.set(0, 5.1 - i * 0.5, 0.11);
        set[k] = m;
        g.add(m);
      });
      g.add(new THREE.Mesh(post, steel), h);
      this.lamps.push(set);
      this.group.add(g);
    }
  }

  update() {
    this.lamps.forEach((set, i) => {
      const on = LIT[this.signals.lamp(i)] as string[];
      for (const k of ORDER) set[k].material = on.includes(k) ? this.lit[k] : this.dark;
    });
  }
}
