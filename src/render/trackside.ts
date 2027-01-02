import * as THREE from 'three';
import type { Lid } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import { concrete } from './textures';
import type { Square } from './world-file';

/** Thickness of a low wall, and of the roof and the outer walls of a tunnel, m */
const [THIN, THICK] = [0.2, 0.6];
/** So far in one can look, in pieces between two sections of 5 m */
const HOLLOW = 3;
/** The frame around a mouth: how far it stands out from the walls and the roof, how deep it is, and how far it comes down below the roof, m */
const [OUT, DEEP, HEAD] = [0.3, 1, 0.35];
/** It gets darker inside by thin veils, one every so many metres, each of which takes this share of the light: walls, ceiling and tracks alike */
const [VEIL, SHADE] = [1, 0.15];

/** What belongs to other railways beside the line (`tools/route/railways.py`): low walls along their tracks, and the roofs of their tunnels where those rise above the land. */
export function trackside(): (square: Square) => Making {
  const map = concrete();
  const stone = new THREE.MeshStandardMaterial({ map, color: 0xbab4a7, roughness: 0.95, vertexColors: true });
  // Neither sun nor sky reaches these walls: what light they have comes in at the mouth.
  const lining = new THREE.MeshBasicMaterial({ map, color: 0x98917f, vertexColors: true });
  const veil = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: SHADE, depthWrite: false, fog: false });
  return function* (square) {
    const [light, inside, dark] = [new Builder(), new Builder(), new Builder()];
    for (const t of square.lids ?? []) lid(t, light, inside, dark);
    for (const [n, w] of (square.barriers ?? []).entries()) {
      if (n % 20 === 19) yield;
      for (let i = 1; i < w.length; i++) {
        const [a, b] = [w[i - 1], w[i]];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (long < 0.01) continue;
        const [ox, oy] = [(-(b[1] - a[1]) / long) * (THIN / 2), ((b[0] - a[0]) / long) * (THIN / 2)];
        const ring = (h: 2 | 3) => [toScene(a[0] - ox, a[1] - oy, a[h]), toScene(b[0] - ox, b[1] - oy, b[h]), toScene(b[0] + ox, b[1] + oy, b[h]), toScene(a[0] + ox, a[1] + oy, a[h])];
        light.box(ring(2), ring(3));
      }
    }
    if (!light.empty) yield light.mesh(stone);
    if (!inside.empty) yield inside.mesh(lining, false);
    if (!dark.empty) yield dark.mesh(veil, false);
  };
}

/** A long box that sinks into the land, with a frame around its mouth, and inside the first metres of walls and ceiling. */
function lid(t: Lid, light: Builder, inside: Builder, dark: Builder) {
  /** A place of a section: `u` from its left edge to its right one, `h` below the top, or at the foot */
  const at = ([lx, ly, rx, ry, top, foot]: Lid[number], u: number, h: number | null) => toScene(lx + (rx - lx) * u, ly + (ry - ly) * u, h === null ? foot : top - h);
  const wide = Math.hypot(t[0][0] - t[0][2], t[0][1] - t[0][3]);
  const edge = THICK / wide;
  let run = 0;
  for (let i = 1; i < t.length; i++) {
    const [a, b] = [t[i - 1], t[i]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const next = run + long;
    const along = [run / 3, next / 3];
    light.quad(at(a, 1, 0), at(b, 1, 0), at(b, 0, 0), at(a, 0, 0), [along[0], 0, along[1], wide / 3]);
    light.quad(at(b, 0, null), at(a, 0, null), at(a, 0, 0), at(b, 0, 0), [along[1], 0, along[0], (a[4] - a[5]) / 3]);
    light.quad(at(a, 1, null), at(b, 1, null), at(b, 1, 0), at(a, 1, 0), [along[0], 0, along[1], (a[4] - a[5]) / 3]);
    if (i <= HOLLOW) {
      const tall = (a[4] - a[5]) / 3;
      inside.quad(at(a, 1 - edge, THICK), at(a, edge, THICK), at(b, edge, THICK), at(b, 1 - edge, THICK), [0, along[0], wide / 3, along[1]]);
      inside.quad(at(a, edge, null), at(b, edge, null), at(b, edge, THICK), at(a, edge, THICK), [along[0], 0, along[1], tall]);
      inside.quad(at(b, 1 - edge, null), at(a, 1 - edge, null), at(a, 1 - edge, THICK), at(b, 1 - edge, THICK), [along[1], 0, along[0], tall]);
      for (let v = VEIL; v < long - 0.1; v += VEIL) {
        const q = a.map((k, j) => k + ((b[j] - k) * v) / long) as Lid[number];
        dark.quad(at(q, edge, null), at(q, 1 - edge, null), at(q, 1 - edge, THICK), at(q, edge, THICK));
      }
    }
    if (i === HOLLOW) {
      inside.tint.setScalar(0.2);
      inside.quad(at(b, edge, null), at(b, 1 - edge, null), at(b, 1 - edge, THICK), at(b, edge, THICK));
      inside.tint.setScalar(1);
    }
    run = next;
  }
  frame(t, wide, light);
}

/** Posts at both sides of a mouth and a beam over it, which stand out from the walls and the roof behind them, and a coping on top. */
function frame([a, b]: Lid, wide: number, light: Builder) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const [nx, ny] = [(a[2] - a[0]) / wide, (a[3] - a[1]) / wide];
  /** A block from `l` to `r` metres across from the left edge, and from `o` metres before the mouth to `i` behind it */
  const block = (l: number, r: number, o: number, i: number, foot: number, top: number) => {
    const ring = (z: number) => [[l, -o], [r, -o], [r, i], [l, i]].map(([u, v]) => toScene(a[0] + nx * u + dx * v, a[1] + ny * u + dy * v, z));
    light.box(ring(foot), ring(top));
  };
  const [foot, top] = [a[5], a[4]];
  block(-OUT, THICK, OUT, DEEP, foot, top - THICK - HEAD);
  block(wide - THICK, wide + OUT, OUT, DEEP, foot, top - THICK - HEAD);
  block(-OUT, wide + OUT, OUT, DEEP, top - THICK - HEAD, top + OUT);
  block(-OUT - 0.1, wide + OUT + 0.1, OUT + 0.1, DEEP + 0.1, top + OUT, top + OUT + 0.15);
}
