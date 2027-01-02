// Pictures of places on the last full build and on a trial of it, side by side: from above, and from the track. Used by try.mjs.
import { createServer } from 'vite';
import { shoot, tidy } from '../agents/camera.mjs';
import { turn } from '../agents/queue.mjs';
import { lineOf, spotPlan } from '../agents/spots.mjs';

const VIEWS = ['above', 'north'];

/** A development server in this process, which ends with it. Each has a cache of its own, as two in one checkout take each other's files away. */
async function serve(trial, name) {
  process.env.TRIAL = trial;
  const server = await createServer({ cacheDir: `.cache/vite-${name}`, logLevel: 'error', server: { port: 5600, hmr: false, watch: null } });
  await server.listen();
  return server;
}

/** Puts them into `out`. On the sheets, before is on the left and after on the right. */
export async function pictures(region, places, out) {
  tidy();
  const plan = spotPlan(region, await lineOf(region), places, VIEWS);
  const kept = process.env.TRIAL;
  const servers = [];
  const leave = await turn({ short: true });
  try {
    const taken = [];
    for (const [when, trial] of [['before', ''], ['after', region]]) {
      servers.push(await serve(trial, when));
      await shoot({
        address: String(servers.at(-1).httpServer.address().port), out, taken, held: true,
        plan: {
          ...plan, shots: plan.shots.map((t) => ({ ...t, name: `${t.name}-${when}`, label: `${t.label}, ${when}` })),
          order: plan.shots.flatMap((t) => [`${t.name}-before`, `${t.name}-after`]), sheet: when === 'after' ? 2 : 0, most: VIEWS.length * 4,
        },
      });
    }
  } finally {
    leave();
    process.env.TRIAL = kept ?? '';
    for (const s of servers) await s.close();
  }
}
