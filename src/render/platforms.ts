import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RouteFile } from '../route-file';
import { share } from './free';
import { Builder, toScene, type Making } from './geometry';
import { concrete, sign } from './textures';
import { CROWN } from './tunnels';
import type { Square } from './world-file';

const CANOPY = 3.7;

/** Points along a platform centre line are 4 m apart. Platforms with warning strips, canopies, lamps, benches and signs. Their contents are placed by rule. */
export function platforms(file: RouteFile): (square: Square) => Making {
  const steel = new THREE.MeshStandardMaterial({ color: 0x3f4a50, roughness: 0.6, metalness: 0.3 });
  const materials = {
    slab: new THREE.MeshStandardMaterial({ map: concrete(), color: 0xd2cdc2, roughness: 0.9 }),
    strip: new THREE.MeshStandardMaterial({ color: 0xdfae22, roughness: 0.8 }),
    bench: new THREE.MeshStandardMaterial({ color: 0x6d5a45, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xb9bfc0, roughness: 0.6, metalness: 0.2 }),
  };
  const boards = new Map<string, THREE.Material>();
  const boardOf = (name: string) => {
    if (!boards.has(name)) boards.set(name, new THREE.MeshStandardMaterial({ map: sign(name), roughness: 0.5 }));
    return boards.get(name)!;
  };
  const lamp = share(mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.08, 5, 8).translate(0, 2.5, 0),
    new THREE.BoxGeometry(0.9, 0.12, 0.3).translate(0, 5, 0),
  ]));

  return function* make(square) {
    const [slab, strip, frame, roof, bench] = Array.from({ length: 5 }, () => new Builder());
    const signs = new Map<string, Builder>();
    const lamps: THREE.Matrix4[] = [];

    const flat = (b: Builder, p: [number, number, number][], above: number) => {
      const pts = p.map(([x, y]) => new THREE.Vector2(x, y));
      const at = (i: number) => toScene(p[i][0], p[i][1], p[i][2] + above);
      for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
        if (THREE.ShapeUtils.isClockWise(f.map((i) => pts[i]))) f.reverse();
        b.tri(at(f[0]), at(f[1]), at(f[2]), f.flatMap((i) => [pts[i].x / 3, pts[i].y / 3]));
      }
    };

    for (const p of square.platforms) {
      const high = file.look.platformHeight;
      // In a hall below ground its posts carry the ceiling, from end to end.
      const [roofed, above] = p.hall ? [false, CROWN - high] : [true, CANOPY];
      for (const piece of p.top) flat(slab, piece, high);
      for (const piece of p.strip) flat(strip, piece, high + 0.012);
      const edge = p.p.map(([x, y], i) => ({ x, y, top: p.wall[i][0] + high, foot: p.wall[i][1] }));
      if (THREE.ShapeUtils.isClockWise(edge.map((e) => new THREE.Vector2(e.x, e.y)))) edge.reverse();
      edge.forEach((a, i) => {
        const c = edge[(i + 1) % edge.length];
        slab.quad(toScene(a.x, a.y, a.foot), toScene(c.x, c.y, c.foot), toScene(c.x, c.y, c.top), toScene(a.x, a.y, a.top),
          [0, 0, Math.hypot(c.x - a.x, c.y - a.y) / 3, (a.top - a.foot) / 3]);
      });
      const n = p.axis.length;
      if (n < 10) continue;
      if (!signs.has(p.name)) signs.set(p.name, new Builder());
      const board = signs.get(p.name)!;
      const step = (i: number) => {
        const [a, b] = [p.axis[Math.max(i - 1, 0)], p.axis[Math.min(i + 1, n - 1)]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [dx, dy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const [x, y, width, side, rail] = p.axis[i];
        const top = rail + high;
        return { x, y, top, width, side, dx, dy, angle: Math.atan2(dy, dx), at: (o: number, h: number) => toScene(x - dy * o, y + dx * o, top + h) };
      };
      yield;
      const [from, to] = p.hall ? [1, n - 2] : [Math.round(n * 0.25), Math.round(n * 0.75)];
      for (let i = 1; i < n - 1; i++) {
        const s = step(i);
        const { top } = s;
        const covered = i >= from && i <= to;
        if (roofed && covered && i < to) {
          // Keep the canopy back from the edge, clear of the trains.
          const e = step(i + 1);
          const [w0, w1] = [s.width, e.width].map((w) => Math.min(w / 2 - 0.6, file.look.canopyWidth / 2));
          const low = [s.at(-w0, CANOPY), e.at(-w1, CANOPY), e.at(w1, CANOPY), s.at(w0, CANOPY)];
          roof.box(low, low.map((q) => q.clone().setY(q.y + 0.28)), 3);
        }
        if (covered && ((i - from) % 3 === 0 || i === to)) frame.post(s.x, s.y, s.angle, 0.24, 0.24, top, top + above + 0.02);
        // Between two posts, which stand at every third point
        if (covered && (i - from) % 6 === 1 && i !== to && s.width > 3) {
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
          for (const a of [-1.7, 1.7]) frame.post(s.x + s.dx * a, s.y + s.dy * a, s.angle, 0.07, 0.07, covered ? top + h : top, covered ? top + above : top + h + 0.6);
        }
      }
    }

    for (const [b, material] of [
      [slab, materials.slab], [strip, materials.strip], [frame, steel], [bench, materials.bench], [roof, materials.roof],
      ...[...signs].map(([name, b]) => [b, boardOf(name)] as const),
    ] as const) if (!b.empty) yield b.mesh(material);
    if (lamps.length) {
      const m = new THREE.InstancedMesh(lamp, steel, lamps.length);
      lamps.forEach((x, i) => m.setMatrixAt(i, x));
      m.castShadow = true;
      m.computeBoundingSphere();
      yield m;
    }
  };
}
