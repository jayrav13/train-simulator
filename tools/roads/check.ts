import { railed, type Deck } from '../../src/route-file';
import { beside } from './beside';
import { middle, topOf, WIDE, type Point, type Region, type Span } from './region';

/**
 * What can be wrong with a road or close beside the line, each with how large it has to be to count, and what its size is measured in. The limits
 * lie above what real streets do: a hit should look wrong to somebody who passes in a train. Land that rises over a platform or a rail is not among
 * them: tests/terrain.test.ts looks for that.
 */
export const KINDS = {
  steep: { limit: 0.2, unit: 'slope', says: 'the street climbs steeper than streets do' },
  hump: { limit: 0.9, unit: 'm', says: 'a bump, dip or step along the street' },
  tilt: { limit: 1.2, unit: 'm', says: 'one edge of the street lies higher than the other' },
  jagged: { limit: 0.5, unit: 'm', says: 'the edge of the street zigzags up and down with the grid of the ground' },
  bank: { limit: 2.2, unit: 'm', says: 'bare ground rises or falls like a cliff at the edge of the street, without a wall' },
  mound: { limit: 0.7, unit: 'm', says: 'the ground between the two halves of a street stands up in a heap' },
  hanging: { limit: 1, unit: 'm', says: 'a bridge or ramp ends above the ground' },
  sunk: { limit: 1, unit: 'm', says: 'a bridge or ramp ends below the ground' },
  loose: { limit: 1, unit: 'end', says: 'a road bridge ends on the ground where no street goes on' },
  buried: { limit: 0.3, unit: 'm', says: 'the ground comes through a bridge or ramp' },
  wedge: { limit: 4, unit: 'm2', says: 'bare land lies on the roadway of a bridge' },
  blocked: { limit: 0.5, unit: 'm', says: 'the street runs into a ramp or bridge, with no room to pass below' },
  through: { limit: 0.6, unit: 'm', says: 'two bridges run through each other' },
  pier: { limit: 1, unit: 'place', says: 'a pier or end wall of a bridge stands in the road' },
  pole: { limit: 1, unit: 'place', says: 'a pole of the wires stands in the road' },
  fence: { limit: 1, unit: 'm', says: 'a fence runs across the road' },
  building: { limit: 4, unit: 'm', says: 'the road runs through a building' },
  track: { limit: 1, unit: 'place', says: 'the road lies on a track or stops at one, without a crossing' },
  crossing: { limit: 0.35, unit: 'm', says: 'a level crossing ends in a step' },
  stub: { limit: 1, unit: 'm', says: 'a side track runs into the land, without buffers' },
  mast: { limit: 0.3, unit: 'm', says: 'the foundation of a mast hangs in the air' },
  crowded: { limit: 0.1, unit: 'm', says: 'a building on a platform leaves no way along the train' },
  over: { limit: 0.3, unit: 'm', says: 'the land right beside a platform stands higher than the platform, without a wall' },
  mounds: { limit: 2, unit: 'm', says: 'the land behind a platform goes up and down in heaps' },
  banked: { limit: 1.2, unit: 'm', says: 'the bank of the line lies against a building' },
  torn: { limit: 4, unit: 'teeth', says: 'a low wall comes out of the ground in separate pieces' },
} as const;
export type Kind = keyof typeof KINDS;

/** One place where a check found something. `size` is in the unit of its kind. */
export interface Raw { kind: Kind; x: number; y: number; z: number; size: number; away: number }

/** Points along a street are 2.5 m apart. A slope is measured over this many of them, a hump to either side. */
const [RUN, ARM] = [4, 2];
/** Room that a street, and a track, needs below a bridge, m */
const [ROOM, RAIL_ROOM] = [3.2, 4.5];
/** Height of a fence and of the poles, m, as in src/render/bridges.ts and catenary.ts */
const [FENCE, POLE, MAST] = [2.1, 19, 9.6];

/** Goes along everything that is a road, and says what is wrong where. `part` of `parts` takes only its share of the streets, and the first also all that is not a street, for tests that must not take long. */
export function check(r: Region, part = 0, parts = 1): Raw[] {
  const raws: Raw[] = [];
  const far = (x: number, y: number) => { const d = r.away(x, y); return d > WIDE || !r.open(r.along(x, y).s, 100) ? null : d; };
  const hit = (kind: Kind, x: number, y: number, z: number, size: number) => {
    if (!(size >= KINDS[kind].limit)) return;
    const away = far(x, y);
    if (away !== null) raws.push({ kind, x, y, z, size, away });
  };
  /** Whether there is paint, and no building or ramp over it */
  const seen = (x: number, y: number) => !r.unpainted(x, y) && !r.buildingAt(x, y) && !r.spansAt(x, y).some((q) => q.deck.kind === 'ramp' && topOf(q, x, y) > r.ground(x, y));
  const isRoad = (d: Deck) => !railed(d);

  for (const [n, w] of r.ways.entries()) {
    if (n % parts !== part) continue;
    const p = w.points;
    const last = p.length - 1;
    if (Math.min(...p.filter((_, i) => i % 4 === 0 || i === last).map(({ x, y }) => r.away(x, y))) > WIDE) continue;
    const z = p.map(({ x, y }) => r.ground(x, y));
    // Where there is paint: not on top of a wall
    const drawn = p.map(({ x, y }) => !r.unpainted(x, y));
    const free = p.map(({ x, y }) => seen(x, y));
    const length = p[last].s;
    // Driveways may be steeper, and short ones are hardly seen.
    const gentle = w.kind === 0 ? 1 : 1.5;
    p.forEach(({ x, y, s, dx, dy }, i) => {
      if (!drawn[i] || Number.isNaN(z[i])) return;
      const beside = (o: number): Point => [x + dy * o, y - dx * o];
      if (i >= RUN / 2 && i <= last - RUN / 2 && free[i - RUN / 2] && free[i + RUN / 2]) {
        const [a, b] = [i - RUN / 2, i + RUN / 2];
        hit('steep', x, y, z[i], Math.abs(z[b] - z[a]) / (p[b].s - p[a].s) / gentle);
      }
      if (i >= ARM && i <= last - ARM && free[i - ARM] && free[i] && free[i + ARM]) hit('hump', x, y, z[i], Math.abs(z[i - ARM] - 2 * z[i] + z[i + ARM]) / gentle);
      // The street ends at a wall beside it, and the land behind that is not its edge.
      const half = w.half - 0.4;
      const [right, left] = [beside(half), beside(-half)];
      if (half > 1.5 && [right, left].every((e) => seen(...e) && !r.walled(x, y, ...e))) {
        const [a, b] = [r.ground(...right), r.ground(...left)];
        // Told by its lower edge: where that is hidden, the street falls away from the train and looks level.
        hit('tilt', ...(a < b ? right : left), Math.min(a, b), Math.abs(a - b) * Math.min(Math.sqrt(7 / (2 * half)), 1) / gentle);
      }

      const spans = r.spansAt(x, y);
      // A street that goes on over a bridge ends at it.
      const near = (k: number) => w.ends[k] && Math.abs(s - (k ? length : 0)) < 9;
      const joins = near(0) || near(1);
      for (const q of spans) {
        if (q.deck.kind === 'ramp' && carries(q, x, y, dx, dy)) continue;
        const [top, rail] = [topOf(q, x, y), railed(q.deck)];
        const under = top - (q.deck.kind === 'ramp' ? Infinity : q.deck.depth);
        if (top - z[i] > 0.5 && z[i] + ROOM > under && (!joins || rail)) hit('blocked', x, y, z[i], rail ? z[i] + ROOM - under : Math.min(top - z[i], z[i] + ROOM - under));
      }
      const building = r.buildingAt(x, y);
      // Driveways lead into garages, and below roofs.
      if (building && w.kind === 0 && building.top > z[i] + 1 && building.z < z[i] + 2) hit('building', x, y, z[i], 4);
      const rail = r.railAt(x, y);
      if (!spans.length && rail.distance < 1.5 && Math.abs(rail.z - z[i]) < 2.5) hit('track', x, y, z[i], 1);
    });
    // Edges: a point every half metre, and how much they go up and down within 20 m beside where they lead
    for (const side of [-1, 1]) {
      const edge: number[] = [];
      for (let i = 0; i < last; i++) for (let k = 0; k < 5; k++) {
        const t = k / 5;
        const [x, y] = [p[i].x + (p[i + 1].x - p[i].x) * t, p[i].y + (p[i + 1].y - p[i].y) * t];
        const o = side * (w.half - 0.1);
        const at: Point = [x + p[i].dy * o, y - p[i].dx * o];
        edge.push(!seen(...at) || r.paved(...at, 0.6) || r.walled(x, y, ...at) ? NaN : r.ground(...at));
      }
      for (let i = 0; i + 40 <= edge.length; i += 5) {
        const size = zigzag(edge.slice(i, i + 40)) / gentle;
        const m = p[Math.floor((i + 20) / 5)];
        hit('jagged', m.x + m.dy * side * w.half, m.y - m.dx * side * w.half, edge[i + 20], size);
      }
      // And the ground right beside them
      p.forEach(({ x, y, dx, dy }, i) => {
        if (i % 2 || !drawn[i]) return;
        const at = (o: number): Point => [x + dy * side * o, y - dx * side * o];
        if (w.kind === 0) {
          const between: Point[] = [];
          let o = w.half + 0.5;
          for (; o < w.half + 18 && !r.paved(...at(o), 0, 0); o += 1) between.push(at(o));
          const clear = between.length > 1 && o < w.half + 18 && !between.some((q) => r.walled(x, y, ...q) || r.unpainted(...q) || r.spansAt(...q).length);
          if (clear) {
            const top = between.reduce((a, b) => (r.ground(...b) > r.ground(...a) ? b : a));
            hit('mound', ...top, r.ground(...top), r.ground(...top) - Math.max(r.ground(...at(w.half - 0.3)), r.ground(...at(o + 0.3))));
          }
        }
        const [a, b] = [at(w.half), at(w.half + 2.5)];
        if (r.paved(...b) || !seen(...a) || !seen(...b) || r.spansAt(...b).length) return;
        const size = Math.abs(r.ground(...a) - r.ground(...b));
        if (size > KINDS.bank.limit && !r.walls.at(...a).length && !r.walls.at(...b).length) hit('bank', ...a, r.ground(...a), size);
      });
    }
    // A street that was cut where it meets a track has nothing to cross it on.
    for (const [k, i] of [[0, 0], [1, last]]) {
      if (!w.ends[k] || w.kind) continue;
      const { x, y } = p[i];
      const rail = r.railAt(x, y);
      if (rail.distance < 6.2 && Math.abs(rail.z - z[i]) < 1.5 && !r.spansAt(x, y).length && !r.crossings.some((c) => c.sections.some((q) => { const [u, v] = middle(q); return Math.hypot(u - x, v - y) < 12; }))) hit('track', x, y, z[i], 1);
    }
  }

  if (part === Math.min(1, parts - 1)) beside(r, hit);
  if (part) return raws;

  for (const d of r.decks) {
    if (!isRoad(d)) continue;
    const m = d.sections.map(middle);
    if (Math.min(...m.map((p) => r.away(...p))) > WIDE) continue;
    const last = m.length - 1;
    for (const [e, o] of [[0, 1], [last, last - 1]]) {
      const [[x, y], [u, v], z] = [m[e], m[o], d.sections[e][4]];
      const long = Math.hypot(x - u, y - v) || 1;
      const [ax, ay] = [(x - u) / long, (y - v) / long];
      const half = Math.hypot(d.sections[e][0] - d.sections[e][2], d.sections[e][1] - d.sections[e][3]) / 2;
      // Something at its height begins or passes there.
      const goesOn = [-0.5, 1, 2.5].some((by) => [-half / 2, 0, half / 2].some((w) => {
        const [px, py] = [x + ax * by - ay * w, y + ay * by + ax * w];
        return r.spansAt(px, py).some((q) => (q.deck !== d || Math.abs(q.i - Math.min(e, o)) > 2) && isRoad(q.deck) && Math.abs(topOf(q, px, py) - z) < 1);
      }));
      // Nor does one end in the air at the stairs or lift that a footbridge leads to.
      if (goesOn || [-1, 1, 3, 5].some((by) => { const b = r.buildingAt(x + ax * by, y + ay * by); return b && b.top > z - 1.5; })) continue;
      const ahead = (by: number) => [-half / 2, 0, half / 2].map((w) => r.ground(x + ax * by - ay * w, y + ay * by + ax * w)).sort((a, b) => a - b)[1];
      const drop = z - ahead(3);
      if (Number.isNaN(drop)) continue;
      // Stairs and lifts at the end of a footbridge are not on the map.
      hit('hanging', x, y, z, d.kind === 'foot' ? drop / 2 : drop);
      hit('sunk', x, y, z, -drop);
      if (d.kind === 'road' && Math.abs(drop) < 1.5 && ![2, 5, 8].some((by) => [-half, 0, half].some((w) => r.paved(x + ax * by - ay * w, y + ay * by + ax * w, -1.5)))) hit('loose', x, y, z, 1);
    }
    if (d.kind === 'road') for (const { x, y, z, size } of wedges(d, r.ground, r.paved)) hit('wedge', x, y, z, size);
    d.sections.slice(1).forEach((b, i) => {
      const a = d.sections[i];
      const long = Math.hypot(m[i + 1][0] - m[i][0], m[i + 1][1] - m[i][1]);
      const span: Span = { deck: d, i, p: [], a, b };
      for (let s = 0; s < long; s += 2) for (const v of [0.08, 0.5, 0.92]) {
        const at = (k: number) => { const [p, q] = [a[k] + (a[k + 2] - a[k]) * v, b[k] + (b[k + 2] - b[k]) * v]; return p + ((q - p) * s) / long; };
        const [x, y] = [at(0), at(1)];
        const top = topOf(span, x, y);
        // Ends lie in the ground on purpose.
        const end = Math.min(Math.hypot(m[0][0] - x, m[0][1] - y), Math.hypot(m[last][0] - x, m[last][1] - y));
        if (end > 6) hit('buried', x, y, top, r.ground(x, y) - top);
        if (v !== 0.5) continue;
        for (const q of r.spansAt(x, y)) {
          if (q.deck === d || (isRoad(q.deck) && q.deck.sections.length && end < 6)) continue;
          const other = topOf(q, x, y);
          // The higher one reaches down to its own depth, and what runs below needs some room.
          const [high, low, deep] = other > top ? [other, top, q.deck.depth] : [top, other, d.depth];
          const need = deep + (other < top && !isRoad(q.deck) ? RAIL_ROOM : ROOM);
          if (high - low > 0.6) hit('through', x, y, top, Math.min(high - low, need - (high - low)));
        }
        const building = r.buildingAt(x, y);
        if (building && building.top > top + 0.5 && building.z < top + 3) hit('building', x, y, top, 4);
        const rail = r.railAt(x, y);
        if (rail.distance < 1.5 && rail.z > top - d.depth - 4 && rail.z < top + 4) hit('track', x, y, top, 1);
      }
    });
  }

  for (const [x, y, angle, thick, across, bottom, top, columns] of r.blocks) {
    if (r.away(x, y) > WIDE) continue;
    const n = columns ? Math.max(Math.round(across / 5), 2) : Math.max(Math.ceil(across), 2);
    for (let k = 0; k < n; k++) {
      const o = ((k + 0.5) / n - 0.5) * across;
      const [px, py] = [x - Math.sin(angle) * o, y + Math.cos(angle) * o];
      const z = r.ground(px, py);
      if (top > z + 0.8 && bottom < z + 2 && r.paved(px, py, 0.8 + (columns ? thick / 2 : 0), 0)) { hit('pier', px, py, z, 1); }
      for (const q of r.spansAt(px, py)) {
        const high = topOf(q, px, py);
        if (isRoad(q.deck) && top > high + 0.8 && bottom < high - 0.5) hit('pier', px, py, high, 1);
      }
    }
  }
  for (const { x, y, z } of r.poles) {
    const ground = r.ground(x, y);
    if (Math.abs(ground - z) < 3 && r.paved(x, y, 0.5, 0)) hit('pole', x, y, ground, 1);
    for (const q of r.spansAt(x, y)) {
      const top = topOf(q, x, y);
      if (isRoad(q.deck) && top > z && top < z + (r.modern ? MAST : POLE)) hit('pole', x, y, top, 1);
    }
  }
  for (const f of r.fences) for (let i = 1; i < f.length; i++) {
    const [a, b] = [f[i - 1], f[i]];
    const n = Math.max(Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])), 1);
    for (let k = 0; k < n; k++) {
      const [x, y, z] = [0, 1, 2].map((j) => a[j] + ((b[j] - a[j]) * k) / n);
      if (r.paved(x, y, 0.5, 0) && Math.abs(r.ground(x, y) - z) < 4) hit('fence', x, y, z, 1);
      for (const q of r.spansAt(x, y)) { const top = topOf(q, x, y); if (isRoad(q.deck) && top > z + 0.2 && top < z + FENCE) hit('fence', x, y, top, 1); }
    }
  }
  for (const c of r.crossings) {
    const m = c.sections.map(middle);
    const last = m.length - 1;
    for (const [e, o] of [[0, 1], [last, last - 1]]) {
      if (c.kind !== 'road') continue;
      const long = Math.hypot(m[e][0] - m[o][0], m[e][1] - m[o][1]) || 1;
      const [x, y] = [m[e][0] + ((m[e][0] - m[o][0]) / long) * 0.5, m[e][1] + ((m[e][1] - m[o][1]) / long) * 0.5];
      hit('crossing', x, y, c.sections[e][4], Math.abs(r.ground(x, y) - c.sections[e][4]));
    }
  }
  return raws;
}

/** Land this far above the roadway of a bridge covers it, m. Up to so far from the edge where a bridge ends it may do so: ends lie in the ground on purpose. */
const [COVERS, AT_END] = [0.02, 2];
/** What lies this far around a place is one wedge with it, m */
const WEDGE = 6;

/**
 * Where bare land comes up through the roadway of a bridge from below, if only by a few centimetres: a strip of grass across the road. A point for each
 * square metre, with the area of all that is near it. `buried` is for what stands out of it. Where a street is painted on that land, road lies on road.
 * Ramps and footbridges run out into the land, which looks as it should.
 */
export function wedges({ sections }: Pick<Deck, 'sections'>, ground: (x: number, y: number) => number, paved: (x: number, y: number) => boolean) {
  const found: { x: number; y: number; z: number; area: number }[] = [];
  const m = sections.map(middle);
  // From the whole edge, not its middle: a bridge is wider than that is long, and may end at a slant.
  const ends = [sections[0], sections[sections.length - 1]];
  const fromEnd = ([lx, ly, rx, ry]: number[], x: number, y: number) => {
    const [dx, dy] = [rx - lx, ry - ly];
    const t = Math.min(Math.max(((x - lx) * dx + (y - ly) * dy) / (dx * dx + dy * dy || 1), 0), 1);
    return Math.hypot(lx + dx * t - x, ly + dy * t - y);
  };
  sections.slice(1).forEach((b, i) => {
    const a = sections[i];
    const [long, wide] = [Math.hypot(m[i + 1][0] - m[i][0], m[i + 1][1] - m[i][1]), Math.hypot(a[0] - a[2], a[1] - a[3])];
    const [n, across] = [long, wide].map((v) => Math.max(Math.round(v), 1));
    for (let k = 0; k < n; k++) for (let w = 0; w < across; w++) {
      const [u, v] = [(k + 0.5) / n, (w + 0.5) / across];
      const at = (j: 0 | 1) => { const [p, q] = [a[j] + (a[j + 2] - a[j]) * v, b[j] + (b[j + 2] - b[j]) * v]; return p + (q - p) * u; };
      const [x, y, z] = [at(0), at(1), a[4] + (b[4] - a[4]) * u];
      if (ground(x, y) - z > COVERS && ends.every((e) => fromEnd(e, x, y) > AT_END) && !paved(x, y)) found.push({ x, y, z, area: (long / n) * (wide / across) });
    }
  });
  return found.map((f) => ({ ...f, size: found.reduce((sum, g) => sum + (Math.hypot(g.x - f.x, g.y - f.y) < WEDGE ? g.area : 0), 0) }));
}

/** Whether a street at x, y runs along the middle of a ramp: then it is the one that the ramp carries, and lies hidden inside it. */
export function carries({ a, b }: Pick<Span, 'a' | 'b'>, x: number, y: number, dx: number, dy: number): boolean {
  const [[ax, ay], [bx, by]] = [middle(a), middle(b)];
  const long = Math.hypot(bx - ax, by - ay) || 1;
  const [u, v] = [(bx - ax) / long, (by - ay) / long];
  const half = Math.hypot(a[0] - a[2], a[1] - a[3]) / 2;
  return Math.abs(u * dx + v * dy) > 0.94 && Math.abs((x - ax) * v - (y - ay) * u) < half * 0.5;
}

/** How far a line goes up and down beside where it leads: 0 if it only climbs, and for one hill or dip. */
export function zigzag(h: number[], by = 0.12): number {
  // Turning points that stand out by more than the unevenness of any ground
  const turns: number[] = [];
  let [low, high, way] = [Infinity, -Infinity, 0];
  for (const v of h) {
    if (Number.isNaN(v)) return 0;
    low = Math.min(low, v); high = Math.max(high, v);
    if (way >= 0 && v < high - by) { turns.push(high); way = -1; low = v; high = v; }
    else if (way <= 0 && v > low + by) { turns.push(low); way = 1; low = v; high = v; }
  }
  // The first is where the line began to move, and two more are one hill.
  if (turns.length < 4) return 0;
  return turns.slice(2).reduce((sum, v, i) => sum + Math.abs(v - turns[i + 1]), 0);
}

