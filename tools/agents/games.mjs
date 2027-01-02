// The games that play.mjs keeps, each in a process of its own, which is their only owner: one file for each, named by that process, from before it
// waits for its turn until it ends. So everybody can see whose game is whose, and `stop` reaches one that has not opened yet.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { alive, FOLDER } from './queue.mjs';

const GAMES = join(FOLDER, 'games');
/** Pictures of played games are kept so long, ms */
const KEPT = 7 * 24 * 3_600_000;
export const PLAYED = join(FOLDER, 'played');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const socketOf = (pid) => join(GAMES, `${pid}.sock`);
/** A game belongs to the checkout that its tool is in, from whichever folder that is called */
export const HOME = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
/** Why the last game of a checkout ended, if not by `stop`, with its number, whether it was open, and whether anybody was told. Kept until its next one. */
const lastWords = (folder) => join(GAMES, `ended-${folder.replace(/[^\w]/g, '-')}.json`);
const fileOf = (pid) => join(GAMES, `${pid}.json`);
const forget = (pid) => { for (const f of [fileOf(pid), socketOf(pid)]) rmSync(f, { force: true }); };
/** Numbers of processes are given out again, so a living one must also be a game. */
const plays = (pid) => { try { return alive(pid) && /play\.mjs serve/.test(execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })); } catch { return false; } };

/** Written by the process of a game about itself: `open`, which is false while it waits or loads, and what it was started with */
export function enter(about) {
  mkdirSync(GAMES, { recursive: true });
  writeFileSync(fileOf(process.pid), JSON.stringify({ pid: process.pid, folder: HOME, ...about }));
}
export const leave = () => forget(process.pid);

/** Said by a game that ends, for whoever calls it next */
export const farewell = (why, open) => writeFileSync(lastWords(HOME), JSON.stringify({ pid: process.pid, folder: HOME, why, open, told: false }));
/** Of the games that ended, the one with this number, or else the last of this checkout. Whoever asks is taken to tell it. */
export function ended(number) {
  mkdirSync(GAMES, { recursive: true });
  for (const f of readdirSync(GAMES).filter((n) => /^ended-.*json$/.test(n))) {
    try {
      const last = JSON.parse(readFileSync(join(GAMES, f), 'utf8'));
      if (number === undefined ? last.folder !== HOME : last.pid !== Number(number)) continue;
      writeFileSync(join(GAMES, f), JSON.stringify({ ...last, told: true }));
      return last;
    } catch { /* being written */ }
  }
}
export const anew = () => rmSync(lastWords(HOME), { force: true });

/** All games there are. What is left of ended ones is cleared away. */
export function games() {
  mkdirSync(GAMES, { recursive: true });
  return readdirSync(GAMES).filter((f) => /^\d+\.json$/.test(f)).flatMap((f) => {
    const pid = parseInt(f);
    if (!plays(pid)) { forget(pid); return []; }
    try { return [JSON.parse(readFileSync(join(GAMES, f), 'utf8'))]; } catch { return []; }
  });
}

/** Of all games the one that is meant: by its number, or else the only one of this checkout. If there is none, `why` is what it said last. Never somebody else's by accident. */
export function pick(all, folder, number, why = '') {
  if (number !== undefined) {
    const game = all.find((g) => g.pid === Number(number));
    if (!game) throw new Error(why || `there is no game ${number}: begin again with npm run play -- start`);
    return game;
  }
  const own = all.filter((g) => g.folder === folder);
  if (!own.length) throw new Error(why || 'this checkout has no game: begin with npm run play -- start <port or "live">');
  if (own.length > 1) throw new Error(`this checkout has more than one game. Say which with --game: ${own.map((g) => g.pid).join(', ')}`);
  return own[0];
}

/** Ends a game, whether it is open, loads or waits, and is back when it is gone. */
export async function end({ pid }) {
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    try { process.kill(pid, signal); } catch { /* gone already */ }
    for (let i = 0; i < 50 && alive(pid); i++) await sleep(100);
    if (!alive(pid)) break;
  }
  forget(pid);
}

/** Deletes the pictures of games played long ago. */
export function clear() {
  mkdirSync(PLAYED, { recursive: true });
  for (const d of readdirSync(PLAYED)) { const at = join(PLAYED, d); if (Date.now() - statSync(at).mtimeMs > KEPT) rmSync(at, { recursive: true, force: true }); }
}
