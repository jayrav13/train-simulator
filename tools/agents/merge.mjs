// npm run merge -- <pull request> <full commit> [--only-merge]
// Cut off and started again, it goes on where it was: a pull request that is merged already is only waited for.
// Waits until the checks of exactly that commit are green, merges, and waits until the site with it is published. Anything else, and it stops and says why.
import { execFileSync } from 'node:child_process';
import { started } from './camera.mjs';

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] });
/** What GitHub says, or null if it cannot be reached just now */
const ask = (...args) => { try { return JSON.parse(gh(...args)); } catch (e) { console.error(`GitHub did not answer: ${String(e.stderr || e.message).trim().split('\n')[0]}`); return null; } };

/** Just after a push GitHub still names the commit before, so another commit only counts after this, s */
const GRACE = 60;
/** GitHub starts the publish of a commit within this, or not at all, s */
const BEGUN = 600;
const BAD = ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE', 'ERROR'];

/**
 * What to do with a pull request: `merge`, `wait`, `stop`, or `merged` if that is done, and why. `answer` is that of `gh pr view --json state,headRefOid,statusCheckRollup`,
 * or null. `waited` is for how long this has been asked, in seconds.
 */
export function verdict(answer, commit, waited) {
  if (!answer) return { do: 'wait', why: 'no answer from GitHub' };
  const { state, headRefOid, statusCheckRollup: checks } = answer;
  if (state === 'MERGED' && headRefOid === commit) return { do: 'merged', why: 'it was merged before' };
  if (state !== 'OPEN') return { do: 'stop', why: `it is ${state.toLowerCase()}` };
  if (headRefOid !== commit) return { do: waited < GRACE ? 'wait' : 'stop', why: `its newest commit is ${headRefOid.slice(0, 7)}, not ${commit.slice(0, 7)}` };
  // A check that was repeated is listed each time it ran: the newest counts.
  const newest = new Map();
  for (const c of checks ?? []) {
    const name = c.name ?? c.context;
    const at = c.startedAt ?? c.createdAt ?? '';
    if (!newest.has(name) || at > newest.get(name).at) newest.set(name, { name, at, is: c.state ?? (c.status === 'COMPLETED' ? c.conclusion : 'RUNNING') });
  }
  const all = [...newest.values()];
  const bad = all.filter((c) => BAD.includes(c.is));
  if (bad.length) return { do: 'stop', why: bad.map((c) => `${c.name}: ${c.is.toLowerCase().replaceAll('_', ' ')}`).join(', ') };
  // Right after a push there is none yet, which is not the same as all green.
  if (!all.length) return { do: 'wait', why: 'no checks yet' };
  const open = all.filter((c) => !['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.is));
  return open.length ? { do: 'wait', why: `${open.map((c) => c.name).join(', ')} not finished` } : { do: 'merge', why: 'green' };
}

/**
 * Whether a commit is published: `live`, `wait` or `stop`, and which run decides. `runs` are those of Publish on `main`, in any order. A newer run
 * builds the newer state of `main`, which has this commit in it, and GitHub drops waiting runs when one comes: then the newest decides.
 */
export function published(runs, commit, waited = 0) {
  if (!runs) return { do: 'wait', why: 'no answer from GitHub' };
  const all = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const at = all.findIndex((r) => r.headSha === commit);
  // Pictures for issues alone start none.
  if (at < 0) return waited > BEGUN ? { do: 'stop', why: 'no run of Publish began for it' } : { do: 'wait', why: 'its run has not begun' };
  const since = all.slice(0, at + 1);
  const good = since.find((r) => r.conclusion === 'success');
  if (good) return { do: 'live', why: `run ${good.databaseId}`, run: good.databaseId };
  const [newest] = since;
  if (newest.status !== 'completed') return { do: 'wait', why: `run ${newest.databaseId} is ${newest.status.replaceAll('_', ' ')}`, run: newest.databaseId };
  return { do: 'stop', why: `run ${newest.databaseId} ended with ${newest.conclusion}: gh run view ${newest.databaseId} --log-failed`, run: newest.databaseId };
}

/** Asks every 20 s until the answer is not to wait, for so many minutes at most. */
async function until(minutes, look) {
  const began = Date.now();
  for (let told = ''; ;) {
    const waited = (Date.now() - began) / 1000;
    const said = look(waited);
    if (said.do !== 'wait') return said;
    if (waited > minutes * 60) return { do: 'stop', why: `not within ${minutes} minutes: ${said.why}` };
    if (said.why !== told) console.log(said.why);
    told = said.why;
    await sleep(20);
  }
}

if (started(import.meta.url)) {
  const only = process.argv.includes('--only-merge');
  const [pr, commit] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!/^\d+$/.test(pr ?? '') || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
    console.error('Usage: npm run merge -- <pull request> <full commit, 40 letters> [--only-merge]');
    process.exit(1);
  }
  const stop = (why) => { console.error(`stopped: ${why}`); process.exit(1); };
  const said = await until(30, (waited) => verdict(ask('pr', 'view', pr, '--json', 'state,headRefOid,statusCheckRollup'), commit, waited));
  if (!['merge', 'merged'].includes(said.do)) stop(said.why);
  // GitHub refuses if another commit came in the meantime.
  if (said.do === 'merge') try { gh('pr', 'merge', pr, '--merge', '--match-head-commit', commit); } catch (e) { stop(`not merged: ${String(e.stderr || e.message).trim()}`); }
  let merged;
  for (let i = 0; i < 10 && !merged; i++) { if (i || said.do === 'merge') await sleep(3); merged = ask('pr', 'view', pr, '--json', 'mergeCommit')?.mergeCommit?.oid; }
  if (!merged) stop('merged, but GitHub does not say as which commit: look for its publish yourself');
  console.log(`${said.do === 'merged' ? 'was merged before' : 'merged'} as ${merged}`);
  if (!only) {
    const end = await until(50, (waited) => published(ask('run', 'list', '--workflow', 'Publish', '--branch', 'main', '--limit', '100', '--json', 'databaseId,headSha,status,conclusion,createdAt'), merged, waited));
    if (end.do !== 'live') stop(`merged, but NOT published: ${end.why}`);
    console.log(`published, ${end.why}`);
  }
}
