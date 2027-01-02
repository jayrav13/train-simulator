// npm run route:try -- <region> [--near <place> …] [--pictures <folder>]
// Looks at a trial build (trial.py), which it makes first if places are named: runs the tests that look at the built land on it, and
// `npm run roads` on the last full build and on the trial, and says what got better and worse, place by place, and which numbers
// of tests/roads-known.json would rise. --pictures shows the places before and after, from above and from the track: all that are named, and
// what changed most, up to 6 in all. That waits for the browser, and all else does not.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { version } from '../publish/routes.mjs';
import { atEdge, changes, elsewhere, rises, tell, worthSeeing } from './places.mjs';

const TESTS = ['terrain', 'streets', 'scenery', 'station-clearance', 'stations', 'outlines', 'piers', 'signal-place', 'track-ends', 'hall', 'new-york-penn', 'cameras-line', 'cameras-low', 'cameras-stops'];
const [region, ...near] = process.argv.slice(2);
const asked = near.indexOf('--pictures');
const [, folder] = asked < 0 ? [] : near.splice(asked, 2);
if (asked >= 0 && (!folder || folder.startsWith('--'))) {
  console.error('Say --pictures <folder>');
  process.exit(1);
}
if (!region || !existsSync(`data/${region}/region.json`)) {
  console.error('Say npm run route:try -- <region> --near <place>');
  process.exit(1);
}
const began = Date.now();
const since = () => `${((Date.now() - began) / 1000).toFixed(0)} s`;

/** Runs a program, and gives how it ended and all that it wrote. */
const run = (program, args, env = {}) => new Promise((done) => {
  const child = spawn(program, args, { env: { ...process.env, TRIAL: '', ...env } });
  let said = '';
  for (const from of [child.stdout, child.stderr]) from.on('data', (part) => { said += part; });
  child.on('error', (e) => done({ code: 1, said: String(e) }));
  child.on('close', (code) => done({ code: code ?? 1, said }));
});

if (near.length) {
  const built = await run('uv', ['run', '--project', 'tools/route', 'python', 'tools/route/build.py', region, ...near]);
  const lines = built.said.trimEnd().split('\n');
  if (built.code) {
    console.log(lines.slice(-25).join('\n'));
    console.log(`\nThe trial build failed after ${since()}`);
    process.exit(1);
  }
  console.log(lines.filter((l) => /^trial around|no room for|left out|squares built|^of the line|^Left out|^The line itself/.test(l)).join('\n'));
}
const mark = `.cache/trial/${region}/trial.json`;
if (!existsSync(mark)) {
  console.error(`There is no trial of ${region}. Run: npm run route:try -- ${region} --near <place>`);
  process.exit(1);
}
const { from, places, at, squares } = JSON.parse(readFileSync(mark, 'utf8'));
if (from !== version(region)) {
  console.error(`The trial of ${region} was made beside another full build than the one in public/route now. Run: npm run route:try -- ${region} --near <place>`);
  process.exit(1);
}
console.log(`\nTrial of ${region} around ${places.join(', ')}, ${squares.length} squares. ${since()}`);

const list = (name) => `.cache/trial/${region}-${name}.json`;
for (const name of ['tests', 'before', 'after', 'spots']) rmSync(list(name), { force: true });
const [tests, before, after] = await Promise.all([
  run('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${list('tests')}`, ...TESTS.map((t) => `tests/${t}.test.ts`)], { TRIAL: region }),
  run(process.execPath, ['tools/roads/run.mjs', region, '--json', list('before')]),
  run(process.execPath, ['tools/roads/run.mjs', region, '--json', list('after'), '--spots', list('spots')], { TRIAL: region }),
]);
if (before.code || after.code) {
  console.log(before.code ? before.said : after.said);
  process.exit(1);
}

const json = (name) => JSON.parse(readFileSync(list(name), 'utf8'));
const { better, worse } = changes(json('before'), json('after'));
const show = (title, found) => {
  console.log(`\n${title}: ${found.length} places`);
  for (const p of found) console.log(tell(p));
};
console.log('\nRoads, by place: how bad it looks from a train before and after, from 0 to 100, and each kind of fault with its size there');
show('Better', better);
show('Worse', worse);
const more = rises(json('spots')[region], JSON.parse(readFileSync('tests/roads-known.json', 'utf8'))[region]);
console.log(more.length ? `\nMore spots than tests/roads-known.json allows, and its test would fail on the full build: ${more.map((m) => `${m.kind} ${m.now} instead of ${m.known}`).join(', ')}. One fault measured at more spots is no worse: look at the places above.` : '\nNo number in tests/roads-known.json would rise from what this trial built.');

const result = existsSync(list('tests')) ? json('tests') : null;
if (!result) {
  console.log(tests.said);
  process.exit(1);
}
const networks = Object.fromEntries(readdirSync('data', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => [d.name, JSON.parse(readFileSync(`data/${d.name}/network.json`, 'utf8'))]));
const all = result.testResults.flatMap((f) => [
  ...f.assertionResults.filter((t) => t.status === 'failed').map((t) => ({ name: t.fullName, says: `${t.fullName}\n    ${t.failureMessages.join('\n').split('\n').filter((l) => !/^\s+at /.test(l)).slice(0, 14).join('\n    ')}` })),
  ...(f.status === 'failed' && !f.assertionResults.length ? [{ name: '', says: `${f.name}\n    ${f.message}` }] : []),
]);
// Of other regions nothing was built, so what fails there is not of this trial.
const own = all.filter((f) => !elsewhere(f.name, region, networks));
const edge = own.filter((f) => atEdge(f.says, squares));
const failed = own.filter((f) => !edge.includes(f));
console.log(`\nTests of the built land: ${result.numPassedTests} passed, ${failed.length} failed. ${since()}`);
for (const f of failed) console.log(`\n  ${f.says}`);
if (edge.length) console.log('\nHarmless: gaps between chunks only at the edge of the squares that were built, where the trial meets the older build. A full build has none.');
if (all.length > own.length) console.log(`\n${all.length - own.length} more failed in other regions, which this trial did not touch.`);
if (folder) {
  const { pictures } = await import('./pictures.mjs');
  const seen = worthSeeing(places.map((p, i) => [p, ...at[i]]), better, worse);
  console.log(`\nPictures of ${seen.map((p) => p.text).join('; ')}, before and after:`);
  try { await pictures(region, seen, folder); } catch (e) { console.log(`There are not all pictures: ${e.message}`); process.exitCode = 1; }
}
console.log('\nA trial shows nothing of what the change does elsewhere: a full build stays the last step.');
process.exit(failed.length ? 1 : process.exitCode);
