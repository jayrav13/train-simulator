// One browser at a time for all checkouts on this computer, as they share its graphics card with whoever plays.
// Each that waits has a ticket, a file named by when it came and by its process. The oldest that is still alive goes next.
// A short run counts as if it had come `SOONER`: it goes before rides and games that came up to so long before it, and no longer one waits than that.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** In the user's folder for such things, so that every checkout finds the same one */
export const FOLDER = join(process.env.XDG_CACHE_HOME ?? join(homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache'), 'train-simulator-agents');
const TICKETS = join(FOLDER, 'queue');
const LOCK = join(FOLDER, 'lock');
/** Nobody waits longer than this, ms */
const PATIENCE = 40 * 60_000;
/** How much earlier a short run counts as having come, ms. A long one is passed only by the short ones that come within this time after it, so that it always gets its turn. */
export const SOONER = 10 * 60_000;
/** A ticket or lock older than this is left over, even if a process with its number runs: numbers are given out again, ms */
const OLD = 90 * 60_000;

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gone = (file) => rmSync(file, { force: true });

/** Of the names of tickets, those of dead processes and the one whose turn it is. `living` tells whether a process is there. */
export function order(names, living) {
  const all = names.map((name) => ({ name, at: Number(name.split('-')[0]), pid: Number(name.split('-')[1]) })).filter((t) => t.pid);
  all.sort((a, b) => a.at - b.at || a.pid - b.pid);
  return { next: all.find((t) => living(t.pid))?.name, dead: all.filter((t) => !living(t.pid)).map((t) => t.name) };
}

/** Who waits or works, oldest first */
export const waiting = () => {
  mkdirSync(TICKETS, { recursive: true });
  return readdirSync(TICKETS).sort((a, b) => parseInt(a) - parseInt(b));
};

const fresh = (file) => { try { return Date.now() - statSync(file).mtimeMs < OLD; } catch { return false; } };

/** What holds the browser now, by the name of its script */
function holder() {
  try {
    const command = execFileSync('ps', ['-o', 'command=', '-p', readFileSync(LOCK, 'utf8')], { encoding: 'utf8' });
    return `It is used by ${/(\w+)\.mjs/.exec(command)?.[1] ?? 'another program'}${command.includes('play.mjs') ? ', a game that is played' : ''}`;
  } catch { return ''; }
}

/** The name of a ticket. The time in it is all that the order goes by, so checkouts that know nothing of short runs agree. */
export const ticketOf = (now, pid, { first = false, short = false } = {}) => `${first ? 0 : now - (short ? SOONER : 0)}-${pid}`;

/** Waits for its turn. It lasts until this process ends, or until the function it gives is called. */
export async function turn({ first = false, short = false, say = console.error } = {}) {
  const ticket = ticketOf(Date.now(), process.pid, { first, short });
  waiting();
  writeFileSync(join(TICKETS, ticket), '');
  const leave = () => {
    process.off('exit', leave);
    gone(join(TICKETS, ticket));
    try { if (readFileSync(LOCK, 'utf8') === String(process.pid)) gone(LOCK); } catch { /* not ours */ }
  };
  process.on('exit', leave);
  const until = Date.now() + PATIENCE;
  for (let told = false; Date.now() < until; await sleep(400)) {
    const names = waiting();
    const { next, dead } = order(names, (pid) => alive(pid) && names.some((n) => n.endsWith(`-${pid}`) && fresh(join(TICKETS, n))));
    for (const name of dead) gone(join(TICKETS, name));
    if (next === ticket) {
      try { writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); return leave; } catch { /* someone is still at work */ }
      // Only the next in line clears up, so that no two do it at once.
      let who;
      try { who = Number(readFileSync(LOCK, 'utf8')); } catch { continue; }
      if (!alive(who) || !fresh(LOCK)) gone(LOCK);
    }
    if (!told) { say(`waiting for the browser: ${names.indexOf(ticket)} before me. ${holder()}`.trim()); told = true; }
  }
  leave();
  throw new Error('no turn within 40 minutes: see who holds the browser with npm run health');
}
