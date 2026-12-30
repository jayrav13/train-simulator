// Put pictures for an issue or pull request on `main`, and print the Markdown that shows them.
//   npm run pictures -- 88 slab-in-the-sky.jpg road-over-rails.jpg
// Goes through GitHub rather than this checkout, so that any number of agents can do it at once.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const at = args.indexOf('--co-author');
const [, author] = at < 0 ? [] : args.splice(at, 2);
const [number, ...files] = args;
const fail = (why) => { console.error(why); process.exit(1); };
if (!/^\d+$/.test(number ?? '') || !files.length) fail('Usage: npm run pictures -- <issue or PR number> <picture>... [--co-author "Name <email>"]');
for (const f of files) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*\.(jpe?g|png|webp)$/.test(basename(f))) fail(`${f}: name it for what it shows, like road-over-rails.jpg`);
  if (statSync(f).size > 2e6) fail(`${f}: over 2 MB`);
}

const api = (path, body, method = body ? 'POST' : 'GET') => JSON.parse(execFileSync('gh',
  ['api', `repos/{owner}/{repo}${path && '/'}${path}`, '-X', method, ...(body ? ['--input', '-'] : [])],
  { input: body && JSON.stringify(body), encoding: 'utf8', maxBuffer: 1e8, stdio: ['pipe', 'pipe', 'inherit'] }));

const { title } = api(`issues/${number}`);
const folder = `assets/screenshots/github-issues/${number}`;
const tree = files.map((f) => ({
  path: `${folder}/${basename(f)}`, mode: '100644', type: 'blob',
  sha: api('git/blobs', { content: readFileSync(f).toString('base64'), encoding: 'base64' }).sha,
}));
const message = `Add pictures for #${number}\n\n${title}${author ? `\n\nCo-Authored-By: ${author}` : ''}`;

let sha;
for (let tries = 5; !sha; tries--) {
  const parent = api('git/ref/heads/main').object.sha;
  const base = api(`git/commits/${parent}`).tree.sha;
  const commit = api('git/commits', { message, tree: api('git/trees', { base_tree: base, tree }).sha, parents: [parent] }).sha;
  try {
    api('git/refs/heads/main', { sha: commit, force: false }, 'PATCH');
    sha = commit;
  } catch (e) {
    // Someone else's commit came first: build on that one.
    if (tries <= 1) throw e;
  }
}

const repo = api('').full_name;
// Linked by commit, so that they show for ever, even if a file is replaced later.
for (const f of files) {
  const name = basename(f);
  const says = name.replace(/\.\w+$/, '').replaceAll('-', ' ');
  console.log(`![${says}](https://raw.githubusercontent.com/${repo}/${sha}/${folder}/${name})`);
}
console.error('\nOn main. Paste the lines above into the issue, pull request or comment. Before the next push from a checkout: git pull --rebase --autostash');
