import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The small things that make the platforms: each is one shape, copied many times.
 * A model's x runs along the platform, y is up, and its front looks along -z.
 */

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const bare = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
};
const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(bare));

/** A black bench of steel slats, with arms that divide its seats. */
export function bench() {
  const parts: THREE.BufferGeometry[] = [];
  const long = 2.2;
  // Seat slats, and back slats leaning away.
  for (let i = 0; i < 6; i++) parts.push(box(long, 0.022, 0.06, 0, 0.45 - (i === 0 ? 0.02 : 0), -0.2 + i * 0.08));
  for (let i = 0; i < 5; i++) parts.push(box(long, 0.06, 0.022, 0, 0.56 + i * 0.085, 0.235 + i * 0.022));
  for (const x of [-long / 2 + 0.04, -long / 6, long / 6, long / 2 - 0.04]) {
    const end = Math.abs(x) > 0.8;
    // Legs, the bar under the seat, the upright of the back, and an arm.
    parts.push(box(0.05, 0.45, 0.05, x, 0.225, -0.18), box(0.05, 0.45, 0.05, x, 0.225, 0.22), box(0.05, 0.04, 0.5, x, 0.42, 0.02));
    parts.push(box(0.05, 0.5, 0.04, x, 0.69, 0.28).rotateX(0));
    parts.push(box(0.045, 0.03, 0.42, x, 0.66, -0.01), box(0.045, 0.22, 0.03, x, 0.55, -0.2));
    if (end) parts.push(box(0.2, 0.012, 0.14, x, 0.006, -0.18), box(0.2, 0.012, 0.14, x, 0.006, 0.22));
  }
  return join(parts);
}

/** The round litter bin: flat steel bars in a ring, flared at the top, with a dished lid over the opening. */
export function bin() {
  const parts: THREE.BufferGeometry[] = [];
  const [r, h, n] = [0.3, 0.86, 20];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    // Each bar leans out a little towards the top.
    const bar = new THREE.BoxGeometry(0.042, h, 0.012).translate(0, h / 2 + 0.05, r).rotateX(-0.05);
    parts.push(bar.rotateY(a));
  }
  const band = (radius: number, y: number, t: number) => new THREE.CylinderGeometry(radius, radius, t, 20, 1, true).translate(0, y, 0);
  parts.push(band(r + 0.012, 0.09, 0.05), band(r + 0.03, h - 0.02, 0.05), band(r + 0.052, h + 0.05, 0.035));
  // The liner inside, the foot, and the lid on three stays.
  parts.push(new THREE.CylinderGeometry(r - 0.03, r - 0.045, h - 0.1, 14, 1, true).translate(0, h / 2 + 0.03, 0));
  parts.push(new THREE.CylinderGeometry(r - 0.02, r - 0.02, 0.05, 14).translate(0, 0.025, 0));
  parts.push(new THREE.CylinderGeometry(0.1, r + 0.05, 0.11, 20, 1, true).translate(0, h + 0.3, 0), new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12).translate(0, h + 0.355, 0));
  for (let i = 0; i < 3; i++) parts.push(new THREE.BoxGeometry(0.03, 0.22, 0.012).translate(0, h + 0.16, r + 0.035).rotateY((i / 3) * Math.PI * 2 + 0.5));
  return join(parts);
}

/** A black lamp post with a fluted shaft and two arms. The globes are a shape of their own. */
export const LAMP = { high: 3.9, arm: 0.48, globe: 0.2 };
export function lampPost() {
  const { high, arm } = LAMP;
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10).translate(0, 0.25, 0),
    new THREE.CylinderGeometry(0.11, 0.16, 0.25, 10).translate(0, 0.62, 0),
    new THREE.CylinderGeometry(0.065, 0.085, high - 0.7, 10).translate(0, 0.7 + (high - 0.7) / 2, 0),
    new THREE.CylinderGeometry(0.1, 0.07, 0.12, 10).translate(0, high - 0.06, 0),
    box(arm * 2, 0.05, 0.05, 0, high - 0.2, 0),
    new THREE.ConeGeometry(0.05, 0.3, 8).translate(0, high + 0.14, 0),
  ];
  // Flutes: thin ribs up the shaft.
  for (let i = 0; i < 6; i++) parts.push(new THREE.BoxGeometry(0.014, high - 1.1, 0.014).translate(0.078, 0.9 + (high - 1.1) / 2, 0).rotateY((i / 6) * Math.PI * 2));
  for (const x of [-arm, arm]) {
    // The cup under each globe, and the cage around it.
    parts.push(new THREE.CylinderGeometry(0.09, 0.05, 0.1, 8).translate(x, high - 0.16, 0));
    parts.push(new THREE.TorusGeometry(LAMP.globe + 0.012, 0.009, 4, 14).rotateX(Math.PI / 2).translate(x, high + 0.1, 0));
    for (let i = 0; i < 4; i++) parts.push(new THREE.TorusGeometry(LAMP.globe + 0.012, 0.008, 4, 12, Math.PI).rotateY((i / 4) * Math.PI).translate(x, high + 0.09, 0));
    parts.push(new THREE.ConeGeometry(0.03, 0.09, 6).translate(x, high + 0.36, 0));
  }
  return join(parts);
}
export function globes() {
  const { high, arm, globe } = LAMP;
  return join([-arm, arm].map((x) => new THREE.SphereGeometry(globe, 12, 8).translate(x, high + 0.1, 0)));
}

/** A ticket machine: a box with a lit screen on its front. */
export function machine() {
  return join([box(0.8, 1.75, 0.5, 0, 0.875, 0), box(0.9, 0.08, 0.6, 0, 1.79, 0)]);
}
