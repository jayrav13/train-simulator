import * as THREE from 'three';
import type { RouteFile } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import type { Square } from './world-file';

/** Points across a chunk's street picture, about one a metre */
const SIZE = 512;
/** The picture holds the distance to the nearest edge up to this many points either side. */
const REACH = 3;
/** Markings are drawn this close to the camera, m */
const SEEN = 600;
/** Points of a marking are this far apart, so that it follows the ground, m */
const STEP = 2.5;
const LIFT = 0.03;
const LANE = 3.4;

/** Metres from the edge of a way, positive inside, for a value read from the picture. Used in the shader of the ground. */
export const EDGE = (chunk: number) => `((v - 0.5) * ${((2 * REACH * chunk) / SIZE).toFixed(4)})`;

export function* pairs(line: ArrayLike<number>, from: number): Generator<[number, number]> {
  for (let i = from; i < line.length; i += 2) yield [line[i] / 10, line[i + 1] / 10];
}

let canvas: HTMLCanvasElement | null = null;

/** A picture for each terrain chunk of where its streets and paths are. Nothing where there are none. */
export function* paint(square: Square, [kx, ky]: [number, number], file: RouteFile): Generator<{ key: string; texture: THREE.DataTexture } | undefined, void> {
  const { chunk } = file.terrain;
  const size = file.world.square;
  if (!square.streets.length) return;
  canvas ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  // Not kept on the graphics card, as it is read back at once.
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const scale = SIZE / chunk;
  for (const { key } of square.ground) {
    const [cx, cy] = key.split('_').map(Number);
    const [x0, y0] = [cx * chunk - kx * size, cy * chunk - ky * size];
    // All ways of one kind and width are drawn together.
    const same = new Map<string, Path2D>();
    const bare = new Map<number, Path2D>();
    for (const way of square.streets) {
      const points = [...pairs(way, 2)].map(([x, y]) => [(x - x0) * scale, (y - y0) * scale]);
      const margin = way[1] / 10 + REACH * 2;
      const beyond = (k: 0 | 1) => points.every((p) => p[k] < -margin) || points.every((p) => p[k] > SIZE + margin);
      if (beyond(0) || beyond(1)) continue;
      const id = `${way[0]},${way[1]}`;
      const path = (way[0] === 3 ? bare.get(way[1]) : same.get(id)) ?? new Path2D();
      if (way[0] === 3) bare.set(way[1], path); else same.set(id, path);
      points.forEach(([x, y], i) => { if (i) path.lineTo(x, y); else path.moveTo(x, y); });
    }
    if (!same.size) continue;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.fillStyle = '#000';
    c.fillRect(0, 0, SIZE, SIZE);
    // Ever narrower and brighter strokes; the brightest one wins, so ways that meet become one shape.
    c.globalCompositeOperation = 'lighten';
    c.lineJoin = 'round';
    let strokes = 0;
    for (const [id, path] of same) {
      const [kind, width] = id.split(',').map(Number);
      c.lineCap = kind === 0 ? 'round' : 'butt';
      for (let out = REACH - 0.5; out > -REACH; out--) {
        const w = (width / 10) * scale + 2 * out;
        if (w <= 0.2) break;
        const v = Math.round(((REACH + 0.5 - out) / (2 * REACH)) * 255);
        c.strokeStyle = shade(kind, v);
        c.lineWidth = w;
        c.stroke(path);
        // The browser puts off drawing until something is read, and would then do all of it at once.
        if (++strokes % 2 === 0) { c.getImageData(0, 0, 1, 1); yield; }
      }
    }
    // On top of a wall beside the line the street ends.
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = '#000';
    c.lineCap = 'butt';
    for (const [width, path] of bare) { c.lineWidth = (width / 10) * scale; c.stroke(path); }
    const data = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y += SIZE / 4) {
      data.set(c.getImageData(0, y, SIZE, SIZE / 4).data, y * SIZE * 4);
      yield;
    }
    const texture = new THREE.DataTexture(data, SIZE, SIZE);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    yield { key, texture };
  }
}
/** Red for streets with kerbs, green for paths, blue for driveways and car parks */
const shade = (kind: number, v: number) => `rgb(${kind === 0 ? v : 0},${kind === 2 ? v : 0},${kind === 1 ? v : 0})`;

/** The corners of a piece of a cut square of the ground, x and y from the corner of the square, m */
export const corners = (piece: number[]) => Array.from({ length: (piece.length - 2) / 3 }, (_, i) =>
  piece.slice(2 + i * 3, 5 + i * 3).map((v) => v / 100) as [number, number, number]);

/** A piece in triangles, anticlockwise from above */
export function split(p: [number, number, number][]) {
  const flat = p.map(([x, y]) => new THREE.Vector2(x, y));
  return THREE.ShapeUtils.triangulateShape(flat, []).flatMap((f) => {
    const area = THREE.ShapeUtils.area(f.map((i) => flat[i]));
    if (Math.abs(area) < 1e-6) return [];
    return [(area < 0 ? f.toReversed() : f).map((i) => p[i])];
  });
}

/** Height of the drawn ground, exactly as its triangles lie. */
export function surface(square: Square, [kx, ky]: [number, number], file: RouteFile) {
  const { chunk } = file.terrain;
  const size = file.world.square;
  const chunks = new Map(square.ground.map((g) => [g.key, g.heights]));
  const cut = new Map<string, [number, number, number][][]>();
  for (const [cx, cy, pieces] of square.cuts ?? []) for (const p of pieces) {
    const key = `${cx}_${cy}_${p[0]}_${p[1]}`;
    cut.set(key, [...cut.get(key) ?? [], ...split(corners(p))]);
  }
  return (x: number, y: number): number | null => {
    const [ax, ay] = [kx * size + x, ky * size + y];
    const [cx, cy] = [Math.floor(ax / chunk), Math.floor(ay / chunk)];
    const h = chunks.get(`${cx}_${cy}`);
    if (!h) return null;
    const n = Math.round(Math.sqrt(h.length));
    const cell = chunk / (n - 1);
    const [u, v] = [(ax - cx * chunk) / cell, (ay - cy * chunk) / cell];
    const [i, j] = [Math.min(Math.floor(u), n - 2), Math.min(Math.floor(v), n - 2)];
    const [p, q] = [u - i, v - j];
    for (const t of cut.get(`${cx}_${cy}_${i}_${j}`) ?? []) {
      const [a, b, c] = t;
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const side = (s: typeof a, e: typeof a) => ((e[0] - s[0]) * (q * cell - s[1]) - (e[1] - s[1]) * (p * cell - s[0])) / area;
      const [ka, kb, kc] = [side(b, c), side(c, a), side(a, b)];
      if (Math.min(ka, kb, kc) >= -1e-3) return a[2] * ka + b[2] * kb + c[2] * kc;
    }
    const at = j * n + i;
    return p + q <= 1
      ? h[at] + (h[at + 1] - h[at]) * p + (h[at + n] - h[at]) * q
      : h[at + n + 1] + (h[at + n] - h[at + n + 1]) * (1 - p) + (h[at + 1] - h[at + n + 1]) * (1 - q);
  };
}

/** Lines between lanes, yellow between directions, and crosswalks, laid on the ground. */
export function markings(file: RouteFile): (square: Square, at: [number, number]) => Making {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  const [white, yellow] = [new THREE.Color(0xc9c8c1), new THREE.Color(0xc4962a)];
  const { square: size } = file.world;
  return function* (square, at) {
    const height = surface(square, at, file);
    const [ox, oy] = [at[0] * size, at[1] * size];
    // In four parts, so that those far away can be hidden.
    const parts = new Map<string, Builder>();
    const quad = (color: THREE.Color, corners: [number, number][]) => {
      const points = corners.map(([x, y]) => { const z = height(x, y); return z === null ? null : toScene(ox + x, oy + y, z + LIFT); });
      if (points.includes(null)) return;
      const key = `${Math.floor(corners[0][0] / (size / 2))},${Math.floor(corners[0][1] / (size / 2))}`;
      if (!parts.has(key)) parts.set(key, new Builder());
      const b = parts.get(key)!;
      b.tint = color;
      b.quad(...points as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]);
    };

    let count = 0;
    for (const [lanes, oneWay, edges, ...line] of square.marks) {
      if (++count % 6 === 0) yield;
      const p = walk([...pairs(line, 0)]);
      const strip = (offset: number, color: THREE.Color, dashed = false, wide = 0.12) => {
        for (let i = 1; i < p.length; i++) {
          // 3 m of paint in every 12
          if (dashed && p[i].s % 12 > 3.1) continue;
          const [a, b] = [p[i - 1], p[i]];
          // To the right of the way's direction is positive.
          const side = (q: typeof a, o: number): [number, number] => [q.x + q.dy * o, q.y - q.dx * o];
          quad(color, [side(a, offset + wide / 2), side(b, offset + wide / 2), side(b, offset - wide / 2), side(a, offset - wide / 2)]);
        }
      };
      const half = (lanes * LANE) / 2;
      const middle = lanes / 2;
      if (edges) { strip(half, white); strip(-half, oneWay ? yellow : white); }
      if (!oneWay && lanes > 1) {
        // An odd number has a lane for turning in the middle.
        const from = lanes % 2 ? LANE / 2 : 0.12;
        strip(from, yellow);
        strip(-from, yellow);
      }
      for (let k = 1; k < lanes; k++) if (oneWay || Math.abs(k - middle) > 0.6) strip(k * LANE - half, white, true);
    }
    for (const line of square.walks) {
      if (++count % 6 === 0) yield;
      // Bars along the street, one after another across it
      const p = walk([...pairs(line, 0)], 1.2);
      for (const q of p.slice(0, -1)) {
        const to = (a: number, o: number): [number, number] => [q.x + q.dx * a + q.dy * o, q.y + q.dy * a - q.dx * o];
        quad(white, [to(0.3, 1.4), to(0.9, 1.4), to(0.9, -1.4), to(0.3, -1.4)]);
      }
    }
    for (const row of square.rows) {
      if (++count % 6 === 0) yield;
      const [x, y, dx, dy, n] = bayRow(row);
      const to = (a: number, o: number): [number, number] => [x + dx * a + dy * o, y + dy * a - dx * o];
      for (let k = 0; k <= n; k++) {
        const a = k * BAY;
        quad(white, [to(a - 0.05, 2.6), to(a + 0.05, 2.6), to(a + 0.05, -2.6), to(a - 0.05, -2.6)]);
      }
    }
    for (const b of parts.values()) {
      const m = b.mesh(material, false);
      m.receiveShadow = true;
      m.userData.reach = SEEN;
      m.geometry.computeBoundingSphere();
      m.userData.centre = m.geometry.boundingSphere!.center.clone().add(m.position);
      yield m;
    }
  };
}

/** Width of a parking bay, m, as in tools/route/streets.py */
export const BAY = 2.7;

/** Start of a row of parking bays in its square, its direction, and the number of bays. */
export function bayRow([x0, y0, x1, y1]: [number, number, number, number]) {
  const l = Math.hypot(x1 - x0, y1 - y0);
  return [x0 / 10, y0 / 10, (x1 - x0) / l, (y1 - y0) / l, Math.round(l / 10 / BAY)] as const;
}

/** Points at even steps along a line, each with its direction. */
export function walk(points: [number, number][], step = STEP) {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = s[s.length - 1];
  const n = Math.max(Math.round(total / step), 1);
  const out: { x: number; y: number; s: number }[] = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const at = (total * k) / n;
    while (i < s.length - 1 && s[i] < at) i++;
    const w = (at - s[i - 1]) / Math.max(s[i] - s[i - 1], 1e-6);
    out.push({ x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * w, y: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * w, s: at });
  }
  return out.map((p, k) => {
    const [a, b] = [out[Math.max(k - 1, 0)], out[Math.min(k + 1, n)]];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { ...p, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l };
  });
}
