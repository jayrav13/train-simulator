// npm run route:compare [-- <before> [<after>]] [--region <region> …] [--all]
// Compares two full builds, as tables for a pull request: sizes, what a returning player loads again, photos and far land by their content, and
// places with better and worse roads. Each build is a commit or branch, whose data/published.json names it, or a folder with the regions in it.
// Without them it compares what `origin/main` uses with public/route. Uploaded builds are fetched into .cache/builds, where the last two of each region stay. --all lists every place.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { started } from '../agents/camera.mjs';
import { alive } from '../agents/queue.mjs';
import { fetchBuild, filesOf, regions, version } from '../publish/routes.mjs';
import { changes, rises, tell } from './places.mjs';

const BUILT = 'public/route';
const FETCHED = '.cache/builds';
/** So many fetched builds of each region are kept, the last used ones */
const KEPT = 2;
/** Places that are listed of each kind, if not all */
const LISTED = 12;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** The folder that holds a region's build, which may have to be fetched */
function folderOf(build, region) {
  if (existsSync(join(build, region, 'route.bin'))) return build;
  let list;
  try { list = JSON.parse(git('show', `${build}:data/published.json`)); } catch { throw new Error(`"${build}" is neither a folder with ${region} in it nor a commit with data/published.json`); }
  const v = list[region];
  if (!v) return null;
  if (existsSync(join(BUILT, region)) && version(region) === v) return BUILT;
  const folder = join(FETCHED, v);
  // Checked when it was fetched, and put there as a whole only then
  if (!existsSync(join(folder, region, 'route.bin'))) console.error(`fetched ${fetchBuild(region, v, folder)}`);
  utimesSync(folder, new Date(), new Date());
  return folder;
}

/** Removes fetched builds but for the last used ones of each region, and what a fetch that was cut off left. Only what looks as `folderOf` leaves it: a version, with one region in it. */
export function clear(folder, known, alive) {
  const gone = [], old = [];
  for (const f of existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : []) {
    const name = /^[0-9a-f]{16}(?:\.part-(\d+))?$/.exec(f.name), part = name?.[1];
    if (!f.isDirectory() || !name) continue;
    const path = join(folder, f.name), inside = readdirSync(path).filter((n) => n !== '.DS_Store');
    if (part) { if (!alive(Number(part))) gone.push(path); } else if (inside.length === 1 && known.includes(inside[0])) old.push({ path, region: inside[0], at: statSync(path).mtimeMs });
  }
  for (const region of known) gone.push(...old.filter((o) => o.region === region).sort((a, b) => b.at - a.at).slice(KEPT).map((o) => o.path));
  for (const path of gone) rmSync(path, { recursive: true, force: true });
  return gone;
}

/** Files that differ between two builds, each a map from a name to `{ size, hash }`. `packed` are the ones of `after` by which a returning player loads more. */
export function differ(before, after) {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort();
  return names.filter((f) => before.get(f)?.hash !== after.get(f)?.hash).map((name) => ({ name, was: before.get(name)?.size ?? 0, is: after.get(name)?.size ?? 0 }));
}

const MB = (n) => `${(n / 1e6).toFixed(2)} MB`;
const kB = (n) => `${Math.round(n / 1000)} kB`;
export const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

/** What there is to say about the files of one region */
export function sizes(before, after, packed) {
  const squares = (files) => [...files].filter(([f]) => f.startsWith('world/'));
  const sum = (list) => list.reduce((t, [, f]) => t + f.size, 0);
  const largest = (list) => list.reduce((a, b) => (b[1].size > a[1].size ? b : a));
  const all = differ(before, after);
  const anew = all.filter((f) => f.name.startsWith('world/') && f.is);
  const [old, now] = [squares(before), squares(after)];
  return {
    all, anew,
    row: [MB(sum(old)), MB(sum(now)), kB(largest(old)[1].size), `${kB(largest(now)[1].size)} (${/(-?\d+_-?\d+)/.exec(largest(now)[0])[1]})`,
      `${anew.length} of ${now.length} squares, ${(anew.reduce((t, f) => t + f.is, 0) / 1e6).toFixed(1)} MB`, `${(anew.reduce((t, f) => t + packed(f.name), 0) / 1e6).toFixed(1)} MB`],
  };
}

const read = (folder, region) => new Map(filesOf(region, folder).map((f) => {
  const bytes = readFileSync(join(folder, region, f));
  return [f, { size: bytes.length, hash: createHash('sha256').update(bytes).digest('hex') }];
}));

/** What `npm run roads` finds in a build */
async function roads(folder, region, dir, when) {
  const [list, spots] = ['places', 'spots'].map((n) => join(dir, `${region}-${when}-${n}.json`));
  await promisify(execFile)(process.execPath, ['tools/roads/run.mjs', region, '--json', list, '--spots', spots], { env: { ...process.env, TRIAL: '', ROUTES: folder }, maxBuffer: 1e8 });
  return { places: JSON.parse(readFileSync(list, 'utf8')), spots: JSON.parse(readFileSync(spots, 'utf8'))[region] };
}

async function main() {
  const args = process.argv.slice(2), builds = [], only = [];
  let every = false;
  while (args.length) {
    const a = args.shift();
    if (a === '--all') every = true;
    else if (a === '--region' && args.length) only.push(args.shift());
    else if (a.startsWith('--')) throw new Error(`${a}: not known. Usage: npm run route:compare [-- <before> [<after>]] [--region <region>] [--all]`);
    else builds.push(a);
  }
  const [before = 'origin/main', after = BUILT] = builds;
  const names = JSON.parse(readFileSync('tests/roads-known.json', 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'compare-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(FETCHED, { recursive: true });
  const rows = [], more = [], faults = [];
  for (const region of only.length ? only : regions()) {
    const title = JSON.parse(readFileSync(`data/${region}/network.json`, 'utf8')).name;
    const [a, b] = [folderOf(before, region), folderOf(after, region)];
    if (!a || !b) { more.push(`- **${title}** is only in one of the two builds`); continue; }
    const [old, now] = [read(a, region), read(b, region)];
    if (!differ(old, now).length) { more.push(`- **${title}:** every file is the same`); continue; }
    const packed = (f) => gzipSync(readFileSync(join(b, region, f))).length;
    const { all, anew, row } = sizes(old, now, packed);
    rows.push([title, ...row]);
    const photos = all.filter((f) => f.name.startsWith('photo/') && !f.name.startsWith('photo/far'));
    const rest = all.filter((f) => !/^(world|photo)\//.test(f.name) || f.name.startsWith('photo/far'));
    const gone = all.filter((f) => !f.is && f.name.startsWith('world/'));
    const grown = anew.toSorted((x, y) => Math.abs(y.is - y.was) - Math.abs(x.is - x.was)).slice(0, 3);
    more.push(`- **${title}.** ${photos.length ? `**${photos.length} photos changed**, ${MB(photos.reduce((t, f) => t + f.is, 0))}` : 'No photo changed, compared by hash'}. ${rest.length ? `Also changed: ${rest.map((f) => `${f.name} (${kB(f.is)}, ${f.is ? kB(packed(f.name)) : 0} compressed)`).join(', ')}` : 'Nothing outside the squares changed'}${rest.some((f) => /far/.test(f.name)) ? '' : ', and no file of the far land'}.${gone.length ? ` Gone: ${gone.map((f) => f.name).join(', ')}.` : ''}${grown.length ? ` Squares whose size changed most: ${grown.map((f) => `${f.name.slice(6, -4)} (${kB(f.was)} to ${kB(f.is)})`).join(', ')}.` : ''}`);
    const [was, is] = await Promise.all([roads(a, region, dir, 'before'), roads(b, region, dir, 'after')]);
    const { better, worse } = changes(was.places, is.places);
    const kinds = [...new Set([...Object.keys(was.spots), ...Object.keys(is.spots)])].sort().filter((k) => was.spots[k] !== is.spots[k]);
    const up = rises(is.spots, names[region]);
    const list = (name, found) => (found.length ? `\n${name}:\n\n\`\`\`\n${found.slice(0, every ? undefined : LISTED).map(tell).join('\n')}\n\`\`\`${!every && found.length > LISTED ? `\nand ${found.length - LISTED} more (\`--all\`)` : ''}\n` : '');
    faults.push(`**${title}:** ${was.places.length} places before and ${is.places.length} after, ${better.length} better and ${worse.length} worse. Spots: ${kinds.map((k) => `\`${k}\` ${was.spots[k] ?? 0} to ${is.spots[k] ?? 0}`).join(', ') || 'the same of every kind'}.${up.length ? ` **Above \`tests/roads-known.json\`:** ${up.map((m) => `\`${m.kind}\` ${m.now}, ${m.known} there`).join(', ')}.` : ''}\n${list('Worse', worse)}${list('Better', better)}`);
  }
  if (rows.length) console.log(`${table(['Region', 'All squares before', 'after', 'Largest before', 'after', 'Loaded again by a returning player', 'Compressed'], rows)}\n`);
  console.log(more.join('\n'));
  // The map beside the train is not among those files, but in the repository.
  const commit = (build) => { try { return git('rev-parse', '--verify', '-q', `${build}^{commit}`).trim(); } catch { return null; } };
  const ends = [commit(before), commit(after)];
  const maps = ends[0] && (ends[1] || after === BUILT) ? git('diff', '--name-only', ...ends.filter(Boolean), '--', 'data/*/map.json').trim() : null;
  console.log(`- \`map.json\`: ${maps === null ? 'not compared, as a folder does not tell' : maps ? `changed: ${maps.split('\n').join(', ')}` : 'the same in every region'}`);
  if (faults.length) console.log(`\nRoads, by place: how bad it looks from a train before and after, from 0 to 100\n\n${faults.join('\n')}`);
  clear(FETCHED, regions(), alive);
}

if (started(import.meta.url)) try { await main(); } catch (e) { console.error(`failed: ${e.message}`); process.exitCode = 1; }
