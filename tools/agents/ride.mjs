// npm run ride -- <region> north|south|both <folder for the pictures> [--port 5199] [--near "0.5 mi before Trenton" …]
//   [--from <place> --to <place> --every <metres>] [--camera chase,front,trackside,nose,left,right] [--desk] [--size 1200x750] [--pick 640,400[,6]] [--first]
// Rides past places with the scripted driver and takes a picture at each from every camera asked for, in a silent browser without a window.
// --pick says where a point of the picture is, in metres east and north, if it lies at the height of the rails or so many metres above.
// Needs a development server of the checkout that is looked at. Says for each picture where the train really was, and fails if it was not there.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { rolldown } from 'rolldown';
import { addressOf, shoot, tidy } from './camera.mjs';
import { chainage, every, NEAR, say, trips } from './places.mjs';

/** The cameras of the game, and two that it does not have: from above the locomotive straight out to either side */
const CAMERAS = ['chase', 'front', 'trackside', 'nose', 'left', 'right'];
const usage = (why) => { console.error(`${why}\nUsage: npm run ride -- <region> north|south|both <folder> [--port 5199] --near "0.5 mi before Trenton" … | --from <place> --to <place> --every <metres> [--camera chase,front,trackside,nose,left,right] [--desk] [--size 1200x750] [--pick x,y[,height]] [--first]`); process.exit(1); };

const args = process.argv.slice(2);
const near = [], rest = [], options = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--desk' || a === '--first') options[a.slice(2)] = true;
  else if (a === '--near') near.push(args[++i]);
  else if (['--port', '--from', '--to', '--every', '--camera', '--size', '--pick'].includes(a)) options[a.slice(2)] = args[++i];
  else if (a.startsWith('--')) usage(`${a}: not known`);
  else rest.push(a);
}
const [region, way, out] = rest;
if (!out || !['north', 'south', 'both'].includes(way)) usage('Say which region, which way and where the pictures go.');
const cameras = (options.camera ?? 'chase').split(',');
if (cameras.some((c) => !CAMERAS.includes(c))) usage(`Cameras are ${CAMERAS.join(', ')}.`);
if (!near.length && !(options.from && options.to)) usage('Say --near a place, or --from and --to.');
const pick = options.pick?.split(',').map(Number);
if (pick && (pick.length < 2 || pick.some(Number.isNaN))) usage('--pick is a point of the picture in pixels, and a height above the rails if it is not about level with them: 640,400 or 640,400,6.');
const size = (options.size ?? '1200x750').split('x').map(Number);

/** The line as built: the game's own reader, made into plain JavaScript. The pictures come from the server, so both must be of one checkout. */
async function route() {
  const bundle = await rolldown({ input: 'src/render/world-file.ts', platform: 'node' });
  const { output: [{ code }] } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const { readRoute } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  return readRoute(readFileSync(`public/route/${region}/route.bin`));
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
  // Where a point of the picture is, if it lies so high above the rails. Good near the train, and poor towards the horizon.
  window.pick = (px, py, high = 0) => {
    const eye = sim.camera.position, { train } = sim;
    sim.camera.updateMatrixWorld();
    const far = eye.clone().set(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2, 0.5).unproject(sim.camera);
    const k = (train.route.position(train.front).z + high - eye.y) / (far.y - eye.y);
    if (!(k > 0)) return ', that point is above the horizon';
    const [x, y] = [eye.x + (far.x - eye.x) * k, -(eye.z + (far.z - eye.z) * k)];
    return ', that point is at ' + x.toFixed(0) + ', ' + y.toFixed(0) + ', ' + Math.hypot(x - eye.x, y + eye.z).toFixed(0) + ' m from the camera';
  };
  const over = () => !!sim.world.score?.result || sim.world.atEnd;
  window.ride = async (s, mode) => {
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
    if (train.front < s - 0.1 && !over()) {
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
    const same = last && last.s !== s && Math.abs(last.at - train.front) < 0.05;
    window.stoodAt = { s, at: train.front };
    const whole = await load(15_000);
    await rest(700);
    const { x, y } = train.route.position(train.front);
    const off = train.front - s;
    const fact = 's ' + train.front.toFixed(1) + ', ' + Math.round(train.speed * 2.23694) + ' mph where ' + train.route.limitAt(train.front) + ' is allowed, train at ' + x.toFixed(0) + ', ' + y.toFixed(0);
    if (Math.abs(off) > ${NEAR}) throw new Error('NOT REACHED: the train is ' + Math.abs(off).toFixed(0) + ' m ' + (off < 0 ? 'before' : 'past') + ' it (' + fact + ')');
    return fact + (whole ? '' : ', NOT ALL LOADED') + (same ? ', THE SAME SPOT as for the place before' : '');
  };`;

tidy();
try {
  const file = await route();
  const address = options.port ?? '5199';
  await fetch(addressOf(address), { signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error(`no development server answers on ${address}: npx vite --port ${address} --strictPort`); });
  for (const direction of way === 'both' ? ['north', 'south'] : [way]) {
    const { stations } = file.directions[direction];
    const places = [...near.map((p) => chainage(p, stations)), ...(options.from ? every(chainage(options.from, stations), chainage(options.to, stations), Number(options.every ?? 400)) : [])];
    const plan = trips(places, stations, cameras.length);
    for (const s of plan.beyond) { console.log(`${direction}: FAILED: s ${s.toFixed(0)} lies outside the line, which begins at ${stations[0].name} and ends at ${stations.at(-1).name}`); process.exitCode = 1; }
    for (const trip of plan.trips) {
      console.log(`\n${direction}, from ${trip.from} to ${trip.to}`);
      const shots = trip.places.flatMap((s) => cameras.map((mode) => ({
        name: `${direction}-${nameOf(s, trip.places)}-${mode}`,
        label: say(s, stations),
        js: `const said = await ride(${s}, '${mode}'); return ${JSON.stringify(`${say(s, stations)}, `)} + said${pick ? ` + pick(${pick.join(', ')})` : ''};`,
        wait: 100,
      })));
      const taken = [];
      try {
        await shoot({
          address, out, first: options.first, taken,
          plan: { name: `sheet-${shots[0].name}`, query: `region=${region}&from=${trip.from}&to=${trip.to}&pattern=express&auto`, size, strict: true, before: BEFORE(!options.desk), shots, sheet: shots.length > 1 ? 3 : 0 },
        });
      } catch (e) {
        // The other parts can still be seen.
        console.log(`FAILED: ${e.message}. Not seen: ${shots.filter((t) => !taken.includes(t.name)).map((t) => `${t.label} (${t.name})`).join(', ') || 'nothing, but there is no sheet'}`);
        process.exitCode = 1;
      }
    }
  }
  if (process.exitCode) console.log('\nNot every picture could be taken: what FAILED above was not looked at.');
  else console.log(`\nAll pictures are in ${join(out)}`);
} catch (e) { console.error(`failed: ${e.message}`); process.exitCode = 1; }
process.exit();
