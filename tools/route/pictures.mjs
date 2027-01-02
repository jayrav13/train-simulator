// Pictures of places on the last full build and on a trial of it, side by side: from above, and from the track. Used by try.mjs.
import { createServer } from 'vite';
import { shoot, tidy } from '../agents/camera.mjs';
import { lineOf, MOST, spotPlan } from '../agents/spots.mjs';

const VIEWS = ['above', 'north'];

/** A development server in this process, which ends with it. Each has a cache of its own, as two in one checkout take each other's files away. */
async function serve(trial, name) {
  process.env.TRIAL = trial;
  const server = await createServer({ cacheDir: `.cache/vite-${name}`, logLevel: 'error', server: { port: 5600, hmr: false, watch: null } });
  await server.listen();
  return server;
}

/** Puts them into `out`, for places as `worthSeeing` gives them. On the sheets, before is on the left and after on the right. Each run of the camera has a turn of its own, and is a short one. */
export async function pictures(region, places, out) {
  tidy();
  const file = await lineOf(region);
  const kept = process.env.TRIAL;
  const servers = [];
  const each = MOST / VIEWS.length;
  try {
    for (const [when, trial] of [['before', ''], ['after', region]]) servers.push([when, await serve(trial, when)]);
    for (let n = 0; n < places.length; n += each) {
      const plan = spotPlan(region, file, places.slice(n, n + each), VIEWS, { from: n + 1 });
      const taken = [];
      for (const [when, server] of servers) {
        await shoot({
          address: String(server.httpServer.address().port), out, taken,
          plan: {
            ...plan, shots: plan.shots.map((t) => ({ ...t, name: `${t.name}-${when}`, label: `${t.label}, ${when}` })),
            order: plan.shots.flatMap((t) => [`${t.name}-before`, `${t.name}-after`]), sheet: when === 'after' ? 2 : 0, most: VIEWS.length * 4,
          },
        });
      }
    }
  } finally {
    process.env.TRIAL = kept ?? '';
    for (const [, s] of servers) await s.close();
  }
}
