import type { LineFile, Rails, RouteFile } from '../../../route-file';

/**
 * The station's own coordinates: `u` metres east along the platforms from where our line ends, `v` metres
 * north of it, and `h` above the rails. Eighth Avenue is at u = -235 and Seventh at +39.
 */
export type P = [u: number, v: number, h: number];

/** Where the line ends, and the way the platforms run, in route coordinates */
const [OX, OY] = [64140.606, 59435.489];
const [AX, AY] = [0.8794375769, -0.4760142312];

export const toRoute = (u: number, v: number): [number, number] => [OX + AX * u - AY * v, OY + AY * u + AX * v];
export const toStation = (x: number, y: number): [number, number] => [(x - OX) * AX + (y - OY) * AY, (y - OY) * AX - (x - OX) * AY];

/** Nothing stands nearer to the middle of a track than this, from platform height up, m */
export const CLEAR = 1.7;
/** Rails are looked up in cells this long, m */
const CELL = 10;
/** The station begins this far west of the end of the line at most, m */
const WEST = -1200;

type Line = [u: number, v: number][];

/** The tracks below New York, in the station's coordinates. */
export class Site {
  /** Every track, also those that no train of ours uses */
  readonly rails: Line[];
  /** The way of our trains towards New York and away from it */
  readonly north: Line;
  readonly south: Line;
  /** Where the tunnels from New Jersey end and the station's own roof begins */
  readonly start: number;
  private readonly heights: [u: number, z: number][];
  private readonly cells = new Map<number, [number, number, number, number][]>();

  constructor(file: RouteFile, line: LineFile) {
    const inside = (t: Rails): Line[] => {
      const parts: Line[] = [[]];
      t.x.forEach((x, i) => {
        const [u, v] = toStation(x, t.y[i]);
        if (u > WEST && Math.abs(v) < 130) parts.at(-1)!.push([u, v]);
        else if (parts.at(-1)!.length) parts.push([]);
      });
      return parts.filter((p) => p.length > 1);
    };
    const ways = (['north', 'south'] as const).map((d) => file.paths?.[d] ?? file.tracks[file.directions[d].track]);
    [this.north, this.south] = ways.map((t) => inside(t)[0]);
    this.rails = [...Object.values(file.tracks), ...ways, ...line.sides].flatMap(inside);
    const main = file.tracks[file.main];
    this.heights = main.x.flatMap((x, i): [number, number][] => {
      const [u] = toStation(x, main.y[i]);
      return u > WEST ? [[u, main.z[i]]] : [];
    });
    const first = Math.round((line.hall?.[0] ?? 0) / file.step);
    this.start = toStation(main.x[first], main.y[first])[0];
    for (const r of this.rails) {
      for (let i = 1; i < r.length; i++) {
        const [a, b] = [r[i - 1], r[i]];
        for (let k = Math.floor(Math.min(a[0], b[0]) / CELL); k <= Math.floor(Math.max(a[0], b[0]) / CELL); k++) {
          if (!this.cells.has(k)) this.cells.set(k, []);
          this.cells.get(k)!.push([a[0], a[1], b[0], b[1]]);
        }
      }
    }
  }

  /** Height of the rails, which all lie level across the station. */
  level(u: number): number {
    const h = this.heights;
    if (u <= h[0][0]) return h[0][1];
    // Points are evenly spaced, so the place is nearly known.
    let i = Math.min(Math.max(Math.floor(((u - h[0][0]) / (h.at(-1)![0] - h[0][0])) * (h.length - 1)), 0), h.length - 2);
    while (i > 0 && h[i][0] > u) i--;
    while (i < h.length - 2 && h[i + 1][0] < u) i++;
    const w = Math.min(Math.max((u - h[i][0]) / (h[i + 1][0] - h[i][0]), 0), 1);
    return h[i][1] + (h[i + 1][1] - h[i][1]) * w;
  }

  /** In route coordinates. */
  place([u, v, h]: P): [number, number, number] {
    return [...toRoute(u, v), this.level(u) + h];
  }

  /** Distance from a point to the middle of the nearest track, m. */
  away(u: number, v: number, within = 12): number {
    let best = Infinity;
    for (let k = Math.floor((u - within) / CELL); k <= Math.floor((u + within) / CELL); k++) {
      const pieces = this.cells.get(k) ?? [];
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i], ax = p[0], ay = p[1], by = p[3];
        // Most tracks are too far north or south to be nearer.
        if (Math.min(ay, by) - v > best || v - Math.max(ay, by) > best) continue;
        const dx = p[2] - ax, dy = by - ay;
        const t = Math.min(Math.max(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1), 0), 1);
        best = Math.min(best, Math.hypot(ax + dx * t - u, ay + dy * t - v));
      }
    }
    return best;
  }

  /** Whether a box, `along` by `across` metres and turned to the platforms, is clear of every track. */
  clear(u: number, v: number, along: number, across: number, room = CLEAR): boolean {
    // Tracks further off than that need no look.
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) if (this.away(u + (a * along) / 2, v + (b * across) / 2, room) < room) return false;
    return true;
  }

  /** Where the tracks cross a line across the station, from south to north. */
  across(u: number): number[] {
    const found: number[] = [];
    for (const [ax, ay, bx, by] of this.cells.get(Math.floor(u / CELL)) ?? []) {
      if ((ax - u) * (bx - u) > 0 || ax === bx) continue;
      const v = ay + ((by - ay) * (u - ax)) / (bx - ax);
      if (!found.some((o) => Math.abs(o - v) < 0.3)) found.push(v);
    }
    return found.sort((a, b) => a - b);
  }

  /** How far north one of our two ways lies at a place along the station. */
  static at(way: Line, u: number): number {
    let [lo, hi] = [0, way.length - 1];
    if (u <= way[0][0]) return way[0][1];
    if (u >= way[hi][0]) return way[hi][1];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (way[mid][0] <= u) lo = mid; else hi = mid;
    }
    return way[lo][1] + ((way[hi][1] - way[lo][1]) * (u - way[lo][0])) / (way[hi][0] - way[lo][0] || 1);
  }
}
