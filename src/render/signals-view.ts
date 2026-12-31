import * as THREE from 'three';
import type { Lamp, Signals } from '../sim/signals';
import type { Route } from '../sim/route';
import type { Rails } from '../route-file';
import { placeSignal, type SignalPlace } from './signal-place';
import { at } from './train-view';

const COLORS = { red: 0xff2a1a, yellow: 0xffb400, green: 0x19e06a };
/** Lamps outshine a sunlit wall, so they glow. */
const BRIGHT = 7;
const LIT: Record<Lamp, (keyof typeof COLORS)[]> = {
  red: ['red'], yellow: ['yellow'], 'yellow-green': ['yellow', 'green'], green: ['green'],
};
const ORDER = ['green', 'yellow', 'red'] as const;

// Shared by every trip's signals.
const lit: Record<string, THREE.Material> = Object.fromEntries(
  ORDER.map((k) => [k, new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS[k]).multiplyScalar(BRIGHT), fog: false })]));
const dark = new THREE.MeshStandardMaterial({ color: 0x151515 });
const steel = new THREE.MeshStandardMaterial({ color: 0x3a3f42, roughness: 0.8 });
const post = new THREE.BoxGeometry(0.16, 5.2, 0.16).translate(0, 1.9, 0);
/** Where the post stands beyond another track: taller, with an arm 1 m long that is stretched to fit. */
const ARM = 7.3;
const tall = new THREE.BoxGeometry(0.26, ARM + 1.7, 0.26).translate(0, (ARM - 1.5) / 2, 0);
const short = new THREE.BoxGeometry(0.16, 3.4, 0.16).translate(0, 1, 0);
const arm = new THREE.BoxGeometry(1, 0.2, 0.2).translate(0.5, ARM, 0);
const head = new THREE.BoxGeometry(0.6, 1.7, 0.2);
const lens = new THREE.CircleGeometry(0.15, 20);

/** Colour light signals to the right of the player track, or over the next one where tracks are close together. */
export class SignalsView {
  readonly group = new THREE.Group();
  private readonly lamps: Record<string, THREE.Mesh>[] = [];

  constructor(route: Route, rails: Rails[], private readonly signals: Signals, buried: (x: number, y: number) => boolean) {
    for (const site of signals.sites) {
      const g = new THREE.Group();
      const behind = site.s > route.length;
      const spot = route.position(site.s);
      const inside = buried(spot.x, spot.y);
      const place: SignalPlace = behind ? { post: 0, head: 0 } : placeSignal(route, rails, site.s, inside);
      const hanging = place.post !== place.head;
      const p = at(route, site.s);
      const d = at(route, site.s + 5).sub(p).setY(0).normalize();
      g.position.copy(p).add(new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(place.head));
      // One behind the buffers only holds the train; the buffers have their own lamps.
      g.visible = !behind;
      // Face back down the line, towards the approaching train.
      g.lookAt(g.position.clone().sub(d));
      const h = new THREE.Mesh(head, steel);
      const y = hanging ? 6.2 : place.low ? 0.55 : inside ? 2.9 : 4.6;
      h.position.y = y;
      const set: Record<string, THREE.Mesh> = {};
      ORDER.forEach((k, i) => {
        const m = new THREE.Mesh(lens, dark);
        m.position.set(0, y + 0.5 - i * 0.5, 0.11);
        set[k] = m;
        g.add(m);
      });
      const stand = new THREE.Mesh(hanging ? tall : inside ? short : post, steel);
      stand.position.x = place.post - place.head;
      g.add(h);
      if (!place.low) g.add(stand);
      if (hanging) {
        const reach = new THREE.Mesh(arm, steel);
        reach.scale.x = stand.position.x;
        g.add(reach);
      }
      this.lamps.push(set);
      this.group.add(g);
    }
  }

  update() {
    this.lamps.forEach((set, i) => {
      const on = LIT[this.signals.lamp(i)] as string[];
      for (const k of ORDER) set[k].material = on.includes(k) ? lit[k] : dark;
    });
  }
}
