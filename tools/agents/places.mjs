// Where pictures of a ride are to be taken: plain arithmetic, in chainages in the direction of travel. Used by ride.mjs.

export const MILE = 1609.344;
/** A picture counts if the train stood no further than this from where it should, m */
export const NEAR = 25;
const plain = (name) => name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');

/** The station of this name. A direction before or after it, as in "Trenton north", is only left out if no station is called that: there are a
 *  North Elizabeth and a South San Francisco. */
function station(text, stations) {
  const bare = (t) => t.replace(/[\s,]+(north|south)$/i, '');
  const ahead = (t) => t.replace(/^(north|south)\s+/i, '');
  const names = [text, bare(text), ahead(text), ahead(bare(text))].map(plain).filter(Boolean);
  const known = names.map((n) => stations.filter((t) => [plain(t.name), plain(t.id)].includes(n))).find((l) => l.length)
    ?? names.map((n) => stations.filter((t) => plain(t.name).includes(n))).find((l) => l.length) ?? [];
  if (known.length !== 1) throw new Error(`"${text}" is ${known.length ? 'more than one station' : 'no station'}: ${(known.length ? known : stations).map((t) => t.id).join(', ')}`);
  return known[0];
}

/** The chainage of a place, such as "0.5 mi before Trenton", "Trenton" or "s=12345". Words after it for direction and side, as
 *  in the lists of `npm run roads`, are left out. `stations` are those of the direction of travel, each with its `mark`. */
export function chainage(place, stations) {
  const text = place.trim().replace(/[\s,]+(left|right)$/i, '');
  const s = /^s\s*=\s*(-?[\d.]+)$/.exec(text);
  if (s) return Number(s[1]);
  const way = /^(?:(?:north|south)\s+)?([\d.]+) mi (before|after) (.+)$/i.exec(text);
  return station(way ? way[3] : text, stations).mark + (way ? Number(way[1]) * MILE * (way[2].toLowerCase() === 'before' ? -1 : 1) : 0);
}

/** Every so many metres from one place to another, both included */
export function every(from, to, step) {
  if (!(step > 0)) throw new Error('The distance between pictures must be more than 0');
  const [a, b] = from < to ? [from, to] : [to, from];
  const n = Math.max(Math.ceil((b - a) / step - 1e-9), 1);
  return b - a < 1 ? [a] : Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
}

/** From where to where a stretch goes in northbound chainages, for both directions: their trains stop at different ends of a platform. `south` has
 *  the northbound chainage of every 100 m southbound. A chainage given as such is northbound. */
export function stretch(from, to, { stations, south }) {
  const all = [from, to].flatMap((place) => {
    const north = chainage(place, stations.north);
    return /^\s*s\s*=/.test(place) ? [north] : [north, south[Math.min(Math.max(Math.round(chainage(place, stations.south) / 100), 0), south.length - 1)]];
  });
  return [Math.min(...all), Math.max(...all)];
}

/** How a player would say it: miles before the next station, or after the last one */
export function say(s, stations) {
  const next = stations.find((t) => t.mark >= s - 30);
  if (next) return `${(Math.max(next.mark - s, 0) / MILE).toFixed(2)} mi before ${next.name}`;
  const last = stations[stations.length - 1];
  return `${((s - last.mark) / MILE).toFixed(2)} mi after ${last.name}`;
}

/** The cameras of the game, and two that it does not have: from above the locomotive straight out to either side */
export const CAMERAS = ['chase', 'front', 'trackside', 'nose', 'left', 'right'];
export const camerasOf = (text) => {
  const own = text.split(',').map((c) => c.trim());
  if (own.some((c) => !CAMERAS.includes(c))) throw new Error(`Cameras are ${CAMERAS.join(', ')}, not "${text}"`);
  return own;
};

/** In the page: where its camera is, for `npm run pick`, with heights and places as in the route's files. Null where there is no trip, as on the published site, or while the next one is chosen, when the address has no region. */
export const CAMERA = `
  try {
    const { camera: c, train } = sim, { route, front } = train, { x, y, z } = route.position(front), b = route.position(front - 50);
    const region = new URLSearchParams(location.search).get('region');
    if (!region) return null;
    c.updateMatrixWorld();
    return { region, s: front, x, y, rail: z, behind: [b.x, b.y], eye: [c.position.x, -c.position.z, c.position.y], back: c.matrixWorld.clone().multiply(c.projectionMatrixInverse).elements.slice() };
  } catch { return null; }`;

/**
 * A list of what to look at, a line for each place or stretch: "both | Metuchen to Rahway every 500 | chase,left" or "south | 0.5 mi before Metuchen | nose".
 * "stop at Metuchen" is a place where the train stands at its mark with the doors open. Without cameras it is `chase`. Lines that begin with # are left out. Gives each with `places`, which finds the chainages with the stations of a direction.
 */
export function listed(text) {
  const all = text.split('\n').map((line, i) => ({ line: line.trim(), nr: i + 1 })).filter(({ line }) => line && !line.startsWith('#')).map(({ line, nr }) => {
    const named = (work) => { try { return work(); } catch (e) { throw new Error(`line ${nr} of the list, "${line}": ${e.message}`, { cause: e }); } };
    return named(() => {
      const [way, where, cameras = 'chase', ...more] = line.split('|').map((t) => t.trim());
      if (!['north', 'south', 'both'].includes(way) || !where || more.length) throw new Error('write north, south or both | a place, or "A to B every 500" | cameras');
      const part = /^(.+) to (.+) every ([\d.]+)$/i.exec(where);
      const stop = /^stop at (.+)$/i.exec(where)?.[1];
      return {
        ...(stop && { stop: true }),
        ways: way === 'both' ? ['north', 'south'] : [way], cameras: camerasOf(cameras),
        places: (stations) => named(() => (part ? every(chainage(part[1], stations), chainage(part[2], stations), Number(part[3])) : [stop ? station(stop, stations).mark : chainage(where, stations)])),
      };
    });
  });
  if (!all.length) throw new Error('the list has no places');
  return all;
}

/** Trips begin and end at least this far from the places, where there is a station for it, as a train that leaves or stops shows less than one that passes, m */
const [OUT, ON] = [400, 2000];
/** So many pictures are taken in one browser, and so many fit on a sheet */
export const [MOST, SHEET] = [24, 12];
/** So many stops are made in one browser, as each is driven up to as a player would */
export const STOPS = 6;

/**
 * Splits places, each `{ s, cameras }`, and `stop` if the train stops there, into trips, each for one browser: where it starts, where it ends, and the places on the way. It starts at the
 * last station that lies well before its first place. A place that is asked for twice is passed once. What no trip can reach is given back in `beyond`.
 * Stops have trips of their own, in open mode, which opens the doors at every station, also the last.
 */
export function trips(places, stations) {
  const [passed, stops] = [passing(places.filter((p) => !p.stop), stations), passing(places.filter((p) => p.stop), stations, STOPS)];
  return {
    trips: [...passed.trips, ...stops.trips.map(({ places: own }) => {
      const from = stations.filter((t) => t.mark < own[0].s - 1).at(-1) ?? stations[0];
      return { from: from.id, to: stations.find((t) => t !== from && t.mark > own[own.length - 1].s - 1).id, places: own, stop: true };
    })],
    beyond: passed.beyond,
  };
}

/** The same for places that are all passed, or all stops, at most so many in one trip */
function passing(places, stations, most = Infinity) {
  const at = new Map();
  for (const { s, cameras } of places) at.set(s, [...new Set([...at.get(s) ?? [], ...cameras])]);
  const all = [...at].map(([s, cameras]) => ({ s, cameras })).sort((a, b) => a.s - b.s);
  const [first, last] = [stations[0], stations[stations.length - 1]];
  const out = ({ s }) => s < first.mark - 1 || s > last.mark + 1;
  const found = [];
  let pictures = Infinity;
  for (const place of all.filter((p) => !out(p))) {
    if (pictures + place.cameras.length > MOST || found.at(-1).places.length >= most) { found.push({ places: [] }); pictures = 0; }
    found[found.length - 1].places.push(place);
    pictures += place.cameras.length;
  }
  return {
    trips: found.map(({ places: own }) => ({
      from: (stations.filter((t) => t.mark <= own[0].s - OUT).at(-1) ?? first).id,
      to: (stations.find((t) => t.mark >= own[own.length - 1].s + ON) ?? last).id, places: own,
    })),
    beyond: all.filter(out).map(({ s }) => s),
  };
}
