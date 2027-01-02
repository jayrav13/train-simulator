import type { LineFile, RouteFile, SquareFile, TrackFile } from '../route-file';

/** Reads the files that tools/route/pack.py writes. Both must agree. */

const HEIGHT = 0.01; // one step of a stored height, m
const FAR_HEIGHT = 0.1; // one step of a stored height of the far land, m
const TREE = 0.1; // one step of a stored tree height, m
/** What is known at each point of a track, with the steps in a metre or a unit, and how often differences were taken */
const TRACK: [field: keyof TrackFile, steps: number, times: number][] = [['x', 1000, 3], ['y', 1000, 3], ['z', 1000, 2], ['grade', 1e6, 3], ['curvature', 1e7, 3]];
/** Numbers kept for each tree: x, y, ground height, tree height, color. */
export const TREE_FIELDS = 5;

export interface Square extends Omit<SquareFile, 'ground' | 'trees'> {
  /** Heights of each terrain chunk, west to east and then south to north */
  ground: { key: string; heights: Float32Array }[];
  trees: Float32Array;
  /** How many of the trees, in order, stand on each terrain chunk */
  woods: number[];
}

/** A length, a JSON description of that length, and then the data. */
function open<T>(bytes: Uint8Array): { about: T; data: Uint8Array } {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  return { about: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as T, data: bytes.subarray(4 + length) };
}

/** Each height is stored as its difference from what the points to the west and south suggest. */
function grid(data: Uint8Array, at: number, nx: number, ny: number, first: number, step = HEIGHT): Float32Array {
  const count = nx * ny;
  const below = new Int32Array(nx);
  const out = new Float32Array(count);
  for (let j = 0, i = 0; j < ny; j++) {
    let height = first;
    for (let k = 0; k < nx; k++, i++) {
      const v = data[at + i] | (data[at + count + i] << 8);
      below[k] += (v >>> 1) ^ -(v & 1);
      height += below[k];
      out[i] = height * step;
    }
  }
  return out;
}

/** What is known about a line, and the points of its tracks: the very numbers that the build rounded, as a whole number divided by 1000 is the one nearest to its decimals. */
export function readRoute(bytes: Uint8Array): RouteFile {
  const { about: { tracks, paths, ...rest }, data } = open<Omit<RouteFile, 'tracks' | 'paths'> & Record<'tracks' | 'paths', Record<string, number> | undefined>>(bytes);
  let at = 0;
  const points = (count: number) => Object.fromEntries(TRACK.map(([field, steps, times]) => {
    const list = new Array<number>(count);
    const sums = [0, 0, 0];
    for (let i = at; i < at + count; i++) {
      const v = data[i] | (data[i + count] << 8) | (data[i + 2 * count] << 16) | (data[i + 3 * count] << 24);
      let sum = (v >>> 1) ^ -(v & 1);
      for (let k = 0; k < times; k++) sum = sums[k] += sum;
      list[i - at] = sum / steps;
    }
    at += 4 * count;
    return [field, list];
  })) as unknown as TrackFile;
  const all = (counts: Record<string, number>) => Object.fromEntries(Object.entries(counts).map(([name, count]) => [name, points(count)]));
  const file: RouteFile = { ...rest, tracks: all(tracks ?? {}), ...(paths && { paths: all(paths) }) };
  if (at !== data.length) throw new Error('The route is not as long as it says. Run: npm run route');
  return file;
}

/** What stands along a line. Points of side tracks and supports of wires come as differences of differences, in whole `steps`, the supports in columns: back to the
 *  very numbers that the build rounded, as in `readRoute`. */
export function readLine(bytes: Uint8Array): LineFile {
  const { steps, ...line } = JSON.parse(new TextDecoder().decode(bytes)) as LineFile & { steps?: number };
  if (!steps) return line; // of a build before #311
  // In place, as nobody else has these lists
  const plain = (list: number[]) => {
    let [by, sum] = [0, 0];
    for (let i = 0; i < list.length; i++) list[i] = (sum += by += list[i]) / steps;
    return list;
  };
  for (const { x, y, z } of line.sides) for (const list of [x, y, z]) plain(list);
  const columns = line.supports.map(plain);
  return { ...line, supports: (columns[0] ?? []).map((_, i) => columns.map((c) => c[i])) };
}

/** The land out to the horizon. */
export function readFar({ terrain: { far } }: RouteFile, bytes: Uint8Array): Float32Array {
  const { about, data } = open<{ first: number }>(bytes);
  return grid(data, 0, far.nx, far.ny, about.first, FAR_HEIGHT);
}

export function readSquare({ terrain, world }: RouteFile, kx: number, ky: number, bytes: Uint8Array): Square {
  const { about: { ground, trees, ...rest }, data } = open<SquareFile>(bytes);
  const cells = new Map(terrain.keys.map((k, i) => [k.join('_'), terrain.cells[i]]));
  let at = 0;
  const chunks = ground.map(([x, y, first]) => {
    const key = `${x}_${y}`;
    const cell = cells.get(key)!;
    const n = terrain.chunk / cell + 1;
    const heights = grid(data, at, n, n, first);
    at += 2 * n * n;
    // Where a coarser chunk adjoins, points between its own lie exactly on its edge, so no gaps show.
    for (const [dx, dy, start, step] of [[-1, 0, 0, n], [1, 0, n - 1, n], [0, -1, 0, 1], [0, 1, n * (n - 1), 1]]) {
      if ((cells.get(`${x + dx}_${y + dy}`) ?? 0) <= cell) continue;
      for (let i = 1; i < n; i += 2) {
        heights[start + i * step] = (heights[start + (i - 1) * step] + heights[start + (i + 1) * step]) / 2;
      }
    }
    return { key, heights };
  });

  const count = trees.chunks.reduce((sum, [, , n]) => sum + n, 0);
  const list = new Float32Array(count * TREE_FIELDS);
  const wide = (column: number, i: number) => data[at + column * count + i] | (data[at + (column + 1) * count + i] << 8);
  const byte = (column: number, i: number) => data[at + column * count + i];
  for (let i = 0; i < count; i++) {
    list.set([
      kx * world.square + wide(0, i) + 0.5, ky * world.square + wide(2, i) + 0.5, (trees.low + wide(4, i)) * HEIGHT,
      byte(6, i) * TREE, byte(7, i) * 65536 + byte(8, i) * 256 + byte(9, i),
    ], i * TREE_FIELDS);
  }
  if (at + count * 10 !== data.length) throw new Error(`Square ${kx}_${ky} is not as long as it says. Run: npm run route`);
  return { ...rest, ground: chunks, trees: list, woods: trees.chunks.map(([, , n]) => n) };
}
