import * as THREE from 'three';
import type { Making } from '../../geometry';
import { random } from '../../textures';
import { Kit, meshes, round, type P } from '../san-francisco/kit';
import { steps } from './cut';
import { HUE, type Look } from './look';
import { at, BRIDGE, EAST_STAIR, MOUTH, PUMPS, STREET, TOP, WALL, WEST_STAIR } from './plan';
import { uv } from './sheet';
import type { Site } from './site';

const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A point beside a way from a to b: so far to its left, and higher */
function beside(a: P, b: P, t: number, left: number, up: number): P {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const p = mix(a, b, t);
  return [p[0] - ((b[1] - a[1]) / l) * left, p[1] + ((b[0] - a[0]) / l) * left, p[2] + up];
}

/** One flight, or a landing if it is level: treads with yellow edges between two beams, and a rail on each side. */
function flight(kit: Kit, look: Look, a: P, b: P, half: number, rails: (-1 | 1)[] = [-1, 1]) {
  const rise = b[2] - a[2];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const count = Math.round(rise / 0.176);
  if (count > 0) for (let i = 0; i < count; i++) {
    // The last tread is the landing.
    const t = (i + 0.5) / count;
    const h = a[2] + (rise * (i + 1)) / count - 0.02;
    const level = (left: number, back: number): P => { const p = beside(a, b, t + back / long, left, 0); return [p[0], p[1], h]; };
    kit.bar(look.plain, level(-half, 0), level(half, 0), 0.3, HUE.black, 0.04);
    kit.bar(look.plain, level(-half + 0.02, -0.14), level(half - 0.02, -0.14), 0.05, HUE.yellow, 0.055);
  } else kit.bar(look.plain, mix(a, b, 0), mix(a, b, 1), half * 2, HUE.black, 0.06);
  for (const s of [-1, 1] as const) kit.bar(look.plain, beside(a, b, 0, s * (half + 0.03), -0.06), beside(a, b, 1, s * (half + 0.03), -0.06), 0.06, HUE.black, 0.3);
  for (const s of rails) {
    for (const h of [0.95, 0.62, 0.32]) kit.bar(look.plain, beside(a, b, 0, s * (half + 0.03), h), beside(a, b, 1, s * (half + 0.03), h), h > 0.9 ? 0.05 : 0.025, HUE.black);
    const posts = Math.max(Math.round(long / 1.3), 1);
    for (let i = 0; i <= posts; i++) { const p = beside(a, b, i / posts, s * (half + 0.03), 0); kit.box(look.plain, [p[0] - 0.025, p[0] + 0.025], [p[1] - 0.025, p[1] + 0.025], [p[2] - 0.1, p[2] + 0.97], HUE.black); }
  }
}

/** A leg of steel on a round footing of concrete */
function leg(kit: Kit, look: Look, [u, o, h]: P, ground: number) {
  kit.box(look.plain, [u - 0.08, u + 0.08], [o - 0.08, o + 0.08], [ground - 0.5, h - 0.05], HUE.black);
  round(kit, look.slab, [u, o, ground - 1.6], [u, o, ground + 0.35], 0.3, 0xb8b4a8, 12);
  kit.flat(look.slab, Array.from({ length: 12 }, (_, i): [number, number] => [u + Math.cos(i / 12 * 6.2832) * 0.3, o + Math.sin(i / 12 * 6.2832) * 0.3]), ground + 0.35, 0xb8b4a8);
}

/** Both stairs, the shed for the pumps, and the red fence above the western ones. */
export function* stairs(site: Site, look: Look): Making {
  const kit = new Kit(site.at, site.shade);
  {
    const { o, half, foot, landing: [l0, l1], head, gate } = EAST_STAIR;
    const top = at(STREET, gate) + 0.03;
    const mid = TOP + (top - TOP) / 2;
    flight(kit, look, [foot, o, TOP], [l0, o, mid], half);
    flight(kit, look, [l0, o, mid], [l1, o, mid], half);
    flight(kit, look, [l1, o, mid], [head, o, top], half);
    flight(kit, look, [head, o, top], [gate, o, top], half, [1]);
    // From there through the gate, over the wall.
    kit.box(look.plain, [head + 0.05, gate - 0.05], [WALL.face - 0.4, o - half], [top - 0.05, top + 0.012], HUE.black);
    for (const h of [0.95, 0.62, 0.32]) kit.bar(look.plain, [gate, o - half, top + h], [gate, o + half, top + h], 0.04, HUE.black);
    for (const u of [l0 + 0.1, l1 - 0.1, head + 0.1, gate - 0.1]) kit.box(look.plain, [u - 0.06, u + 0.06], [o + half - 0.09, o + half + 0.03], [0, u < l1 ? mid : top], HUE.black);
  }
  yield;
  {
    const { half, foot, landing: [l0, l1], rest: [r0, r1], head, end, h } = WEST_STAIR;
    const p = ([u, o]: readonly [number, number], z: number): P => [u, o, z];
    flight(kit, look, p(foot, h[0] + 0.025), p(l0, h[1]), half);
    flight(kit, look, p(l0, h[1]), p(l1, h[1]), half, [1]);
    // The corner where it turns is filled by a plate, and its outer side has a rail.
    const corner: [number, number][] = [[l1[0] - half, l1[1] - 0.4], [l1[0] + half, l1[1] - 0.4], [l1[0] + half + 0.9, l1[1] + 0.3], [l1[0] + 0.9, l1[1] + 2.3], [l1[0] - half, l1[1] + 1]];
    kit.flat(look.plain, corner, h[1] + 0.035, HUE.black);
    // Its edge and its underside, which `flat` would turn to face up.
    const [over, under] = [h[1] + 0.035, h[1] - 0.03].map((z) => corner.map(([u, o]) => site.at(u, o, z)));
    const dark = kit.on(look.plain, HUE.black);
    under.forEach((v, i) => {
      const j = (i + 1) % under.length;
      dark.quad(v, under[j], over[j], over[i]);
      if (i > 1) dark.tri(under[0], v, under[i - 1]);
    });
    for (const z of [0.95, 0.62, 0.32]) { kit.bar(look.plain, [l1[0] - half, l1[1], h[1] + z], [l1[0] - half, l1[1] + 1, h[1] + z], 0.04, HUE.black); kit.bar(look.plain, [l1[0] - half, l1[1] + 1, h[1] + z], [l1[0] + 0.9, l1[1] + 2.3, h[1] + z], 0.04, HUE.black); }
    const turn: P = [l1[0] + 1.3, l1[1] + 1.3, h[1]];
    flight(kit, look, turn, p(r0, h[2]), half);
    flight(kit, look, p(r0, h[2]), p(r1, h[2]), half);
    flight(kit, look, p(r1, h[2]), p(head, h[3]), half);
    for (const [a, b] of [[0, 0.5], [0.5, 1]]) flight(kit, look, mix(p(head, h[3]), p(end, h[3]), a), mix(p(head, h[3]), p(end, h[3]), b), half);
    for (const [at3, ground] of [[p([l0[0] - 0.8, l0[1] + 0.3], h[1]), 0], [p([l0[0] + 0.8, l0[1] + 0.3], h[1]), 0], [p([l1[0] - 0.8, l1[1] + 0.6], h[1]), 1.2], [p(r0, h[2]), 2.3], [p(r1, h[2]), 2.9], [p(head, h[3]), 4.3], [p([72, 31], h[3]), 5.3]] as [P, number][]) leg(kit, look, at3, ground);
  }
  // Pickets, red and pointed, along the top of the slope.
  for (let u = 76.4; u < 89.5; u += 0.17) {
    kit.box(look.plain, [u, u + 0.09], [32.2, 32.24], [5.2, 7.55 + ((u * 7) % 1) * 0.04], HUE.red);
  }
  for (const h of [6.75, 7.3]) kit.box(look.plain, [76.3, 89.6], [32.24, 32.3], [h, h + 0.08], HUE.red);
  yield;

  {
    const { u, o, h } = PUMPS;
    kit.box(look.slab, [u[0] - 0.3, u[1] + 0.3], [o[0] - 0.3, o[1] + 0.3], [-1.4, TOP + 0.05], 0xb2aea2, 4);
    kit.box(look.plain, u as unknown as [number, number], o as unknown as [number, number], [TOP, h], 0x838a89);
    // Ribs on all four sides, and a flat roof that reaches over them.
    for (let a = u[0] + 0.1; a < u[1]; a += 0.28) for (const [b, c] of [[o[0] - 0.035, o[0]], [o[1], o[1] + 0.035]]) kit.box(look.plain, [a, a + 0.13], [b, c], [TOP + 0.06, h - 0.02], HUE.sheet);
    for (let b = o[0] + 0.1; b < o[1]; b += 0.28) for (const [a, c] of [[u[0] - 0.035, u[0]], [u[1], u[1] + 0.035]]) kit.box(look.plain, [a, c], [b, b + 0.13], [TOP + 0.06, h - 0.02], HUE.sheet);
    kit.box(look.plain, [u[0] - 0.15, u[1] + 0.15], [o[0] - 0.15, o[1] + 0.15], [h, h + 0.12], 0x767d7c);
    kit.box(look.plain, [u[0] + 1, u[0] + 2], [o[0] - 0.06, o[0] - 0.03], [TOP + 0.06, 2.3], 0x59615f);
    // Left here when the street changed its number, long ago.
    const lean = (a: number, z: number): P => [u[1] + 0.42 - (z - 0.25) * 0.36, a, z];
    kit.quad(look.sheet, lean(o[0] + 0.7, 0.28), lean(o[0] + 3.3, 0.28), lean(o[0] + 3.3, 0.85), lean(o[0] + 0.7, 0.85), 0xd8d4c8, uv('old'));
  }
  yield* meshes(kit, '22nd Street stairs', [look.sheet]);
}

/** What the map's bridge lacks: painted walls, and a fence that curves inwards at the top. */
export function* bridge(site: Site, look: Look): Making {
  // It lies at the edge of the shade, and the map's part of it knows of none.
  const kit = new Kit(site.at, (p) => 0.5 + 0.5 * site.shade(p));
  const r = random(2017);
  let next = 0;
  for (const [line, side] of [[BRIDGE.south, -1], [BRIDGE.north, 1]] as const) {
    const u = (o: number) => at(line, o) + side * 0.03;
    const p = (o: number, out: number, z: number) => site.up(u(o) + side * out, o, z);
    const sheetOf = (m: THREE.Material, a: number, b: number, out: number, z0: number, z1: number, tint: THREE.ColorRepresentation, picture: [number, number, number, number]) => {
      const on = kit.on(m, tint);
      if (side < 0) on.quad(p(b, out, z0), p(a, out, z0), p(a, out, z1), p(b, out, z1), picture);
      else on.quad(p(a, out, z0), p(b, out, z0), p(b, out, z1), p(a, out, z1), picture);
    };
    for (const [a, b] of steps(BRIDGE.from, BRIDGE.to, 5.2)) sheetOf(look.board, a, b, 0, BRIDGE.low, BRIDGE.wall, new THREE.Color(0.95, 0.93, 0.88), [a / 4, 0, b / 4, 0.5]);
    // Each begins past the end of the one before, as they lie in one plane.
    for (let from = BRIDGE.from + 0.5; from < BRIDGE.to - 3.6;) {
      const [o, w] = [from, 1.7 + r() * 1.1];
      from += w * 1.25 + 0.15 + r() * 1.3;
      if (r() < 0.45) { const v = 0.5 + r() * 0.4; sheetOf(look.board, o, o + w, 0.02, 14.5 + r() * 0.4, 15.7 + r() * 0.5, new THREE.Color().setRGB(v, v, v * 0.96).getHex(), [0, 0, 0.5, 0.3]); }
      sheetOf(look.sheet, o, o + w * 1.25, 0.04, 14.72, 14.72 + w * 0.6, 0xc4c1b9, uv('tags', { part: (next = (next + 3) % 8), of: 4, rows: 2 }));
    }
    // The fence on the map's wall goes on upwards, bent over the pavement.
    const arc = [[0.14, 0], [0.2, 0.3], [0.38, 0.55], [0.66, 0.7]] as const;
    for (const [a, b] of steps(BRIDGE.from, BRIDGE.to, 3.1)) for (let k = 1; k < arc.length; k++) {
      const [[i0, h0], [i1, h1]] = [arc[k - 1], arc[k]];
      kit.on(look.mesh, 0x8a908f).quad(p(a, -i0, BRIDGE.mesh + h0), p(b, -i0, BRIDGE.mesh + h0), p(b, -i1, BRIDGE.mesh + h1), p(a, -i1, BRIDGE.mesh + h1), [0.1, 0.1, 0.9, 0.3]);
      kit.on(look.plain, HUE.zinc).quad(p(a, -i0 - 0.02, BRIDGE.mesh + h0), p(a + 0.07, -i0 - 0.02, BRIDGE.mesh + h0), p(a + 0.07, -i1 - 0.02, BRIDGE.mesh + h1), p(a, -i1 - 0.02, BRIDGE.mesh + h1));
      kit.on(look.plain, HUE.zinc).quad(p(a + 0.07, -i0, BRIDGE.mesh + h0), p(a, -i0, BRIDGE.mesh + h0), p(a, -i1, BRIDGE.mesh + h1), p(a + 0.07, -i1, BRIDGE.mesh + h1));
    }
  }
  yield;

  // The eastern wall goes up to the bridge below it.
  const under = 6.5;
  const [u0, u1] = [95.1, 106.4];
  const pale = new THREE.Color(1.25, 1.22, 1.15);
  kit.wall(look.board, [u0, u1], WALL.face + 0.02, [at(STREET, 100) - 0.1, under], 1, pale);
  kit.cross(look.board, u0, [-15, WALL.face + 0.02], [at(STREET, 95) - 1, under], -1, pale);
  kit.cross(look.board, u1, [-15, WALL.face + 0.02], [at(STREET, 106) - 1, under], 1, pale);
  yield* meshes(kit, '22nd Street bridge', [look.mesh, look.sheet]);
}

/** The mouth of the tunnel to the north: an arch of rough blocks in a wall of pale brown stone. */
export function* mouth(site: Site, look: Look): Making {
  const { u, o, half, spring, crown, wide, top } = MOUTH;
  const kit = new Kit(site.at);
  const r = random(1905);
  const on = kit.on(look.stone, 0xb9b6b0);
  const face = (p: [number, number][], out: number): void => {
    for (let k = 2; k < p.length; k++) {
      const t = [p[0], p[k - 1], p[k]];
      on.tri(site.at(u - out, ...t[0]), site.at(u - out, ...t[1]), site.at(u - out, ...t[2]), t.flatMap(([a, h]) => [-a / 4, h / 2]));
    }
  };
  const N = 16;
  const arch = (a: number, more: number): [number, number] => [o + Math.cos(a) * (half + more), spring + Math.sin(a) * (crown - spring + more)];
  // The wall, from the arch up and beside it. Seen from the station, its right is in the east.
  for (let i = 0; i < N; i++) { const [p, q] = [arch((i / N) * Math.PI, 0.3), arch(((i + 1) / N) * Math.PI, 0.3)]; face([p, q, [q[0], top], [p[0], top]], 0.03); }
  for (const s of [-1, 1]) { const [a, b] = [o + s * half, o + s * wide].sort((x, y) => x - y); face([[a, -1.4], [b, -1.4], [b, top], [a, top]].reverse() as [number, number][], 0.03); }
  // The ring: each block stands out a little, none quite like the next.
  const block = (p: [number, number][], out: number, tint: number) => {
    const b = kit.on(look.stone, tint);
    const [front, back] = [p.map(([a, h]) => site.at(u - out, a, h)), p.map(([a, h]) => site.at(u, a, h))];
    b.quad(front[0], front[1], front[2], front[3], [0.02, 0.05, 0.22, 0.2]);
    front.forEach((v, i) => { const j = (i + 1) % 4; b.quad(front[j], v, back[i], back[j], [0.02, 0.05, 0.22, 0.1]); });
  };
  const COUNT = 21;
  const tone = () => { const v = 0.72 + r() * 0.4; return new THREE.Color().setRGB(v, v * 0.95, v * 0.84).getHex(); };
  for (let i = 0; i < COUNT; i++) {
    const [a, b] = [((i + 0.04) / COUNT) * Math.PI, ((i + 0.96) / COUNT) * Math.PI];
    const more = 0.9 + (i % 2) * 0.16;
    block([arch(a, 0.28), arch(b, 0.28), arch(b, more), arch(a, more)], 0.14 + r() * 0.07, tone());
  }
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) {
    const [low, high, more] = [-0.9 + k * 0.8 + 0.02, -0.9 + (k + 1) * 0.8 - 0.02, 0.62 + (k % 2) * 0.2];
    const [a, b] = [o + s * (half + 0.02), o + s * (half + more)].sort((x, y) => x - y);
    block([[b, low], [a, low], [a, high], [b, high]], 0.14 + r() * 0.07, tone());
  }
  kit.box(look.slab, [u - 0.16, u + 0.75], [o - wide, o + wide], [top, top + 0.35], 0x9f9887, 4);
  yield* meshes(kit, '22nd Street tunnel mouth');
}
