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

/** How a player would say it: miles before the next station, or after the last one */
export function say(s, stations) {
  const next = stations.find((t) => t.mark >= s - 30);
  if (next) return `${(Math.max(next.mark - s, 0) / MILE).toFixed(2)} mi before ${next.name}`;
  const last = stations[stations.length - 1];
  return `${((s - last.mark) / MILE).toFixed(2)} mi after ${last.name}`;
}

/** Trips begin and end at least this far from the places, where there is a station for it, as a train that leaves or stops shows less than one that passes, m */
const [OUT, ON] = [400, 2000];
/** So many pictures fit in the time of one browser */
export const MOST = 12;

/**
 * Splits places into trips, each for one browser: where it starts, where it ends, and the places on the way. It starts at the last station
 * that lies well before its first place. What no trip can reach is given back in `beyond`.
 */
export function trips(places, stations, cameras = 1) {
  const all = [...new Set(places)].sort((a, b) => a - b);
  const [first, last] = [stations[0], stations[stations.length - 1]];
  const beyond = all.filter((s) => s < first.mark - 1 || s > last.mark + 1);
  const left = all.filter((s) => !beyond.includes(s));
  const most = Math.max(Math.floor(MOST / cameras), 1);
  const found = [];
  while (left.length) {
    const own = left.splice(0, most);
    const from = stations.filter((t) => t.mark <= own[0] - OUT).at(-1) ?? first;
    const to = stations.find((t) => t.mark >= own[own.length - 1] + ON) ?? last;
    found.push({ from: from.id, to: to.id, places: own });
  }
  return { trips: found, beyond };
}
