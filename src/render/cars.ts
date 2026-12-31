import * as THREE from 'three';
import type { RouteFile } from '../route-file';
import { share } from './free';
import { Builder, type Making } from './geometry';
import { BAY, bayRow, surface, walk } from './streets';
import { random } from './textures';
import type { Square } from './world-file';

/** Cars are drawn this close to the camera, as far as the car parks they stand in, m */
const SEEN = 350;
/** The fullest and the emptiest car parks, as a share of their bays */
const FULL = [0.5, 0.2];
/** Bays this close are in one car park, m: across a driving lane they are 11.5 m apart */
export const NEAR = 14;
/** Drawn once as the page loads, so that no two visits find the same cars */
const LOAD = Math.floor(Math.random() * 2 ** 31);
/** The same along a street, and the room each car has there, m */
const ALONG = [0.5, 0.2];
const ROOM = 6.8;

/** How common each paint is on the road in the United States. Source: iSeeCars, 22 million used cars. */
const PAINT: [share: number, color: number][] = [
  [26, 0xd9dad8], [23, 0x15161a], [23, 0x6b6f73], [9, 0x24416b], [8, 0xa9adb0], [7, 0x7d1a1c], [2, 0x33483a], [1, 0x8a7a5e],
];

type Point = [number, number];
/** A car seen from its side, x forward from its middle and up from the ground, m */
interface Shape { share: number; width: number; body: Point[]; glass: [Point, Point, Point, Point]; wheels: Point; tyre: number }

/**
 * Outlines of no make in particular: saloon, sports utility, pickup and van. Sports utilities and pickups are 42% and 20%
 * of cars there. Source: Experian, 2025. The van's part of the rest is a guess.
 */
export const SHAPES: Shape[] = [
  {
    share: 0.32, width: 1.84, tyre: 0.33, wheels: [1.42, -1.38],
    body: [[-2.38, 0.35], [-2.42, 0.75], [-2.3, 0.98], [-1.75, 1.0], [0.95, 0.94], [2.15, 0.78], [2.4, 0.58], [2.4, 0.28]],
    glass: [[-1.95, 0.98], [1.0, 0.93], [0.15, 1.42], [-1.15, 1.44]],
  },
  {
    share: 0.42, width: 1.92, tyre: 0.37, wheels: [1.42, -1.38],
    body: [[-2.32, 0.42], [-2.36, 0.85], [-2.3, 1.12], [0.95, 1.1], [2.1, 1.0], [2.36, 0.78], [2.36, 0.36]],
    glass: [[-2.28, 1.11], [1.0, 1.09], [0.3, 1.68], [-1.95, 1.72]],
  },
  {
    share: 0.2, width: 2.0, tyre: 0.4, wheels: [1.85, -1.75],
    body: [[-2.85, 0.5], [-2.88, 1.2], [1.3, 1.2], [2.65, 1.12], [2.88, 0.9], [2.88, 0.42]],
    glass: [[-0.95, 1.19], [1.35, 1.19], [0.65, 1.85], [-0.75, 1.87]],
  },
  {
    share: 0.06, width: 1.98, tyre: 0.35, wheels: [1.6, -1.55],
    body: [[-2.55, 0.4], [-2.6, 0.8], [-2.56, 1.12], [1.45, 1.08], [2.35, 0.9], [2.58, 0.66], [2.58, 0.32]],
    glass: [[-2.55, 1.11], [1.75, 1.05], [0.95, 1.95], [-2.46, 2.0]],
  },
];

/** The paint is white here, and takes its color from each car. */
export function shape({ width, body, glass, wheels, tyre }: Shape): THREE.BufferGeometry {
  const b = new Builder();
  const half = width / 2;
  // Forward is x, and right is z.
  const at = ([x, y]: Point, side: number) => new THREE.Vector3(x, y, side);
  const color = (hex: number) => { b.tint = new THREE.Color(hex); };
  const fan = (p: Point[], side: number) => {
    for (let i = 2; i < p.length; i++) {
      const [q, r, s] = [p[0], p[i - 1], p[i]].map((c) => at(c, side));
      if (side > 0) b.tri(q, s, r); else b.tri(q, r, s);
    }
  };
  color(0xffffff);
  fan(body, half);
  fan(body, -half);
  for (let i = 1; i < body.length; i++) b.quad(at(body[i - 1], -half), at(body[i - 1], half), at(body[i], half), at(body[i], -half));
  const [rear, front, high, back] = glass;
  const roof = half * 0.78;
  const wall = half * 0.97;
  b.quad(at(back, roof), at(high, roof), at(high, -roof), at(back, -roof));
  color(0x1b2126);
  b.quad(at(rear, wall), at(front, wall), at(high, roof), at(back, roof));
  b.quad(at(front, -wall), at(rear, -wall), at(back, -roof), at(high, -roof));
  b.quad(at(front, wall), at(front, -wall), at(high, -roof), at(high, roof));
  b.quad(at(rear, -wall), at(rear, wall), at(back, roof), at(back, -roof));
  const [tail, nose] = [body[1], body[body.length - 2]];
  for (const s of [-1, 1]) {
    // Wheels, a little proud of the sides
    color(0x0b0b0c);
    for (const x of wheels) {
      const rim = Array.from({ length: 8 }, (_, i): Point => [x + Math.cos((i * Math.PI) / 4) * tyre, tyre + Math.sin((i * Math.PI) / 4) * tyre]);
      fan(rim.toReversed(), s * (half + 0.015));
    }
    const lamp = ([x, y]: Point, out: number) => {
      const [i, o] = [s * half * 0.6, s * half * 0.98];
      const p = [at([x + out, y - 0.02], i), at([x + out, y - 0.02], o), at([x + out, y - 0.17], o), at([x + out, y - 0.17], i)];
      if (s * out < 0) p.reverse();
      b.quad(p[0], p[1], p[2], p[3]);
    };
    color(0x6a0d0d);
    lamp(tail, -0.02);
    color(0xcfd6da);
    lamp(nose, 0.02);
  }
  const m = b.mesh(new THREE.MeshBasicMaterial());
  return m.geometry.translate(m.position.x, m.position.y, m.position.z);
}

/** A seed for `random` from whole numbers, which may be negative */
function seed(...parts: number[]) {
  let h = 0;
  for (const p of parts) {
    h = Math.imul(h ^ p, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return ((h >>> 0) % 2147483646) + 1;
}

export interface CarPark {
  /** Its rows of bays, by their place in the square's list */
  rows: number[];
  /** The part of its bays that is taken */
  share: number;
  bays: number;
  /** Each car: its row, its bay in the row, and numbers from 0 to 1 for how it looks and stands */
  cars: { row: number; bay: number; draws: number[] }[];
}

/**
 * The car parks of a square and the cars in them. Rows of bays that are near each other are one car park. One that may
 * reach over an edge of the square takes its share from the edge, so that the squares on both sides agree on it.
 */
export function* carParks(rows: Square['rows'], [kx, ky]: [number, number], size: number, load: number): Generator<undefined, CarPark[]> {
  const up = rows.map((_, i) => i);
  const find = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const cells = new Map<string, [x: number, y: number, row: number][]>();
  // The edges that each row is near, named alike from both sides
  const edges: string[][] = [];
  for (const [i, row] of rows.entries()) {
    if (i % 8 === 7) yield;
    const [x0, y0, dx, dy, n] = bayRow(row);
    edges.push([]);
    for (let k = 0; k < n; k++) {
      const [x, y] = [x0 + dx * (k + 0.5) * BAY, y0 + dy * (k + 0.5) * BAY];
      if (x < NEAR) edges[i].push(`1,${kx},${ky}`);
      if (x > size - NEAR) edges[i].push(`1,${kx + 1},${ky}`);
      if (y < NEAR) edges[i].push(`2,${kx},${ky}`);
      if (y > size - NEAR) edges[i].push(`2,${kx},${ky + 1}`);
      const [cx, cy] = [Math.floor(x / NEAR), Math.floor(y / NEAR)];
      for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) {
        for (const [u, v, j] of cells.get(`${a},${b}`) ?? []) if (Math.hypot(u - x, v - y) < NEAR) up[find(i)] = find(j);
      }
      if (!cells.has(`${cx},${cy}`)) cells.set(`${cx},${cy}`, []);
      cells.get(`${cx},${cy}`)!.push([x, y, i]);
    }
  }
  const parks = new Map<number, number[]>();
  rows.forEach((_, i) => {
    if (!parks.has(find(i))) parks.set(find(i), []);
    parks.get(find(i))!.push(i);
  });
  const out: CarPark[] = [];
  for (const list of parks.values()) {
    yield;
    const [x, y] = rows[list[0]];
    const r = random(seed(0, kx * size * 10 + x, ky * size * 10 + y, load));
    // The edge with most of its bays beside it
    const beside = new Map<string, number>();
    for (const e of list.flatMap((i) => edges[i])) beside.set(e, (beside.get(e) ?? 0) + 1);
    const edge = [...beside].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
    const at = edge ? random(seed(...edge.split(',').map(Number), load))() : r();
    const share = FULL[1] + (FULL[0] - FULL[1]) * at;
    const bays = list.reduce((n, i) => n + bayRow(rows[i])[4], 0);
    const park: CarPark = { rows: list, share, bays, cars: [] };
    // Exactly the share of them, picked at random
    let [left, wanted] = [bays, Math.round(share * bays)];
    for (const row of list) {
      for (let bay = 0; bay < bayRow(rows[row])[4]; bay++) {
        if (r() * left-- >= wanted) continue;
        wanted--;
        park.cars.push({ row, bay, draws: [r(), r(), r(), r(), r(), r()] });
      }
    }
    out.push(park);
  }
  return out;
}

/** Parked cars. How many, which and how they stand is made up anew for each `load`, and the same whenever a square is built again. */
export function cars(file: RouteFile, load = LOAD): (square: Square, at: [number, number]) => Making {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15 });
  const shapes = SHAPES.map((s) => share(shape(s)));
  const { square: size } = file.world;
  const pick = (at: number, shares: number[]) => {
    let left = at * shares.reduce((a, b) => a + b, 0);
    return Math.max(shares.findIndex((s) => (left -= s) < 0), 0);
  };
  return function* (square, at) {
    const height = surface(square, at, file);
    const r = random(seed(3, at[0], at[1], load));
    const [half, up] = [size / 2, new THREE.Vector3(0, 1, 0)];
    // In four parts, so that those far away can be hidden.
    const parts = new Map<string, { at: THREE.Matrix4; color: THREE.Color }[]>();
    let count = 0;
    /** A car at x, y that faces fx, fy */
    const park = (x: number, y: number, fx: number, fy: number, which: number, paint: number, turn: number) => {
      const [front, rear, middle] = [height(x + fx * 1.4, y + fy * 1.4), height(x - fx * 1.4, y - fy * 1.4), height(x, y)];
      if (front === null || rear === null || middle === null) return;
      const forward = new THREE.Vector3(fx * 2.8, front - rear, -fy * 2.8).normalize().applyAxisAngle(up, (turn - 0.5) * 0.08);
      const right = new THREE.Vector3().crossVectors(forward, up).normalize();
      const m = new THREE.Matrix4().makeBasis(forward, new THREE.Vector3().crossVectors(right, forward), right)
        .setPosition(at[0] * size + x, (front + rear) / 2, -(at[1] * size + y));
      const key = `${Math.floor(x / half)},${Math.floor(y / half)},${pick(which, SHAPES.map((q) => q.share))}`;
      if (!parts.has(key)) parts.set(key, []);
      parts.get(key)!.push({ at: m, color: new THREE.Color(PAINT[pick(paint, PAINT.map((q) => q[0]))][1]) });
    };
    for (const { cars: taken } of yield* carParks(square.rows, at, size, load)) {
      for (const { row, bay, draws: [which, paint, turn, along, across, way] } of taken) {
        if (++count % 300 === 0) yield;
        const [x0, y0, dx, dy] = bayRow(square.rows[row]);
        const [a, o] = [(bay + 0.5) * BAY + (across - 0.5) * 0.3, (along - 0.5) * 0.5];
        const [x, y] = [x0 + dx * a + dy * o, y0 + dy * a - dx * o];
        // Most drive in forwards: the nose points away from the lane, to the right of the row.
        const s = way < 0.8 ? 1 : -1;
        park(x, y, dy * s, -dx * s, which, paint, turn);
      }
    }
    for (const line of square.kerbs) {
      if (++count % 40 === 0) yield;
      const points = line.flatMap((v, i): Point[] => (i % 2 ? [] : [[v / 10, line[i + 1] / 10]]));
      const full = ALONG[1] + (ALONG[0] - ALONG[1]) * r();
      // Every other point is the middle of a place.
      const places = walk(points, ROOM / 2);
      if (places[places.length - 1].s < ROOM - 1) continue;
      for (let k = 1; k < places.length - 1; k += 2) {
        const [here, which, paint, turn, across] = [r(), r(), r(), r(), r()];
        if (here > full) continue;
        const { x, y, dx, dy } = places[k];
        park(x + dy * (across - 0.5) * 0.3, y - dx * (across - 0.5) * 0.3, dx, dy, which, paint, turn / 2 + 0.25);
      }
    }
    for (const [key, list] of parts) {
      const m = new THREE.InstancedMesh(shapes[Number(key.split(',')[2])], material, list.length);
      list.forEach((c, i) => { m.setMatrixAt(i, c.at); m.setColorAt(i, c.color); });
      m.castShadow = m.receiveShadow = true;
      m.computeBoundingSphere();
      m.userData.reach = SEEN;
      m.userData.centre = m.boundingSphere!.center.clone();
      yield m;
    }
  };
}
