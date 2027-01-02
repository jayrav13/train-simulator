import * as THREE from 'three';
import type { Building } from '../route-file';
import { Builder, type Making } from './geometry';
import type { Ground } from './ground';
import { concrete, DEPOT, depot, facade, factory, FACTORY, random, type Facade } from './textures';
import type { Square } from './world-file';

const FLOOR = 3.1;
const BAY = 3.2;
/** From one column of a parking deck to the next, m */
const DECK = 7.5;
/** How far roofs reach past the walls of houses, and of small stations, m */
const [EAVES, WIDE_EAVES] = [0.45, 1.1];
/** Thickness of a roof on posts, and about how far apart the posts are, m */
const [SLAB, POSTS] = [0.4, 9];
/** Width of a door for trains, and of the frame around it, m */
const [DOOR, FRAME] = [4.8, 0.3];

const PAINT: Record<Building['kind'], number[]> = {
  house: [0xe9e4d6, 0xd9d2c0, 0xc3ccd0, 0xb9b39f, 0xf0eee8, 0xa9b5a4, 0xb79485, 0xcfc0a4, 0xa88578],
  commercial: [0xc98f78, 0xd3b296, 0xbd8874, 0xdccdb6, 0xcfcabf, 0xc4b3a2],
  industrial: [0xc9ccca, 0xb4b9ba, 0xcfc8b8, 0x9fa9ad, 0xa89f90],
  roof: [0xe2e2de, 0xd5d8d8, 0xc9ccca],
  shed: [0xcfcac0, 0xb8a58c, 0xa9a9a4],
  tank: [0xe6e6e1, 0xdcdcd4, 0xcdd3d4],
  depot: [0xe3d8bd, 0xd8c8a4, 0xcfd0c8, 0xc9a58a, 0xdfe0da],
  hall: [0xffffff, 0xf2f5f5],
  tower: [0xcfd1cd, 0xc4c6c2],
  garage: [0xd9d6cd, 0xcfccc4, 0xc8bba8],
};

/** An outline that runs counterclockwise, or clockwise around a courtyard, so that walls face away from the building */
function ring(p: Building['p'], court = false): THREE.Vector2[] {
  const pts = p.map(([x, y]) => new THREE.Vector2(x, y));
  if (pts.length > 1 && pts[0].equals(pts[pts.length - 1])) pts.pop();
  return THREE.ShapeUtils.isClockWise(pts) === court ? pts : pts.reverse();
}

/** Each corner of some outlines with the one after it, and its place in its outline */
const sides = (rings: THREE.Vector2[][]) => rings.flatMap((pts) => pts.map((p, i): [THREE.Vector2, THREE.Vector2, number] => [p, pts[(i + 1) % pts.length], i]));

/** Walls with windows, and roofs that wear the aerial photo of the real roof. */
export function buildings(ground: Ground): (square: Square) => Making {
  const kinds: Facade[] = ['house', 'commercial', 'shed', 'hall', 'tower', 'garage'];
  const wall = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9 });
  const materials: Record<string, THREE.Material> = { ...Object.fromEntries(kinds.map((k) => [k, wall(facade(k))])), depot: wall(depot()), roof: wall(concrete()), metal: wall(factory('metal')), panels: wall(factory('panels')) };
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 1 });
  const ceiling = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xa8a59e, roughness: 0.95 });
  return function* make(square) {
    const walls = new Map<string, Builder>();
    const [under, inside, frames] = [new Builder(), new Builder(), new Builder()];
    const roofs: THREE.Vector3[] = [];
    for (const [n, b] of square.buildings.entries()) {
      if (n % 25 === 24) yield;
      const outline = ring(b.p);
      if (outline.length < 3) continue;
      const courts = (b.courts ?? []).map((c) => ring(c, true)).filter((c) => c.length > 2);
      const r = random(n + 1);
      r();
      const large = b.kind === 'industrial';
      const look = b.kind === 'tank' ? 'roof' : !large ? b.kind : r() < 0.5 ? 'metal' : 'panels';
      if (!walls.has(look)) walls.set(look, new Builder());
      const w = walls.get(look)!;
      const paint = PAINT[b.kind];
      w.tint = new THREE.Color(paint[Math.floor(r() * paint.length)]).multiplyScalar(0.85 + 0.25 * r());
      if (b.kind === 'roof') {
        canopy(b, outline, courts, w, roofs);
        continue;
      }
      // The base is sunk 1 m into the ground.
      const count = large ? 1 : Math.max(Math.round((b.top - b.z - 1) / FLOOR), 1);
      // The picture of a depot has two floors, with the door in the lower one.
      const floors = b.kind === 'depot' ? Math.min(count, 2) / 2 : count;
      const v = (h: number) => ((h - b.z - 1) / (b.top - b.z - 1)) * floors;
      for (const [p, q, i] of sides([outline, ...courts])) {
        const [from, bays] = large
          // Each wall starts at another bay, so that doors do not line up. Short ones keep to plain bays.
          ? [((i * 5) % FACTORY.bays) / FACTORY.bays, Math.max(Math.round(p.distanceTo(q) / FACTORY.bay), p.distanceTo(q) > 3 ? 1 : 0) / FACTORY.bays]
          : b.kind === 'depot' ? [((i * 3) % DEPOT) / DEPOT, (p.distanceTo(q) > 2 ? Math.max(Math.round(p.distanceTo(q) / BAY), 1) : 0) / DEPOT]
            : [0, Math.round(p.distanceTo(q) / (b.kind === 'garage' ? DECK : BAY))];
        const at = (o: THREE.Vector2, h: number) => new THREE.Vector3(o.x, h, -o.y);
        w.quad(at(p, b.z), at(q, b.z), at(q, b.top), at(p, b.top), bays ? [from, v(b.z), from + bays, v(b.top)] : b.kind === 'depot' ? [0.8, v(b.z), 0.82, v(b.top)] : [0, v(b.z), 0.02, v(b.top)]);
      }
      for (const [x, y, z, angle, high] of b.doors ?? []) {
        frames.post(x, y, angle, DOOR + FRAME * 2, 0.3, z, z + high + FRAME);
        inside.post(x, y, angle, DOOR, 0.4, z, z + high);
      }
      if (b.ridge) gable(b, w, roofs);
      else {
        const pts = [outline, ...courts].flat();
        for (const f of THREE.ShapeUtils.triangulateShape(outline, courts)) {
          roofs.push(...f.map((i) => new THREE.Vector3(pts[i].x, b.top, -pts[i].y)));
          if (!b.over) continue;
          const [p, q, s] = f.toReversed().map((i) => new THREE.Vector3(pts[i].x, b.z, -pts[i].y));
          under.tri(p, q, s, f.toReversed().flatMap((i) => [pts[i].x / 4, pts[i].y / 4]));
        }
      }
    }
    for (const [kind, w] of walls) yield w.mesh(materials[kind]);
    if (!under.empty) yield under.mesh(ceiling);
    if (!inside.empty) {
      yield frames.mesh(ceiling);
      yield inside.mesh(dark);
    }
    yield* ground.roofs(roofs);
  };
}

/** A roof on posts around its outer edge. */
function canopy(b: Building, outline: THREE.Vector2[], courts: THREE.Vector2[][], w: Builder, roofs: THREE.Vector3[]) {
  const low = b.top - SLAB;
  const at = (o: THREE.Vector2, h: number) => new THREE.Vector3(o.x, h, -o.y);
  const middle = outline.reduce((m, p) => m.addScaledVector(p, 1 / outline.length), new THREE.Vector2());
  const around = sides([outline, ...courts]);
  around.forEach(([p, q], k) => {
    const length = p.distanceTo(q);
    w.quad(at(p, low), at(q, low), at(q, b.top), at(p, b.top), [0, 0, length / 4, 0.1]);
    if (length < 2.5 || k >= outline.length) return;
    const n = Math.max(Math.round(length / POSTS), 1);
    for (let j = 0; j < n; j++) {
      const foot = p.clone().lerp(q, j / n);
      foot.add(middle.clone().sub(foot).setLength(Math.min(0.8, foot.distanceTo(middle) / 2)));
      w.post(foot.x, foot.y, Math.atan2(q.y - p.y, q.x - p.x), 0.25, 0.25, b.z, low + 0.01);
    }
  });
  const pts = [outline, ...courts].flat();
  for (const f of THREE.ShapeUtils.triangulateShape(outline, courts)) {
    roofs.push(...f.map((i) => at(pts[i], b.top)));
    const [p, q, s] = f.toReversed();
    w.tri(at(pts[p], low), at(pts[q], low), at(pts[s], low), [p, q, s].flatMap((i) => [pts[i].x / 4, pts[i].y / 4]));
  }
}

/** Pitched roof with its end walls, on the rectangle around a house. */
function gable(b: Building, w: Builder, roofs: THREE.Vector3[]) {
  const [cx, cy, dx, dy, length, width] = b.ridge!;
  const rise = Math.min(width * 0.36, 4);
  const slope = rise / (width / 2);
  const at = (a: number, o: number, h: number) => new THREE.Vector3(cx + dx * a - dy * o, h, -(cy + dy * a + dx * o));
  const eaves = b.kind === 'depot' ? WIDE_EAVES : EAVES;
  const [l, o] = [length / 2 + eaves * 0.7, width / 2 + eaves];
  const low = b.top - eaves * slope;
  const [e1, e2, e3, e4] = [at(-l, -o, low), at(l, -o, low), at(l, o, low), at(-l, o, low)];
  const [r1, r2] = [at(-l, 0, b.top + rise), at(l, 0, b.top + rise)];
  roofs.push(e1, e2, r2, e1, r2, r1, e3, e4, r1, e3, r1, r2);
  if (b.kind === 'depot') {
    // Wide eaves are seen from below.
    for (const [p, q, t] of [[e1, r2, e2], [e1, r1, r2], [e3, r1, e4], [e3, r2, r1]]) w.tri(p, q, t, [0.8, 0.97, 0.81, 0.97, 0.81, 0.98]);
  }
  for (const s of [-1, 1]) {
    w.tri(at((s * length) / 2, (-s * width) / 2, b.top), at((s * length) / 2, (s * width) / 2, b.top), at((s * length) / 2, 0, b.top + rise));
  }
}
