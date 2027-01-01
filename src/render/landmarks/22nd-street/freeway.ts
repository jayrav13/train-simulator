import * as THREE from 'three';
import type { Making } from '../../geometry';
import { Kit, meshes } from '../san-francisco/kit';
import type { Look } from './look';
import { at, BAY, COLUMNS, DECK, EAST, NORTHBOUND, OVER, RAMP, SLOT, SOUTHBOUND, WEST, type Column } from './plan';
import type { Site } from './site';

/** Where the freeway is cut across: at each row of columns, and five times between two of them */
const CUTS = (to: number) => {
  const out = [OVER.from as number];
  for (let k = Math.ceil((OVER.from + 2.6) / (BAY / 6)); k * (BAY / 6) - 2.6 < to - 1; k++) out.push(k * (BAY / 6) - 2.6);
  return [...out, to];
};
/** A point of the outline across a roadway: `o`, height above the sea, and how far along the outline for the picture */
type Outline = { m: THREE.Material; tint: THREE.ColorRepresentation; points: [o: number, z: number][] }[];

/** Drags an outline along the line. The outline runs so that its left hand, looking north, is outside. */
function sweep(kit: Kit, site: Site, cuts: number[], outline: (u: number) => Outline, look: Look) {
  const all = cuts.map(outline);
  for (let i = 1; i < cuts.length; i++) {
    const [u, v] = [cuts[i - 1], cuts[i]];
    all[i].forEach(({ m, tint, points }, k) => {
      const before = all[i - 1][k].points;
      const on = kit.on(m, tint);
      let run = 0;
      for (let n = 1; n < points.length; n++) {
        const [a, b, c, d] = [site.up(u, ...before[n - 1]), site.up(u, ...before[n]), site.up(v, ...points[n]), site.up(v, ...points[n - 1])];
        const wide = c.distanceTo(d);
        if (m === look.ceiling) {
          // The picture is one bay long, and its joint lies above a row of columns.
          const [x, y] = [(u + 2.6) / BAY, (v + 2.6) / BAY];
          const way = (o: number) => o / 14.33;
          on.tri(a, c, b, [x, way(before[n - 1][0]), y, way(points[n][0]), x, way(before[n][0])]);
          on.tri(a, d, c, [x, way(before[n - 1][0]), y, way(points[n - 1][0]), y, way(points[n][0])]);
        } else on.quad(a, d, c, b, [u / 4, run / 4, v / 4, (run + wide) / 4]);
        run += wide;
      }
    });
  }
}

/** Hardly any light comes from below in the game, so the underside is painted brighter than it is */
const BRIGHT = new THREE.Color(1.22, 1.2, 1.17);

/** One roadway: walls along both edges, the road, and below it a flat box whose long sides lean in towards their edges. */
function roadway(look: Look, [west, east]: [number, number], top: number, deep: number, [leanWest, leanEast]: [number, number]): Outline {
  const z = top + DECK.above;
  const [wall, edge, low] = [top + DECK.wall, top - DECK.edge, top - deep];
  const [a, b] = [west - leanWest, east + leanEast];
  const pieces = 4;
  const under = Array.from({ length: pieces + 1 }, (_, i): [number, number] => [a + ((b - a) * i) / pieces, low]);
  return [
    { m: look.board, tint: 0xb9b6ac, points: [[west, wall], [west, edge]] },
    { m: look.ceiling, tint: BRIGHT, points: [[west, edge], ...under, [east, edge]] },
    { m: look.board, tint: 0xb9b6ac, points: [[east, edge], [east, wall]] },
    { m: look.board, tint: 0xb9b6ac, points: [[east, wall], [east + 0.3, wall], [east + 0.3, z]] },
    { m: look.slab, tint: 0x8d8b86, points: [[east + 0.3, z], [west - 0.3, z]] },
    { m: look.board, tint: 0xb9b6ac, points: [[west - 0.3, z], [west - 0.3, wall], [west, wall]] },
  ];
}

const south = (look: Look) => (u: number) => roadway(look, [at(WEST, u), at(SLOT, u) + DECK.slot], at(SOUTHBOUND, u), DECK.deep, [DECK.lean, 0.5]);
const north = (look: Look) => (u: number) => roadway(look, [at(SLOT, u) - DECK.slot, at(EAST, u)], at(NORTHBOUND, u), DECK.deep, [0.5, DECK.lean]);
const ramp = (look: Look) => (u: number) => roadway(look, [at(RAMP.west, u), at(RAMP.east, u)], at(RAMP.top, u), RAMP.deep, [1.2, 1.6]);

/** Closes the end of a roadway, where the rule's thinner one comes out of it. */
function cap(kit: Kit, site: Site, look: Look, u: number, outline: Outline, front: 1 | -1) {
  const low = outline[1].points;
  const on = kit.on(look.board, 0xb0aca0);
  const p = (o: number, z: number) => site.up(u, o, z);
  const top = outline[4].points[0][1] - 0.06;
  for (let i = 1; i < low.length; i++) {
    const [a, b] = [low[i - 1], low[i]];
    const corners = [p(a[0], a[1]), p(b[0], b[1]), p(b[0], top), p(a[0], top)] as const;
    const uv: [number, number, number, number] = [a[0] / 4, 0, b[0] / 4, 0.4];
    if (front < 0) on.quad(corners[0], corners[1], corners[2], corners[3], uv);
    else on.quad(corners[1], corners[0], corners[3], corners[2], uv);
  }
}

/** The freeway: two roadways with a slot between them, the way off on the east side, and the blocks that hold them together. */
export function* freeway(site: Site, look: Look): Making {
  const kit = new Kit(site.at, site.shade);
  for (const [outline, to] of [[south(look), OVER.to], [north(look), OVER.to], [ramp(look), RAMP.to]] as const) {
    const cuts = CUTS(to);
    for (let i = 0; i + 1 < cuts.length; i += 16) { sweep(kit, site, cuts.slice(i, i + 17), outline, look); yield; }
    cap(kit, site, look, OVER.from, outline(OVER.from), -1);
    cap(kit, site, look, to, outline(to), 1);
  }
  // Above each row a block bridges the slot, and a thicker part runs across from edge to edge.
  for (const u of new Set(COLUMNS.map((c) => c.u))) {
    const slot = at(SLOT, u);
    const top = Math.min(at(SOUTHBOUND, u), at(NORTHBOUND, u)) - 0.25;
    const ring = (z: number) => [[u - 1.3, slot - 1.9], [u + 1.3, slot - 1.9], [u + 1.3, slot + 1.9], [u - 1.3, slot + 1.9]].map(([a, b]) => site.up(a, b, z));
    kit.on(look.board, 0x9d978a).box(ring(top - 1.25), ring(top), 4);
  }
  yield;
  // Lines on the road, for who looks from above: three lanes each way, as the map's own decks have them.
  for (const [line, side] of [[SOUTHBOUND, 1], [NORTHBOUND, -1]] as const) CUTS(OVER.to).forEach((u, i, all) => {
    if (!i) return;
    const before = all[i - 1];
    for (const [off, solid] of [[6.4, 1], [10.1, 0], [13.8, 0], [17.4, 1]]) {
      if (!solid && i % 2) continue;
      const p = (v: number, more: number) => site.up(v, at(SLOT, v) + side * off + more, at(line, v) + DECK.above + 0.03);
      kit.on(look.plain, 0xc9c7bf).quad(p(before, -0.07), p(u, -0.07), p(u, 0.07), p(before, 0.07));
    }
  });
  yield* meshes(kit, '22nd Street freeway');
}

/** How high the underside is above a column, above the sea */
export const soffit = ({ u, under }: Column) => (under === 'ramp' ? at(RAMP.top, u) - RAMP.deep : at(under === 'south' ? SOUTHBOUND : NORTHBOUND, u) - DECK.deep);

/** All columns as one shape, round for the light too. */
export function* columns(site: Site, look: Look): Making {
  const SIDES = 28;
  const [pos, normal, uv, color, index] = [[], [], [], [], []] as number[][];
  const origin = site.at(0, 0, 0).round();
  COLUMNS.forEach((c, k) => {
    const p = site.at(c.u, c.o, 0);
    const rail = site.rail(c.u);
    const [low, high] = [-1.6, soffit(c) - rail + 0.1];
    const levels = [low, c.foot, c.foot + 3, c.foot + 6, (c.foot + 6 + high) / 2, high];
    const first = pos.length / 3;
    const turn = k * 2.4;
    for (const h of levels) for (let i = 0; i <= SIDES; i++) {
      const a = turn + (i / SIDES) * Math.PI * 2;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      const q = new THREE.Vector3(p.x + x * c.r, rail + h, p.z + z * c.r);
      pos.push(q.x - origin.x, q.y - origin.y, q.z - origin.z);
      normal.push(x, 0, z);
      // Within its half of the picture. Below the ground its lowest row goes on.
      uv.push((c.kind === 'painted' ? 0.004 : 0.504) + (i / SIDES) * 0.492, Math.min(Math.max(h - c.foot, 0.05) / 16, 0.999));
      // Lighter towards the openings: asked a little in front of the face.
      const light = site.shade(q.addScaledVector(new THREE.Vector3(x, 0, z), 1.5)) * (h > high - 1 ? 0.75 : 1) * (0.94 + 0.12 * ((k * 0.37) % 1));
      color.push(light, light, light);
    }
    for (let l = 1; l < levels.length; l++) for (let i = 0; i < SIDES; i++) {
      const [a, b] = [first + (l - 1) * (SIDES + 1) + i, first + l * (SIDES + 1) + i];
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  const m = new THREE.Mesh(g, look.column);
  m.position.copy(origin);
  m.castShadow = m.receiveShadow = true;
  m.name = '22nd Street columns';
  yield m;
}
