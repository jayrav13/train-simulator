import * as THREE from 'three';
import type { Lid } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import { concrete } from './textures';
import type { Square } from './world-file';

/** Thickness of a low wall, and of the roof and the outer walls of a tunnel, m */
const [THIN, THICK] = [0.2, 0.6];
/** So far behind its mouth a tunnel is dark, in pieces between two sections */
const HOLLOW = 3;

/** What belongs to other railways beside the line (`tools/route/railways.py`): low walls along their tracks, and the roofs of their tunnels where those rise above the land. */
export function trackside(): (square: Square) => Making {
  const stone = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xbab4a7, roughness: 0.95 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x0b0b0c, side: THREE.DoubleSide });
  return function* (square) {
    const [light, inside] = [new Builder(), new Builder()];
    for (const t of square.lids ?? []) lid(t, light, inside);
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
    if (!inside.empty) yield inside.mesh(dark, false);
  };
}

/** A long box that sinks into the land, open at its mouth, and black a little way in. */
function lid(t: Lid, light: Builder, inside: Builder) {
  /** A place of a section: `u` from its left edge to its right one, `h` below the top, or at the foot */
  const at = ([lx, ly, rx, ry, top, foot]: Lid[number], u: number, h: number | null) => toScene(lx + (rx - lx) * u, ly + (ry - ly) * u, h === null ? foot : top - h);
  const wide = Math.hypot(t[0][0] - t[0][2], t[0][1] - t[0][3]);
  const edge = THICK / wide;
  let run = 0;
  for (let i = 1; i < t.length; i++) {
    const [a, b] = [t[i - 1], t[i]];
    const next = run + Math.hypot(b[0] - a[0], b[1] - a[1]);
    const along = [run / 3, next / 3];
    light.quad(at(a, 1, 0), at(b, 1, 0), at(b, 0, 0), at(a, 0, 0), [along[0], 0, along[1], wide / 3]);
    light.quad(at(b, 0, null), at(a, 0, null), at(a, 0, 0), at(b, 0, 0), [along[1], 0, along[0], (a[4] - a[5]) / 3]);
    light.quad(at(a, 1, null), at(b, 1, null), at(b, 1, 0), at(a, 1, 0), [along[0], 0, along[1], (a[4] - a[5]) / 3]);
    if (i <= HOLLOW) {
      // The first piece still has some light.
      const to = i === 1 ? light : inside;
      to.tint.setScalar(i === 1 ? 0.45 : 1);
      to.quad(at(b, edge, THICK), at(b, 1 - edge, THICK), at(a, 1 - edge, THICK), at(a, edge, THICK));
      to.quad(at(a, edge, null), at(b, edge, null), at(b, edge, THICK), at(a, edge, THICK));
      to.quad(at(b, 1 - edge, null), at(a, 1 - edge, null), at(a, 1 - edge, THICK), at(b, 1 - edge, THICK));
      to.tint.setScalar(1);
    }
    if (i === HOLLOW) inside.quad(at(b, 0, null), at(b, 1, null), at(b, 1, THICK), at(b, 0, THICK));
    run = next;
  }
  // The face around the opening
  const [face] = t;
  light.quad(at(face, 0, THICK), at(face, 1, THICK), at(face, 1, 0), at(face, 0, 0), [0, 0, wide / 3, THICK / 3]);
  for (const u of [0, 1 - edge]) light.quad(at(face, u, null), at(face, u + edge, null), at(face, u + edge, THICK), at(face, u, THICK), [0, 0, THICK / 3, 2]);
}
