import type { Building, Deck, Direction, SquareFile } from '../../src/route-file';
import { polesOf, routeFor } from '../../src/route-file';
import { roofPieces } from '../../src/render/roof-shape';
import { pairs, surface, walk } from '../../src/render/streets';
import { TREE_FIELDS } from '../../src/render/world-file';
import { readRegion } from '../../tests/world';

/** Roads are looked at within this distance of the nearest main track, m */
export const WIDE = 150;

/** Things by where they are, to find those near a place at once */
export class Near<T> {
  private readonly cells = new Map<string, T[]>();
  constructor(private readonly size: number) {}
  /** `x0` to `y1` is the rectangle it lies in. */
  add(it: T, x0: number, y0: number, x1 = x0, y1 = y0) {
    const at = (v: number) => Math.floor(v / this.size);
    for (let i = at(x0); i <= at(x1); i++) for (let j = at(y0); j <= at(y1); j++) {
      const key = `${i},${j}`;
      const cell = this.cells.get(key);
      if (cell) cell.push(it); else this.cells.set(key, [it]);
    }
  }
  /** What touches the cell of a place. Anything added with a margin is found from as far away. */
  at(x: number, y: number): readonly T[] { return this.cells.get(`${Math.floor(x / this.size)},${Math.floor(y / this.size)}`) ?? []; }
}

export type Point = [x: number, y: number];
type Section = Deck['sections'][number];
/** A piece of a bridge between two sections: its outline, and the heights of its top at either end */
export interface Span { deck: Deck; i: number; p: Point[]; a: Section; b: Section }
/** A piece of a street that is painted on the ground */
interface Strip { way: Way; ax: number; ay: number; bx: number; by: number }
/** A point on the line of a wall: the street at its foot, and the land at its top */
export interface Wall { x: number; y: number; foot: number; top: number }
/** Kind 0 is a street and 1 a driveway or car park. Paths are left out: they may climb a bank and end anywhere. */
export interface Way { kind: number; half: number; points: ReturnType<typeof walk>; /** Whether it really begins and ends where its points do, and not at the edge of a square */ ends: [boolean, boolean]; square: number }

export const inside = (x: number, y: number, p: Point[]) => p.reduce((odd, [ax, ay], i) => {
  const [bx, by] = p[(i + 1) % p.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !odd : odd;
}, false);

const bounds = (p: readonly (readonly number[])[], by = 0): [number, number, number, number] => [
  Math.min(...p.map((q) => q[0])) - by, Math.min(...p.map((q) => q[1])) - by, Math.max(...p.map((q) => q[0])) + by, Math.max(...p.map((q) => q[1])) + by];

export const middle = (q: readonly number[]): Point => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2];

/** How far along a span a place is, from 0 to 1, and the height of its top there */
export function topOf({ a, b }: Span, x: number, y: number) {
  const [[ax, ay], [bx, by]] = [middle(a), middle(b)];
  const w = Math.min(Math.max(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0), 1);
  return a[4] + (b[4] - a[4]) * w;
}

/** Pieces of wall put together into lines, each piece going on where the one before ends, whatever their order in the file */
export function joined(pieces: [Wall, Wall][]): Wall[][] {
  /** Ends that meet lie this close, as the files round each of them for itself, m */
  const CLOSE = 0.1;
  const [starts, ends] = [new Near<number>(1), new Near<number>(1)];
  pieces.forEach(([p, q], i) => {
    starts.add(i, p.x - CLOSE, p.y - CLOSE, p.x + CLOSE, p.y + CLOSE);
    ends.add(i, q.x - CLOSE, q.y - CLOSE, q.x + CLOSE, q.y + CLOSE);
  });
  const done = new Set<number>();
  /** The nearest free piece that begins (0) or ends (1) at a place, or -1 */
  const nearest = ({ x, y }: Wall, all: Near<number>, end: 0 | 1, not?: Set<number>) => {
    let [best, found] = [CLOSE, -1];
    for (const i of all.at(x, y)) {
      const d = Math.hypot(pieces[i][end].x - x, pieces[i][end].y - y);
      if (d < best && !done.has(i) && !not?.has(i)) [best, found] = [d, i];
    }
    return found;
  };
  const lines: Wall[][] = [];
  pieces.forEach((_, i) => {
    while (!done.has(i)) {
      // Back to where its line begins, or once round if it is a circle
      const back = new Set([i]);
      let first = i;
      for (let k = nearest(pieces[i][0], ends, 1, back); k >= 0; k = nearest(pieces[k][0], ends, 1, back)) { back.add(k); first = k; }
      const line = [pieces[first][0]];
      for (let k = first; k >= 0; k = nearest(pieces[k][1], starts, 0)) { done.add(k); line.push(pieces[k][1]); }
      lines.push(line);
    }
  });
  return lines;
}

/** A region as it is drawn, with everything that the checks ask for in lists by place. `built` is what the build made, all of it if nothing is given. */
export function region(id: string, built = readRegion(id)) {
  const { file, line, squares } = built;
  const size = file.world.square;
  const places = file.world.squares;
  const nth = new Map(places.map(([kx, ky], i) => [`${kx},${ky}`, i]));
  const heights = places.map(([kx, ky], i) => surface(squares[i], [kx, ky], file));
  /** Height of the drawn ground anywhere, or NaN where there is none */
  const ground = (x: number, y: number) => {
    const [kx, ky] = [Math.floor(x / size), Math.floor(y / size)];
    const i = nth.get(`${kx},${ky}`);
    return (i === undefined ? null : heights[i](x - kx * size, y - ky * size)) ?? NaN;
  };

  // Along the line: the track that chainages count on, and how far the nearest main track is.
  const route = routeFor(file, 'north');
  const main = file.tracks[file.main];
  const open = (s: number, by = 0) => !line.tunnels.some(([a, b]) => s > a + by && s < b - by);
  const mains = new Near<Point>(50);
  for (const t of Object.values(file.tracks)) t.x.forEach((x, i) => { if (i % 2 === 0) mains.add([x, t.y[i]], x - WIDE - 5, t.y[i] - WIDE - 5, x + WIDE + 5, t.y[i] + WIDE + 5); });
  const middles = new Near<[number, number, number]>(100);
  main.x.forEach((x, i) => { if (i % 4 === 0) middles.add([x, main.y[i], i], x - 300, main.y[i] - 300, x + 300, main.y[i] + 300); });
  /** Distance to the nearest main track, or Infinity beyond what is looked at */
  const away = (x: number, y: number) => {
    let best = Infinity;
    for (const [u, v] of mains.at(x, y)) best = Math.min(best, (u - x) ** 2 + (v - y) ** 2);
    return Math.sqrt(best);
  };
  /** Chainage northbound, and whether the place is on the left of a northbound train */
  const along = (x: number, y: number) => {
    let [best, at] = [Infinity, 0];
    const look = (i: number) => {
      const d = (main.x[i] - x) ** 2 + (main.y[i] - y) ** 2;
      if (d < best) [best, at] = [d, i];
    };
    for (const [,, i] of middles.at(x, y)) look(i);
    // Further off than those are listed
    if (best === Infinity) main.x.forEach((_, i) => look(i));
    for (let i = Math.max(at - 4, 0), to = Math.min(at + 4, main.x.length - 1); i <= to; i++) look(i);
    const k = Math.min(at, main.x.length - 2);
    const left = (main.x[k + 1] - main.x[k]) * (y - main.y[k]) - (main.y[k + 1] - main.y[k]) * (x - main.x[k]) > 0;
    return { s: at * file.step, left };
  };

  const trains = { north: route, south: routeFor(file, 'south') };
  /** Chainage of the nearest point of the way that trains take in a direction, which changes tracks in places */
  const chainage = (x: number, y: number, direction: Direction) => {
    const { x: u, y: v, step } = trains[direction].data;
    let [best, at] = [Infinity, 0];
    for (let i = 0; i < u.length; i++) { const d = (u[i] - x) ** 2 + (v[i] - y) ** 2; if (d < best) [best, at] = [d, i]; }
    return at * step;
  };

  /** From where to where trains go, as `along` counts: to the last stop of either direction, where their front stands */
  const reach = (['north', 'south'] as const).flatMap((way) => file.directions[way].stations.map(({ mark }) => {
    const { x, y } = trains[way].position(mark);
    return along(x, y).s;
  })).reduce<[number, number]>(([a, b], s) => [Math.min(a, s), Math.max(b, s)], [Infinity, -Infinity]);

  // Streets on the ground, without what lies on top of a wall, where nothing is painted
  const ways: Way[] = [];
  const strips = new Near<Strip>(20);
  const bare = new Near<Strip>(20);
  squares.forEach((square, n) => {
    const [ox, oy] = [places[n][0] * size, places[n][1] * size];
    for (const [kind, width, ...line] of square.streets) {
      if (kind === 2) continue;
      const own = [...pairs(line, 0)];
      const points = walk(own).map((p) => ({ ...p, x: p.x + ox, y: p.y + oy }));
      const within = ([x, y]: Point) => x > 0.2 && x < size - 0.2 && y > 0.2 && y < size - 0.2;
      const way: Way = { kind, half: width / 20, points, ends: [within(own[0]), within(own[own.length - 1])], square: n };
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        (kind === 3 ? bare : strips).add({ way, ax: a.x, ay: a.y, bx: b.x, by: b.y }, ...bounds([[a.x, a.y], [b.x, b.y]], way.half + 1));
      }
      if (kind !== 3) ways.push(way);
    }
  });
  const on = (x: number, y: number, margin: number, kinds: Near<Strip>) => kinds.at(x, y).filter(({ way, ax, ay, bx, by }) => {
    const w = Math.min(Math.max(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1), 0), 1);
    return Math.hypot(ax + (bx - ax) * w - x, ay + (by - ay) * w - y) < way.half - margin;
  });
  /** Whether a street is painted here, at least so far inside its edge */
  const paved = (x: number, y: number, margin = 0, kind = 1) => on(x, y, margin, strips).some(({ way }) => way.kind <= kind) && !on(x, y, 0, bare).length;
  const unpainted = (x: number, y: number) => on(x, y, 0, bare).length > 0;

  const spans = new Near<Span>(20);
  const decks = squares.flatMap((s) => s.decks);
  for (const deck of decks) deck.sections.slice(1).forEach((b, i) => {
    const a = deck.sections[i];
    const p: Point[] = [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]];
    spans.add({ deck, i, p, a, b }, ...bounds(p, 1));
  });
  const spansAt = (x: number, y: number) => spans.at(x, y).filter(({ p }) => inside(x, y, p));

  const [buildings, roofs] = [new Near<Building>(25), new Near<Building>(25)];
  /** Those that stand over the line, open below */
  const halls = new Near<Building>(25);
  const over = squares.flatMap((s) => s.buildings).filter((b) => b.over);
  for (const b of over) halls.add(b, ...bounds(b.p));
  for (const b of squares.flatMap((s) => s.buildings)) if (!b.over) (b.kind === 'roof' ? roofs : buildings).add(b, ...bounds(b.p));
  /** A roof on posts, open below */
  const roofAt = (x: number, y: number) => roofs.at(x, y).find((b) => inside(x, y, b.p));
  const hallAt = (x: number, y: number) => halls.at(x, y).find((b) => inside(x, y, b.p) && !b.courts?.some((c) => inside(x, y, c)));
  const buildingAt = (x: number, y: number) => buildings.at(x, y).find((b) => inside(x, y, b.p) && !b.courts?.some((c) => inside(x, y, c)));

  const allPlatforms = squares.flatMap((s) => s.platforms);
  /** Platforms, which hide what lies behind them, with the height of their top */
  const platforms = new Near<{ p: Point[]; hall: boolean; top: number }>(25);
  for (const q of allPlatforms) platforms.add({ p: q.p, hall: !!q.hall, top: Math.max(...q.wall.map(([z]) => z)) + (q.high ?? file.look.platformHeight) }, ...bounds(q.p));
  /** Roofs over platforms, a piece at a time */
  const canopies = new Near<ReturnType<typeof roofPieces>[number]>(25);
  /** The middle of each piece and its height */
  const roofed = roofPieces(allPlatforms).map((q) => { canopies.add(q, ...bounds(q.p)); return [(q.from[0] + q.to[0]) / 2, (q.from[1] + q.to[1]) / 2, q.top] as const; });
  const canopyAt = (x: number, y: number) => canopies.at(x, y).find((q) => inside(x, y, q.p));
  const platformAt = (x: number, y: number) => platforms.at(x, y).find((q) => inside(x, y, q.p));

  const trees = new Near<[number, number, number, number]>(10);
  for (const { trees: t } of squares) for (let i = 0; i < t.length; i += TREE_FIELDS) trees.add([t[i], t[i + 1], t[i + 2], t[i + 3]], t[i] - 3, t[i + 1] - 3, t[i] + 3, t[i + 1] + 3);
  /** Whether the crown of a tree is here, which begins a little above the ground */
  const treeAt = (x: number, y: number, z: number) => trees.at(x, y).some(([u, v, foot, high]) => z > foot + 1 && z < foot + high && Math.hypot(u - x, v - y) < 3);

  /** Every track in the open, a point every 2.5 m, with the height of its rails */
  const rails = new Near<[number, number, number]>(10);
  for (const t of [...Object.values(file.tracks), ...line.sides]) for (let i = 1; i < t.x.length; i++) for (let w = 0; w < 1; w += 0.5) {
    const [x, y] = [t.x[i - 1] + (t.x[i] - t.x[i - 1]) * w, t.y[i - 1] + (t.y[i] - t.y[i - 1]) * w];
    rails.add([x, y, t.z[i]], x - 14, y - 14, x + 14, y + 14);
  }
  const railAt = (x: number, y: number) => {
    let [distance, z] = [Infinity, 0];
    for (const [u, v, h] of rails.at(x, y)) { const d = Math.hypot(u - x, v - y); if (d < distance) [distance, z] = [d, h]; }
    return { distance, z };
  };

  const poles = polesOf(line);

  /** Walls of the ground beside streets, by place */
  const pieces: [Wall, Wall][] = [];
  const walls = new Near<{ a: Point; b: Point; foot: number; top: number }>(10);
  const { chunk } = file.terrain;
  const cells = new Map(file.terrain.keys.map((k, i) => [k.join('_'), file.terrain.cells[i]]));
  for (const s of squares) for (const [cx, cy,, list] of s.cuts ?? []) {
    const cell = cells.get(`${cx}_${cy}`)!;
    for (const n of list) {
      const [x, y] = [cx * chunk + n[0] * cell, cy * chunk + n[1] * cell];
      const [a, b]: Point[] = [[x + n[2] / 100, y + n[3] / 100], [x + n[6] / 100, y + n[7] / 100]];
      pieces.push([{ x: a[0], y: a[1], foot: n[4] / 100, top: n[5] / 100 }, { x: b[0], y: b[1], foot: n[8] / 100, top: n[9] / 100 }]);
      walls.add({ a, b, foot: Math.min(n[4], n[8]) / 100, top: Math.max(n[5], n[9]) / 100 }, ...bounds([a, b], 3));
    }
  }

  /** Whether a wall of some height stands between two places that are only a street's width apart */
  const walled = (x: number, y: number, u: number, v: number) => [...walls.at(x, y), ...walls.at(u, v), ...walls.at((x + u) / 2, (y + v) / 2)].some(({ a, b, foot, top }) => {
    if (top - foot < 0.3) return false;
    const side = (p: Point, q: Point, px: number, py: number) => (q[0] - p[0]) * (py - p[1]) - (q[1] - p[1]) * (px - p[0]);
    return side(a, b, x, y) * side(a, b, u, v) <= 0 && side([x, y], [u, v], ...a) * side([x, y], [u, v], ...b) <= 0;
  });

  const chains = joined(pieces);

  const all = <K extends 'blocks' | 'fences' | 'crossings'>(k: K) => squares.flatMap((s) => s[k] as SquareFile[K][number][]);
  return {
    id, file, line, route, main, open, ground, away, along, chainage, trains, reach, ways, paved, unpainted, decks, spansAt, buildingAt, buildings: squares.flatMap((s) => s.buildings), platforms: allPlatforms, over, hallAt, roofAt, canopyAt, roofed, platformAt, treeAt, railAt, poles, walls, walled, chains,
    modern: file.look.wires === 'modern', blocks: all('blocks'), fences: all('fences'), crossings: all('crossings'),
  };
}
export type Region = ReturnType<typeof region>;
