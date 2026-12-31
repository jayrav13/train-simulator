import * as THREE from 'three';
import type { Making } from '../../geometry';
import { random } from '../../textures';
import { BAY, FRAMES, Kit, type Frame } from './frame';
import type { Look } from './look';
import { BOARDS, TRACKS } from './pictures';
import { H, UPPER, section } from './plan';
import { TOP } from './platforms';

/** Where a board is on the picture of all signs, as the corners of a face want it. */
const uv = ([x, y, w, h]: readonly number[]): [number, number, number, number] => [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512];

/** The lettering of a board stands this far from its middle, m: clear of its case, or the two flicker from afar */
const PROUD = 0.06;

/** Frames at which the station's name hangs across the platforms: every fourth, and so just ahead of where a train stops either way. */
export const NAMED = FRAMES.filter((_, k) => k % 4 === 0);

/** The lamps, the light they throw on the floor, and the boards with the station's name and the numbers of the tracks. */
export function* fittings(f: Frame, look: Look): Making {
  const kit = new Kit(f);
  const r = random(1935);
  const lamps: { at: THREE.Matrix4; floor: THREE.Matrix4; colour: THREE.Color }[] = [];
  const warm = new THREE.Color(1, 0.88, 0.66);
  const lamp = (s: number, o: number, h: number) => {
    const v = r();
    // Most burn warm; some were changed for whiter ones; a few are out.
    const colour = v < 0.06 ? new THREE.Color(0.05, 0.05, 0.05) : v < 0.2 ? new THREE.Color(0.85, 0.93, 1) : warm.clone().multiplyScalar(0.8 + 0.2 * r());
    lamps.push({ at: f.place(s, o, h), floor: f.place(s, o, TOP + 0.03).multiply(new THREE.Matrix4().makeScale(8.5, 1, 8.5)), colour });
  };

  /** A board across a platform, read from both ends of the hall, hung from above by two rods. */
  const across = (s: number, o: [number, number], h: [number, number], from: number, board: readonly number[]) => {
    for (const front of [1, -1] as const) kit.cross(look.signs, s + front * PROUD, o, h, front, uv(board));
    kit.box(look.paint, [s - 0.04, s + 0.04], [o[0] - 0.03, o[1] + 0.03], [h[0] - 0.03, h[1] + 0.03], 2, 0x8a8c88);
    for (const x of [o[0] + 0.25, o[1] - 0.25]) kit.box(look.paint, [s - 0.02, s + 0.02], [x - 0.02, x + 0.02], [h[1], from], 2, 0x55574f);
  };
  /** A board along a platform, read from the trains on both sides. */
  const along = (s: [number, number], o: number, h: [number, number], from: number, board: readonly number[]) => {
    for (const front of [1, -1] as const) kit.wall(look.signs, s, o + front * PROUD, h, front, uv(board));
    kit.box(look.paint, [s[0] - 0.03, s[1] + 0.03], [o - 0.04, o + 0.04], [h[0] - 0.03, h[1] + 0.03], 2, 0x8a8c88);
    for (const x of [s[0] + 0.3, s[1] - 0.3]) kit.box(look.paint, [x - 0.02, x + 0.02], [o - 0.02, o + 0.02], [h[1], from], 2, 0x55574f);
  };
  const track = (name: string) => BOARDS.track(TRACKS.indexOf(name));

  for (const [k, s] of FRAMES.entries()) {
    const c = section(f, s);
    for (const at of [s, s + BAY / 2]) {
      const m = section(f, at);
      // On the outer side of each pair of columns, over the edge of the platform.
      for (const [middle, row] of [[m.b, m.rows.b], [m.d, m.rows.d]] as const) for (const o of row) lamp(at, o + (o > middle ? 0.6 : -0.6), H.beam - 0.75);
      lamp(at, m.rows.a - 0.6, H.beam - 0.75);
      lamp(at, m.rows.e + 0.6, H.beam - 0.75);
      // Under Platform H the ceiling is low, and the lamps sit close to it.
      for (const o of [UPPER.east + 2.6, UPPER.west - 2.6]) lamp(at + 2, o, H.under - 0.62);
    }
    if (k % 4 === 0) {
      // The name, over platforms C and D beside the tracks the trains of the simulator use, and over the others further off.
      across(s, [UPPER.columns[1] - 4.4, UPPER.columns[1] - 0.2], [3.45, 4.07], H.under, BOARDS.name);
      across(s, [c.t[3] + 1.85, c.t[3] + 6.05], [3.75, 4.37], H.beam, BOARDS.name);
      across(s, [c.rows.e - 0.4, c.rows.e + 3.8], [3.75, 4.37], H.beam, BOARDS.name);
      // Platform B is narrower towards the south, and so is the board there: a train passes on track 1.
      const from = Math.max(c.rows.b[0] - 4.3, c.t[1] + 1.85);
      across(s, [from, c.rows.b[0] - 0.1], [4.37 - (0.62 * (c.rows.b[0] - 0.1 - from)) / 4.2, 4.37], H.beam, BOARDS.name);
      // And the number of each track at the edge it belongs to.
      const plate = (o: number, name: string, from: number, h = 3.75) => across(s + 0.5, [o - 0.31, o + 0.31], [h, h + 0.62], from, track(name));
      plate(UPPER.west + 0.55, '2', H.under, 2.75);
      plate(c.t[3] + 2.2, '3', H.beam, 3.05);
      plate(c.t[4] - 2.2, '4', H.beam);
      plate(c.t[5] + 2.2, '5', H.beam);
      plate(c.t[1] + 2.2, '1', H.beam);
      plate(c.t.A - 2.2, 'A', H.beam);
    }
    if (k % 4 === 2 && s < 110) {
      // Between them, the name again along the platform, for those who look out of a window.
      const m = section(f, s + BAY / 2);
      along([s + 2.1, s + 5.9], UPPER.columns[1], [3.5, 4.06], H.under - 0.5, BOARDS.name);
      along([s + 2.1, s + 5.9], m.rows.d[0], [3.9, 4.46], H.beam, BOARDS.name);
    }
    if (k % 8 === 7) yield;
  }
  yield* kit.meshes(() => false);

  const shade = new THREE.CylinderGeometry(0.11, 0.11, 0.42, 8, 1).translate(0, 0.29, 0);
  const stem = new THREE.CylinderGeometry(0.015, 0.015, 0.4, 4, 1, true).translate(0, 0.7, 0);
  const glass = new THREE.InstancedMesh(shade, look.lamp, lamps.length);
  const stems = new THREE.InstancedMesh(stem, look.dark, lamps.length);
  const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(flat, look.pool, lamps.length);
  lamps.forEach(({ at, floor, colour }, i) => {
    glass.setMatrixAt(i, at);
    stems.setMatrixAt(i, at);
    glass.setColorAt(i, colour.clone().multiplyScalar(colour.r < 0.1 ? 1 : 2.6));
    pools.setMatrixAt(i, floor);
    pools.setColorAt(i, colour.clone().multiplyScalar(colour.r < 0.1 ? 0 : 0.2));
  });
  for (const m of [glass, stems, pools]) {
    m.computeBoundingSphere();
    yield m;
  }
}
