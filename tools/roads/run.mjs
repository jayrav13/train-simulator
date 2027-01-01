// npm run roads [-- <region> …] [--top <n>] [--json <file>] [--known]
// Lists what is malformed about the roads beside the line in the built route data, the worst place first. Repairs nothing.
// --json writes all of it to a file, and --known what tests/roads-*.test.ts compares with, after a repair.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rolldown } from 'rolldown';

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const json = option('--json');
const known = args.includes('--known') && !!args.splice(args.indexOf('--known'), 1);
const top = Number(option('--top') ?? 30);
const regions = args.length ? args : readdirSync('public/route', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

// The game's own code is TypeScript for a browser, so it is made into one file for Node first.
mkdirSync('node_modules/.cache', { recursive: true });
const dir = mkdtempSync(resolve('node_modules/.cache/roads-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const bundle = await rolldown({ input: 'tools/roads/one.ts', platform: 'node', external: [/^three/] });
await bundle.write({ dir, format: 'esm', entryFileNames: 'one.mjs' });
await bundle.close();

const found = await Promise.all(regions.map((id) => new Promise((done, fail) => {
  const out = join(dir, `${id}.json`);
  spawn(process.execPath, [join(dir, 'one.mjs'), id, out], { stdio: 'inherit' })
    .on('exit', (code) => (code ? fail(new Error(`${id} failed`)) : done(JSON.parse(readFileSync(out, 'utf8')))));
})));
const places = found.flatMap((f) => f.places).sort((a, b) => b.score - a.score);
if (json) writeFileSync(json, JSON.stringify(places));
if (known) {
  const file = 'tests/roads-known.json';
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, `${JSON.stringify({ ...before, ...Object.fromEntries(found.map((f, i) => [regions[i], f.spots])) }, null, 2)}\n`);
}

const all = places.flatMap((p) => p.faults.map((f) => ({ ...f, region: p.region })));
console.log(['kind'.padEnd(10), ...regions.map((r) => r.padStart(12)), 'all'.padStart(8), 'seen'.padStart(8)].join(''));
const line = (name, own) => console.log([name.padEnd(10), ...regions.map((r) => String(own.filter((f) => f.region === r).length).padStart(12)), String(own.length).padStart(8), String(own.filter((f) => f.seen > 0).length).padStart(8)].join(''));
for (const k of [...new Set(all.map((f) => f.kind))].sort()) line(k, all.filter((f) => f.kind === k));
line('all', all);
console.log(`\n${places.length} places. The worst fault of each, and what else is there:\n\n  nr score kind      size  long  away  seen  where`);
places.slice(0, top).forEach(({ region, score, faults: [f, ...rest] }, i) => {
  const also = [...new Set(rest.map((g) => g.kind))].filter((k) => k !== f.kind);
  console.log(`${String(i + 1).padStart(4)} ${score.toFixed(0).padStart(5)} ${f.kind.padEnd(9)} ${f.size.toFixed(1).padStart(4)} ${String(f.long).padStart(5)} ${String(f.away).padStart(5)} ${f.seen.toFixed(1).padStart(5)}  ${region}: north ${f.north}; south ${f.south} (${f.x}, ${f.y})${also.length ? `, also ${also.join(', ')}` : ''}`);
});
