// npm run route:try -- <region> [--near <place> …]
// Looks at a trial build (trial.py), which it makes first if places are named: runs the tests that look at the built land on it, and
// `npm run roads` on the last full build and on the trial, and says what got better and worse, place by place.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { version } from '../publish/routes.mjs';
import { changes, elsewhere } from './places.mjs';

const TESTS = ['terrain', 'streets', 'scenery', 'station-clearance', 'stations', 'outlines', 'piers', 'signal-place', 'track-ends', 'hall', 'new-york-penn', 'cameras-line', 'cameras-low', 'cameras-stops'];
const [region, ...near] = process.argv.slice(2);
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
const { from, places, squares } = JSON.parse(readFileSync(mark, 'utf8'));
if (from !== version(region)) {
  console.error(`The trial of ${region} was made beside another full build than the one in public/route now. Run: npm run route:try -- ${region} --near <place>`);
  process.exit(1);
}
console.log(`\nTrial of ${region} around ${places.join(', ')}, ${squares.length} squares. ${since()}`);

const list = (name) => `.cache/trial/${region}-${name}.json`;
for (const name of ['tests', 'before', 'after']) rmSync(list(name), { force: true });
const [tests, before, after] = await Promise.all([
  run('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${list('tests')}`, ...TESTS.map((t) => `tests/${t}.test.ts`)], { TRIAL: region }),
  run(process.execPath, ['tools/roads/run.mjs', region, '--json', list('before')]),
  run(process.execPath, ['tools/roads/run.mjs', region, '--json', list('after')], { TRIAL: region }),
]);
if (before.code || after.code) {
  console.log(before.code ? before.said : after.said);
  process.exit(1);
}

const json = (name) => JSON.parse(readFileSync(list(name), 'utf8'));
const { better, worse } = changes(json('before'), json('after'));
const show = (title, found) => {
  console.log(`\n${title}: ${found.length} places`);
  for (const p of found) console.log(`  ${p.from.toFixed(0).padStart(3)} -> ${p.to.toFixed(0).padStart(3)}  ${p.what.join(', ')}\n              north ${p.north}; south ${p.south} (${p.x}, ${p.y}), ${p.away} m away${p.seen ? '' : ', not seen from a train'}`);
};
console.log('\nRoads, by place: how bad it looks from a train before and after, from 0 to 100, and each kind of fault with its size there');
show('Better', better);
show('Worse', worse);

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
const failed = all.filter((f) => !elsewhere(f.name, region, networks));
console.log(`\nTests of the built land: ${result.numPassedTests} passed, ${failed.length} failed. ${since()}`);
for (const f of failed) console.log(`\n  ${f.says}`);
if (all.length > failed.length) console.log(`\n${all.length - failed.length} more failed in other regions, which this trial did not touch.`);
if (failed.length) console.log('\nA gap between two chunks right at the edge of the squares that were built is only where the trial meets the older build.');
console.log('\nA trial shows nothing of what the change does elsewhere: a full build stays the last step.');
process.exit(failed.length ? 1 : 0);
