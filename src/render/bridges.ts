import * as THREE from 'three';
import type { Deck } from '../route-file';
import { Builder, toScene } from './geometry';
import type { WorldData } from './load';
import { asphalt, chainLink, concrete } from './textures';

const PARAPET = 0.9;
const SCREEN = 1.7;

/** Road and rail bridges with their walls, supports and road markings. */
export function bridges({ scenery }: WorldData): THREE.Group {
  const group = new THREE.Group();
  const [stone, road, paint, plate, mesh] = Array.from({ length: 5 }, () => new Builder());
  const yellow = new THREE.Color(0xd9a41c);
  const white = new THREE.Color(0xe8e6de);

  for (const d of scenery.decks) {
    const at = d.sections.map(([lx, ly, rx, ry, z]) => ({ l: toScene(lx, ly, z), r: toScene(rx, ry, z) }));
    let run = 0;
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const down = (p: THREE.Vector3, h: number) => p.clone().setY(p.y - h);
      const length = a.l.distanceTo(b.l);
      const width = a.l.distanceTo(a.r);
      const sides = d.kind === 'rail' ? plate : stone;
      const top = d.kind === 'road' || d.kind === 'ramp' ? road : stone;
      top.quad(a.r, b.r, b.l, a.l, [run / 4, 0, (run + length) / 4, width / 4]);
      if (d.kind !== 'ramp') stone.quad(...[a.l, b.l, b.r, a.r].map((p) => down(p, d.depth)) as Four, [run / 4, 0, (run + length) / 4, width / 4]);
      for (const [p, q] of [[b.l, a.l], [a.r, b.r]]) {
        sides.quad(down(p, d.depth), down(q, d.depth), q, p, [run / 4, 0, (run + length) / 4, d.depth / 4]);
      }
      // Low walls along the edges, or the girders of a rail bridge.
      const walls = d.kind === 'rail' ? d.walls! : [1, 1];
      const [thick, high] = d.kind === 'rail' ? [0.35, 1.15] : [0.28, PARAPET];
      ([[a.l, b.l, a.r, b.r], [b.r, a.r, b.l, a.l]] as Four[]).forEach(([p, q, p2, q2], k) => {
        if (!walls[k]) return;
        const [pi, qi] = [p.clone().lerp(p2, thick / p.distanceTo(p2)), q.clone().lerp(q2, thick / q.distanceTo(q2))];
        const low = [p, pi, qi, q].map((v) => down(v, 0.02));
        sides.box(low, low.map((v) => down(v, -high)), 4);
        if (d.kind === 'road' || d.kind === 'foot') {
          const [m, n] = [p.clone().lerp(pi, 0.5), q.clone().lerp(qi, 0.5)];
          mesh.quad(down(m, -high), down(n, -high), down(n, -high - SCREEN), down(m, -high - SCREEN), [run / 3, 0, (run + length) / 3, 1]);
        }
      });
      if ((d.kind === 'road' || d.kind === 'ramp') && d.lanes) markings(d, a, b, width, i);
      run += length;
    }
  }

  function markings(d: Deck, a: Edge, b: Edge, width: number, i: number) {
    const strip = (o: number, color: THREE.Color, from = 0, to = 1) => {
      const p = (e: Edge, w: number) => e.l.clone().lerp(e.r, 0.5 + (o + w) / width);
      const q = (w: number, u: number) => { const v = p(a, w).lerp(p(b, w), u); v.y += 0.02; return v; };
      paint.tint = color;
      paint.quad(q(0.06, from), q(0.06, to), q(-0.06, to), q(-0.06, from));
    };
    const half = (d.lanes! * 3.5) / 2;
    strip(half, white);
    strip(-half, d.oneway ? yellow : white);
    for (let k = 1; k < d.lanes!; k++) {
      const o = k * 3.5 - half;
      if (!d.oneway && k * 2 === d.lanes) { strip(-0.12, yellow); strip(0.12, yellow); }
      else if (i % 2) strip(o, white, 0, 0.55);
    }
  }

  for (const [x, y, angle, thick, across, z0, z1] of scenery.blocks) stone.post(x, y, angle, thick, across, z0, z1, 4);

  const cast = concrete();
  const add = (b: Builder, m: THREE.Material, shadows = true) => { if (!b.empty) group.add(b.mesh(m, shadows)); };
  add(stone, new THREE.MeshStandardMaterial({ map: cast, color: 0xc2bcae, roughness: 0.95 }));
  add(road, new THREE.MeshStandardMaterial({ map: asphalt(), color: 0xc8c8c8, roughness: 0.95 }));
  add(paint, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false);
  add(plate, new THREE.MeshStandardMaterial({ color: 0x5b554c, roughness: 0.8, metalness: 0.2 }));
  add(mesh, screenMaterial(), false);
  return group;
}
type Four = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
interface Edge { l: THREE.Vector3; r: THREE.Vector3 }

let screen: THREE.Material | null = null;
const screenMaterial = () => (screen ??= new THREE.MeshStandardMaterial({
  map: chainLink(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.7,
}));

/** Chain-link fences along both edges of the railway. */
export function fences({ scenery }: WorldData): THREE.Group {
  const group = new THREE.Group();
  // By area, so that those out of sight are skipped.
  const areas = new Map<string, Builder>();
  for (const f of scenery.fences) {
    let run = 0;
    for (let i = 1; i < f.length; i++) {
      const [a, b] = [toScene(...f[i - 1]), toScene(...f[i])];
      const key = `${Math.floor(a.x / 600)},${Math.floor(a.z / 600)}`;
      if (!areas.has(key)) areas.set(key, new Builder());
      const u = run / 3;
      run += a.distanceTo(b);
      const [c, d] = [b.clone(), a.clone()];
      c.y += 2.1; d.y += 2.1;
      a.y -= 0.1; b.y -= 0.1;
      areas.get(key)!.quad(a, b, c, d, [u, 0, run / 3, 1]);
    }
  }
  for (const b of areas.values()) group.add(b.mesh(screenMaterial(), false));
  return group;
}
