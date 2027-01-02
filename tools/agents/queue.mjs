// One browser at a time for all checkouts on this computer, as they share its graphics card with whoever plays.
// Each that waits has a ticket, a file named by when it came and by its process. The oldest that is still alive goes next.
// A short run counts as if it had come `SOONER`: it goes before rides and games that came up to so long before it, and no longer one waits than that.
// A game that is played stands still between two steps, and draws nothing then. Meanwhile one other run may open a browser beside it: of those that
// say they can, the one that would go next. The next step of the game waits for it. Measured for #282: pictures and the game stay the same, but loading
// takes a little longer, so whoever measures anything does not say it can. Each browser holds 3.3 GB, so small computers take turns only.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, totalmem } from 'node:os';
import { join } from 'node:path';

/** In the user's folder for such things, so that every checkout finds the same one */
export const FOLDER = join(process.env.XDG_CACHE_HOME ?? join(homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache'), 'train-simulator-agents');
const TICKETS = join(FOLDER, 'queue');
const LOCK = join(FOLDER, 'lock');
/** Written by the game that holds the lock while it stands still, and by the one run that works beside it */
const [STANDS, BESIDE] = [join(FOLDER, 'stands'), join(FOLDER, 'beside')];
/** Two browsers at once need a computer with more memory than this, bytes */
const ROOM = 24 * 2 ** 30;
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

/** How long each script may keep the browser, minutes */
const MOST = { camera: 4, ride: 14, play: 40 };
/** The scripts that hold or want the browser, oldest first, with the minutes they have had it: how long the last of them leaves the next one waiting at most */
export const longest = (scripts) => Math.min(Math.ceil(scripts.reduce((sum, { script, had = 0 }) => sum + Math.max((MOST[script] ?? 14) - had, 1), 0)), PATIENCE / 60_000);

const fresh = (file) => { try { return Date.now() - statSync(file).mtimeMs < OLD; } catch { return false; } };

const pidIn = (file) => { try { return Number(readFileSync(file, 'utf8')); } catch { return NaN; } };
/** Whether a living process has that file. One that is just being written is still empty, and its 0 counts as alive. */
const held = (file) => { const pid = pidIn(file); return !Number.isNaN(pid) && alive(pid) && fresh(file); };
/** Whether the browser belongs to a game that stands still now */
const standing = () => { const pid = pidIn(STANDS); return pid > 0 && pid === pidIn(LOCK) && held(LOCK); };
/** Waits until nobody works beside whoever has the lock, or until that time. Says whether nobody does. */
async function alone(until = Infinity) {
  while (held(BESIDE)) { if (Date.now() >= until) return false; await sleep(200); }
  return true;
}

/** For a game that holds the turn: it stands still, and another one may work beside it. */
export function stand() {
  writeFileSync(STANDS, String(process.pid));
}
/** It wants to go on, and may if this gives true: nobody works beside it. After that time it gives up, but nobody new comes either. First it says so, then it looks: whoever comes beside it does both the other way round. */
export async function wake(until) {
  gone(STANDS);
  return alone(until);
}

const scriptOf = (pid) => { try { return /(\w+)\.mjs/.exec(execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }))?.[1] ?? 'another program'; } catch { return ''; } };
/** What the process with this number waits for, and how long that may take */
export function before(pid) {
  const names = waiting(), own = names.findIndex((n) => n.endsWith(`-${pid}`)), now = pidIn(LOCK);
  const others = [...new Set([now, ...names.slice(0, Math.max(own, 0)).map((n) => Number(n.split('-')[1]))])].filter((p) => p > 0 && p !== pid && alive(p));
  const all = others.map((p) => ({ script: scriptOf(p), had: p === now ? (Date.now() - statSync(LOCK, { throwIfNoEntry: false })?.mtimeMs) / 60_000 || 0 : 0 }));
  return all.length ? `waiting for the browser behind ${all.map((o) => o.script).join(', ')}: ${longest(all)} minutes at most, and mostly much less` : 'next to get the browser';
}

/** The name of a ticket. The time in it is all that the order goes by, so checkouts that know nothing of short runs agree. */
export const ticketOf = (now, pid, { first = false, short = false } = {}) => `${first ? 0 : now - (short ? SOONER : 0)}-${pid}`;

/**
 * Waits for its turn. It lasts until this process ends, or until the function it gives is called. `beside`: it can also work beside a game that stands.
 * Then the `wanted` of that function says whether the game waits to go on.
 */
export async function turn({ first = false, short = false, beside = false, memory = totalmem(), say = console.error } = {}) {
  const ticket = ticketOf(Date.now(), process.pid, { first, short });
  waiting();
  // What is in it is read by nobody with an older queue.
  const able = beside && memory > ROOM;
  writeFileSync(join(TICKETS, ticket), able ? 'beside' : '');
  const leave = () => {
    process.off('exit', leave);
    gone(join(TICKETS, ticket));
    for (const file of [STANDS, BESIDE, LOCK]) if (pidIn(file) === process.pid) gone(file);
  };
  leave.wanted = () => false;
  process.on('exit', leave);
  const until = Date.now() + PATIENCE;
  for (let told = false; Date.now() < until; await sleep(400)) {
    const names = waiting();
    const living = (pid) => alive(pid) && names.some((n) => n.endsWith(`-${pid}`) && fresh(join(TICKETS, n)));
    const { next, dead } = order(names, living);
    for (const name of dead) gone(join(TICKETS, name));
    if (next === ticket) {
      let mine = true;
      try { writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); } catch { mine = false; /* someone is still at work */ }
      // A game that stood has ended, and whoever worked beside it is not done yet.
      if (mine) { await alone(); return leave; }
      // Only the next in line clears up, so that no two do it at once.
      let who;
      try { who = Number(readFileSync(LOCK, 'utf8')); } catch { continue; }
      if (!alive(who) || !fresh(LOCK)) gone(LOCK);
    }
    if (able && standing() && order(names.filter((n) => { try { return readFileSync(join(TICKETS, n), 'utf8') === 'beside'; } catch { return false; } }), living).next === ticket) {
      // Whoever was here before has no living ticket any more.
      if (!held(BESIDE)) gone(BESIDE);
      try {
        writeFileSync(BESIDE, String(process.pid), { flag: 'wx' });
        if (standing()) { leave.wanted = () => !standing(); return leave; }
        gone(BESIDE);
      } catch { /* another one was faster */ }
    }
    if (!told) { say(before(process.pid)); told = true; }
  }
  leave();
  throw new Error('no turn within 40 minutes: see who holds the browser with npm run health');
}
