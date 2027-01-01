/**
 * Built route data is too large for git. Each region is one archive on the GitHub release
 * `route-data`, named by its content, and data/published.json says which one this commit uses.
 *
 *   node tools/publish/routes.mjs upload     upload what changed and update data/published.json
 *   node tools/publish/routes.mjs download   fetch what data/published.json asks for
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TAG = 'route-data';
const LIST = 'data/published.json';
const ROUTES = 'public/route';

export const regions = () => readdirSync('data', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
export const published = () => (existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {});

/** Depends on the names and contents of a region's files, not on dates or the archive format. */
export function version(region) {
  const root = join(ROUTES, region);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && !f.name.startsWith('.'))
    .map((f) => join(f.parentPath, f.name)).sort();
  const all = createHash('sha256');
  for (const f of files) all.update(`${f} ${createHash('sha256').update(readFileSync(f)).digest('hex')}\n`);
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

function download() {
  const list = published();
  withFolder((dir) => {
    for (const region of regions()) {
      if (!list[region]) throw new Error(`${region} is not in ${LIST}. Run: npm run route:upload`);
      if (existsSync(join(ROUTES, region)) && version(region) === list[region]) { console.log(`already here: ${region}`); continue; }
      const name = archive(region, list[region]);
      gh('release', 'download', TAG, '--pattern', name, '--dir', dir);
      rmSync(join(ROUTES, region), { recursive: true, force: true });
      execFileSync('mkdir', ['-p', ROUTES]);
      execFileSync('tar', ['-xf', join(dir, name), '-C', ROUTES]);
      if (version(region) !== list[region]) throw new Error(`${name} does not hold what its name says`);
      console.log(`downloaded: ${name}`);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const work = { upload, download }[process.argv[2]];
  if (!work) throw new Error('Say upload or download');
  work();
}
