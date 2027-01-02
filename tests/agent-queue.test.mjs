// The queue of browsers between processes, as the tools use it, in a folder of its own. No browser is opened.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const QUEUE = join(process.cwd(), 'tools/agents/queue.mjs');
let folder, all;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'queue-')); all = []; });
afterEach(() => { for (const c of all) c.kill('SIGKILL'); rmSync(folder, { recursive: true, force: true }); });

/** A process that asks for its turn, and then does what it is told: stand, wake, wanted, leave. It says when each is done. */
function run(options = {}) {
  const js = `import { stand, turn, wake } from ${JSON.stringify(QUEUE)};
    const leave = await turn({ ...${JSON.stringify(options)}, say: () => {} });
    const does = { stand, wake, leave, wanted: () => leave.wanted() };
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

it('lets another one work beside a game only while that stands, and the game waits for it', async () => {
  const game = run();
  await game.hears('turn');
  const camera = run({ beside: true });
  await moment();
  expect(camera.said).toEqual([]);
  await game.ask('stand');
  await camera.hears('turn');
  await camera.ask('wanted', 'false');
  game.tell('wake');
  await moment();
  await camera.ask('wanted', 'true');
  expect(game.said).not.toContain('wake undefined');
  await camera.ask('leave');
  await game.hears('wake undefined');
});

it('goes on after a run beside it was killed, and never has two beside it', async () => {
  const game = run();
  await game.hears('turn');
  await game.ask('stand');
  const [a, b] = [run({ beside: true }), run({ beside: true })];
  await Promise.race([a.hears('turn'), b.hears('turn')]);
  await moment();
  expect(a.said.length + b.said.length).toBe(1);
  const [first, second] = a.said.length ? [a, b] : [b, a];
  first.kill();
  await game.ask('wake');
  await game.ask('stand');
  await second.hears('turn');
});

it('lets nobody in after the game while one still works that came beside it', async () => {
  const game = run();
  await game.hears('turn');
  await game.ask('stand');
  const camera = run({ beside: true });
  await camera.hears('turn');
  const safari = run();
  game.kill();
  await moment();
  expect(safari.said).toEqual([]);
  await camera.ask('leave');
  await safari.hears('turn');
});
