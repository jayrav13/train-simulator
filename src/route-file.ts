/** Shape of the files written by tools/route/build.py. */
import { Route, type RouteData, type SignalSite, type Station } from './sim/route';

/** Points along a track */
export interface Rails { x: number[]; y: number[]; z: number[] }
export interface Side extends Rails {
  /** Whether the track really ends at its first and last point, where it gets buffers, or 2 where it goes on below the line in a tunnel. Left out if neither does */
  stop?: [0 | 1 | 2, 0 | 1 | 2];
  /** Of another railway, such as a subway beside the line: between its rails, m. Left out where it is that of our own tracks */
  gauge?: number;
  /** Where it has a third rail: from and to along it, m, and 1 if that is on its left or -1 on its right */
  third?: [from: number, to: number, side: 1 | -1][];
}
export interface TrackFile extends Rails {
  grade: number[]; curvature: number[];
}
/** One way of running along the line. All its chainages are measured in the direction of travel. */
export interface DirectionFile {
  /** Number of the track, or of those it uses in turn */
  track: string;
  /** Whether trains run against the order of the track's points */
  reversed: boolean;
  speedLimits: { s: number; mph: number }[];
  stations: Station[];
  mileposts: { mile: number; s: number }[];
  signals: SignalSite[];
}
export type Direction = 'north' | 'south';
export interface RouteFile {
  name: string;
  attribution: string;
  step: number;
  look: {
    /** Style of the overhead line supports */
    wires: 'pennsylvania' | 'modern';
    /** Above the rail, m */
    platformHeight: number;
    /** Widest platform canopy, m */
    canopyWidth: number;
  };
  /** Size of each file that a region needs all the time, bytes */
  files: Record<'line.json' | 'far.bin' | 'photo/far.webp', number>;
  /** Everything beside the track is in one file per square: its place in squares from the origin, and its size in bytes */
  world: { square: number; squares: [number, number, number][] };
  directions: Record<Direction, DirectionFile>;
  /** Points of every track, from south to north */
  /** The track along which scenery is placed: `s` in line.json and in the squares counts from its southern end */
  main: string;
  tracks: Record<string, TrackFile>;
  /** The way trains run in a direction where they change from one track to another */
  paths?: Partial<Record<Direction, TrackFile>>;
  terrain: {
    chunk: number;
    keys: [number, number][];
    /** Grid spacing of each chunk, m */
    cells: number[];
    /** Area covered by the coarse aerial photo */
    photo: { x0: number; y0: number; x1: number; y1: number };
    far: { x0: number; y0: number; cell: number; nx: number; ny: number };
  };
}
/** What is needed along the whole line, wherever the train is */
export interface LineFile {
  /** Other tracks beside the main ones, which no train uses */
  sides: Side[];
  /** Overhead line supports: chainage, x, y, direction x and y, rail height, then offsets to the left of
   *  the northbound track: right pole, left pole, each track, and each path */
  supports: number[][];
  /** Supports without poles, by chainage: fixed to a tunnel, or hung from a bridge this high above the rails */
  hung: [number, number][];
  /** Where a track has a height of its own, by chainage: how far the right and the left pole of a support stand above or below its rail height */
  tilted?: [s: number, right: number, left: number][];
  /** And where there is room between it and the others, a second pair of poles at the same chainage: rail height there, right and left
   *  pole as above, and the numbers of the tracks whose wires they carry. The support itself carries the rest. */
  apart?: [s: number, z: number, right: number, left: number, ...tracks: number[]][];
  /** Where not every track has a wire: chainage of the support, then the numbers of those without. Tracks are counted
   *  as their offsets are, the paths of trains that change tracks after them */
  bare: number[][];
  /** Stretches of the northbound track with something overhead */
  under: [number, number][];
  /** Tunnels, from and to, along the northbound track */
  tunnels: [number, number][];
  /** The part of a tunnel, from and to, that is the wide hall of a station */
  hall?: [number, number];
}
/** What stands in one square of the world. Heights and trees follow as packed numbers. */
export interface SquareFile {
  buildings: Building[];
  platforms: Platform[];
  decks: Deck[];
  /** Abutments and piers: x, y, angle of the thin side, thickness, width, bottom, top, and 1 for a pier made of columns */
  blocks: [x: number, y: number, angle: number, thick: number, across: number, bottom: number, top: number, columns?: 0 | 1, mast?: number][];
  /** Arches and lift spans that the line runs through; only squares that have any list them */
  steel?: Steel[];
  /** Roofs over the tunnels of other railways, from the mouth inwards to where the land covers them: left x, y, right x, y, top and the
   *  foot of its walls, every few metres. Only squares that have any list them, and the next */
  lids?: Lid[];
  /** Low walls beside the tracks of other railways: x, y, foot and top */
  barriers?: [x: number, y: number, foot: number, top: number][][];
  /** Roads and paths across the rails. `gates` are the lowered arms, each [x, y, angle, length, height] from its post;
   *  `tracks` the pieces of track that lie in it, along the middle at the height of the rails. */
  crossings: (Deck & { tracks: [x: number, y: number, z: number][][]; gates: [x: number, y: number, angle: number, length: number, z: number][] })[];
  /** Streets, driveways and paths to paint on the ground: kind (0 street, 1 driveway or car park, 2 path, 3 nothing, over the others), width, and
   *  then x and y of each point. All in decimetres, from the south-west corner of the square. */
  streets: number[][];
  /** Streets with lines on them: lanes, 1 if one way, 1 if the edges have lines, and then points as above */
  marks: number[][];
  /** Points across the street along each crosswalk, as above */
  walks: number[][];
  /** Rows of parking bays: from x, y to x, y through the middle of the bays, with the lane on the left, as above */
  rows: [number, number, number, number][];
  /** Lines along streets that cars stand on, in the direction they face, as above */
  kerbs: number[][];
  /** Pieces of tunnel around the tracks: left x, y, right x, y at the walls and rail height, every few metres. `at` is the
   *  northbound chainage of the first, and `mouths` the height of the wall around an opening at either end, or 0 */
  tunnels: Tunnel[];
  /** Ground points along each fence */
  fences: [number, number, number][][];
  /** Where a wall between a street and the bank of the line cuts the squares of the ground: chunk x and y, the pieces of
   *  those squares as [column, row, then x, y and height of each corner], and the walls, with the street on the left, as
   *  [column, row, then x, y, foot and top at either end]. In centimetres, x and y from the corner of the square. Only where there are any. */
  cuts?: [x: number, y: number, pieces: number[][], walls: number[][]][];
  /** Chunk x, chunk y and first height of each terrain chunk */
  ground: [number, number, number][];
  /** `low` is the lowest ground under a tree. Each chunk: x, y and number of trees. */
  trees: { low: number; chunks: [number, number, number][] };
}
export type Lid = [leftX: number, leftY: number, rightX: number, rightY: number, top: number, foot: number][];
export interface Steel {
  kind: 'arch' | 'lift';
  /** Where the span begins and ends, at the height of the rails */
  ends: [x: number, y: number, z: number][];
  /** From its middle to either side, and from the rails to its top, or that of its towers, m */
  half: number;
  high: number;
  /** Beams between two arches that the wires hang from: how far along the span, from 0 to 1 */
  beams?: number[];
}
/** Prism from height z to top */
export interface Building {
  p: [number, number][];
  /** Courtyards inside that outline, open to the sky. Cameras take them for part of the building, as they never go into one. */
  courts?: [number, number][][];
  z: number;
  top: number;
  /** A `roof` is open below, on posts; a `tank` has no windows. A `depot` is the small building of a station, a `hall` a large one or one over the
   *  line, a `tower` holds the stairs or the lift of a footbridge, and in a `garage` cars park */
  kind: 'house' | 'commercial' | 'industrial' | 'shed' | 'roof' | 'tank' | 'depot' | 'hall' | 'tower' | 'garage';
  /** Set on what stands over the line, so that its underside shows */
  over?: 1;
  /** Doors where a side track runs in: x, y, foot, angle of the wall, height */
  doors?: [x: number, y: number, z: number, angle: number, high: number][];
  /** Pitched roof: centre x and y, ridge direction x and y, length, width */
  ridge?: [number, number, number, number, number, number];
}
export interface Platform {
  p: [number, number][];
  /** At each point of the outline: height of the rails beside it, and of the foot of the platform's wall */
  wall: [number, number][];
  name: string;
  /** Above the rails, m, at a railway whose platforms are not as high as those of the line */
  high?: number;
  /** The surface and the warning strips, cut into short pieces as they follow the track up and down: x, y and height of the rails */
  top: [number, number, number][][];
  strip: [number, number, number][][];
  /** In a hall below ground */
  hall?: 1;
  /** Only in such a hall, whose posts carry the ceiling: the centre line every 4 m, as x, y, width, 1 if the nearest track is on the left, and the height of its rails */
  axis?: [number, number, number, number, number][];
  // What stands on it, from tools/route/stations.py. All heights are absolute.
  roofs?: PlatformRoof[];
  /** x, y, angle with the track on the right, length, depth, floor, height, and the foot of its base if it reaches past the platform */
  shelters?: [x: number, y: number, angle: number, length: number, depth: number, floor: number, high: number, foot?: number][];
  /** Steps and ramps, from the top down. An `open` one leads up from a platform, and has air below it */
  flights?: { p: [x: number, y: number, z: number][]; w: number; ramp?: 1; open?: 1 }[];
  /** Steps down through the platform: the way at the height of its top, and how deep the opening is before it gets dark */
  wells?: { p: [x: number, y: number, z: number][]; w: number; deep: number }[];
  /** Railings: their foot */
  rails?: [x: number, y: number, z: number][][];
  /** x, y, angle with the track on the right, floor; for a lamp also 0 if it has an arm to either side */
  lamps?: [x: number, y: number, angle: number, z: number, sides?: 0 | 1][];
  benches?: [x: number, y: number, angle: number, z: number][];
  bins?: [x: number, y: number, angle: number, z: number][];
  /** A ticket machine and a case for notices beside each other */
  machines?: [x: number, y: number, angle: number, z: number][];
  /** Colours of its roofs, and of posts, lamps and shelters, where they are known */
  paint?: [roof: number, steel: number];
}
export interface PlatformRoof {
  /** Where its straight pieces meet: left x, y, right x, y, underside */
  s: [number, number, number, number, number][];
  /** 0 flat, 1 highest in the middle, 2 lowest in the middle, 3 sloping to one side */
  form: 0 | 1 | 2 | 3;
  /** How many rows its posts stand in: each holds the whole of its width, or its half */
  rows: 1 | 2;
  /** x, y, angle, foot, top */
  posts: [x: number, y: number, angle: number, z: number, top: number][];
}
export interface Tunnel {
  sections: [number, number, number, number, number][];
  at: number;
  mouths: [number, number];
  /** Only for a wide hall with a flat ceiling: the middle of each tunnel that opens into its first piece, and 1 where a wall ends it */
  hall?: [x: number, y: number][];
  shut?: 0 | 1;
}
export interface Deck {
  /** A `viaduct` carries a track of another railway, and is of concrete */
  kind: 'road' | 'foot' | 'ramp' | 'rail' | 'viaduct';
  depth: number;
  /** Left x, y, right x, y, top height */
  sections: [number, number, number, number, number][];
  lanes?: number;
  oneway?: boolean;
  /** Whether a rail bridge has a girder on its left and right */
  walls?: [number, number];
  /** Where it runs into another deck, for each piece between two sections: 1 for no wall on the left, 2 on the right, 4 for no lines */
  open?: number[];
}

/** Every pole of the wires: the chainage of its support, its place, and the height of the rails that it stands beside */
export function polesOf({ supports, hung, tilted, apart }: Pick<LineFile, 'supports' | 'hung' | 'tilted' | 'apart'>): { s: number; x: number; y: number; z: number }[] {
  const without = new Set(hung.map(([s]) => s));
  return supports.filter(([s]) => !without.has(Math.round(s * 10) / 10)).flatMap(([s, x, y, dx, dy, z, right, left]) => {
    const [, up, over] = tilted?.find(([at]) => at === s) ?? [s, 0, 0];
    const second = apart?.find(([at]) => at === s);
    return [[right, z + up], [left, z + over], ...(second ? [[second[2], second[1]], [second[3], second[1]]] : [])]
      .map(([o, height]) => ({ s, x: x - dy * o, y: y + dx * o, z: height }));
  });
}

/** The rails a train follows one way: a track, or a path that changes from one to another. */
export const wayOf = (f: RouteFile, direction: Direction) => f.paths?.[direction] ?? f.tracks[f.directions[direction].track];

/** Distance from a point to a track, m */
function away({ x, y }: Rails, [px, py]: [number, number]): number {
  let best = Infinity;
  for (let i = 1; i < x.length; i++) {
    const [dx, dy] = [x[i] - x[i - 1], y[i] - y[i - 1]];
    const u = Math.min(Math.max(((px - x[i - 1]) * dx + (py - y[i - 1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
    best = Math.min(best, (x[i - 1] + dx * u - px) ** 2 + (y[i - 1] + dy * u - py) ** 2);
  }
  return Math.sqrt(best);
}

/** Number of the track a train uses from one place to another, or of both where it changes on the way. A direction's `track` has those of the whole line. */
export function trackBetween(f: RouteFile, direction: Direction, route: Route, from: number, to: number): string {
  const { track } = f.directions[direction];
  const numbers = track.split(', then ');
  if (numbers.length < 2) return track;
  const on = [from, to].map((s) => {
    const { x, y } = route.position(s);
    return numbers.reduce((a, b) => (away(f.tracks[b], [x, y]) < away(f.tracks[a], [x, y]) ? b : a));
  });
  return [...new Set(on)].join(', then ');
}

/** The line as seen by a train running one way. */
export function routeFor(f: RouteFile, direction: Direction): Route {
  const { track, reversed, ...rest } = f.directions[direction];
  const { x, y, z, grade, curvature } = wayOf(f, direction);
  const run = (a: number[], sign = 1) => (reversed ? a.map((_, i) => sign * a[a.length - 1 - i]) : a);
  const data: RouteData = {
    name: f.name, attribution: f.attribution, step: f.step, track, ...rest,
    // Uphill one way is downhill the other, and a left-hand curve becomes a right-hand one.
    x: run(x), y: run(y), z: run(z), grade: run(grade, -1), curvature: run(curvature, -1),
  };
  return new Route(data);
}

/** Which way a train between two stations runs. */
export function directionOf(f: RouteFile, { from, to }: { from: string; to: string }): Direction {
  const ids = f.directions.north.stations.map((s) => s.id);
  const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
  if (a < 0 || b < 0 || a === b) throw new Error(`No trip from ${from} to ${to}`);
  return b > a ? 'north' : 'south';
}

/** Whether a deck carries tracks, of the line or of another railway, rather than a road or a path */
export const railed = ({ kind }: { kind?: Deck['kind'] }) => kind === 'rail' || kind === 'viaduct';
