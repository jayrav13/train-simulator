import * as THREE from 'three';
import type { RouteFile } from '../route-file';
import { Builder, toScene, type Making } from './geometry';
import { concrete } from './textures';
import type { Square } from './world-file';

/** How far a wall goes into the street, stands above the land behind it, and its thickness, m */
const [DEEP, OVER, THICK] = [0.3, 0.15, 0.35];
/** Each piece goes on so far past its ends, m: some end a centimetre beside the next one, as places are kept in whole ones, and light came through there as a thin line */
const LAP = 0.02;
/** Lower ones are only a step in the land, m. They close the gap there, in the colour of earth and without a top: as concrete they were pieces of wall alone in
 *  a bank, and a flat top lay on the ground as a thin white line (#306). */
const LOWEST = 0.3;
const [EARTH, STONE] = [new THREE.Color(0.5, 0.43, 0.32), new THREE.Color(1, 1, 1)];

/** Walls between a street and the bank of the line, where the ground is cut (see `tools/route/land.py`). */
export function walls(file: RouteFile): (square: Square) => Making {
  const material = new THREE.MeshStandardMaterial({ map: concrete(), color: 0xb5afa2, roughness: 0.95, vertexColors: true });
  const { chunk, keys, cells } = file.terrain;
  const cellOf = new Map(keys.map((k, i) => [k.join('_'), cells[i]]));
  return function* (square) {
    for (const [cx, cy, , list] of square.cuts ?? []) {
      const cell = cellOf.get(`${cx}_${cy}`)!;
      const b = new Builder();
      for (const [i, n] of list.entries()) {
        if (i % 200 === 199) yield;
        const [x, y] = [cx * chunk + n[0] * cell, cy * chunk + n[1] * cell];
        // The street is on the left, so its side of the wall is seen from there.
        const [p, q] = [2, 6].map((k) => ({ x: x + n[k] / 100, y: y + n[k + 1] / 100, foot: n[k + 2] / 100, top: n[k + 3] / 100 }));
        const long = Math.hypot(q.x - p.x, q.y - p.y);
        if (long < 0.005) continue; // less than the files can tell
        const [dx, dy] = [(q.x - p.x) / long, (q.y - p.y) / long];
        for (const [e, by] of [[p, -LAP], [q, LAP]] as const) { e.x += dx * by; e.y += dy * by; }
        const [ox, oy] = [dy * THICK, -dx * THICK];
        const over = (e: typeof p) => (e.top - e.foot > LOWEST ? OVER : 0);
        const at = (e: typeof p, z: number, back = 0) => toScene(e.x + ox * back, e.y + oy * back, z);
        // Texture runs along whichever way the wall mostly does, so that it goes on from piece to piece.
        const along = (e: typeof p) => (Math.abs(q.x - p.x) > Math.abs(q.y - p.y) ? e.x : e.y) / 3;
        const [a, c] = [along(q), along(p)];
        const step = [p, q].every((e) => e.top - e.foot <= LOWEST);
        b.tint = step ? EARTH : STONE;
        b.quad(at(q, q.foot - DEEP), at(p, p.foot - DEEP), at(p, p.top + over(p)), at(q, q.top + over(q)), [a, 0, c, (p.top - p.foot + DEEP) / 3]);
        if (step) continue;
        b.quad(at(q, q.top + over(q)), at(p, p.top + over(p)), at(p, p.top + over(p), 1), at(q, q.top + over(q), 1), [a, 0, c, THICK / 3]);
        b.quad(at(p, p.top - DEEP, 1), at(q, q.top - DEEP, 1), at(q, q.top + over(q), 1), at(p, p.top + over(p), 1), [c, 0, a, 0.15]);
      }
      if (!b.empty) yield b.mesh(material);
    }
  };
}
