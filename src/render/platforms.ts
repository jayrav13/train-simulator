import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Platform, PlatformRoof, RouteFile } from '../route-file';
import { share } from './free';
import { Builder, toScene, type Making } from './geometry';
import { BOARD, concrete, sign } from './textures';
import { CROWN } from './tunnels';
import type { Square } from './world-file';

/** Thickness of a roof, and how much higher its one side or its edges are for each metre of its width, m */
const [ROOF, PITCH] = [0.16, 0.11];
/** Height of a railing, and furthest from one of its posts to the next, m */
const [RAIL, POSTS] = [1.07, 2];
/** A step, m */
const [RISER, GOING] = [0.17, 0.29];
/** Railings and benches are there up to this far from the nearest of them, m, and `World.update` adds another 250 */
const SEEN = 250;
const PAINT = { steel: 0x3f4a50, roof: 0xc3c8c8, under: 0x9aa0a0, bench: 0x6d5a45, rail: 0x8a9294 };

type Point = [x: number, y: number, z: number];

/** Platforms with all that `tools/route/stations.py` puts on them: roofs, shelters, stairs, railings, boards, lamps and benches. */
export function platforms(file: RouteFile): (square: Square) => Making {
  const materials = {
    slab: new THREE.MeshStandardMaterial({ map: concrete(), color: 0xd2cdc2, roughness: 0.9, vertexColors: true }),
    strip: new THREE.MeshStandardMaterial({ color: 0xdfae22, roughness: 0.8 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa9c0c6, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
  };
  const boards = new Map<string, THREE.Material>();
  const boardOf = (name: string) => {
    if (!boards.has(name)) boards.set(name, new THREE.MeshStandardMaterial({ map: sign(name, file.look.board), roughness: 0.5 }));
    return boards.get(name)!;
  };
  const steel = new THREE.MeshStandardMaterial({ color: PAINT.steel, roughness: 0.6, metalness: 0.3 });
  const lamp = share(mergeGeometries([
    new THREE.CylinderGeometry(0.05, 0.08, 5, 8).translate(0, 2.5, 0),
    new THREE.BoxGeometry(0.9, 0.12, 0.3).translate(0, 5, 0),
  ]));

  return function* make(square) {
    const [slab, strip, paint, glass, small] = Array.from({ length: 5 }, () => new Builder());
    const signs = new Map<string, Builder>();
    const lamps: THREE.Matrix4[] = [];
    const high = file.look.platformHeight;
    for (const p of square.platforms) {
      surface(p, high, slab, strip);
      yield;
      if (p.hall) pillars(p, high, paint);
      for (const r of p.roofs ?? []) roof(r, paint);
      for (const s of p.shelters ?? []) shelter(s, paint, glass, slab);
      for (const f of p.flights ?? []) flight(f, slab, small);
      for (const w of p.wells ?? []) well(w, slab, small);
      yield;
      for (const r of p.rails ?? []) railing(r, small);
      small.tint = new THREE.Color(PAINT.steel);
      for (const [x, y, angle, z] of p.benches ?? []) for (const a of [-0.7, 0.7]) {
        const [u, v] = [x + Math.cos(angle) * a, y + Math.sin(angle) * a];
        small.post(u, v, angle, 0.06, 0.46, z, z + 0.42);
        small.post(u, v, angle, 0.06, 0.07, z + 0.42, z + 0.84);
      }
      small.tint = new THREE.Color(PAINT.bench);
      for (const [x, y, angle, z] of p.benches ?? []) {
        small.post(x, y, angle, 1.8, 0.56, z + 0.42, z + 0.47);
        small.post(x, y, angle, 1.8, 0.05, z + 0.6, z + 0.85);
      }
      for (const [x, y, angle, z] of p.lamps ?? []) lamps.push(new THREE.Matrix4().makeRotationY(angle).setPosition(x, z, -y));
      if (p.boards) {
        if (!signs.has(p.name)) signs.set(p.name, new Builder());
        for (const b of p.boards) board(b, signs.get(p.name)!, paint);
      }
      yield;
    }

    for (const [b, material] of [[slab, materials.slab], [strip, materials.strip], [paint, materials.paint], ...[...signs].map(([name, b]) => [b, boardOf(name)] as const)] as const) if (!b.empty) yield b.mesh(material);
    if (!glass.empty) yield glass.mesh(materials.glass, false);
    if (!small.empty) {
      const m = small.mesh(materials.paint, false);
      m.geometry.computeBoundingSphere();
      m.userData.centre = m.geometry.boundingSphere!.center.clone().add(m.position);
      m.userData.reach = SEEN + m.geometry.boundingSphere!.radius;
      yield m;
    }
    if (lamps.length) {
      const m = new THREE.InstancedMesh(lamp, steel, lamps.length);
      lamps.forEach((x, i) => m.setMatrixAt(i, x));
      m.castShadow = true;
      m.computeBoundingSphere();
      yield m;
    }
  };
}

const WHITE = new THREE.Color(1, 1, 1);

/** The floor with its warning strips, and the walls below its edges. */
function surface(p: Platform, high: number, slab: Builder, strip: Builder) {
  slab.tint = WHITE;
  const flat = (b: Builder, piece: Point[], above: number) => {
    const pts = piece.map(([x, y]) => new THREE.Vector2(x, y));
    const at = (i: number) => toScene(piece[i][0], piece[i][1], piece[i][2] + above);
    for (const f of THREE.ShapeUtils.triangulateShape(pts, [])) {
      if (THREE.ShapeUtils.isClockWise(f.map((i) => pts[i]))) f.reverse();
      b.tri(at(f[0]), at(f[1]), at(f[2]), f.flatMap((i) => [pts[i].x / 3, pts[i].y / 3]));
    }
  };
  for (const piece of p.top) flat(slab, piece, high);
  for (const piece of p.strip) flat(strip, piece, high + 0.012);
  const edge = p.p.map(([x, y], i) => ({ x, y, top: p.wall[i][0] + high, foot: p.wall[i][1] }));
  if (THREE.ShapeUtils.isClockWise(edge.map((e) => new THREE.Vector2(e.x, e.y)))) edge.reverse();
  edge.forEach((a, i) => {
    const c = edge[(i + 1) % edge.length];
    slab.quad(toScene(a.x, a.y, a.foot), toScene(c.x, c.y, c.foot), toScene(c.x, c.y, c.top), toScene(a.x, a.y, a.top),
      [0, 0, Math.hypot(c.x - a.x, c.y - a.y) / 3, (a.top - a.foot) / 3]);
  });
}

/** In a hall below ground posts carry the ceiling, from end to end. */
function pillars(p: Platform, high: number, paint: Builder) {
  paint.tint = new THREE.Color(PAINT.steel);
  p.axis?.forEach(([x, y, , , rail], i) => { if (i % 3 === 1) paint.post(x, y, 0, 0.24, 0.24, rail + high, rail + CROWN + 0.02); });
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A roof on posts, in straight pieces. */
function roof({ s, form, posts }: PlatformRoof, paint: Builder) {
  const wide = Math.hypot(s[0][0] - s[0][2], s[0][1] - s[0][3]);
  // How high it is at its left edge, in the middle and at its right edge
  const rise = Math.min(wide * PITCH, 0.9);
  const profile = [[0, 0, 0], [0, rise, 0], [rise, 0, rise], [0, rise / 2, rise]][form];
  const at = ([lx, ly, rx, ry, z]: PlatformRoof['s'][number], t: number, h: number) => toScene(mix(lx, rx, t), mix(ly, ry, t), z + h);
  paint.tint = new THREE.Color(PAINT.roof);
  for (let i = 1; i < s.length; i++) {
    const [a, b] = [s[i - 1], s[i]];
    for (const [t, u, h, k] of form ? [[0, 0.5, profile[0], profile[1]], [0.5, 1, profile[1], profile[2]]] : [[0, 1, 0, 0]]) {
      const low = [at(a, u, k), at(b, u, k), at(b, t, h), at(a, t, h)];
      paint.box(low, low.map((q) => q.clone().setY(q.y + ROOF)));
    }
    // A deeper edge along both sides, as of a gutter
    for (const [t, h] of [[0, profile[0]], [1, profile[2]]]) {
      const [x, y] = [0, 1].map((n) => (mix(a[n], a[n + 2], t) + mix(b[n], b[n + 2], t)) / 2);
      const [dx, dy] = [b[0] - a[0] + b[2] - a[2], b[1] - a[1] + b[3] - a[3]];
      const z = (a[4] + b[4]) / 2;
      if (Math.abs(a[4] - b[4]) < 0.05) paint.post(x, y, Math.atan2(dy, dx), Math.hypot(dx, dy) / 2, 0.1, z + h - 0.12, z + h + ROOF + 0.02);
    }
  }
  paint.tint = new THREE.Color(PAINT.steel);
  const half = wide >= 6 ? 0.17 : 0.4;
  /** How much higher the underside is at a place across the roof than at its lowest */
  const under = (t: number) => (t < 0.5 ? mix(profile[0], profile[1], t * 2) : mix(profile[1], profile[2], t * 2 - 1));
  for (const [x, y, angle, z, top] of posts) {
    const [c, n] = [Math.cos(angle), Math.sin(angle)];
    // The piece it stands below, and how far across from its left edge
    const across = s.slice(1).map((b, i) => {
      const a = s[i];
      const [mx, my] = [(a[0] + a[2] + b[0] + b[2]) / 4, (a[1] + a[3] + b[1] + b[3]) / 4];
      return { far: Math.hypot(x - mx, y - my), t: 0.5 - ((y - my) * c - (x - mx) * n) / wide };
    }).reduce((a, b) => (b.far < a.far ? b : a)).t;
    paint.post(x, y, angle, 0.2, 0.2, z, top + under(across) + 0.02);
    // The beam on top of it follows the roof.
    const [from, to] = [Math.max(across - half, 0), Math.min(across + half, 1)];
    const ends = from < 0.5 && to > 0.5 ? [from, 0.5, to] : [from, to];
    for (let i = 1; i < ends.length; i++) {
      const at = (t: number, along: number) => toScene(x + c * along + n * (t - across) * wide, y + n * along - c * (t - across) * wide, top + under(t) - 0.18);
      const low = [at(ends[i], -0.07), at(ends[i], 0.07), at(ends[i - 1], 0.07), at(ends[i - 1], -0.07)];
      paint.box(low, low.map((q) => q.clone().setY(q.y + 0.2)));
    }
  }
}

/** Glass on three sides, a flat roof and a bench, and a base of concrete where the platform does not carry it. */
function shelter([x, y, angle, length, depth, z, high, foot]: NonNullable<Platform['shelters']>[number], paint: Builder, glass: Builder, slab: Builder) {
  if (foot !== undefined) {
    slab.tint = WHITE;
    slab.post(x, y, angle, length + 0.16, depth + 0.16, foot, z + 0.02);
  }
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  /** `a` along it, `b` from the middle to its back */
  const to = (a: number, b: number): [number, number] => [x + c * a - s * b, y + s * a + c * b];
  const post = (a: number, b: number, along: number, across: number, from: number, up: number) => paint.post(...to(a, b), angle, along, across, z + from, z + up);
  const [l, d] = [length / 2 - 0.05, depth / 2 - 0.05];
  paint.tint = new THREE.Color(PAINT.roof);
  post(0, 0, length + 0.3, depth + 0.3, high - 0.12, high);
  paint.tint = new THREE.Color(PAINT.steel);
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
  paint.tint = new THREE.Color(PAINT.steel);
  for (const a of [-1, 1]) post(a * Math.min(length * 0.25, 1.7), d - 0.35, 0.06, 0.34, 0, 0.42);
}

/** Posts with three bars, which follow their foot up and down. */
function railing(foot: Point[], to: Builder) {
  to.tint = new THREE.Color(PAINT.rail);
  for (let i = 1; i < foot.length; i++) {
    const [[x0, y0, z0], [x1, y1, z1]] = [foot[i - 1], foot[i]];
    const long = Math.hypot(x1 - x0, y1 - y0);
    if (long < 0.05) continue;
    const [nx, ny] = [-(y1 - y0) / long, (x1 - x0) / long];
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const n = Math.max(Math.ceil(long / POSTS), 1);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const z = mix(z0, z1, k / n);
      to.post(mix(x0, x1, k / n), mix(y0, y1, k / n), angle, 0.05, 0.05, z - 0.02, z + RAIL);
    }
    for (const h of [0.35, 0.7, RAIL]) {
      const low = ([[x0, y0, z0, -1], [x1, y1, z1, -1], [x1, y1, z1, 1], [x0, y0, z0, 1]] as const).map(([x, y, z, o]) => toScene(x + nx * 0.02 * o, y + ny * 0.02 * o, z + h - 0.04));
      to.box(low, low.map((q) => q.clone().setY(q.y + 0.04)));
    }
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
function flight({ p, w, ramp, open }: NonNullable<Platform['flights']>[number], slab: Builder, rails: Builder) {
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
function well({ p, w, deep }: NonNullable<Platform['wells']>[number], slab: Builder, rails: Builder) {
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

/** A name that is read from both sides, on two posts or below a roof. */
function board([x, y, angle, width, z, hung]: NonNullable<Platform['boards']>[number], faces: Builder, paint: Builder) {
  const high = width / BOARD;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  paint.tint = new THREE.Color(PAINT.steel);
  paint.post(x, y, angle, width + 0.06, 0.08, z - 0.03, z + high + 0.03);
  for (const o of [1, -1]) {
    const at = (a: number, h: number) => toScene(x + c * a * o + s * 0.045 * o, y + s * a * o - c * 0.045 * o, z + h);
    faces.quad(at(-width / 2, 0), at(width / 2, 0), at(width / 2, high), at(-width / 2, high));
  }
  for (const a of [-0.25, 0.25]) {
    const [px, py] = [x + c * a * width, y + s * a * width];
    if (hung && hung > 0) paint.post(px, py, angle, 0.05, 0.05, z + high, z + hung + 0.02);
    else paint.post(px, py, angle, 0.09, 0.09, z + (hung ?? -2.36), z);
  }
}
