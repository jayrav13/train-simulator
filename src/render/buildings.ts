import * as THREE from 'three';
import type { Building } from '../route-file';
import { Builder, type Making } from './geometry';
import type { Ground } from './ground';
import { concrete, facade, random, type Facade } from './textures';
import type { Square } from './world-file';

const FLOOR = 3.1;
const BAY = 3.2;
const EAVES = 0.45;

const PAINT: Record<Facade, number[]> = {
  house: [0xe9e4d6, 0xd9d2c0, 0xc3ccd0, 0xb9b39f, 0xf0eee8, 0xa9b5a4, 0xb79485, 0xcfc0a4, 0xa88578],
  commercial: [0xc98f78, 0xd3b296, 0xbd8874, 0xdccdb6, 0xcfcabf, 0xc4b3a2],
  industrial: [0xc9ccca, 0xb4b9ba, 0xcfc8b8, 0x9fa9ad, 0xa89f90],
  shed: [0xcfcac0, 0xb8a58c, 0xa9a9a4],
};

/** Walls with windows, and roofs that wear the aerial photo of the real roof. */
export function buildings(ground: Ground): (square: Square) => Making {
  const kinds: Facade[] = ['house', 'commercial', 'industrial', 'shed'];
  const materials = Object.fromEntries(kinds.map((k) => [k, new THREE.MeshStandardMaterial({ map: facade(k), vertexColors: true, roughness: 0.9 })]));
  const ceiling = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xa8a59e, roughness: 0.95 });
  return function* make(square) {
    const walls = new Map<Facade, Builder>();
    const under = new Builder();
    const roofs: THREE.Vector3[] = [];
    for (const [n, b] of square.buildings.entries()) {
      if (n % 25 === 24) yield;
      const pts = b.p.map(([x, y]) => new THREE.Vector2(x, y));
      if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop();
      if (pts.length < 3) continue;
      if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
      if (!walls.has(b.kind)) walls.set(b.kind, new Builder());
      const w = walls.get(b.kind)!;
      const r = random(n + 1);
      r();
      const paint = PAINT[b.kind];
      w.tint = new THREE.Color(paint[Math.floor(r() * paint.length)]).multiplyScalar(0.85 + 0.25 * r());
      // The base is sunk 1 m into the ground.
      const floors = Math.max(Math.round((b.top - b.z - 1) / FLOOR), 1);
      const v = (h: number) => ((h - b.z - 1) / (b.top - b.z - 1)) * floors;
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        const bays = Math.round(p.distanceTo(q) / BAY);
        const at = (o: THREE.Vector2, h: number) => new THREE.Vector3(o.x, h, -o.y);
        w.quad(at(p, b.z), at(q, b.z), at(q, b.top), at(p, b.top), bays ? [0, v(b.z), bays, v(b.top)] : [0, v(b.z), 0.05, v(b.top)]);
      });
      if (b.ridge) gable(b, w, roofs);
      else {
        for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
          roofs.push(...f.map((i) => new THREE.Vector3(pts[i].x, b.top, -pts[i].y)));
          if (!b.over) continue;
          const [p, q, s] = f.toReversed().map((i) => new THREE.Vector3(pts[i].x, b.z, -pts[i].y));
          under.tri(p, q, s, f.toReversed().flatMap((i) => [pts[i].x / 4, pts[i].y / 4]));
        }
      }
    }
    for (const [kind, w] of walls) yield w.mesh(materials[kind]);
    if (!under.empty) yield under.mesh(ceiling);
    yield* ground.roofs(roofs);
  };
}

/** Pitched roof with its end walls, on the rectangle around a house. */
function gable(b: Building, w: Builder, roofs: THREE.Vector3[]) {
  const [cx, cy, dx, dy, length, width] = b.ridge!;
  const rise = Math.min(width * 0.36, 4);
  const slope = rise / (width / 2);
  const at = (a: number, o: number, h: number) => new THREE.Vector3(cx + dx * a - dy * o, h, -(cy + dy * a + dx * o));
  const [l, o] = [length / 2 + EAVES * 0.7, width / 2 + EAVES];
  const low = b.top - EAVES * slope;
  const [e1, e2, e3, e4] = [at(-l, -o, low), at(l, -o, low), at(l, o, low), at(-l, o, low)];
  const [r1, r2] = [at(-l, 0, b.top + rise), at(l, 0, b.top + rise)];
  roofs.push(e1, e2, r2, e1, r2, r1, e3, e4, r1, e3, r1, r2);
  for (const s of [-1, 1]) {
    w.tri(at((s * length) / 2, (-s * width) / 2, b.top), at((s * length) / 2, (s * width) / 2, b.top), at((s * length) / 2, 0, b.top + rise));
  }
}
