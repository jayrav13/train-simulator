/**
 * Built route data is too large for git. Each region is one archive on the GitHub release
 * `route-data`, named by its content, and data/published.json says which one this commit uses.
 *
 *   node tools/publish/routes.mjs upload     upload what changed and update data/published.json
 *   node tools/publish/routes.mjs download   fetch what data/published.json asks for
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const TAG = 'route-data';
const LIST = 'data/published.json';
const ROUTES = 'public/route';

export const regions = () => readdirSync('data', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
export const published = () => (existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {});

/** The files of a region's build in `folder`, as they are called in it, in order */
export const filesOf = (region, folder = ROUTES) => readdirSync(join(folder, region), { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.startsWith('.'))
  .map((f) => relative(join(folder, region), join(f.parentPath, f.name))).sort();

/** Depends on the names and contents of a region's files, not on dates or the archive format. `folder` is where its build lies, if not in public/route. */
export function version(region, folder = ROUTES) {
  const all = createHash('sha256');
  // By the place where a build belongs, wherever this one lies
  for (const f of filesOf(region, folder)) all.update(`${join(ROUTES, region, f)} ${createHash('sha256').update(readFileSync(join(folder, region, f))).digest('hex')}\n`);
  return all.digest('hex').slice(0, 16);
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const archive = (region, v) => `${region}-${v}.tar`;

function withFolder(work) {
  const dir = mkdtempSync(join(tmpdir(), 'routes-'));
  try { work(dir); } finally { rmSync(dir, { recursive: true }); }
}

function upload() {
  // The mark of a trial build (tools/route/trial.py): most of its squares are from an older build.
  const tried = regions().filter((region) => existsSync(join(ROUTES, region, 'trial.json')));
  if (tried.length) throw new Error(`Not uploaded: ${tried.join(', ')} holds a trial build. Run: npm run route -- ${tried[0]}`);
  const there = new Set(JSON.parse(gh('release', 'view', TAG, '--json', 'assets')).assets.map((a) => a.name));
  const list = {};
  withFolder((dir) => {
    for (const region of regions()) {
      const v = list[region] = version(region);
      const name = archive(region, v);
      if (there.has(name)) { console.log(`already there: ${name}`); continue; }
      execFileSync('tar', ['--exclude', '.DS_Store', '-cf', join(dir, name), '-C', ROUTES, region], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
      gh('release', 'upload', TAG, join(dir, name));
      console.log(`uploaded: ${name}`);
    }
  });
  writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
}

const release = (name, dir) => gh('release', 'download', TAG, '--pattern', name, '--dir', dir);

/** Puts one uploaded build of a region into `folder`, which then has a folder of its name: only when all of it is there and is what it should be. `get` puts an archive into a folder. */
export function fetchBuild(region, v, folder, get = release) {
  const name = archive(region, v);
  withFolder((dir) => {
    get(name, dir);
    // Beside it, on the same disk, so that it can be moved there at once
    const part = `${folder}.part-${process.pid}`;
    mkdirSync(part, { recursive: true });
    try {
      execFileSync('tar', ['-xf', join(dir, name), '-C', part]);
      if (version(region, part) !== v) throw new Error(`${name} does not hold what its name says`);
      mkdirSync(folder, { recursive: true });
      rmSync(join(folder, region), { recursive: true, force: true });
      renameSync(join(part, region), join(folder, region));
    } finally { rmSync(part, { recursive: true, force: true }); }
  });
  return name;
}

function download() {
  const list = published();
  for (const region of regions()) {
    if (!list[region]) throw new Error(`${region} is not in ${LIST}. Run: npm run route:upload`);
    if (existsSync(join(ROUTES, region)) && version(region) === list[region]) { console.log(`already here: ${region}`); continue; }
    console.log(`downloaded: ${fetchBuild(region, list[region], ROUTES)}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const work = { upload, download }[process.argv[2]];
  if (!work) throw new Error('Say upload or download');
  work();
}
