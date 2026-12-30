import type { Building, Deck } from '../route-file';

/** A place in route coordinates: east, north, up */
export type Place = [number, number, number];

type Solid = Pick<Building, 'p' | 'z' | 'top'>;

/** Height of the walls and fences along a bridge, m */
const PARAPET = 1.5;

interface Obstacles { buildings: Solid[]; decks: Pick<Deck, 'depth' | 'sections'>[] }

/** Finds whether buildings or bridges stand between two places. */
export class Sight {
  private readonly solids = new Map<Obstacles, { b: Solid; x0: number; x1: number; y0: number; y1: number }[]>();

  remove(square: Obstacles) { this.solids.delete(square); }

  add(square: Obstacles) {
    const { buildings, decks } = square;
    const spans = decks.flatMap(({ depth, sections }) => sections.slice(1).map((b, i): Solid => {
      const a = sections[i];
      return {
        p: [[a[0], a[1]], [a[2], a[3]], [b[2], b[3]], [b[0], b[1]]],
        z: Math.min(a[4], b[4]) - depth, top: Math.max(a[4], b[4]) + PARAPET,
      };
    }));
    this.solids.set(square, [...buildings, ...spans].map((b) => {
      const [x, y] = [b.p.map((q) => q[0]), b.p.map((q) => q[1])];
      return { b, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
    }));
  }

  clear(from: Place, to: Place): boolean {
    const [x0, x1] = [Math.min(from[0], to[0]), Math.max(from[0], to[0])];
    const [y0, y1] = [Math.min(from[1], to[1]), Math.max(from[1], to[1])];
    for (const solids of this.solids.values()) {
      if (solids.some((s) => s.x0 <= x1 && s.x1 >= x0 && s.y0 <= y1 && s.y1 >= y0 && crosses(s.b, from, to))) return false;
    }
    return true;
  }
}

/** Whether a straight line meets a prism. */
function crosses({ p, z, top }: Solid, a: Place, b: Place): boolean {
  // The part of the line between the floor and roof heights.
  let [t0, t1] = [0, 1];
  const rise = b[2] - a[2];
  if (Math.abs(rise) < 1e-6) {
    if (a[2] < z || a[2] > top) return false;
  } else {
    const [u, v] = [(z - a[2]) / rise, (top - a[2]) / rise];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return false;
  }
  const at = (t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const [ax, ay] = at(t0);
  const [bx, by] = at(t1);
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [[cx, cy], [dx, dy]] = [p[i], p[j]];
    if (cy > ay !== dy > ay && ax < ((dx - cx) * (ay - cy)) / (dy - cy) + cx) inside = !inside;
    const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    const other = (x: number, y: number) => (dx - cx) * (y - cy) - (dy - cy) * (x - cx);
    if (side(cx, cy) > 0 !== side(dx, dy) > 0 && other(ax, ay) > 0 !== other(bx, by) > 0) return true;
  }
  return inside;
}

/** Where the chase camera sits around the locomotive. */
export interface Orbit { yaw: number; pitch: number; distance: number }

/** Camera place for an orbit. `behind` is the direction from the train's nose to its tail, east and north. */
export function orbitPlace(focus: Place, behind: [number, number], { yaw, pitch, distance }: Orbit): Place {
  const angle = Math.atan2(behind[1], behind[0]) + yaw;
  const flat = Math.cos(pitch) * distance;
  return [focus[0] + Math.cos(angle) * flat, focus[1] + Math.sin(angle) * flat, focus[2] + Math.sin(pitch) * distance];
}

/** The wanted view if nothing is in the way, otherwise the most similar one that shows the whole locomotive. */
export function clearOrbit(sight: Sight, focus: Place, behind: [number, number], wanted: Orbit): Orbit {
  const ends = [-8, 0, 8].map((d): Place => [focus[0] + behind[0] * d, focus[1] + behind[1] * d, focus[2]]);
  const good = (o: Orbit) => {
    const camera = orbitPlace(focus, behind, o);
    return ends.every((e) => sight.clear(e, camera));
  };
  if (good(wanted)) return wanted;
  // Lower first, to look in under a building over the tracks; then closer; then from the other side.
  for (const yaw of [wanted.yaw, -wanted.yaw]) {
    for (const size of [1, 0.8, 0.6, 0.45]) {
      for (const pitch of [wanted.pitch, 0.14, 0.08, 0.04]) {
        const o = { yaw, pitch: Math.min(pitch, wanted.pitch), distance: Math.max(wanted.distance * size, 12) };
        if (good(o)) return o;
      }
    }
  }
  return wanted;
}
