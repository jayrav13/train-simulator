import * as THREE from 'three';
import type { LineFile, RouteFile, Tunnel } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import { concrete } from './textures';
import type { Square } from './world-file';

/** Top of a tunnel above the rails, and from the middle of a track to its wall, m, as in tools/route/scenery.py */
export const CROWN = 7.2;
const WALL = 2.7;
/** The hall of a station goes on this far past the end of the line, m, as in tools/route/scenery.py */
export const BEYOND = 110;
/** The arch begins this far above the rails, and the floor is this far below them, m */
const [SPRING, FLOOR] = [3.9, 0.72];
/** The land is left out this far to either side of a mouth, where it steps up to the hill, m */
export const HOLE = 3.6;
/** The wall around a mouth reaches this far beyond the opening, and is this thick, m */
const [WING, THICK] = [3.5, 0.7];
/** Lamps stand this far apart on both walls, at this height, m */
const [LAMPS, LAMP] = [25, 3.6];
/** Daylight reaches about this far in, and the light of a lamp this far along, m */
const [DAY, POOL] = [14, 7];

/** Across the opening, from the right wall to the left one: from -1 to 1 of half the width, and the height */
const ARCH = [[-1, -FLOOR], [-1, 1.6], ...Array.from({ length: 13 }, (_, i) => {
  const a = Math.PI * (1 - i / 12);
  return [Math.cos(a), SPRING + (CROWN - SPRING) * Math.sin(a)];
}), [1, 1.6], [1, -FLOOR]] as [number, number][];

type World = { file: RouteFile; line: LineFile };

/** The middle of a tunnel and half its width where the northbound track is at chainage s. */
function middle({ file }: World, s: number) {
  const main = file.tracks[file.main];
  const i = Math.min(Math.max(s / file.step, 0), main.x.length - 1.001);
  const [k, u] = [Math.floor(i), i % 1];
  const at = (a: number[]) => a[k] + (a[k + 1] - a[k]) * u;
  const [x, y, z] = [at(main.x), at(main.y), at(main.z)];
  const l = Math.hypot(main.x[k + 1] - main.x[k], main.y[k + 1] - main.y[k]);
  const [dx, dy] = [(main.x[k + 1] - main.x[k]) / l, (main.y[k + 1] - main.y[k]) / l];
  // How far each track is to the left of the northbound one
  const sides = Object.values(file.tracks).map((t) => {
    let [best, side] = [Infinity, 0];
    for (let j = Math.max(k - 30, 0); j < Math.min(k + 30, t.x.length); j++) {
      const d = Math.hypot(t.x[j] - x, t.y[j] - y);
      if (d < best) [best, side] = [d, (t.y[j] - y) * dx - (t.x[j] - x) * dy];
    }
    return best < 60 ? side : 0; // a track that has ended before it
  });
  const [lo, hi] = [Math.min(...sides) - WALL, Math.max(...sides) + WALL];
  return { x: x - dy * (lo + hi) / 2, y: y + dx * (lo + hi) / 2, z, dx, dy, half: (hi - lo) / 2 };
}

/** Where tunnels begin and end. */
export const mouthsOf = (world: World) => world.line.tunnels.flat().filter((s) => s < lengthOf(world) - 10).map((s) => middle(world, s));
const lengthOf = ({ file }: World) => (file.tracks[file.main].x.length - 1) * file.step;

/** Tells whether a place on a track is in a tunnel. */
export function buriedIn({ file, line }: World): (x: number, y: number) => boolean {
  const main = file.tracks[file.main];
  return (x, y) => {
    let [best, at] = [Infinity, 0];
    main.x.forEach((v, i) => {
      const d = Math.hypot(v - x, main.y[i] - y);
      if (d < best) [best, at] = [d, i * file.step];
    });
    return best < 40 && line.tunnels.some(([a, b]) => at > a && at < b);
  };
}

/** Half the width of the hall of a station, at most, and how much darker than outside it is, from 0 to 1 */
const [ROOM, DIM] = [75, 0.45];

/** How dark a tunnel is at a place: 0 outside, 1 from some 25 m in, and less in the hall of a station. */
export function depth(world: World): (eye: THREE.Vector3) => number {
  const inside = world.line.tunnels.map(([a, b]) => Array.from({ length: Math.ceil((b - a) / 5) + 1 }, (_, i) => {
    const s = Math.min(a + i * 5, b);
    const [from, to] = world.line.hall ?? [Infinity, Infinity];
    const inHall = s >= from && s <= to;
    const lit = 1 - (1 - DIM) * Math.min(Math.max((s - from + 40) / 40, 0), 1);
    // The line ends in a hall, not at a mouth.
    const far = to >= b - 1 ? Infinity : b - s;
    return { ...middle(world, s), deep: Math.min(s - a, far), lit, reach: inHall ? ROOM : 8, wide: inHall };
  }));
  return ({ x, y, z }) => {
    for (const t of inside) {
      for (const p of t) {
        if (Math.abs(p.x - x) >= p.reach || Math.abs(p.y + z) >= p.reach || y < p.z - 1 || y > p.z + CROWN) continue;
        if (Math.hypot(p.x - x, p.y + z) < (p.wide ? ROOM : p.half + 1)) return Math.min(p.deep / 25, 1) * p.lit;
      }
    }
    return 0;
  };
}

/** Tunnels lined with concrete, with lamps along the walls and a wall around each mouth. */
export function tunnels(spans: LineFile['tunnels']): (square: Square) => Making {
  const map = concrete();
  // Their light is worked out here once, as neither the sun nor the sky reaches in.
  const lining = new THREE.MeshBasicMaterial({ map, vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  const lamps = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.1, 2.9) });
  const stone = new THREE.MeshStandardMaterial({ map, color: 0xb9b2a4, roughness: 0.95, side: THREE.DoubleSide });
  return function* (square) {
    for (const t of square.tunnels) {
      if (t.hall) yield* room(t, { lining, lamps });
      else yield* one(t, spans.find(([a, b]) => t.at > a - 1 && t.at < b)!, { lining, lamps, stone });
    }
  };
}

/** The floor, walls and ceiling of a hall, lit by rows of lamps along the ceiling. */
function* room({ sections, at, hall, shut }: Tunnel, m: Record<'lining' | 'lamps', THREE.Material>): Making {
  const [ACROSS, HIGH, ROWS] = [12, 4, 5];
  // Around the section from the right: floor, left wall, ceiling, right wall
  const around: [number, number][] = [];
  for (let i = 0; i <= ACROSS; i++) around.push([-1 + (2 * i) / ACROSS, -FLOOR]);
  for (let i = 0; i <= HIGH; i++) around.push([1, -FLOOR + ((CROWN + FLOOR) * i) / HIGH]);
  for (let i = 0; i <= ACROSS; i++) around.push([1 - (2 * i) / ACROSS, CROWN]);
  for (let i = 0; i <= HIGH; i++) around.push([-1, CROWN - ((CROWN + FLOOR) * i) / HIGH]);
  let s = at;
  const rings = sections.map(([lx, ly, rx, ry, z], i) => {
    if (i) s += Math.hypot(lx + rx - sections[i - 1][0] - sections[i - 1][2], ly + ry - sections[i - 1][1] - sections[i - 1][3]) / 2;
    return { x: (lx + rx) / 2, y: (ly + ry) / 2, z, ax: (lx - rx) / 2, ay: (ly - ry) / 2, s };
  });
  const point = (r: (typeof rings)[number], v: number, h: number) => toScene(r.x + r.ax * v, r.y + r.ay * v, r.z + h);
  const origin = point(rings[0], 0, 0).round();
  const [positions, colors, uv, index]: number[][] = [[], [], [], []];
  const add = (p: THREE.Vector3, light: number, u: number, v: number) => {
    positions.push(p.x - origin.x, p.y - origin.y, p.z - origin.z);
    colors.push(light, light * 0.95, light * 0.84);
    uv.push(u / 5, v / 5);
  };
  let round = 0;
  around.forEach(([v, h], j) => {
    const half = Math.hypot(rings[0].ax, rings[0].ay);
    if (j) round += Math.hypot((v - around[j - 1][0]) * half, h - around[j - 1][1]);
    rings.forEach((r, i) => {
      // The ceiling gets only what comes back from below.
      const pool = 0.5 + 0.5 * Math.cos((r.s / 10) * 2 * Math.PI);
      add(point(r, v, h), h <= -FLOOR ? 0.13 : h >= CROWN ? 0.1 + 0.05 * pool : 0.2 + 0.06 * pool, r.s, round);
      if (!i || !j) return;
      const k = j * rings.length + i;
      index.push(k, k - 1, k - rings.length, k - 1, k - rings.length - 1, k - rings.length);
    });
  });
  /** A wall across, with an opening for each tunnel. Its light and texture as for the others */
  const wall = (r: (typeof rings)[number], open: [number, number][]) => {
    const half = Math.hypot(r.ax, r.ay);
    const shape = new THREE.Shape([[-half, -FLOOR], [half, -FLOOR], [half, CROWN], [-half, CROWN]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (const [x, y] of open) {
      const o = ((x - r.x) * r.ax + (y - r.y) * r.ay) / half;
      shape.holes.push(new THREE.Path(ARCH.map(([v, h]) => new THREE.Vector2(o + v * WALL, Math.min(Math.max(h, -FLOOR + 0.02), CROWN - 0.05)))));
    }
    const g = new THREE.ShapeGeometry(shape);
    const [first, p] = [positions.length / 3, g.getAttribute('position')];
    for (let i = 0; i < p.count; i++) add(point(r, p.getX(i) / half, p.getY(i)), 0.2, p.getX(i), p.getY(i));
    index.push(...Array.from(g.getIndex()!.array, (i) => first + i));
    g.dispose();
  };
  if (hall?.length) wall(rings[0], hall);
  if (shut) wall(rings.at(-1)!, []);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const shell = new THREE.Mesh(g, m.lining);
  shell.position.copy(origin);
  shell.castShadow = true;
  yield shell;
  const bulbs = new Builder();
  for (let i = 1; i < rings.length; i++) {
    const [a, b] = [rings[i - 1], rings[i]];
    if (Math.floor(a.s / 10) === Math.floor(b.s / 10)) continue;
    const half = Math.hypot(b.ax, b.ay);
    const rows = Math.max(Math.min(Math.round(half / 7), ROWS * 2), 2);
    for (let k = 0; k < rows; k++) {
      const v = -1 + (2 * k + 1) / rows;
      bulbs.post(b.x + b.ax * v, b.y + b.ay * v, Math.atan2(b.y - a.y, b.x - a.x), 2.4, 0.16, b.z + CROWN - 0.14, b.z + CROWN - 0.04);
    }
  }
  if (!bulbs.empty) yield bulbs.mesh(m.lamps, false);
}

function* one({ sections, at, mouths }: Tunnel, [from, to]: [number, number], m: Record<'lining' | 'lamps' | 'stone', THREE.Material>): Making {
  const [bulbs, walls] = [new Builder(), new Builder()];
  let s = at;
  const rings = sections.map(([lx, ly, rx, ry, z], i) => {
    if (i) s += Math.hypot(lx + rx - sections[i - 1][0] - sections[i - 1][2], ly + ry - sections[i - 1][1] - sections[i - 1][3]) / 2;
    return { x: (lx + rx) / 2, y: (ly + ry) / 2, z, ax: (lx - rx) / 2, ay: (ly - ry) / 2, s };
  });
  type Ring = (typeof rings)[number];
  const point = (r: Ring, v: number, h: number) => toScene(r.x + r.ax * v, r.y + r.ay * v, r.z + h);
  /** A ring moved outward past a mouth: to its face, where the land is left out */
  const moved = (k: number, by: number): Ring => {
    const [a, b] = [rings.at(k)!, rings.at(k ? -2 : 1)!];
    const l = Math.hypot(a.x - b.x, a.y - b.y);
    return { ...a, x: a.x + ((a.x - b.x) / l) * by, y: a.y + ((a.y - b.y) / l) * by, s: a.s + (k ? by : -by) };
  };
  const all = [...(mouths[0] ? [moved(0, HOLE)] : []), ...rings, ...(mouths[1] ? [moved(-1, HOLE)] : [])];

  const light = (at: number, h: number) => {
    const day = 0.5 * Math.exp(-Math.max(Math.min(at - from, to - at), 0) / DAY);
    const off = at - Math.round(at / LAMPS) * LAMPS;
    const lamp = 0.19 * Math.exp(-((off / POOL) ** 2) - ((h - LAMP) / 3.2) ** 2);
    return [0.012 + day + lamp, 0.012 + day + lamp * 0.82, 0.012 + day + lamp * 0.58];
  };
  // Lit point by point, so that the pools of light have soft edges.
  const positions: number[] = [];
  const colors: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const outline = [...ARCH, ARCH[0]];
  const origin = point(all[0], 0, 0).round();
  let round = 0;
  outline.forEach(([v, h], j) => {
    if (j) round += Math.hypot((v - outline[j - 1][0]) * 4.7, h - outline[j - 1][1]);
    all.forEach((r, i) => {
      const p = point(r, v, h).sub(origin);
      positions.push(p.x, p.y, p.z);
      const floor = j === 0 || j >= outline.length - 2 ? 0.55 : 1;
      colors.push(...light(r.s, h).map((c) => c * floor));
      uv.push(r.s / 5, round / 5);
      if (!i || !j) return;
      const k = j * all.length + i;
      index.push(k, k - 1, k - all.length, k - 1, k - all.length - 1, k - all.length);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const shell = new THREE.Mesh(g, m.lining);
  shell.position.copy(origin);
  shell.castShadow = true;
  yield shell;

  for (let i = 1; i < rings.length; i++) {
    const [a, b] = [rings[i - 1], rings[i]];
    const lamp = Math.ceil(a.s / LAMPS) * LAMPS;
    if (lamp >= b.s) continue;
    const u = (lamp - a.s) / (b.s - a.s);
    const [x, y, z] = [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u];
    for (const v of [-0.985, 0.985]) bulbs.post(x + a.ax * v, y + a.ay * v, Math.atan2(b.y - a.y, b.x - a.x), 0.9, 0.12, z + LAMP - 0.09, z + LAMP + 0.09);
  }
  if (!bulbs.empty) yield bulbs.mesh(m.lamps, false);

  for (const k of [0, 1]) {
    const high = mouths[k];
    if (!high) continue;
    const end = -k;
    const [face, back, deep] = [moved(end, HOLE), moved(end, HOLE - THICK), moved(end, -HOLE)];
    const half = Math.hypot(face.ax, face.ay);
    const wide = 1 + WING / half;
    // From the arch up to the top, and beside it from the ground up.
    const edge: [number, number, number][] = [[-wide, -1.5, high], [-1, -1.5, high], ...ARCH.map(([v, h]): [number, number, number] => [v, h, high]), [1, -1.5, high], [wide, -1.5, high]];
    for (const r of [face, back]) {
      for (let i = 1; i < edge.length; i++) {
        const [[v0, h0, t0], [v1, h1, t1]] = [edge[i - 1], edge[i]];
        if (v0 === v1) continue;
        walls.quad(point(r, v0, h0), point(r, v1, h1), point(r, v1, t1), point(r, v0, t0), [(v0 * half) / 4, h0 / 4, (v1 * half) / 4, t0 / 4]);
      }
    }
    // The top and the ends of the wall, with a coping that stands out a little
    const cap = (v: number) => [moved(end, HOLE + 0.15), moved(end, HOLE - THICK - 0.15)].map((r) => [point(r, v, high), point(r, v, high + 0.35)]);
    const [[a0, a1], [b0, b1]] = cap(-wide - 0.03);
    const [[c0, c1], [d0, d1]] = cap(wide + 0.03);
    for (const q of [[a0, c0, c1, a1], [b0, d0, d1, b1], [a1, c1, d1, b1], [a0, c0, d0, b0], [a0, b0, b1, a1], [c0, d0, d1, c1]]) walls.quad(q[0], q[1], q[2], q[3]);
    for (const v of [-wide, wide]) walls.quad(point(face, v, -1.5), point(back, v, -1.5), point(back, v, high), point(face, v, high));
    // A roof over the gap in the land behind it
    const roof = CROWN + 0.7;
    walls.quad(point(back, -wide, roof), point(back, wide, roof), point(deep, wide, roof), point(deep, -wide, roof), [0, 0, 4, 2]);
  }
  if (!walls.empty) yield walls.mesh(m.stone);
}
