import { landmarks, without } from '../../src/render/landmarks';
import type { WorldData } from '../../src/render/load';
import { readRegion } from '../../tests/world';
import { region, topOf, type Region, type Span } from './region';

/** A region without what stations made by hand take the place of: nobody sees that */
export async function drawn(id: string): Promise<Region> {
  const built = readRegion(id);
  const special = await landmarks({ region: id, file: built.file, line: built.line } as WorldData);
  return region(id, { ...built, squares: built.squares.map((s) => without(s, special)) });
}

export type Place = [x: number, y: number, z: number];

/** Nothing is looked for further away, m */
const FAR = 1500;
/** Girders of a railway bridge, how thick and how high above its floor, and a roof on posts, as `bridges.ts` and `buildings.ts` draw them, m */
const [GIRDER, HIGH, SLAB] = [0.35, 1.15, 0.4];

/** Whether a place is in one of the two girders that stand on a span */
function girder(q: Span, [x, y, z]: Place): boolean {
  const over = z - topOf(q, x, y);
  if (q.deck.kind !== 'rail' || over < 0 || over > HIGH) return false;
  const { a, b } = q;
  return [0, 2].some((k) => {
    const [dx, dy] = [b[k] - a[k], b[k + 1] - a[k + 1]];
    return !!q.deck.walls?.[k / 2] && Math.abs(dx * (y - a[k + 1]) - dy * (x - a[k])) / (Math.hypot(dx, dy) || 1) < GIRDER;
  });
}

/** What is at a place, as far as the map has it: no trees, masts or trains, and no stations made by hand */
function thing(r: Region, [x, y, z]: Place): string | null {
  const spans = r.spansAt(x, y);
  if (spans.some((q) => girder(q, [x, y, z]))) return 'a girder of a railway bridge';
  const span = spans.find((q) => { const top = topOf(q, x, y); return z < top && z > top - q.deck.depth - (q.deck.kind === 'ramp' ? 20 : 0); });
  if (span) return { road: 'a road bridge', foot: 'a footbridge', ramp: 'a ramp', rail: 'a railway bridge', viaduct: 'a viaduct' }[span.deck.kind];
  const building = r.buildingAt(x, y);
  if (building && z < building.top && z > building.z) return 'a building';
  // Both are open below, and their posts are too thin to be named
  const roof = r.roofAt(x, y);
  if (roof && z < roof.top && z > roof.top - SLAB) return 'a roof on posts';
  const canopy = r.canopyAt(x, y);
  if (canopy && z < canopy.top && z > canopy.z) return 'a roof over a platform';
  const hall = r.hallAt(x, y);
  if (hall && z < hall.top && z > hall.z) return 'a building over the line';
  const ground = r.ground(x, y);
  const platform = r.platformAt(x, y);
  if (platform && z < platform.top && z > ground) return 'a platform';
  if (r.blocks.some(([u, v, angle, thick, across, bottom, top]) => {
    const [dx, dy, c, s] = [x - u, y - v, Math.cos(angle), Math.sin(angle)];
    return z > bottom && z < top && Math.abs(dx * c + dy * s) < thick / 2 && Math.abs(dy * c - dx * s) < across / 2;
  })) return 'a pier or end wall';
  if (!(z < ground)) return null;
  return r.paved(x, y) ? 'a street' : r.railAt(x, y).distance < 1.6 ? 'a track' : 'the land';
}

/** The first thing that a line of sight from `eye` towards `to` meets, or null if there is none */
export function meets(r: Region, eye: Place, to: Place): { what: string; at: Place; far: number } | null {
  const d = to.map((v, k) => v - eye[k]);
  const long = Math.hypot(...d);
  const at = (m: number) => eye.map((v, k) => v + (d[k] / long) * m) as Place;
  // What the camera itself stands in would be met at once: it has left that when the way is free.
  let [free, before] = [false, 0];
  for (let m = 1; m < FAR; m += Math.max(0.25, m * 0.0015)) {
    const what = thing(r, at(m));
    if (!what) { [free, before] = [true, m]; continue; }
    if (!free) continue;
    let [near, far] = [before, m];
    for (let i = 0; i < 8; i++) { const middle = (near + far) / 2; if (thing(r, at(middle))) far = middle; else near = middle; }
    return { what, at: at(far), far };
  }
  return null;
}
