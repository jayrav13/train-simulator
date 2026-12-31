import { assetOf } from '../../files';

/** The small map of a region: its line, streets, side tracks and water, from data/<region>/map.json. tools/route/linemap.py writes it. */
export interface MapFile {
  /** Of the northbound track, m. This and `stations` are there to notice a map that no longer fits its line. */
  length: number;
  /** Where the front of a northbound train stops, x and y, by id */
  stations: Record<string, [number, number]>;
  /** The northbound track. Only for where the region is not loaded: a trip has its route. */
  line: string;
  /** Largest first; each as `decode` reads it, like the others */
  streets: string[];
  sides: string;
  /** Rings, those of islands too */
  water: string;
}

/** x and y of each point in turn, m */
export type Way = number[];

/** Ways are stored in whole metres, each point as its difference from the one before. */
export function decode(text: string): Way[] {
  return text.split(',').filter(Boolean).map((part) => {
    const way = part.match(/-?\d+/g)!.map(Number);
    for (let i = 2; i < way.length; i++) way[i] += way[i - 2];
    return way;
  });
}

/** Ways that lie close together, so that those out of sight can be left out at once */
export interface Patch { x0: number; y0: number; x1: number; y1: number; ways: Way[] }

const PATCH = 4000;

export function patches(ways: Way[]): Patch[] {
  const all = new Map<string, Patch>();
  for (const way of ways) {
    const middle = way.length >> 2;
    const key = `${Math.floor(way[2 * middle] / PATCH)} ${Math.floor(way[2 * middle + 1] / PATCH)}`;
    let p = all.get(key);
    if (!p) all.set(key, p = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, ways: [] });
    p.ways.push(way);
    for (let i = 0; i < way.length; i += 2) {
      p.x0 = Math.min(p.x0, way[i]);
      p.x1 = Math.max(p.x1, way[i]);
      p.y0 = Math.min(p.y0, way[i + 1]);
      p.y1 = Math.max(p.y1, way[i + 1]);
    }
  }
  return [...all.values()];
}

/** Their addresses only: a map is fetched when a trip in its region begins. */
const FILES = import.meta.glob<string>('../../../data/*/map.json', { query: '?url', import: 'default', eager: true });

export async function loadMap(region: string): Promise<MapFile> {
  const r = await assetOf(FILES[`../../../data/${region}/map.json`]);
  if (!r.ok) throw new Error(`No map for ${region}`);
  return r.json() as Promise<MapFile>;
}
