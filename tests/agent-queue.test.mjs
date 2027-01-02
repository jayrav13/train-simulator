// The queue of browsers between processes, as the tools use it, in a folder of its own. No browser is opened.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const QUEUE = join(process.cwd(), 'tools/agents/queue.mjs');
let folder, all;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'queue-')); all = []; });
afterEach(() => { for (const c of all) c.kill('SIGKILL'); rmSync(folder, { recursive: true, force: true }); });

/** A process that asks for its turn, and then does what it is told: stand, wake, soon (to wake, but not wait long), wanted, leave. It says when each is done. */
function run(options = {}) {
  const js = `import { stand, turn, wake } from ${JSON.stringify(QUEUE)};
    const leave = await turn({ ...${JSON.stringify(options)}, say: () => {} });
    const does = { stand, wake, soon: () => wake(Date.now() + 100), leave, wanted: () => leave.wanted() };
    process.on('message', async (what) => process.send(what + ' ' + await does[what]()));
    process.send('turn');`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', js], { env: { ...process.env, XDG_CACHE_HOME: folder }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  all.push(child);
  const said = [];
  child.on('message', (m) => said.push(m));
  const hears = async (m) => { while (!said.includes(m)) await new Promise((r) => setTimeout(r, 10)); };
  return { said, hears, kill: () => child.kill('SIGKILL'), tell: (what) => child.send(what), ask: async (what, answer = 'undefined') => { child.send(what); await hears(`${what} ${answer}`); } };
}
const moment = () => new Promise((r) => setTimeout(r, 500));
/** One that can work beside a game, on a computer with room for two */
const camera = (options) => run({ beside: true, memory: 64 * 2 ** 30, ...options });
/** Until so many wait or work, so that the next one comes later */
const queued = async (n) => { const at = join(folder, 'train-simulator-agents/queue'); while (!existsSync(at) || readdirSync(at).length < n) await new Promise((r) => setTimeout(r, 10)); };
const game = async () => { const g = run(); await g.hears('turn'); return g; };

it('lets another one work beside a game only while that stands, and the game waits for it', async () => {
  const g = await game();
  const c = camera();
  await moment();
  expect(c.said).toEqual([]);
  await g.ask('stand');
  await c.hears('turn');
  await c.ask('wanted', 'false');
  g.tell('wake');
  while (!c.said.includes('wanted true')) { c.tell('wanted'); await new Promise((r) => setTimeout(r, 50)); }
  expect(g.said).not.toContain('wake true');
  await c.ask('leave');
  await g.hears('wake true');
});

it('gives up waiting in time, and lets nobody new in', async () => {
  const g = await game();
  await g.ask('stand');
  const c = camera();
  await c.hears('turn');
  await g.ask('soon', 'false');
  const next = camera();
  await c.ask('leave');
  await moment();
  expect(next.said).toEqual([]);
});

it('takes the one beside a game that would go next, also after one was killed', async () => {
  const g = await game();
  const older = camera();
  await queued(2);
  const first = camera({ first: true });
  await queued(3);
  await g.ask('stand');
  await first.hears('turn');
  const newer = camera();
  await queued(4);
  first.kill();
  await older.hears('turn');
  await moment();
  expect(newer.said).toEqual([]);
});

it('lets nobody work beside a game on a small computer', async () => {
  const g = await game();
  await g.ask('stand');
  const small = camera({ memory: 16 * 2 ** 30 });
  await queued(2);
  await moment();
  expect(small.said).toEqual([]);
});

it('lets nobody in after the game while one still works that came beside it', async () => {
  const g = await game();
  // It came before the camera, and so has the lock as soon as the game is gone.
  const safari = run();
  await queued(2);
  await g.ask('stand');
  const c = camera();
  await c.hears('turn');
  g.kill();
  await moment();
  expect(safari.said).toEqual([]);
  await c.ask('leave');
  await safari.hears('turn');
});
