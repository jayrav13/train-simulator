// npm run roads [-- <region> …] [--from <place> --to <place>] [--top <n>] [--json <file>] [--spots <file>] [--known]
// Lists what is malformed about the roads, and some other things beside the line, in the built route data, the worst place first. Repairs nothing.
// --from and --to take only a stretch of one region, as `npm run ride` writes places, and all that it passes either way; s=… is northbound. After each direction is the chainage there, for its `--near`.
// --json writes all of it to a file, --spots how many spots of each kind there are in each region, and --known what tests/roads-*.test.ts compares with, after a repair.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stretch } from '../agents/places.mjs';
import { bundled } from './bundle.mjs';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const json = option('--json');
const spots = option('--spots');
const known = args.includes('--known') && !!args.splice(args.indexOf('--known'), 1);
const [from, to] = [option('--from'), option('--to')];
const top = Number(option('--top') ?? 30);
const regions = args.length ? args : readdirSync('public/route', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

const { dir, file } = await bundled('tools/roads/one.ts');

const found = await Promise.all(regions.map((id) => new Promise((done, fail) => {
  const out = join(dir, `${id}.json`);
  spawn(process.execPath, [file, id, out], { stdio: 'inherit' })
    .on('exit', (code) => (code ? fail(new Error(`${id} failed`)) : done(JSON.parse(readFileSync(out, 'utf8')))));
})));
if ((from || to) && !(from && to && regions.length === 1)) { console.error('Say both --from and --to, and one region.'); process.exit(1); }
const [low, high] = from ? stretch(from, to, found[0]) : [-Infinity, Infinity];
const places = found.flatMap((f) => f.places).filter(({ faults: [f] }) => f.s >= low && f.s <= high).sort((a, b) => b.score - a.score);
if (json) writeFileSync(json, JSON.stringify(places));
if (spots) writeFileSync(spots, JSON.stringify(Object.fromEntries(found.map((f, i) => [regions[i], f.spots]))));
if (known) {
  const list = 'tests/roads-known.json';
  const before = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : {};
  writeFileSync(list, `${JSON.stringify({ ...before, ...Object.fromEntries(found.map((f, i) => [regions[i], f.spots])) }, null, 2)}\n`);
}

const all = places.flatMap((p) => p.faults.map((f) => ({ ...f, region: p.region })));
console.log(['kind'.padEnd(10), ...regions.map((r) => r.padStart(12)), 'all'.padStart(8), 'seen'.padStart(8)].join(''));
const line = (name, own) => console.log([name.padEnd(10), ...regions.map((r) => String(own.filter((f) => f.region === r).length).padStart(12)), String(own.length).padStart(8), String(own.filter((f) => f.seen > 0).length).padStart(8)].join(''));
for (const k of [...new Set(all.map((f) => f.kind))].sort()) line(k, all.filter((f) => f.kind === k));
line('all', all);
console.log(`\n${places.length} places. The worst fault of each, and what else is there:\n\n  nr score kind      size  long  away  seen  where`);
places.slice(0, top).forEach(({ region, score, faults: [f, ...rest] }, i) => {
  const also = [...new Set(rest.map((g) => g.kind))].filter((k) => k !== f.kind);
  console.log(`${String(i + 1).padStart(4)} ${score.toFixed(0).padStart(5)} ${f.kind.padEnd(9)} ${f.size.toFixed(1).padStart(4)} ${String(f.long).padStart(5)} ${String(f.away).padStart(5)} ${f.seen.toFixed(1).padStart(5)}  ${region}: ${f.at.beyond ? `NO TRIP PASSES, ${f.at.beyond} m beyond the last stop; ` : ''}north ${f.north}, s=${f.at.north}; south ${f.south}, s=${f.at.south} (${f.x}, ${f.y})${also.length ? `, also ${also.join(', ')}` : ''}`);
});
