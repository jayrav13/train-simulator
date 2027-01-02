// npm run ride -- <region> north|south|both <folder for the pictures> [--near "0.5 mi before Trenton" …] [--from <place> --to <place> --every <metres>]
//   [--camera chase,front,trackside,nose,left,right] [--port 5199] [--desk] [--size 1200x750] [--pick 640,400[,6] …] [--first]
// npm run ride -- <region> <folder for the pictures> --list <file> [the same]
// Rides past places with the scripted driver and takes a picture at each from every camera asked for, in a silent browser without a window.
// --list is one job with many places, each with its own direction and cameras, a line for each: "south | 0.5 mi before Metuchen | nose,left" or
// "both | Metuchen to Rahway every 500 | chase,left". "north | stop at Metuchen | chase" stands there with the doors open. The camera of each picture is saved beside it, so that `npm run pick` can say later where any
// point of it is. --pick says so at once, for the same points of every picture.
// Needs a development server of the checkout that is looked at. Says for each picture where the train really was, and fails if it was not there.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { addressOf, shoot, tidy } from './camera.mjs';
import { pick, pointOf, within } from './pick.mjs';
import { CAMERAS, camerasOf, chainage, every, listed, NEAR, say, SHEET, trips } from './places.mjs';
import { turn } from './queue.mjs';
import { lineOf } from './spots.mjs';

/** After so long with the browser a ride lets others go first, if any wait, before its next part, which takes about 2 minutes and 4 at most, ms */
const TURN = 6 * 60_000;
const usage = (why) => { console.error(`${why}\nUsage: npm run ride -- <region> north|south|both <folder> --near "0.5 mi before Trenton" … | --from <place> --to <place> --every <metres> [--camera ${CAMERAS.join(',')}]\n       npm run ride -- <region> <folder> --list <file>\n       both with [--port 5199] [--desk] [--size 1200x750] [--pick x,y[,height]] [--first]`); process.exit(1); };

const args = process.argv.slice(2);
const near = [], rest = [], picks = [], options = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--desk' || a === '--first') options[a.slice(2)] = true;
  else if (a === '--near') near.push(args[++i]);
  else if (a === '--pick') picks.push(args[++i]);
  else if (['--port', '--from', '--to', '--every', '--camera', '--size', '--list'].includes(a)) options[a.slice(2)] = args[++i];
  else if (a.startsWith('--')) usage(`${a}: not known`);
  else rest.push(a);
}
if (options.list) rest.splice(1, 0, 'both');
const [region, way, out] = rest;
if (!out || rest.length > 3 || !['north', 'south', 'both'].includes(way)) usage('Say which region, which way (not with --list) and where the pictures go.');
if (!options.list && !near.length && !(options.from && options.to)) usage('Say --near a place, --from and --to, or --list.');
if (options.list && (near.length || options.from || options.camera)) usage('Places and cameras are in the list.');
const size = (options.size ?? '1200x750').split('x').map(Number);

/** What to look at, each with its directions, its cameras and a function that finds its places */
function wanted() {
  if (options.list) return listed(readFileSync(options.list, 'utf8'));
  const cameras = camerasOf(options.camera ?? 'chase');
  return [{ ways: way === 'both' ? ['north', 'south'] : [way], cameras, places: (stations) => [
    ...near.map((p) => chainage(p, stations)), ...(options.from ? every(chainage(options.from, stations), chainage(options.to, stations), Number(options.every ?? 400)) : [])] }];
}

/** A place in the name of its picture: whole metres, unless another one would be called the same */
const nameOf = (s, all) => (all.some((t) => t !== s && Math.round(t) === Math.round(s)) ? s.toFixed(1).padStart(8, '0') : String(Math.round(s)).padStart(6, '0'));

/** In the page, before the first picture */
const BEFORE = (bare) => `
  ${bare ? `const look = document.createElement('style'); look.textContent = 'body * { visibility: hidden !important } #view, #view * { visibility: visible !important }'; document.head.append(look);` : ''}
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = document.querySelector('#status');
  const pressP = () => { for (const type of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code: 'KeyP', key: 'p' })); };
  const pause = async (on) => {
    for (let i = 0; i < 40; i++) {
      // At the end of a trip its result is open, and takes no keys.
      document.querySelector(':is(#done, #turn)[open] [value=drive]')?.click();
      if ((status.textContent === 'Paused') === on) return;
      if (i % 4 === 0) pressP();
      for (let k = 0; k < 2; k++) await new Promise((r) => requestAnimationFrame(r));
    }
    throw new Error('could not ' + (on ? 'pause' : 'go on'));
  };
  const load = async (most) => { for (const end = performance.now() + most; performance.now() < end; await rest(100)) if (sim.whole) return true; return false; };
  const over = () => !!sim.world.score?.result || sim.world.atEnd;
  window.ride = async (s, mode, stop, named) => {
    const { train } = sim;
    const side = { left: 1, right: -1 }[mode];
    delete sim.cameras.update;
    sim.cameras.choose(side ? 'chase' : mode);
    if (side) sim.cameras.update = () => {
      const [p, q] = [train.route.position(train.front), train.route.position(train.front + 5)];
      const long = Math.hypot(q.x - p.x, q.y - p.y), [u, v] = [(p.y - q.y) / long * side, (q.x - p.x) / long * side];
      const { camera } = sim;
      camera.fov = 65; camera.near = 1;
      camera.position.set(p.x + u * 1.9, p.z + 4, -(p.y + v * 1.9));
      camera.lookAt(p.x + u * 40, p.z + 1, -(p.y + v * 40));
      camera.updateProjectionMatrix();
    };
    const last = window.stoodAt;
    // The last metres to the very place, while the trip is paused. Also from one place to the next, if it is as near as for flicker.
    const exact = () => { for (let i = 0; i < 40 && s - train.front > 0.02 && train.speed > 1; i++) sim.skip((s - train.front) / train.speed); };
    if (last !== undefined && s - train.front < 20) exact();
    const stands = () => Math.abs(train.front - s) <= ${NEAR} && train.speed < 0.01;
    if (stop && train.front < s - ${NEAR}) {
      for (let t = 0; t < 7200 && s - train.front > 20 && !over(); ) { const step = Math.min(Math.max((s - train.front - 15) / 70, 0.5), 5); sim.skip(step); t += step; }
      await pause(true);
      await load(25_000);
      await pause(false);
      // The last metres as a player has them, as camera 1 turns a little when the train stands.
      for (const end = performance.now() + 60_000; !(stands() && sim.world.doors !== null) && performance.now() < end; ) await new Promise((r) => requestAnimationFrame(r));
      await rest(1500);
      await pause(true);
    } else if (!stop && train.front < s - 0.1 && !over()) {
      await pause(false);
      // Ahead in steps that cannot pass the place, up to three seconds before it. A train that stands for 15 minutes does not come.
      for (let stood = 0, was = train.front; stood < 900 && !over(); ) {
        const left = s - Math.max(train.speed * 3, 4) - train.front;
        if (left <= 0) break;
        const step = Math.min(Math.max(left / 70, 0.1), 5);
        sim.skip(step);
        stood = train.front - was < 0.5 ? stood + step : 0;
        if (!stood) was = train.front;
      }
      await pause(true);
      await load(25_000);
      await pause(false);
      // The last seconds as a player has them, so that the camera stands as it does on a real ride.
      for (const end = performance.now() + 15_000; s - train.front > train.speed * 0.1 && performance.now() < end && !over(); ) await new Promise((r) => requestAnimationFrame(r));
      await pause(true);
      exact();
    }
    if (stop) await pause(true);
    const same = !stop && last && last.s !== s && Math.abs(last.at - train.front) < 0.05;
    window.stoodAt = { s, at: train.front };
    const whole = await load(15_000);
    await rest(700);
    const { x, y } = train.route.position(train.front);
    const off = train.front - s;
    const fact = 's ' + train.front.toFixed(1) + ', ' + Math.round(train.speed * 2.23694) + ' mph where ' + train.route.limitAt(train.front) + ' is allowed, train at ' + x.toFixed(0) + ', ' + y.toFixed(0);
    // Where the trip begins, the autopilot may have let go of the brakes already.
    const starts = stop && sim.world.origin.mark === s;
    if (stop && !starts && !(stands() && sim.world.doors !== null)) throw new Error('NOT REACHED: ' + named + ', it does not stand at its mark with the doors open (' + fact + ')');
    if (Math.abs(off) > ${NEAR}) throw new Error('NOT REACHED: the train is ' + Math.abs(off).toFixed(0) + ' m ' + (off < 0 ? 'before' : 'past') + ' it (' + fact + ')');
    return (starts ? 'where the trip begins, doors SHUT, ' : stop ? 'stands ' + Math.abs(off).toFixed(1) + ' m ' + (off < 0 ? 'before' : 'past') + ' its mark, doors open, ' : '') + fact + (whole ? '' : ', NOT ALL LOADED') + (same ? ', THE SAME SPOT as for the place before' : '');
  };`;

/** In the page, after each picture: what it takes to say later where a point of it is. Heights and places as in the route's files. */
const AFTER = (direction) => `
  const { camera: c, train } = sim;
  c.updateMatrixWorld();
  const { x, y, z } = train.route.position(train.front);
  return { region: '${region}', direction: '${direction}', s: train.front, x, y, rail: z, eye: [c.position.x, -c.position.z, c.position.y], back: c.matrixWorld.clone().multiply(c.projectionMatrixInverse).elements.slice() };`;

/** The browser for all parts of this ride: asked for once, and given back for a moment when others have waited for long, or when the game beside which it works wants to go on. That happens once: the rest waits until the game has ended, so that each of its steps is not held up by another part. */
let leave = null, since = 0, waited = 0, worked = 0, beside = true;
async function hold() {
  if (leave && !leave.wanted() && Date.now() - since < TURN) return;
  if (leave?.wanted()) beside = false;
  give();
  const asked = Date.now();
  leave = await turn({ first: options.first, beside });
  since = Date.now();
  waited += since - asked;
}
function give() { if (leave) { leave(); worked += Date.now() - since; leave = null; } }

tidy();
try {
  const all = wanted();
  const points = picks.map(pointOf);
  for (const p of points) within(p, size);
  const file = await lineOf(region);
  const address = options.port ?? '5199';
  await fetch(addressOf(address), { signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error(`no development server answers on ${address}: npx vite --port ${address} --strictPort`); });
  const parts = ['north', 'south'].flatMap((direction) => {
    const { stations } = file.directions[direction];
    const plan = trips(all.filter((w) => w.ways.includes(direction)).flatMap((w) => w.places(stations).map((s) => ({ s, cameras: w.cameras, stop: w.stop }))), stations);
    for (const s of plan.beyond) { console.log(`${direction}: FAILED: s ${s.toFixed(0)} lies outside the line, which begins at ${stations[0].name} and ends at ${stations.at(-1).name}`); process.exitCode = 1; }
    return plan.trips.map((trip) => {
      const own = trip.places.map((p) => p.s);
      const named = (s) => (trip.stop ? `at ${stations.find((t) => t.mark === s).name}` : say(s, stations));
      return { direction, trip, taken: [], shots: trip.places.flatMap(({ s, cameras }) => cameras.map((mode) => ({
        name: `${direction}-${trip.stop ? 'stop-' : ''}${nameOf(s, own)}-${mode}`,
        label: named(s),
        js: `return ${JSON.stringify(`${named(s)}, `)} + await ride(${s}, '${mode}', ${!!trip.stop}, ${JSON.stringify(named(s))});`,
        wait: 100,
      }))) };
    });
  });
  /** The places of some parts of which there is no picture */
  const unseen = (some) => some.flatMap(({ shots, taken }) => shots.filter((t) => !taken.some((o) => o.name === t.name))).map((t) => `${t.label} (${t.name})`).join(', ');
  for (const [i, part] of parts.entries()) {
    const { direction, trip, shots, taken } = part;
    try { await hold(); } catch (e) {
      console.log(`FAILED: ${e.message}. Not seen: ${unseen(parts.slice(i))}`);
      process.exitCode = 1;
      break;
    }
    console.log(`\n${i + 1} of ${parts.length}: ${direction}, from ${trip.from} to ${trip.to}`);
    try {
      await shoot({
        address, out, taken, held: true,
        plan: { query: `region=${region}&from=${trip.from}&to=${trip.to}&pattern=${trip.stop ? 'open' : 'express'}&auto`, size, strict: true, before: BEFORE(!options.desk), after: AFTER(direction), shots, sheet: shots.length > 1 ? 3 : 0, most: SHEET },
      });
    } catch (e) {
      // The other parts can still be seen.
      console.log(`FAILED: ${e.message}. Not seen: ${unseen([part]) || 'nothing, but there is no sheet'}`);
      process.exitCode = 1;
    }
    for (const { name } of points.length ? taken : []) {
      try { console.log(`${name}\n${(await pick(join(out, `${name}.jpg`), points)).join('\n')}`); } catch (e) { console.log(`${name}: FAILED: ${e.message}`); process.exitCode = 1; }
    }
  }
  const pictures = parts.reduce((sum, p) => sum + p.taken.length, 0);
  give();
  console.log(`\n${pictures} pictures in ${(worked / 60_000).toFixed(1)} min, after waiting ${(waited / 60_000).toFixed(1)} min for the browser. ${process.exitCode ? 'Not every picture could be taken: what FAILED above was not looked at.' : `All are in ${join(out)}`}`);
} catch (e) { console.error(`failed: ${e.message}`); process.exitCode = 1; }
process.exit();
