import { writeFileSync } from 'node:fs';
import { check } from './check';
import { count } from './known';
import { passed, places, rank, where, type Fault } from './rank';
import { region } from './region';

/** Checks one region and writes what it found. Started by run.mjs. */
const [id, out] = process.argv.slice(2);
const r = region(id);
const raws = check(r);
const short = (v: number, n = 1) => +v.toFixed(n);
const tell = (f: Fault) => ({
  kind: f.kind, score: short(f.score), size: short(f.size, 2), long: Math.round(f.long), away: Math.round(f.away), seen: short(f.seen, 2),
  north: where(r, f, 'north'), south: where(r, f, 'south'), x: short(f.x), y: short(f.y), z: short(f.z), s: f.s, at: passed(r, f),
});
writeFileSync(out, JSON.stringify({
  spots: count(raws),
  // What it takes to find a stretch as trains of both directions know it: southbound, where each hundred metres are as northbound ones count
  stations: { north: r.file.directions.north.stations, south: r.file.directions.south.stations },
  south: Array.from({ length: Math.floor(r.trains.south.length / 100) + 1 }, (_, i) => { const { x, y } = r.trains.south.position(i * 100); return r.along(x, y).s; }),
  places: places(rank(r, raws)).map(({ score, faults }) => ({ region: id, score: short(score), faults: faults.map(tell) })),
}));
