import { KINDS, type Kind, type Raw } from './check';
import { Near, type Region } from './region';

type Spot = Pick<Raw, 'x' | 'y' | 'z'>;

/** One fault, after what belongs together was joined */
export interface Fault extends Raw {
  /** From one end to the other, m */
  long: number;
  /** Share of the places a train passes nearby from which it can be seen */
  seen: number;
  /** How bad it looks from a train, from 0 to about 100 */
  score: number;
  /** Chainage northbound, and its side for a northbound train */
  s: number;
  left: boolean;
}

/** Finds of one kind up to this far apart are one fault, m */
const TOGETHER = 16;
/** How much worse than others a kind looks, and the size at which it looks as bad as it can */
const WEIGHT: Record<Kind, [number, number]> = {
  steep: [0.8, 0.5], hump: [0.8, 2.5], tilt: [0.7, 3.5], jagged: [0.7, 4], bank: [0.35, 6], mound: [0.7, 2],
  hanging: [1, 5], sunk: [0.8, 4], loose: [0.35, 1], buried: [0.8, 2], wedge: [0.6, 30], blocked: [0.6, 3], through: [0.9, 2], pier: [0.25, 1], pole: [0.2, 1], fence: [0.8, 1], building: [0.25, 4], track: [0.25, 1], crossing: [0.7, 1],
  stub: [1, 4], mast: [0.8, 4], crowded: [1, 2], torn: [0.5, 8], over: [0.7, 2], mounds: [0.7, 8], banked: [0.5, 4],
};

/** Joins what belongs together, and puts what looks worst from a train first. */
export function rank(r: Region, raws: Raw[]): Fault[] {
  const faults: Fault[] = [];
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const own = raws.filter((h) => h.kind === kind);
    const near = new Near<number>(TOGETHER);
    own.forEach((h, i) => near.add(i, h.x - TOGETHER, h.y - TOGETHER, h.x + TOGETHER, h.y + TOGETHER));
    const done = new Set<number>();
    own.forEach((_, first) => {
      if (done.has(first)) return;
      const group = [first];
      done.add(first);
      for (const i of group) for (const j of near.at(own[i].x, own[i].y)) {
        if (done.has(j) || Math.hypot(own[i].x - own[j].x, own[i].y - own[j].y) > TOGETHER) continue;
        done.add(j);
        group.push(j);
      }
      faults.push(join(r, group.map((i) => own[i])));
    });
  }
  return faults.sort((a, b) => b.score - a.score);
}

/** Faults around one that is worse, on the same side of the line, are one place to a player. */
export interface Place { lead: Fault; faults: Fault[]; /** That of its worst fault, and more where others of other kinds are beside it */ score: number }

/** Where to look, the worst first. */
export function places(faults: Fault[]): Place[] {
  const found: Place[] = [];
  for (const f of faults) {
    const p = found.find(({ lead: l }) => l.left === f.left && Math.hypot(l.x - f.x, l.y - f.y) < 45);
    if (p) p.faults.push(f); else found.push({ lead: f, faults: [f], score: 0 });
  }
  for (const p of found) {
    // They come the worst first, so the first of a kind is its worst.
    const others = p.faults.filter((f, i) => p.faults.findIndex((g) => g.kind === f.kind) === i).slice(1);
    p.score = Math.min(p.lead.score + others.reduce((sum, f) => sum + f.score, 0) / 4, 100);
  }
  return found.sort((a, b) => b.score - a.score);
}

function join(r: Region, group: Raw[]): Fault {
  const [top, full] = WEIGHT[group[0].kind];
  const near = (h: Raw) => 1 / (1 + Math.max(h.away - 15, 0) / 60);
  // What is only just too much is hardly noticed.
  const none = KINDS[group[0].kind].limit / 2;
  const bad = (h: Raw) => Math.min((h.size - none) / (full - none), 1) * near(h);
  const worst = group.reduce((a, b) => (bad(b) > bad(a) ? b : a));
  const box = [group.map((h) => h.x), group.map((h) => h.y)].map((v) => Math.max(...v) - Math.min(...v));
  const long = Math.hypot(...box);
  const seen = view(r, worst);
  // What is uneven catches the eye where it goes on for a while. A street that breaks off needs little, and a bridge that ends in the air nothing.
  const enough = { jagged: 35, tilt: 35, bank: 35, mound: 20, torn: 20, mounds: 30, over: 10, hump: 5, steep: 5 }[group[0].kind as string];
  const wide = enough ? 0.4 + 0.6 * Math.min(long / enough, 1) : 1;
  return { ...worst, long, seen, score: 100 * top * bad(worst) * wide * (seen ? 0.15 + 0.85 * seen : 0), ...r.along(worst.x, worst.y) };
}

/** The canopies of a platform hang about so high above it, m */
const CANOPY = [2.6, 4.2];
const hides = (platform: { top: number } | undefined, z: number) => !!platform && (platform.top > z || (z > platform.top + CANOPY[0] && z < platform.top + CANOPY[1]));

/** A tunnel stands in front of the land at its mouth: as wide and high as the wall around its opening, m */
const inTunnel = (r: Region, x: number, y: number, z: number) => {
  if (!r.line.tunnels.length || r.away(x, y) > 16) return false;
  const { s } = r.along(x, y);
  return !r.open(s) && z < r.main.z[Math.round(s / r.file.step)] + 11;
};

/** From how many of the places within 200 m along the line a fault can be seen: no land, tunnels, buildings, platforms, bridges or trees are in between. Only places between `from` and `to` count. */
function view(r: Region, h: Spot, [from, to] = [-Infinity, Infinity]): number {
  const { s } = r.along(h.x, h.y);
  let [all, free] = [0, 0];
  for (let at = s - 200; at <= s + 200; at += 25) {
    const i = Math.round(at / r.file.step);
    if (i < 0 || i >= r.main.x.length || at < from || at > to) continue;
    all++;
    if (!r.open(at)) continue;
    // The eye of camera 1, a little above the train
    const [x, y, z] = [r.main.x[i], r.main.y[i], r.main.z[i] + 5.5];
    const long = Math.hypot(h.x - x, h.y - y);
    const n = Math.ceil(long / 4);
    let clear = true;
    for (let k = 1; k < n && clear; k++) {
      const t = k / n;
      // What is right in front of the fault is part of it.
      if (long * (1 - t) < 4) break;
      const [px, py, pz] = [x + (h.x - x) * t, y + (h.y - y) * t, z + (h.z + 0.7 - z) * t];
      const building = r.buildingAt(px, py);
      clear = !(r.ground(px, py) > pz + 0.2 || inTunnel(r, px, py, pz) || hides(r.platformAt(px, py), pz) || (building && building.top > pz && building.z < pz) || (r.roofAt(px, py)?.top ?? Infinity) - pz < 1 && r.roofAt(px, py)!.top > pz || r.treeAt(px, py, pz)
        || r.spansAt(px, py).some((q) => pz < Math.max(q.a[4], q.b[4]) + 0.9 && pz > Math.min(q.a[4], q.b[4]) - q.deck.depth - (q.deck.kind === 'ramp' ? 9 : 0)));
    }
    if (clear) free++;
  }
  return free / Math.max(all, 1);
}

/**
 * The chainages at which trains of either direction pass a place. `beyond` is how far it lies past the stop where all trips begin or end, m, and 0
 * where one passes, or where a train at that stop or close to it still has the place in view.
 */
export function passed(r: Region, { x, y, z }: Spot): { north: number; south: number; beyond: number } {
  const { s } = r.along(x, y);
  const over = Math.max(r.reach[0] - s, s - r.reach[1], 0);
  return { north: r.chainage(x, y, 'north'), south: r.chainage(x, y, 'south'), beyond: over && !view(r, { x, y, z }, r.reach) ? Math.round(over) : 0 };
}

/** Where a player says it is: miles before the next station, and the side of the train. */
export function where(r: Region, f: Fault, direction: 'north' | 'south') {
  const MILE = 1609.344;
  const north = direction === 'north';
  const stops = r.file.directions.north.stations.map((t) => ({ name: t.name, to: (t.s - f.s) * (north ? 1 : -1) })).filter(({ to }) => to > -30);
  const next = stops.reduce<{ name: string; to: number } | null>((a, b) => (!a || b.to < a.to ? b : a), null);
  const side = f.left === north ? 'left' : 'right';
  return next ? `${(Math.max(next.to, 0) / MILE).toFixed(1)} mi before ${next.name}, ${side}` : `past the last station, ${side}`;
}
