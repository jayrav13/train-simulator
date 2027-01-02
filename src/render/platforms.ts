import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Platform, PlatformRoof, RouteFile } from '../route-file';
import { share } from './free';
import { Bars } from './bars';
import { Builder, toScene, type Making } from './geometry';
import { concrete } from './textures';
import { CROWN } from './tunnels';
import type { Square } from './world-file';

/** Thickness of a roof, and how much higher its one side or its edges are for each metre of its width, m */
const [ROOF, PITCH] = [0.1, 0.11];
/** Seams of a roof and the lamps below it stand about this far apart, m */
const [SEAM, LIGHTS] = [0.9, 4];
/** Height of a railing, and furthest from one of its posts to the next, m */
const [RAIL, POSTS] = [1.07, 2];
/** A step, m */
const [RISER, GOING] = [0.17, 0.29];
/** Above this height a platform is a slab on a wall that stands back: how thick it is, and how far back, m */
const [HIGH, SLAB, BACK] = [0.8, 0.28, 0.35];
/** What is small is there up to this far from the nearest of it, m, and `World.update` adds another 250 */
const SEEN = 250;
const PAINT = { steel: 0x3f4a50, roof: 0xc3c8c8, under: 0x9aa0a0, bench: 0x6d5a45, rail: 0x8a9294, bin: 0x3d4743, machine: 0x3a5064, dark: 0x1b2024, paper: 0xd8d8cf, print: 0x5b7f96 };
/** A lamp below a roof glows a little, also by day. */
const GLOW = new THREE.Color(1.5, 1.45, 1.3);

type Point = [x: number, y: number, z: number];

/** Platforms with all that `tools/route/stations.py` puts on them: roofs, shelters, stairs, railings, lamps and benches. */
export function platforms(file: RouteFile): (square: Square) => Making {
  const materials = {
    slab: new THREE.MeshStandardMaterial({ map: concrete(), color: 0xd2cdc2, roughness: 0.9, vertexColors: true }),
    strip: new THREE.MeshStandardMaterial({ color: 0xdfae22, roughness: 0.8 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9c0c6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
  };
  const lamp = share(lampShape());

  return function* make(square) {
    const [slab, strip, paint, glass] = Array.from({ length: 4 }, () => new Builder());
    const small = new Bars();
    const lamps: { at: THREE.Matrix4; color: THREE.Color }[] = [];
    const high = file.look.platformHeight;
    for (const p of square.platforms) {
      const look: Look = { roof: new THREE.Color(p.paint?.[0] ?? PAINT.roof).multiplyScalar(0.82), steel: new THREE.Color(p.paint?.[1] ?? PAINT.steel) };
      surface(p, high, slab, strip, small);
      yield;
      if (p.hall) pillars(p, high, paint);
      for (const r of p.roofs ?? []) { roof(r, look, paint, small); yield; }
      for (const s of p.shelters ?? []) shelter(s, look, paint, glass, slab);
      for (const f of p.flights ?? []) flight(f, slab, small);
      for (const w of p.wells ?? []) well(w, slab, small);
      yield;
      for (const r of p.rails ?? []) railing(r, small);
      for (const b of p.benches ?? []) bench(b, small);
      for (const b of p.bins ?? []) bin(b, small);
      for (const m of p.machines ?? []) machines(m, look, small);
      for (const [x, y, angle, z, sides] of p.lamps ?? []) for (const turn of sides ? [0] : [0, Math.PI]) {
        lamps.push({ at: new THREE.Matrix4().makeRotationY(angle + turn).setPosition(x, z, -y), color: look.steel });
      }
      yield;
    }

    for (const [b, material] of [[slab, materials.slab], [strip, materials.strip], [paint, materials.paint]] as const) if (!b.empty) yield b.mesh(material);
    if (!glass.empty) yield glass.mesh(materials.glass, false);
    if (!small.empty) yield small.mesh(SEEN);
    if (lamps.length) {
      const m = new THREE.InstancedMesh(lamp, materials.paint, lamps.length);
      lamps.forEach(({ at, color }, i) => { m.setMatrixAt(i, at); m.setColorAt(i, color); });
      m.castShadow = true;
      m.computeBoundingSphere();
      yield m;
    }
  };
}

/** The colours of a station: roofs, and posts, lamps and shelters */
interface Look { roof: THREE.Color; steel: THREE.Color }

/** A tapered post on a plate, with a flat lamp on an arm towards the track. It is white, and painted by its copy. */
function lampShape() {
  const parts: [THREE.BufferGeometry, number][] = [
    [new THREE.BoxGeometry(0.3, 0.05, 0.3).translate(0, 0.025, 0), 0.9],
    [new THREE.CylinderGeometry(0.05, 0.085, 4.9, 8).translate(0, 2.45, 0), 1],
    [new THREE.BoxGeometry(0.06, 0.06, 1).rotateX(-0.12).translate(0, 4.86, 0.46), 1],
    [new THREE.BoxGeometry(0.28, 0.08, 0.62).rotateX(-0.06).translate(0, 4.93, 1.02), 1],
    [new THREE.BoxGeometry(0.2, 0.02, 0.48).rotateX(-0.06).translate(0, 4.88, 1.02), 5],
  ];
  return mergeGeometries(parts.map(([g, tone]) => g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(tone), 3))));
}

/** Slats on two frames, with its back away from the track */
function bench([x, y, angle, z]: Spot, to: Bars) {
  const at = set(x, y, angle, z, to);
  to.tint.setHex(PAINT.steel);
  for (const a of [-0.75, 0.75]) {
    at(a, 0.02, 0.06, 0.44, 0.38, 0.43);
    for (const b of [-0.17, 0.22]) at(a, b, 0.06, 0.05, 0, b > 0 ? 0.86 : 0.63);
    at(a, 0.02, 0.05, 0.44, 0.6, 0.64);
  }
  to.tint.setHex(PAINT.bench);
  for (const b of [-0.15, 0, 0.15]) at(0, b, 1.8, 0.12, 0.43, 0.47);
  for (const h of [0.56, 0.72]) at(0, 0.18, 1.8, 0.035, h, h + 0.12);
}

function bin([x, y, angle, z]: Spot, to: Bars) {
  const at = set(x, y, angle, z, to);
  to.tint.setHex(PAINT.bin);
  at(0, 0, 0.46, 0.46, 0.05, 0.82);
  at(0, 0, 0.5, 0.5, 0.96, 1.02);
  for (const a of [-0.2, 0.2]) for (const b of [-0.2, 0.2]) at(a, b, 0.05, 0.05, 0.82, 0.96);
  to.tint.setHex(PAINT.dark);
  at(0, 0, 0.36, 0.36, 0.82, 0.86);
}

/** A ticket machine, and beside it a case for notices on two posts. Both face the track. */
function machines([x, y, angle, z]: Spot, { steel }: Look, to: Bars) {
  const at = set(x, y, angle, z, to);
  to.tint.setHex(PAINT.machine);
  at(-0.95, 0, 0.9, 0.62, 0.08, 1.85);
  to.tint.copy(steel);
  at(-0.95, -0.05, 1, 0.8, 1.85, 1.91);
  for (const a of [0.3, 1.5]) at(a, 0.1, 0.07, 0.07, 0, 2.05);
  at(0.9, 0.1, 1.24, 0.1, 0.85, 2);
  to.tint.setHex(PAINT.dark);
  at(-0.95, 0, 0.84, 0.56, 0, 0.08);
  at(-1.08, -0.315, 0.42, 0.02, 1.2, 1.55);
  at(-0.95, -0.315, 0.6, 0.02, 0.5, 0.72);
  to.tint.setHex(PAINT.paper);
  at(-0.95, -0.315, 0.8, 0.015, 1.62, 1.8);
  at(-0.66, -0.315, 0.16, 0.02, 1.15, 1.5);
  for (const b of [0.045, 0.155]) at(0.9, b, 1.12, 0.015, 0.92, 1.93);
  to.tint.setHex(PAINT.print);
  for (const b of [0.035, 0.165]) { at(0.62, b, 0.44, 0.01, 1.05, 1.8); at(1.2, b, 0.4, 0.01, 1.5, 1.8); at(1.2, b, 0.4, 0.01, 1.05, 1.12); at(1.2, b, 0.4, 0.01, 1.2, 1.24); }
}
type Spot = [x: number, y: number, angle: number, z: number];

/** Puts boxes around a place: `a` along it, `b` to its left, both in the middle of the box, then its size and from where up to where. */
const set = (x: number, y: number, angle: number, z: number, to: Bars) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return (a: number, b: number, along: number, across: number, from: number, up: number) => to.post(x + c * a - s * b, y + s * a + c * b, angle, along, across, z + from, z + up);
};

const WHITE = new THREE.Color(1, 1, 1);

/** The floor with its warning strips, and the walls below its edges. */
function surface(p: Platform, high: number, slab: Builder, strip: Builder, small: Bars) {
  const flat = (b: Builder, piece: Point[], above: number) => {
    const pts = piece.map(([x, y]) => new THREE.Vector2(x, y));
    const at = (i: number) => toScene(piece[i][0], piece[i][1], piece[i][2] + above);
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      if (THREE.ShapeUtils.isClockWise(f.map((i) => pts[i]))) f.reverse();
      b.tri(at(f[0]), at(f[1]), at(f[2]), f.flatMap((i) => [pts[i].x / 3, pts[i].y / 3]));
    }
  };
  for (const piece of p.top) {
    // Poured one after the other, so that no two are quite alike
    const tone = hash(piece[0][0], piece[0][1]);
    slab.tint = new THREE.Color(0.9 + tone * 0.13, 0.9 + tone * 0.125, 0.9 + tone * 0.115);
    flat(slab, piece, high);
  }
  slab.tint = WHITE;
  for (const piece of p.strip) flat(strip, piece, high + 0.012);
  const edge = p.p.map(([x, y], i) => ({ x, y, top: p.wall[i][0] + high, foot: p.wall[i][1] }));
  if (THREE.ShapeUtils.isClockWise(edge.map((e) => new THREE.Vector2(e.x, e.y)))) edge.reverse();
  const back = high > HIGH && !p.hall ? inwards(edge, BACK) : null;
  const dark = new THREE.Color(0.55, 0.54, 0.52);
  edge.forEach((a, i) => {
    const j = (i + 1) % edge.length;
    const c = edge[j];
    const long = Math.hypot(c.x - a.x, c.y - a.y) / 3;
    const wall = (from: { x: number; y: number }, to: { x: number; y: number }, la: number, lc: number, ha: number, hc: number) =>
      slab.quad(toScene(from.x, from.y, la), toScene(to.x, to.y, lc), toScene(to.x, to.y, hc), toScene(from.x, from.y, ha), [0, 0, long, (ha - la) / 3]);
    if (!back || Math.min(a.top - a.foot, c.top - c.foot) < 2 * SLAB) { wall(a, c, a.foot, c.foot, a.top, c.top); return; }
    const [b, d] = [back[i], back[j]];
    wall(a, c, a.top - SLAB, c.top - SLAB, a.top, c.top);
    slab.tint = dark;
    wall(b, d, a.foot, c.foot, a.top - SLAB, c.top - SLAB);
    slab.quad(toScene(b.x, b.y, a.top - SLAB), toScene(d.x, d.y, c.top - SLAB), toScene(c.x, c.y, c.top - SLAB), toScene(a.x, a.y, a.top - SLAB), [0, 0, long, 0.1]);
    slab.tint = WHITE;
    if (long * 3 > 2) {
      small.tint.setRGB(0.5, 0.48, 0.45);
      small.post(b.x + (a.x - b.x) * 0.4, b.y + (a.y - b.y) * 0.4, Math.atan2(c.y - a.y, c.x - a.x), 0.4, 0.3, a.foot, a.top - SLAB);
    }
  });
}

/** A number from 0 to 1 that always belongs to a place */
const hash = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };

/** An outline that runs anticlockwise, moved in */
function inwards(p: { x: number; y: number }[], by: number) {
  return p.map((b, i) => {
    const [a, c] = [p[(i + p.length - 1) % p.length], p[(i + 1) % p.length]];
    const normal = (u: { x: number; y: number }, v: { x: number; y: number }) => { const l = Math.hypot(v.x - u.x, v.y - u.y) || 1; return [-(v.y - u.y) / l, (v.x - u.x) / l]; };
    const [m, n] = [normal(a, b), normal(b, c)];
    const k = by / Math.max(1 + m[0] * n[0] + m[1] * n[1], 0.5);
    return { x: b.x + (m[0] + n[0]) * k, y: b.y + (m[1] + n[1]) * k };
  });
}

/** In a hall below ground posts carry the ceiling, from end to end. */
function pillars(p: Platform, high: number, paint: Builder) {
  paint.tint = new THREE.Color(PAINT.steel);
  p.axis?.forEach(([x, y, , , rail], i) => { if (i % 3 === 1) paint.post(x, y, 0, 0.24, 0.24, rail + high, rail + CROWN + 0.02); });
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A roof on posts, in straight pieces: sheets with seams on beams that get thinner towards the edges, and lamps below. */
function roof({ s, form, posts }: PlatformRoof, look: Look, paint: Builder, small: Bars) {
  const wide = Math.hypot(s[0][0] - s[0][2], s[0][1] - s[0][3]);
  // How high it is at its left edge, in the middle and at its right edge
  const rise = Math.min(wide * PITCH * (form === 1 ? 1.8 : 1), 0.9);
  const profile = [[0, 0, 0], [0, rise, 0], [rise, 0, rise], [0, rise / 2, rise]][form];
  /** How much higher the underside is at a place across the roof than at its lowest */
  const under = (t: number) => (t < 0.5 ? mix(profile[0], profile[1], t * 2) : mix(profile[1], profile[2], t * 2 - 1));
  const at = ([lx, ly, rx, ry, z]: PlatformRoof['s'][number], t: number, h: number) => toScene(mix(lx, rx, t), mix(ly, ry, t), z + h);
  const halves = form ? [[0, 0.5], [0.5, 1]] : [[0, 1]];
  const below = look.roof.clone().multiplyScalar(0.62);
  for (let i = 1; i < s.length; i++) {
    const [a, b] = [s[i - 1], s[i]];
    /** A place of this piece: `k` along it, `t` across, `h` above the underside */
    const on = (k: number, t: number, h: number) => at(a, t, under(t) + h).lerp(at(b, t, under(t) + h), k);
    for (const [t, u] of halves) {
      const [low, top] = [0, ROOF].map((h) => [on(0, u, h), on(1, u, h), on(1, t, h), on(0, t, h)]);
      paint.tint = look.roof;
      paint.quad(top[0], top[1], top[2], top[3]);
      for (const k of [1, 3]) paint.quad(low[k], low[(k + 1) % 4], top[(k + 1) % 4], top[k]);
      paint.tint = below;
      paint.quad(low[3], low[2], low[1], low[0]);
    }
    const long = at(a, 0.5, 0).distanceTo(at(b, 0.5, 0));
    small.tint.copy(look.roof).multiplyScalar(0.86);
    const seams = Math.max(Math.round(long / SEAM), 1);
    for (let k = 0; k < seams; k++) for (const [t, u] of halves) small.beam(on((k + 0.5) / seams, t, ROOF + 0.012), on((k + 0.5) / seams, u, ROOF + 0.012), 0.05, 0.05);
    // A gutter along both sides
    paint.tint = look.roof.clone().multiplyScalar(0.8);
    for (const t of [0, 1]) {
      const out = t ? 0.08 / wide : -0.08 / wide;
      const ring = (h: number) => {
        const q = [[0, t], [1, t], [1, t + out], [0, t + out]].map(([k, v]) => at(a, v, profile[t * 2] + h).lerp(at(b, v, profile[t * 2] + h), k));
        return t ? q.reverse() : q;
      };
      paint.box(ring(-0.1), ring(ROOF + 0.03));
    }
    small.tint.copy(look.steel);
    for (const t of wide > 4 ? [0.14, 0.38, 0.62, 0.86] : [0.2, 0.8]) small.beam(on(0, t, -0.05), on(1, t, -0.05), 0.07, 0.1);
    small.tint.copy(GLOW);
    const lights = Math.max(Math.round(long / LIGHTS), 1);
    for (let k = 0; k < lights; k++) small.beam(on((k + 0.5) / lights - 0.6 / long, 0.5, -0.07), on((k + 0.5) / lights + 0.6 / long, 0.5, -0.07), 0.14, 0.07);
  }
  for (const [x, y, angle, z, top] of posts) {
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    // The piece it stands below, and how far across from its left edge
    const across = s.slice(1).map((b, i) => {
      const a = s[i];
      const [mx, my] = [(a[0] + a[2] + b[0] + b[2]) / 4, (a[1] + a[3] + b[1] + b[3]) / 4];
      return { far: Math.hypot(x - mx, y - my), t: 0.5 - ((y - my) * c - (x - mx) * n) / wide };
    }).reduce((a, b) => (b.far < a.far ? b : a)).t;
    paint.tint = look.steel;
    paint.post(x, y, angle, 0.2, 0.2, z, top + under(across) - 0.1);
    small.tint.copy(look.steel);
    small.post(x, y, angle, 0.38, 0.38, z, z + 0.04);
    // The beam on top of it follows the roof, up to its edges or to the middle between two posts.
    const [from, to] = wide >= 6 ? (across < 0.5 ? [0.02, 0.5] : [0.5, 0.98]) : [0.03, 0.97];
    const ends = [...new Set([from, across, to, ...(from < 0.5 && to > 0.5 ? [0.5] : [])])].sort((a, b) => a - b);
    const deep = (t: number) => mix(0.3, 0.12, Math.min(Math.abs(t - across) / Math.max(across - from, to - across), 1));
    for (let i = 1; i < ends.length; i++) {
      const place = (t: number, along: number, h: number) => toScene(x + c * along + n * (t - across) * wide, y + n * along - c * (t - across) * wide, top + under(t) + h);
      const ring = (h: (t: number) => number) => [[ends[i], -0.06], [ends[i], 0.06], [ends[i - 1], 0.06], [ends[i - 1], -0.06]].map(([t, along]) => place(t, along, h(t)));
      paint.box(ring((t) => -deep(t)), ring(() => 0.01));
    }
  }
}

/** Glass on three sides, a flat roof and a bench, and a base of concrete where the platform does not carry it. */
function shelter([x, y, angle, length, depth, z, high, foot]: NonNullable<Platform['shelters']>[number], look: Look, paint: Builder, glass: Builder, slab: Builder) {
  if (foot !== undefined) {
    slab.tint = WHITE;
    slab.post(x, y, angle, length + 0.16, depth + 0.16, foot, z + 0.02);
  }
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  /** `a` along it, `b` from the middle to its back */
  const to = (a: number, b: number): [number, number] => [x + c * a - s * b, y + s * a + c * b];
  const post = (a: number, b: number, along: number, across: number, from: number, up: number) => paint.post(...to(a, b), angle, along, across, z + from, z + up);
  const [l, d] = [length / 2 - 0.05, depth / 2 - 0.05];
  paint.tint = look.roof;
  post(0, 0, length + 0.3, depth + 0.3, high - 0.12, high);
  paint.tint = look.steel;
  const bays = Math.max(Math.round(length / 1.6), 2);
  for (let k = 0; k <= bays; k++) {
    const a = mix(-l, l, k / bays);
    post(a, d, 0.07, 0.07, 0, high - 0.1);
    if (k === 0 || k === bays || (length > 7 && k % 3 === 0)) post(a, -d, 0.07, 0.07, 0, high - 0.1);
  }
  for (const h of [0.14, high - 0.34]) {
    post(0, d, length - 0.1, 0.05, h, h + 0.06);
    for (const a of [-l, l]) post(a, 0, 0.05, depth - 0.1, h, h + 0.06);
  }
  const pane = (a: [number, number], b: [number, number]) => glass.quad(
    toScene(...to(...a), z + 0.2), toScene(...to(...b), z + 0.2), toScene(...to(...b), z + high - 0.34), toScene(...to(...a), z + high - 0.34));
  pane([-l, d], [l, d]);
  pane([-l, -d], [-l, d]);
  pane([l, d], [l, -d]);
  paint.tint = new THREE.Color(PAINT.bench);
  post(0, d - 0.35, Math.min(length * 0.6, 4), 0.4, 0.42, 0.48);
  paint.tint = look.steel;
  for (const a of [-1, 1]) post(a * Math.min(length * 0.25, 1.7), d - 0.35, 0.06, 0.34, 0, 0.42);
}

/** Posts with three bars, which follow their foot up and down. */
function railing(foot: Point[], to: Bars) {
  to.tint.setHex(PAINT.rail);
  for (let i = 1; i < foot.length; i++) {
    const [[x0, y0, z0], [x1, y1, z1]] = [foot[i - 1], foot[i]];
    const long = Math.hypot(x1 - x0, y1 - y0);
    if (long < 0.05) continue;
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const n = Math.max(Math.ceil(long / POSTS), 1);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const z = mix(z0, z1, k / n);
      to.post(mix(x0, x1, k / n), mix(y0, y1, k / n), angle, 0.05, 0.05, z - 0.02, z + RAIL);
    }
    for (const h of [0.35, 0.7, RAIL]) to.beam(toScene(x0, y0, z0 + h - 0.02), toScene(x1, y1, z1 + h - 0.02), 0.04, 0.04);
  }
}

/** The left and the right edge of a way, `half` metres from its middle, with corners that meet. */
function edges(p: Point[], half: number): [Point[], Point[]] {
  const side = (o: number) => p.map(([x, y, z], i): Point => {
    const [a, b] = [p[Math.max(i - 1, 0)], p[Math.min(i + 1, p.length - 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [x - ((b[1] - a[1]) / l) * o, y + ((b[0] - a[0]) / l) * o, z];
  });
  return [side(half), side(-half)];
}

/** Steps or a ramp, from the top down, with a railing on both sides. */
function flight({ p, w, ramp, open }: NonNullable<Platform['flights']>[number], slab: Builder, rails: Bars) {
  const [left, right] = edges(p, w / 2);
  const foot = p[p.length - 1][2] - 0.6;
  const at = ([x, y]: Point, z: number) => toScene(x, y, z);
  slab.tint = WHITE;
  for (let i = 1; i < p.length; i++) {
    const [z0, z1] = [p[i - 1][2], p[i][2]];
    const n = ramp ? 1 : Math.max(Math.round((z0 - z1) / RISER), 1);
    const part = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(z0, z1, t)];
    for (let k = 0; k < n; k++) {
      const [l0, l1, r0, r1] = [part(left[i - 1], left[i], k / n), part(left[i - 1], left[i], (k + 1) / n), part(right[i - 1], right[i], k / n), part(right[i - 1], right[i], (k + 1) / n)];
      // The first step down is from the floor above.
      const [from, to] = ramp ? [z0, z1] : [mix(z0, z1, (k + 1) / n), mix(z0, z1, (k + 1) / n)];
      const long = Math.hypot(l1[0] - l0[0], l1[1] - l0[1]);
      slab.quad(at(r0, from), at(r1, to), at(l1, to), at(l0, from), [0, 0, long / 3, w / 3]);
      if (!ramp && z0 > z1) slab.quad(at(r0, from), at(l0, from), at(l0, l0[2]), at(r0, l0[2]), [0, 0, w / 3, 0.06]);
      const [b0, b1] = open ? [l0[2] - 0.45, l1[2] - 0.45] : [foot, foot];
      slab.quad(at(r0, b0), at(r1, b1), at(r1, to), at(r0, from), [0, 0, long / 3, (from - b0) / 3]);
      slab.quad(at(l1, b1), at(l0, b0), at(l0, from), at(l1, to), [0, 0, long / 3, (from - b0) / 3]);
      if (open) slab.quad(at(l0, b0), at(l1, b1), at(r1, b1), at(r0, b0), [0, 0, long / 3, w / 3]);
    }
  }
  const [a, b] = [left[left.length - 1], right[right.length - 1]];
  if (!open) slab.quad(at(a, foot), at(b, foot), at(b, b[2]), at(a, a[2]), [0, 0, w / 3, 0.2]);
  for (const side of edges(p, w / 2 - 0.06)) railing(side, rails);
}

/** A hole in the platform with steps down into the dark, and a railing around it. */
function well({ p, w, deep }: NonNullable<Platform['wells']>[number], slab: Builder, rails: Bars) {
  const [left, right] = edges(p, w / 2);
  const at = ([x, y, z]: Point, down: number) => toScene(x, y, z - down);
  const shade = (down: number) => new THREE.Color().setScalar(mix(0.8, 0.06, Math.min(down / deep, 1)));
  const n = Math.max(Math.ceil(deep / RISER), 2);
  let run = 0;
  for (let i = 1; i < p.length; i++) {
    const long = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    const cuts = [0, long];
    for (let k = 1; k <= n; k++) if (k * GOING > run && k * GOING < run + long) cuts.push(k * GOING - run);
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k++) {
      const part = (a: Point, b: Point, t: number): Point => [mix(a[0], b[0], t / long), mix(a[1], b[1], t / long), mix(a[2], b[2], t / long)];
      const [l0, l1, r0, r1] = [part(left[i - 1], left[i], cuts[k - 1]), part(left[i - 1], left[i], cuts[k]), part(right[i - 1], right[i], cuts[k - 1]), part(right[i - 1], right[i], cuts[k])];
      const step = Math.round((run + cuts[k - 1]) / GOING + 0.01);
      const [above, down] = [Math.min((step / n) * deep, deep), Math.min(((step + 1) / n) * deep, deep)];
      slab.tint = shade(down);
      slab.quad(at(r0, down), at(r1, down), at(l1, down), at(l0, down), [0, 0, 0.1, w / 3]);
      if (down > above) slab.quad(at(r0, down), at(l0, down), at(l0, above), at(r0, above), [0, 0, w / 3, 0.06]);
      slab.tint = shade(down * 0.6);
      slab.quad(at(l0, down), at(l1, down), at(l1, 0), at(l0, 0), [0, 0, 0.1, down / 3]);
      slab.quad(at(r1, down), at(r0, down), at(r0, 0), at(r1, 0), [0, 0, 0.1, down / 3]);
    }
    run += long;
  }
  const [a, b] = [left[left.length - 1], right[right.length - 1]];
  slab.tint = shade(deep * 0.6);
  slab.quad(at(a, deep), at(b, deep), at(b, 0), at(a, 0), [0, 0, w / 3, deep / 3]);
  const [l, r] = edges(p, w / 2 + 0.06);
  railing([...l, ...r.toReversed()], rails);
}
