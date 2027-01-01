import * as THREE from 'three';
import type { Making } from '../../geometry';
import { random } from '../../textures';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { HUE, type Look } from './look';
import { at, COLUMNS, EAST_STAIR, EDGE, MURAL, NORTH, PIPES, SOUTH, STREET, STRIP, TOP, WALL, WEST_STAIR } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

/** From one place to another in steps of about so many metres */
export const steps = (from: number, to: number, every: number) => {
  const n = Math.max(Math.round((to - from) / every), 1);
  return Array.from({ length: n }, (_, i): [number, number] => [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n]);
};

/** The two platforms, and the gravel between the paving of the western one and the ditch. */
export function* platforms(site: Site, look: Look): Making {
  const kit = new Kit(site.at, site.shade);
  /** A level piece between two lines along the track */
  const flat = (m: THREE.Material, u: [number, number], a: (u: number) => number, b: (u: number) => number, h: number, map: (u: number, o: number) => [number, number], tint = 0xffffff, drop = 0) => {
    const [p, q, r, s]: P[] = [[u[0], a(u[0]), h], [u[1], a(u[1]), h], [u[1], b(u[1]), h - drop], [u[0], b(u[0]), h - drop]];
    const on = kit.on(m, tint);
    const [x, y, z, w] = [p, q, r, s].map((v) => site.at(...v));
    const t = [p, q, r, s].map(([pu, po]) => map(pu, po));
    on.tri(x, y, z, [...t[0], ...t[1], ...t[2]]);
    on.tri(x, z, w, [...t[0], ...t[2], ...t[3]]);
  };
  const east = () => -EDGE;
  const west = (u: number) => site.second(u) + EDGE;
  for (const u of steps(NORTH.from, NORTH.to, 5)) {
    flat(look.strip, u, () => -EDGE - STRIP, east, TOP, (a, o) => [a / 4, 1 - (-EDGE - o) / STRIP]);
    flat(look.asphalt, u, () => -7.1, () => -EDGE - STRIP, TOP, (a, o) => [a / 8, o / 8]);
    flat(look.asphalt, u, () => NORTH.back - 0.1, () => -7.1, TOP, (a, o) => [a / 8, o / 8]);
    kit.wall(look.board, u, -EDGE, [-1.1, TOP], 1, 0x8d8980);
  }
  for (const u of steps(SOUTH.from, SOUTH.to, 5)) {
    flat(look.strip, u, west, (v) => west(v) + STRIP, TOP, (a, o) => [a / 4, 1 - (o - west(a)) / STRIP]);
    flat(look.asphalt, u, (v) => west(v) + STRIP, () => SOUTH.back, TOP, (a, o) => [a / 8, o / 8 + 0.4]);
    const on = kit.on(look.board, 0x8d8980);
    const [a, b] = [west(u[0]), west(u[1])];
    on.quad(site.at(u[0], a, -1.1), site.at(u[1], b, -1.1), site.at(u[1], b, TOP), site.at(u[0], a, TOP), [u[0] / 4, 0, u[1] / 4, 0.3]);
    // Behind the paving gravel, which falls off into the ditch.
    const grit = (v: number, o: number): [number, number] => [v / 3, o / 3];
    flat(look.gravel, u, () => SOUTH.back, () => 13.3, TOP - 0.03, grit, 0xffffff, 0.12);
    flat(look.gravel, u, () => 13.3, () => 16.2, TOP - 0.15, grit, 0xe6e2d8, 1.2);
  }
  // At each end a short ramp of asphalt down to the ballast.
  const DOWN = -0.95;
  const ramp = (u: number, front: 1 | -1, a: number, b: number) => {
    const out = u + front * 4;
    const on = kit.on(look.asphalt, 0xd8d8d8);
    const [p, q, r, s] = [site.at(u, a, TOP), site.at(out, a, DOWN), site.at(out, b, DOWN), site.at(u, b, TOP)];
    const map: [number, number, number, number] = [u / 8, a / 8, out / 8, b / 8];
    if (front > 0) on.quad(p, q, r, s, map); else on.quad(q, p, s, r, [map[2], map[1], map[0], map[3]]);
    for (const [o, way] of [[a, -1], [b, 1]] as const) {
      const [x, y, z] = [site.at(u, o, TOP), site.at(u, o, -1.3), site.at(out, o, -1.3)];
      const w = site.at(out, o, DOWN);
      const side = kit.on(look.board, 0x8d8980);
      if ((front > 0) === (way < 0)) side.quad(y, z, w, x); else side.quad(z, y, x, w);
    }
  };
  for (const [u, front] of [[NORTH.from, -1], [NORTH.to, 1]] as const) ramp(u, front, NORTH.back, -EDGE);
  for (const [u, front] of [[SOUTH.from, -1], [SOUTH.to, 1]] as const) {
    ramp(u, front, west(u), SOUTH.back);
    // The gravel runs out in a slope.
    const out = u + front * 4;
    const side = (a: P, b: P, c: P, d: P) => { if (front > 0) kit.quad(look.gravel, a, b, c, d, 0xe6e2d8); else kit.quad(look.gravel, b, a, d, c, 0xe6e2d8); };
    side([u, SOUTH.back, TOP - 0.03], [out, SOUTH.back + 0.6, -1.3], [out, 13.3, -1.3], [u, 13.3, TOP - 0.15]);
    side([u, 13.3, TOP - 0.15], [out, 13.3, -1.3], [out, 14, -1.3], [u, 16.2, -1.35]);
    kit.cross(look.gravel, u, [SOUTH.back - 0.01, SOUTH.back + 0.6], [-1.3, TOP - 0.03], front, 0xe6e2d8);
  }
  // A pale field of concrete at the foot of the western stairs.
  kit.box(look.slab, [58.5, 67.2], [SOUTH.back - 0.9, WEST_STAIR.foot[1] + 0.5], [-1, TOP + 0.025], 0xb9b6ac, 4);
  yield;

  // Words and a blue field painted on the asphalt.
  const paint = (piece: Parameters<typeof uv>[0], u: number, o: number, long: number, wide: number, turn: 1 | -1, tint = 0xd8d8d8) => {
    const [a, b] = [(turn * long) / 2, (turn * wide) / 2];
    const h = TOP + 0.02;
    kit.quad(look.sheet, [u - a, o - b, h], [u + a, o - b, h], [u + a, o + b, h], [u - a, o + b, h], tint, uv(piece));
  };
  for (const u of [48, 2, -40]) paint('stand', u, -5.9, 4.4, 0.62, -1);
  for (const u of [66, 20, -26]) paint('stand', u, site.second(u) + 5.2, 4.4, 0.62, 1);
  paint('help', 72, -5.9, 1.5, 1.5, -1);
  paint('help', 56.5, 7.9, 1.5, 1.5, 1);
  yield* meshes(kit, '22nd Street platforms', [look.sheet]);
}

/** The wall below Iowa Street with its stains, paintings and pipes, and the pavement and the fence on top. */
export function* wall(site: Site, look: Look): Making {
  const r = random(1907);
  const kit = new Kit(site.at, site.shade);
  const face = WALL.face;
  const top = (u: number) => at(STREET, u);
  const field = (m: THREE.Material, [u, v]: [number, number], [low, high]: [number, number | 'top'], out: number, tint: number, picture?: [number, number, number, number]) => {
    const [a, b] = [high === 'top' ? top(u) : high, high === 'top' ? top(v) : high];
    kit.on(m, tint).quad(site.at(v, face + out, low), site.at(u, face + out, low), site.at(u, face + out, a), site.at(v, face + out, b), picture ?? [-v / 4, low / 4, -u / 4, a / 4]);
  };
  for (const u of steps(WALL.from, WALL.to, 7.2)) {
    const tone = 0.9 + r() * 0.16;
    const grey = (v: number) => new THREE.Color().setRGB(v * tone, v * tone * 0.985, v * tone * 0.95).getHex();
    const mid = 2.1 + r() * 0.5;
    // Painted grey up to where a roller reaches, bare and browner above, with a joint between the lengths.
    field(look.board, [u[0], u[1]], [-1, mid], 0, grey(1.12));
    field(look.board, [u[0], u[1]], [mid, 'top'], 0, grey(0.8));
    kit.box(look.plain, [u[0] - 0.02, u[0] + 0.02], [face - 0.05, face + 0.012], [TOP, top(u[0]) - 0.02], 0x3d3932);
  }
  yield;
  // One coat over another, where somebody had written something, and what was written since.
  const free = (u: number, w: number) => (u + w < MURAL.u[0] - 0.4 || u > MURAL.u[1] + 0.4) && u + w < 106;
  // Each begins past the end of the one before, as they lie in one plane.
  for (let from = WALL.from + 1; from < 104;) {
    const [u, w, h, low] = [from, 1.3 + r() * 3, 0.7 + r() * 1.3, 0.3 + r() * 1];
    from += w + 0.2 + r() * 2;
    if (!free(u, w)) continue;
    const v = 0.62 + r() * 0.34;
    field(look.board, [u, u + w], [low, low + h], 0.02, new THREE.Color().setRGB(v, v, v * (0.94 + r() * 0.06)).getHex());
  }
  const written = [-54, -48, -41, -27, -13, -4, 7, 16, 27, 35, 46, 53, 77, 86, 97];
  written.forEach((u, i) => {
    const w = 2 + r() * 1.5;
    if (!free(u, w)) return;
    field(look.sheet, [u, u + w], [0.55, 0.55 + w * 0.5], 0.04, 0xc2c0ba, turned(uv('tags', { part: (i * 3) % 8, of: 4, rows: 2 })));
  });
  field(look.sheet, [...MURAL.u], [...MURAL.h], 0.04, 0xe2e0da, turned(uv('mural')));
  for (const u of [-52, -8, 31, 90]) field(look.sheet, [u, u + 0.45], [2.35, 2.95], 0.05, 0xffffff, turned(uv('danger')));
  yield;

  // Coping, pavement and kerb. The street itself is the map's.
  const coping = face + 0.06;
  for (const [u, v] of steps(WALL.from, WALL.to, 7.2)) {
    const [a, b] = [top(u), top(v)];
    const on = kit.on(look.slab, 0x8e8a80);
    on.box([site.at(u, face - WALL.thick, a - 0.3), site.at(v, face - WALL.thick, b - 0.3), site.at(v, coping, b - 0.3), site.at(u, coping, a - 0.3)], [site.at(u, face - WALL.thick, a + 0.03), site.at(v, face - WALL.thick, b + 0.03), site.at(v, coping, b + 0.03), site.at(u, coping, a + 0.03)], 4);
  }
  for (const [u, v] of steps(WALL.from, WALL.street, 7.2)) {
    const [a, b] = [top(u), top(v)];
    const on = kit.on(look.slab, 0x8b8983);
    const [back, kerb] = [face - WALL.thick + 0.05, WALL.kerb];
    on.quad(site.at(u, kerb, a), site.at(v, kerb, b), site.at(v, back, b), site.at(u, back, a), [u / 4, 0, v / 4, 2]);
    // Joints between its fields
    for (let k = 0; k < 4; k++) { const [x, y] = [u + ((v - u) * k) / 4, a + ((b - a) * k) / 4]; kit.on(look.plain, 0x4b4944).quad(site.at(x - 0.02, kerb, y + 0.02), site.at(x + 0.02, kerb, y + 0.02), site.at(x + 0.02, back, y + 0.02), site.at(x - 0.02, back, y + 0.02)); }

    on.quad(site.at(u, kerb, a - 1.6), site.at(v, kerb, b - 1.6), site.at(v, kerb, b), site.at(u, kerb, a), [u / 4, 0, v / 4, 0.4]);
  }
  kit.cross(look.board, WALL.from, [WALL.kerb, face], [-1, top(WALL.from) + 0.02], -1, 0x9c968a);
  kit.cross(look.board, WALL.to, [-15, face], [-1, top(WALL.to) + 0.02], 1, 0x9c968a);
  kit.cross(look.board, WALL.street, [WALL.kerb, face], [top(WALL.street) - 1.6, top(WALL.street)], 1, 0x9c968a);

  // Pipes on brackets.
  PIPES.h.forEach((h, k) => {
    for (const [u, v] of steps(PIPES.from, PIPES.to, 7.2)) round(kit, look.plain, [u, face + 0.15, h], [v, face + 0.15, h], k ? 0.05 : 0.075, k ? HUE.pipeDark : HUE.pipe, 8);
    for (const u of [PIPES.from, PIPES.to]) kit.box(look.plain, [u - 0.07, u + 0.07], [face, face + 0.24], [h - 0.1, h + 0.1], HUE.pipe);
  });
  for (let u = PIPES.from + 2; u < PIPES.to; u += 3.6) kit.box(look.plain, [u - 0.03, u + 0.03], [face, face + 0.24], [PIPES.h[0] - 0.12, PIPES.h[1] + 0.1], HUE.dark);
  yield;

  // The fence, with a gap at the head of the stairs.
  const gap = [EAST_STAIR.head, EAST_STAIR.gate];
  for (const [from, to] of [[WALL.from, gap[0]], [gap[1], WALL.street + 1]] as const) {
    for (const [u, v] of steps(from, to, 3)) {
      const o = face - 0.2;
      const [a, b] = [top(u) + 0.03, top(v) + 0.03];
      kit.on(look.mesh, 0x9a9f9e).quad(site.at(v, o, b), site.at(u, o, a), site.at(u, o, a + WALL.fence), site.at(v, o, b + WALL.fence));
      kit.bar(look.plain, [u, o, a + WALL.fence], [v, o, b + WALL.fence], 0.05, HUE.zinc);
      kit.box(look.plain, [v - 0.035, v + 0.035], [o - 0.035, o + 0.035], [b - 0.05, b + WALL.fence + 0.04], HUE.zinc);
    }
    kit.box(look.plain, [from - 0.035, from + 0.035], [face - 0.235, face - 0.165], [top(from) - 0.05, top(from) + WALL.fence + 0.04], HUE.zinc);
  }
  yield* meshes(kit, '22nd Street wall', [look.mesh, look.sheet]);
}

/** A picture on a wall that faces the tracks from the east: its left is towards San Francisco. */
export const turned = (q: [number, number, number, number]) => q;

/** Plants look at the ground this far to each side for its slope, grow up to this one, and begin this far below it, m */
const [LEAN, STEEP, SUNK] = [0.6, 1.6, 0.1];

/** Fennel, grass, ivy and broom on the western slope, and a little of it in the ditch, on the ground as it is drawn: `ground` is its height at a place of the route, if it is known. */
export function* slope(site: Site, look: Look, ground: (x: number, y: number) => number | null): Making {
  const r = random(22);
  const shapes = [0, 1, 2, 3].map((k) => {
    const g = new THREE.BufferGeometry();
    const [pos, normal, map] = [[], [], []] as number[][];
    for (const a of [0.3, 1.9]) {
      const [x, z] = [Math.cos(a) / 2, Math.sin(a) / 2];
      const [u0, u1] = [k / 4 + 0.004, (k + 1) / 4 - 0.004];
      for (const [s, h] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        pos.push(x * s, h, z * s); normal.push(0, 1, 0); map.push(s < 0 ? u0 : u1, h * 0.99);
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(map, 2));
    return g;
  });
  const size = [[1.5, 1.5], [1.3, 0.75], [1.9, 0.75], [1.9, 1.5]];
  const where: [THREE.Matrix4, number][][] = [[], [], [], []];
  const stairs = (u: number, o: number) => u > 61 && u < 76 && o < 24 || (u > 60 && u < 80 && Math.abs(u - o - 41) < 3);
  for (let n = 0; n < 2100; n++) {
    const [u, o] = [-118 + r() * 210, 16.6 + Math.pow(r(), 0.8) * 13.6];
    if (stairs(u, o) || COLUMNS.some((c) => Math.hypot(c.u - u, c.o - o) < c.r + 0.7)) continue;
    // Grass everywhere, ivy low and near the stairs, fennel and broom in groups.
    const groups = Math.sin(u * 0.19) + Math.sin(u * 0.07 + o * 0.5);
    const k = r() < 0.45 ? 1 : u > 40 ? 2 : groups > 0.5 ? (r() < 0.6 ? 0 : 3) : r() < 0.4 ? 2 : 1;
    const s = 0.7 + r() * 0.7;
    const [bright, turn] = [0.8 + r() * 0.35, r() * 6.3];
    // Its foot is on the ground over its whole width, so it leans with the slope. None grows on a wall, or where the ground is another square's.
    const [x, y] = site.flat(u, o);
    const [here, west, east, south, north] = [ground(x, y), ground(x - LEAN, y), ground(x + LEAN, y), ground(x, y - LEAN), ground(x, y + LEAN)];
    if (here === null) continue;
    const [dx, dy] = [((east ?? here) - (west ?? here)) / (2 * LEAN), ((north ?? here) - (south ?? here)) / (2 * LEAN)];
    if (Math.hypot(dx, dy) > STEEP) continue;
    const p = new THREE.Vector3(x, here - SUNK, -y);
    const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(size[k][0] * s, size[k][1] * s + SUNK, size[k][0] * s));
    for (const c of [0, 8]) m.elements[c + 1] = m.elements[c] * dx - m.elements[c + 2] * dy;
    where[k].push([m, site.shade(p) * bright]);
  }
  for (const [k, list] of where.entries()) {
    if (!list.length) continue;
    const m = new THREE.InstancedMesh(shapes[k], look.plants, list.length);
    list.forEach(([x, light], i) => { m.setMatrixAt(i, x); m.setColorAt(i, new THREE.Color(light, light, light)); });
    m.name = '22nd Street plants';
    m.receiveShadow = true;
    m.computeBoundingSphere();
    Object.assign(m.userData, { reach: 1250, centre: m.boundingSphere!.center.clone() });
    yield m;
  }
}
