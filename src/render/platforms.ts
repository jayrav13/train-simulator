import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, toScene } from './geometry';
import type { WorldData } from './load';
import { concrete, sign } from './textures';

/** High-level platforms are 1.22 m above the rail. */
const HEIGHT = 1.22;
const CANOPY = 3.7;

/** Points along a platform centre line are 4 m apart. Platforms with warning strips, canopies, lamps, benches and signs. Their contents are placed by rule. */
export function platforms({ scenery }: WorldData): THREE.Group {
  const group = new THREE.Group();
  const [slab, strip, frame, roof, bench] = Array.from({ length: 5 }, () => new Builder());
  const signs = new Map<string, Builder>();
  const lamps: THREE.Matrix4[] = [];

  const flat = (b: Builder, p: [number, number][], z: number, under?: number) => {
    const pts = p.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const at = (q: THREE.Vector2, h: number) => toScene(q.x, q.y, h);
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      b.tri(at(pts[f[0]], z), at(pts[f[1]], z), at(pts[f[2]], z), f.flatMap((i) => [pts[i].x / 3, pts[i].y / 3]));
    }
    if (under === undefined) return;
    pts.forEach((a, i) => {
      const c = pts[(i + 1) % pts.length];
      b.quad(at(a, under), at(c, under), at(c, z), at(a, z), [0, 0, a.distanceTo(c) / 3, (z - under) / 3]);
    });
  };

  for (const p of scenery.platforms) {
    const top = p.z + HEIGHT;
    flat(slab, p.p, top, p.z - 1);
    for (const s of p.strip) flat(strip, s, top + 0.012);
    const n = p.axis.length;
    if (n < 10) continue;
    if (!signs.has(p.name)) signs.set(p.name, new Builder());
    const board = signs.get(p.name)!;
    const step = (i: number) => {
      const [a, b] = [p.axis[Math.max(i - 1, 0)], p.axis[Math.min(i + 1, n - 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
      const [x, y, width, side] = p.axis[i];
      return { x, y, width, side, dx, dy, angle: Math.atan2(dy, dx), at: (o: number, h: number) => toScene(x - dy * o, y + dx * o, top + h) };
    };
    const [from, to] = [Math.round(n * 0.25), Math.round(n * 0.75)];
    for (let i = 1; i < n - 1; i++) {
      const s = step(i);
      const covered = i >= from && i <= to;
      if (covered && i < to) {
        // Keep the canopy back from the edge, clear of the trains.
        const e = step(i + 1);
        const [w0, w1] = [s.width / 2 - 0.6, e.width / 2 - 0.6];
        const low = [s.at(-w0, CANOPY), e.at(-w1, CANOPY), e.at(w1, CANOPY), s.at(w0, CANOPY)];
        roof.box(low, low.map((q) => q.clone().setY(q.y + 0.28)), 3);
      }
      if (covered && (i - from) % 3 === 0) frame.post(s.x, s.y, s.angle, 0.24, 0.24, top, top + CANOPY + 0.02);
      if (covered && (i - from) % 6 === 3 && s.width > 3) {
        bench.post(s.x, s.y, s.angle, 1.8, 0.5, top + 0.4, top + 0.47);
        bench.post(s.x, s.y, s.angle, 1.7, 0.08, top, top + 0.9);
      }
      if (!covered && i % 6 === 3) lamps.push(new THREE.Matrix4().setPosition(s.x, top, -s.y));
      // Boards hang from the canopy, or stand on posts, and are read from either side.
      if (covered ? (i - from) % 9 === 4 : i % 12 === 6) {
        const h = covered ? CANOPY - 0.75 : 1.9;
        for (const o of [1, -1]) {
          const corner = (a: number, y: number) => {
            const v = s.at(o * 0.05, y);
            return v.add(new THREE.Vector3(s.dx * a, 0, -s.dy * a));
          };
          const [l, r] = [corner(-1.9 * -o, h), corner(1.9 * -o, h)];
          board.quad(l, r, corner(1.9 * -o, h + 0.6), corner(-1.9 * -o, h + 0.6));
        }
        for (const a of [-1.7, 1.7]) frame.post(s.x + s.dx * a, s.y + s.dy * a, s.angle, 0.07, 0.07, covered ? top + h : top, covered ? top + CANOPY : top + h + 0.6);
      }
    }
  }

  const steel = new THREE.MeshStandardMaterial({ color: 0x3f4a50, roughness: 0.6, metalness: 0.3 });
  const add = (b: Builder, m: THREE.Material) => { if (!b.empty) group.add(b.mesh(m)); };
  add(slab, new THREE.MeshStandardMaterial({ map: concrete(), color: 0xd2cdc2, roughness: 0.9 }));
  add(strip, new THREE.MeshStandardMaterial({ color: 0xdfae22, roughness: 0.8 }));
  add(frame, steel);
  add(bench, new THREE.MeshStandardMaterial({ color: 0x6d5a45, roughness: 0.8 }));
  add(roof, new THREE.MeshStandardMaterial({ color: 0xb9bfc0, roughness: 0.6, metalness: 0.2 }));
  for (const [name, b] of signs) add(b, new THREE.MeshStandardMaterial({ map: sign(name), roughness: 0.5 }));
  if (lamps.length) {
    const shape = mergeGeometries([
      new THREE.CylinderGeometry(0.05, 0.08, 5, 8).translate(0, 2.5, 0),
      new THREE.BoxGeometry(0.9, 0.12, 0.3).translate(0, 5, 0),
    ]);
    const m = new THREE.InstancedMesh(shape, steel, lamps.length);
    lamps.forEach((x, i) => m.setMatrixAt(i, x));
    m.castShadow = true;
    m.computeBoundingSphere();
    group.add(m);
  }
  return group;
}
