import * as THREE from 'three';
import { Kit } from '../new-brunswick/site';
import type { Space } from './site';

export { Kit };
export type P = [u: number, v: number, h: number];

/** A round bar or column from one place to another, with flat ends left open. */
export function round(kit: Kit, m: THREE.Material, a: P, b: P, radius: number, tint: THREE.ColorRepresentation, sides = 8, space: Space = kit.space) {
  const [p, q] = [space(...a), space(...b)];
  const d = q.clone().sub(p).normalize();
  const side = Math.abs(d.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-d.z, 0, d.x).normalize();
  const up = new THREE.Vector3().crossVectors(side, d).normalize();
  const ring = (c: THREE.Vector3) => Array.from({ length: sides }, (_, i) => {
    const t = (i / sides) * Math.PI * 2;
    return c.clone().addScaledVector(side, Math.cos(t) * radius).addScaledVector(up, Math.sin(t) * radius);
  });
  const [from, to] = [ring(p), ring(q)];
  const on = kit.on(m, tint);
  from.forEach((v, i) => { const j = (i + 1) % sides; on.quad(v, to[i], to[j], from[j]); });
}

/** Names the meshes of a kit and gives them out, with shadows for all but the materials named. */
export function* meshes(kit: Kit, name: string, flat: THREE.Material[] = []) {
  yield* kit.meshes((m) => !flat.includes(m), name);
}
