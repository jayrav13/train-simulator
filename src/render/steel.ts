import * as THREE from 'three';
import type { Steel } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import type { Square } from './world-file';

/** Room above the rails inside a lift span, and below the beams that carry the wires between arches, m, as in tools/route/scenery.py */
const TRUSS = 9;
/** Panels along a lift span, and pieces along an arch */
const [PANELS, PIECES] = [9, 28];
/** The deck is this far below the rails, m */
const DECK = 0.9;

/** The landmark bridges: arches with their hangers, and lift spans between towers. */
export function steel(): (square: Square) => Making {
  const pale = new THREE.MeshStandardMaterial({ color: 0xa9adab, roughness: 0.7, metalness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4a4b47, roughness: 0.85, metalness: 0.25 });
  const stone = new THREE.MeshStandardMaterial({ color: 0x8d8a83, roughness: 0.95, side: THREE.DoubleSide });
  return function* (square) {
    for (const t of square.steel ?? []) {
      const [frame, weights] = [new Builder(), new Builder()];
      if (t.kind === 'arch') arch(frame, t);
      else lift(frame, weights, t);
      yield frame.mesh(t.kind === 'arch' ? pale : dark);
      if (!weights.empty) yield weights.mesh(stone);
    }
  };
}

/** A place on the bridge: how far along the span (0 to 1, and metres more), how far left of its middle, and above the rails. */
function placer({ ends: [[ax, ay, az], [bx, by, bz]] }: Steel) {
  const length = Math.hypot(bx - ax, by - ay);
  const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
  const at = (u: number, side: number, up: number, more = 0) => toScene(
    ax + (bx - ax) * u + dx * more - dy * side, ay + (by - ay) * u + dy * more + dx * side, az + (bz - az) * u + up);
  return { at, length };
}

/** A square bar from one point to another. */
function bar(b: Builder, p: THREE.Vector3, q: THREE.Vector3, wide: number, deep = wide) {
  const d = q.clone().sub(p).normalize();
  const side = new THREE.Vector3(d.z, 0, -d.x);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize().multiplyScalar(wide / 2);
  const up = d.clone().cross(side).normalize().multiplyScalar(deep / 2);
  const ring = (c: THREE.Vector3) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => c.clone().addScaledVector(side, i).addScaledVector(up, j));
  b.box(ring(p), ring(q));
}

function arch(b: Builder, t: Steel) {
  const { at } = placer(t);
  const rise = (u: number) => (t.high + DECK) * 4 * u * (1 - u) - DECK;
  for (const side of [-t.half, t.half]) {
    bar(b, at(0, side, -DECK), at(1, side, -DECK), 0.9, 1.5);
    for (let i = 0; i < PIECES; i++) bar(b, at(i / PIECES, side, rise(i / PIECES)), at((i + 1) / PIECES, side, rise((i + 1) / PIECES)), 1.1, 1.3);
    // Hangers lean both ways and cross each other, as in a net.
    for (let i = 3; i < PIECES - 2; i++) {
      const u = i / PIECES;
      for (const lean of [-0.055, 0.055]) {
        const foot = u + lean * (rise(u) / t.high) * 1.6;
        if (foot > 0.03 && foot < 0.97) bar(b, at(foot, side, -DECK), at(u, side, rise(u)), 0.11);
      }
    }
  }
  // Beams between the two arches, wherever trains and wires have room below
  for (let i = 0; i <= PIECES; i += 3) {
    const u = (i + 0.5) / PIECES;
    if (rise(u) > 12) bar(b, at(u, -t.half, rise(u)), at(u, t.half, rise(u)), 0.7);
  }
  for (const u of t.beams ?? []) bar(b, at(u, -t.half, TRUSS), at(u, t.half, TRUSS), 0.45);
}

function lift(b: Builder, weights: Builder, t: Steel) {
  const { at } = placer(t);
  const sides = [-t.half, t.half];
  for (const side of sides) {
    bar(b, at(0, side, -DECK), at(1, side, -DECK), 0.6, 1);
    bar(b, at(0, side, TRUSS), at(1, side, TRUSS), 0.55);
    for (let i = 0; i <= PANELS; i++) {
      bar(b, at(i / PANELS, side, -DECK), at(i / PANELS, side, TRUSS), 0.4);
      // Diagonals fall towards the middle from both ends.
      if (i < PANELS) {
        const [from, to] = i < PANELS / 2 ? [TRUSS, -DECK] : [-DECK, TRUSS];
        bar(b, at(i / PANELS, side, from), at((i + 1) / PANELS, side, to), 0.35);
      }
    }
  }
  for (let i = 0; i <= PANELS; i++) {
    bar(b, at(i / PANELS, -t.half, TRUSS), at(i / PANELS, t.half, TRUSS), 0.4);
    if (i < PANELS) bar(b, at(i / PANELS, i % 2 ? -t.half : t.half, TRUSS), at((i + 1) / PANELS, i % 2 ? t.half : -t.half, TRUSS), 0.25);
  }
  // A tower stands beyond each end, and holds the span's counterweight at its top while the span is down.
  for (const [end, away] of [[0, -1], [1, 1]]) {
    const [near, far] = [away * 1, away * 9];
    const levels = Array.from({ length: 5 }, (_, i) => TRUSS + 1.5 + ((t.high - TRUSS - 1.5) * i) / 4);
    for (const side of sides) for (const k of [near, far]) bar(b, at(end, side, -DECK - 1, k), at(end, side, t.high, k), 0.8);
    levels.forEach((h, i) => {
      for (const k of [near, far]) bar(b, at(end, -t.half, h, k), at(end, t.half, h, k), 0.5);
      for (const side of sides) bar(b, at(end, side, h, near), at(end, side, h, far), 0.5);
      if (!i) return;
      const low = levels[i - 1];
      for (const [p, q] of [[near, far], [far, near]]) for (const side of sides) bar(b, at(end, side, low, p), at(end, side, h, q), 0.28);
      for (const k of [near, far]) for (const s of [-1, 1]) bar(b, at(end, s * t.half, low, k), at(end, -s * t.half, h, k), 0.28);
    });
    // The wheels at the top, and the cables down to the span
    for (const side of sides) {
      bar(b, at(end, side, t.high + 1.4, near - away * 1.6), at(end, side, t.high + 1.4, far), 0.9, 2.6);
      for (const k of [-0.3, 0.3]) bar(b, at(end, side + k, TRUSS, -away * 0.6), at(end, side + k, t.high + 1.4, -away * 0.6), 0.12);
    }
    const box = (h: number) => [[-1, near + away * 2], [1, near + away * 2], [1, far - away * 1.5], [-1, far - away * 1.5]].map(([s, k]) => at(end, s * (t.half - 1.2), h, k));
    const [low, high] = [box(t.high - 9), box(t.high - 2)];
    weights.box(away > 0 ? low.reverse() : low, away > 0 ? high.reverse() : high);
  }
}
