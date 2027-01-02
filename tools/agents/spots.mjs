// Pictures of a place beside the line, given by x, y as `npm run roads` prints them or as `ride` writes places, without a ride: the camera is put there by hand.
// So it also reaches what no trip passes, such as 0.5 mi before the first station. Used by camera.mjs (`--at`) and tools/route/try.mjs.
import { readFileSync } from 'node:fs';
import { rolldown } from 'rolldown';
import { chainage } from './places.mjs';

/** From where: as a train going north or south sees it, a little before it comes past, or from above, with north at the top */
export const VIEWS = ['north', 'south', 'above'];
/** The eye is this high above the rails, and from the nearest main track at least so far before the place, m */
const [EYE, BEFORE] = [4, 25];
/** From so high above the rails, for a picture about as many metres wide, m */
const HIGH = 90;
/** Pictures in one go, so that it is a short one for the queue (`isShort` in camera.mjs) */
export const MOST = 12;

/** The line as built: the game's own reader, made into plain JavaScript. The pictures come from the server, so both must be of one checkout. */
export async function lineOf(region) {
  const bundle = await rolldown({ input: 'src/render/world-file.ts', platform: 'node' });
  const { output: [{ code }] } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  const { readRoute } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  return readRoute(readFileSync(`public/route/${region}/route.bin`));
}

/** Where a place is, x and y: "37947,40834", or as in `npm run roads` and a trial. Miles count in the direction that is named in it, north without one, and a
 *  chainage is northbound. They count from the station's own point, as they do there, and not from where a train stops, as in `ride`: that can be 300 m away. */
export function spot(text, file) {
  const pair = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(text);
  if (pair) return [Number(pair[1]), Number(pair[2])];
  // Not the one in the name of a station, such as South San Francisco
  const way = /^south \d|[\s,]south(,|$)/i.test(text.trim()) ? 'south' : 'north';
  const { track, stations, reversed } = file.directions[way];
  const { x, y } = file.paths?.[way] ?? file.tracks[track];
  const s = chainage(text, stations.map((t) => ({ ...t, mark: t.s }))) / file.step;
  const i = Math.round(reversed ? x.length - 1 - s : s);
  if (!(i >= 0 && i < x.length)) throw new Error(`"${text}" is past the end of the track: give x, y`);
  return [x[i], y[i]];
}

/** Where the camera stands and what it looks at, each as x, y and height, for one of `VIEWS` */
export function stand([x, y], view, file, high = HIGH, up = EYE) {
  let best = { d: Infinity };
  for (const t of Object.values(file.tracks)) for (let i = 0; i < t.x.length; i++) {
    const d = Math.hypot(t.x[i] - x, t.y[i] - y);
    if (d < best.d) best = { d, t, i };
  }
  const { d, t, i } = best;
  // A little south of it, as a camera that looks straight down does not know where up is
  if (view === 'above') return { eye: [x, y - 1, t.z[i] + high], to: [x, y, t.z[i]] };
  const back = Math.round(Math.max(BEFORE, Math.min(d, 80)) / file.step) * (view === 'north' ? -1 : 1);
  const k = Math.min(Math.max(i + back, 0), t.x.length - 1);
  // On the track itself it looks along the rails.
  return { eye: [t.x[k], t.y[k], t.z[k] + up], to: [x, y, t.z[i]] };
}

/** In the page: puts the camera there and waits until all near it has loaded */
const js = ({ eye, to }) => `
  const [e, t] = ${JSON.stringify([eye, to])};
  const { camera, cameras } = sim;
  cameras.update = () => {
    camera.fov = 55; camera.near = 1;
    camera.position.set(e[0], e[2], -e[1]);
    camera.lookAt(t[0], t[2], -t[1]);
    camera.updateProjectionMatrix();
    cameras.subject = 0;
  };
  window.looksAt = ${JSON.stringify(to)};
  sim.still.wake();
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  await rest(300);
  for (const end = performance.now() + 30000; performance.now() < end && !sim.whole; ) await rest(100);
  return '${eye.map((v) => v.toFixed(0)).join(', ')}' + (sim.whole ? '' : ', NOT ALL LOADED');`;

/** In the page, after each picture: the camera, for `npm run pick`, as `ride` saves it. Sides are those of a northbound train. */
const after = (region) => `
  const { camera: c } = sim, [x, y, rail] = window.looksAt;
  c.updateMatrixWorld();
  return { region: '${region}', direction: 'north', x, y, rail, eye: [c.position.x, -c.position.z, c.position.y], back: c.matrixWorld.clone().multiply(c.projectionMatrixInverse).elements.slice() };`;

/** Whether two numbers are a latitude and longitude of the region, which a trial takes as such */
const onGlobe = (region, text) => {
  const [, a, b] = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(text) ?? [];
  const [south, west, north, east] = JSON.parse(readFileSync(`data/${region}/region.json`, 'utf8')).bbox;
  return a >= south && a <= north && b >= west && b <= east;
};

/** A plan for camera.mjs: each place from each side that is asked for. A place is a text, or `{ text, x, y }` where it is known already. The first has the number `from`. */
export function spotPlan(region, file, places, views = VIEWS, { high, eye, size = [1000, 750], from = 1 } = {}) {
  if (eye !== undefined && !(eye > 0 && eye < 200)) throw new Error('--eye is a number of metres above the rails, such as 15');
  if (high !== undefined && !(high > 0 && high < Infinity)) throw new Error('--high is a number of metres above the rails, such as 90');
  if (views.some((v) => !VIEWS.includes(v))) throw new Error(`--from ${VIEWS.join(', ')}, not "${views}"`);
  if (!places.length || places.length * views.length > MOST) throw new Error(`From 1 to ${MOST} pictures in one go, not ${places.length * views.length}`);
  const { stations } = file.directions.north;
  return {
    query: `region=${region}&from=${stations[0].id}&to=${stations[1].id}&pattern=express`, size, strict: true, sheet: Math.max(views.length, 2), most: views.length * 4, after: after(region),
    before: `const look = document.createElement('style'); look.textContent = 'body * { visibility: hidden !important } #view, #view * { visibility: visible !important }'; document.head.append(look);`,
    shots: places.flatMap((place, n) => views.map((view) => {
      const { text, x, y } = typeof place === 'string' ? { text: place } : place;
      if (x === undefined && onGlobe(region, text)) throw new Error(`"${text}" looks like latitude and longitude: give x, y as \`npm run roads\` prints them`);
      const at = x === undefined ? spot(text, file) : [x, y];
      return { name: `${n + from}-${view}`, label: `${text}, ${view === 'above' ? 'from above' : `going ${view}`}`, js: js(stand(at, view, file, high, eye)), wait: 500 };
    })),
  };
}
