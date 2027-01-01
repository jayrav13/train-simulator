import * as THREE from 'three';
import type { RouteFile } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import type { Square } from './world-file';

/** Points across a chunk's street picture, about one a metre. The first and last lie on the edges of the chunk, so that neighbours agree there. */
export const SIZE = 512;
/** The picture holds the distance to the nearest edge up to this many points either side. */
export const REACH = 3;
/** Points to work out before the frame gets a chance to go on, about a third of a millisecond */
const BREATH = 20_000;
/** Markings are drawn this close to the camera, m */
const SEEN = 600;
/** Points of a marking are this far apart, so that it follows the ground, m */
const STEP = 2.5;
const LIFT = 0.03;
const LANE = 3.4;

/** Metres from the edge of a way, positive inside, for a value read from the picture. Used in the shader of the ground. */
export const EDGE = (chunk: number) => `((v - 0.5) * ${((2 * REACH * chunk) / (SIZE - 1)).toFixed(4)})`;

/** Where to read the picture for a place in the chunk, from 0 to 1. Used in the shader of the ground. */
export const PLACE = (at: string) => `(${at} * ${((SIZE - 1) / SIZE).toFixed(7)} + ${(0.5 / SIZE).toFixed(7)})`;

export function* pairs(line: ArrayLike<number>, from: number): Generator<[number, number]> {
  for (let i = from; i < line.length; i += 2) yield [line[i] / 10, line[i + 1] / 10];
}

/** Where a kind of way goes in the picture: red for streets with kerbs, blue for driveways and car parks, green for paths. Walls (3) are kept apart until the end. */
const CHANNEL = [0, 2, 1, 3];

/** The end of a way that is cut straight across: where it is, and the direction from there into the way */
type Cut = { x: number; y: number; dx: number; dy: number };
interface Way {
  kind: number;
  /** Half its width, m */
  half: number;
  points: [number, number][];
  first: Cut | null;
  last: Cut | null;
}

/** The ways of a square, with where they end straight. Streets end round, and so do ways that go on in another. */
export function waysOf(streets: number[][]): Way[] {
  const ends = new Map<string, { cut: Cut; half: number }[]>();
  const all = streets.flatMap((way) => {
    const [kind, width] = way;
    const points = [...pairs(way, 2)].filter(([x, y], i, p) => !i || x !== p[i - 1][0] || y !== p[i - 1][1]);
    if (points.length < 2) return [];
    const cut = ([x, y]: [number, number], [u, v]: [number, number]): Cut => {
      const l = Math.hypot(u - x, v - y);
      return { x, y, dx: (u - x) / l, dy: (v - y) / l };
    };
    const both = [cut(points[0], points[1]), cut(points[points.length - 1], points[points.length - 2])];
    const half = width / 20;
    for (const c of both) {
      const key = `${kind},${c.x},${c.y}`;
      ends.set(key, [...ends.get(key) ?? [], { cut: c, half }]);
    }
    return [{ kind, half, points, both }];
  });
  return all.map(({ kind, half, points, both }) => {
    // Its round end is hidden in the other one, if that is as wide and does not run back beside it.
    const goesOn = (c: Cut) => ends.get(`${kind},${c.x},${c.y}`)!.some((o) => o.half >= half && o.cut.dx * c.dx + o.cut.dy * c.dy < 0.5);
    const [first, last] = both.map((c) => (kind === 0 || goesOn(c) ? null : c));
    return { kind, half, points, first, last };
  });
}

/**
 * How far each point lies inside the ways, or outside, for one chunk whose corner is at `x0`, `y0` in its square.
 * Worked out rather than drawn on a canvas: its soft edges are not even where a way runs at a slant, and kerbs came out wavy.
 */
export function* distances(ways: Way[], x0: number, y0: number, chunk: number): Generator<void, Uint8Array<ArrayBuffer> | null> {
  const scale = (SIZE - 1) / chunk;
  const data = new Uint8Array(SIZE * SIZE * 4);
  let [any, walls, count] = [false, false, 0];
  for (const way of ways) {
    const half = way.half * scale;
    const wall = way.kind === 3;
    // A wall covers just its width; anything else fades out around it.
    const reach = half + (wall ? 0.5 : REACH);
    const p = way.points.map(([x, y]) => [(x - x0) * scale, (y - y0) * scale]);
    const beyond = (k: 0 | 1) => p.every((q) => q[k] < -reach) || p.every((q) => q[k] > SIZE - 1 + reach);
    if (beyond(0) || beyond(1)) continue;
    if (wall) walls = true; else any = true;
    const lengths = p.slice(1).map(([x, y], i) => Math.hypot(x - p[i][0], y - p[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    let done = 0;
    for (let i = 1; i < p.length; i++) {
      const [[ax, ay], [bx, by]] = [p[i - 1], p[i]];
      const length = lengths[i - 1];
      const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
      // Near an end each piece is cut there, as the round end of one after a short first piece would reach past it.
      const first = done < reach ? way.first : null;
      done += length;
      const last = total - done < reach ? way.last : null;
      const [f, l] = [p[0], p[p.length - 1]];
      const to = Math.min(Math.floor(Math.max(ay, by) + reach), SIZE - 1);
      for (let y = Math.max(Math.ceil(Math.min(ay, by) - reach), 0); y <= to; y++) {
        let [from, end] = [Math.min(ax, bx) - reach, Math.max(ax, bx) + reach];
        if (Math.abs(dy) > 1e-6) {
          const [m, w] = [ax + ((y - ay) * dx) / dy, reach / Math.abs(dy)];
          from = Math.max(from, m - w);
          end = Math.min(end, m + w);
        }
        from = Math.max(Math.ceil(from), 0);
        end = Math.min(Math.floor(end), SIZE - 1);
        for (let x = from; x <= end; x++) {
          const along = (x - ax) * dx + (y - ay) * dy;
          const across = (x - ax) * dy - (y - ay) * dx;
          const over = along < 0 ? along : along > length ? along - length : 0;
          let v = half - (over ? Math.sqrt(over * over + across * across) : Math.abs(across));
          v = wall ? v + 0.5 : (v + REACH) / (2 * REACH);
          if (first && along < 0.5) v *= clamp((x - f[0]) * first.dx + (y - f[1]) * first.dy + 0.5);
          if (last && along > length - 0.5) v *= clamp((x - l[0]) * last.dx + (y - l[1]) * last.dy + 0.5);
          const byte = v >= 1 ? 255 : Math.round(v * 255);
          const at = (y * SIZE + x) * 4 + CHANNEL[way.kind];
          // Ways that meet become one shape.
          if (byte > data[at]) data[at] = byte;
        }
        count += Math.max(end - from, 0) + 8;
        if (count > BREATH) { count = 0; yield; }
      }
    }
  }
  if (!any) return null;
  if (!walls) return data;
  // On top of a wall beside the line the street ends.
  for (let at = 0; at < data.length; at += 4) {
    if (!data[at + 3]) continue;
    const left = 1 - data[at + 3] / 255;
    for (let k = 0; k < 3; k++) data[at + k] = Math.round(data[at + k] * left);
  }
  return data;
}

const clamp = (v: number) => Math.min(Math.max(v, 0), 1);

/** Forget a picture once the graphics card has it, instead of keeping it twice, as `keepOnCard` does with shapes. */
function forget(texture: THREE.Texture) {
  (texture.image as { data: Uint8Array | null }).data = null;
}

/** A picture for each terrain chunk of where its streets and paths are. Nothing where there are none. */
export function* paint(square: Square, [kx, ky]: [number, number], file: RouteFile): Generator<{ key: string; texture: THREE.DataTexture } | undefined, void> {
  const { chunk } = file.terrain;
  const size = file.world.square;
  if (!square.streets.length) return;
  const ways = waysOf(square.streets);
  yield;
  for (const { key } of square.ground) {
    const [cx, cy] = key.split('_').map(Number);
    const making = distances(ways, cx * chunk - kx * size, cy * chunk - ky * size, chunk);
    let step = making.next();
    for (; !step.done; step = making.next()) yield;
    yield;
    if (!step.value) continue;
    const texture = new THREE.DataTexture(step.value, SIZE, SIZE);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 8;
    texture.onUpdate = forget;
    texture.needsUpdate = true;
    yield { key, texture };
  }
}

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
  // In triangles only where a height is asked for, as all of them at once would take several milliseconds
  const cut = new Map<string, { pieces: number[][]; triangles?: [number, number, number][][] }>();
  for (const [cx, cy, pieces] of square.cuts ?? []) for (const p of pieces) {
    const key = `${cx}_${cy}_${p[0]}_${p[1]}`;
    const there = cut.get(key);
    if (there) there.pieces.push(p); else cut.set(key, { pieces: [p] });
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
    const parts = cut.get(`${cx}_${cy}_${i}_${j}`);
    if (parts) for (const t of parts.triangles ??= parts.pieces.flatMap((piece) => split(corners(piece)))) {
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

/** Paint that would rise more than this on its length is left out. No street or car park is as steep. */
const STEEPEST = 0.25;
/** Lines shorter than this are taken to be as long, as the ground is a little uneven, m */
const SHORT = 2.8;
/** Whether paint would stand up as a spike: at a wall one of its corners can lie on top of it. */
export const spike = (corners: { x: number; y: number; z: number }[]) => {
  const tops = corners.map((p) => p.y);
  const length = Math.max(...corners.map((p) => Math.hypot(p.x - corners[0].x, p.z - corners[0].z)));
  return Math.max(...tops) - Math.min(...tops) > STEEPEST * Math.max(length, SHORT);
};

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
      if (spike(points as THREE.Vector3[])) return;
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
