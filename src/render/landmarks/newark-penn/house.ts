import * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, type Frame, type P } from './frame';
import type { Look } from './look';
import { EAST, H, HOUSE, STREET, WEST } from './plan';

/** The front in five parts, from north to south: end, arch, middle, arch, end. The Gateway walkway fixes where the north arch is. */
const ARCH = 15;
export const ARCHES = { north: -2.5, south: -42 };
/** The two arches stand forward of the wall by this much, m */
const FORWARD = 0.9;
/** The picture of a bay, and of an arch, reaches from here up */
const BASE = -4.3;

/**
 * The station house of 1935: grey limestone on a foot of pink granite, windows 9 m tall, and two round arches,
 * the south one with the clock and the north one with the sun. Returns the hands of the clock, to be set to the time.
 */
export function* house(f: Frame, look: Look, hands: THREE.Object3D[]): Making {
  const kit = new Kit(f);
  const { from, to, front } = HOUSE;
  const top = H.house;
  // The front, between and beside the arches: bays of 5 m, each with a tall window.
  const parts: [number, number][] = [[from, ARCHES.south - ARCH / 2], [ARCHES.south + ARCH / 2, ARCHES.north - ARCH / 2], [ARCHES.north + ARCH / 2, to]];
  for (const [a, b] of parts) {
    const bays = Math.round((b - a) / 5);
    kit.wall(look.facade, [a, b], front, [BASE, top], 1, [bays, 0, 0, 1]);
    kit.wall(look.stone, [a, b], front, [H.foot, BASE], 1, [0, 0, (b - a) / 4.8, 1]);
  }
  kit.wall(look.frieze, [parts[1][0] + 0.5, parts[1][1] - 0.5], front + 0.03, [top - 2.05, top - 0.75], 1, [0, 0, 1, 1]);
  yield;
  for (const [name, at] of Object.entries(ARCHES)) {
    const [a, b] = [at - ARCH / 2, at + ARCH / 2];
    const o = front + FORWARD;
    const material = name === 'south' ? look.archClock : look.archSun;
    // The picture is 22.5 m high; the gable takes its top 1.9 m.
    const v = (h: number) => (h - BASE) / 22.5;
    kit.wall(material, [a, b], o, [BASE, top], 1, [0, 0, 1, v(top)]);
    kit.tri(material, [b, o, top], [a, o, top], [at, o, H.gable], [0, v(top), 1, v(top), 0.5, v(H.gable)]);
    kit.wall(look.stone, [a, b], o, [H.foot, BASE], 1, [0, 0, 3, 1]);
    for (const [s, face] of [[a, -1], [b, 1]] as const) kit.cross(look.stone, s, [front, o], [H.foot, top], face, [0, 0, 0.2, 4]);
    // Its roof, sloping back from the gable.
    for (const [s0, s1] of [[a, at], [at, b]]) {
      const [h0, h1] = [s0 === a ? top : H.gable, s1 === b ? top : H.gable];
      kit.quad(look.tar, [s0, front - 3, h0], [s1, front - 3, h1], [s1, o, h1], [s0, o, h0], [0, 0, 1, 0.5]);
    }
    yield;
  }
  // The ends, the back above the roof of the hall, and the roof.
  for (const [s, face] of [[from, -1], [to, 1]] as const) {
    const o: [number, number] = [WEST(s), front];
    const bays = Math.round((o[1] - o[0]) / 5);
    kit.cross(look.facade, s, o, [BASE, top], face, [0, 0, bays, 1]);
    kit.cross(look.stone, s, o, [H.foot, BASE], face, [0, 0, 4, 1]);
  }
  for (let s = from; s < to - 0.1; s += 7.475) {
    const next = s + 7.475;
    kit.wall(look.stone, [s, next], [WEST(s), WEST(next)], [H.parapet, top], -1, [s / 4.8, 0, next / 4.8, 3]);
    kit.floor(look.tar, [s, next], [WEST(s), front, WEST(next), front], top - 0.5, 1, [s / 8, 0, next / 8, 2.5]);
    // A parapet around the roof.
    kit.wall(look.stone, [s, next], front - 0.4, [top - 0.5, top], -1, [0, 0, 1.5, 0.2]);
    kit.floor(look.stone, [s, next], [front - 0.4, front], top, 1, [0, 0, 1.5, 0.1]);
  }
  yield;
  // The flat awnings of aluminum over the doors, and the walkway of glass and metal from Gateway that
  // has gone through the upper half of the north arch since 1972.
  for (const at of Object.values(ARCHES)) kit.box(look.metal, [at - 5.2, at + 5.2], [front + FORWARD, front + FORWARD + 3.2], [0.55, 0.85], 3);
  const walk: [P, P] = [[ARCHES.north, front + FORWARD, 2.2], [ARCHES.north, front + 36, 2.2]];
  kit.box(look.metal, [walk[0][0] - 2.6, walk[0][0] + 2.6], [walk[0][1], walk[1][1]], [1.9, 2.3], 3);
  kit.box(look.metal, [walk[0][0] - 2.6, walk[0][0] + 2.6], [walk[0][1], walk[1][1]], [5.3, 5.6], 3);
  for (const side of [-1, 1] as const) {
    kit.cross(look.glassAbove, ARCHES.north + side * 2.55, [walk[0][1], walk[1][1]], [2.3, 5.3], side, [0, 0, 9, 1.5]);
  }
  for (let o = front + 5; o < front + 36; o += 9) kit.box(look.metal, [ARCHES.north - 0.3, ARCHES.north + 0.3], [o, o + 0.6], [H.foot, 1.9], 3);
  yield* kit.meshes();

  // The hands of the clock in the south gable.
  const face = f.place(ARCHES.south, front + FORWARD + 0.06, 13.15);
  for (const [length, wide] of [[0.78, 0.11], [1.12, 0.08]]) {
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.03, length, wide).translate(0, length / 2 - 0.12, 0), look.dark);
    hand.userData.face = face;
    hands.push(hand);
    yield hand;
  }
}

/** Put the hands of the clock at the time of day. */
export function setClock(hands: THREE.Object3D[], hours: number, minutes: number) {
  [((hours % 12) + minutes / 60) / 12, minutes / 60].forEach((turn, i) => {
    const hand = hands[i];
    // Seen from the street, the hands turn about the line across the hall, to the right from 12.
    hand.matrix.copy(hand.userData.face as THREE.Matrix4).multiply(new THREE.Matrix4().makeRotationX(-turn * 2 * Math.PI));
    hand.matrixWorldNeedsUpdate = true;
  });
}

/** Where the hall is a bridge over a street: the middle of each arch along the hall, on the city side and the Ironbound side. */
export const PORTALS = { west: [-117.5, 75], east: [-83, 80] };

/** The street arches of Market Street and Raymond Boulevard: stone fronts that stand a little forward of the brick. */
export function* portals(f: Frame, look: Look): Making {
  const kit = new Kit(f);
  for (const side of [1, -1] as const) {
    const [line, street] = side > 0 ? [WEST, STREET.west] : [EAST, STREET.east];
    for (const at of side > 0 ? PORTALS.west : PORTALS.east) {
      const [a, b] = [at - 12, at + 12];
      const [h0, h1] = [street(at) - 2.4, street(at) + 9.6];
      // In three pieces, so that it follows the bend of the wall.
      for (let i = 0; i < 3; i++) {
        const s: [number, number] = [a + i * 8, a + i * 8 + 8];
        const u = side > 0 ? [1 - (i + 1) / 3, 1 - i / 3] : [i / 3, (i + 1) / 3];
        kit.wall(look.portal, s, [line(s[0]) + side * 0.35, line(s[1]) + side * 0.35], [h0, h1], side, side > 0 ? [u[0], 0, u[1], 1] : [u[1], 0, u[0], 1]);
        kit.floor(look.stone, s, side > 0 ? [line(s[0]), line(s[0]) + 0.35, line(s[1]), line(s[1]) + 0.35] : [line(s[0]) - 0.35, line(s[0]), line(s[1]) - 0.35, line(s[1])], h1, 1, [0, 0, 2, 0.1]);
      }
      for (const [s, face] of [[a, -1], [b, 1]] as const) {
        const o: [number, number] = side > 0 ? [line(s), line(s) + 0.35] : [line(s) - 0.35, line(s)];
        kit.cross(look.stone, s, o, [h0, h1], face, [0, 0, 0.1, 2.5]);
      }
    }
    yield;
  }
  yield* kit.meshes();
}
