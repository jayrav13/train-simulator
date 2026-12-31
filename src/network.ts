/**
 * What trips are made of: regions, their stations, and the lines that join them. Written by hand in
 * data/<region>/network.json. Ids are permanent, as saved scores and addresses use them; names may change.
 * Where platforms and signals are comes from the route build instead.
 */
export interface StationInfo {
  id: string;
  name: string;
  /** Latitude and longitude */
  at: number[];
  /** Local trains call only at regular stations, and closed ones cannot be chosen */
  service: string;
  /** Signal kept at stop for a while when a trip starts here */
  holds?: { signal: string | { north: string; south: string }; seconds: number };
}
/** A continuous railway. Neighbouring stops are connected. */
export interface LineInfo { id: string; name: string; /** Station ids, from south to north */ stops: string[] }
export interface Network {
  /** Also the folder under data and public/route */
  id: string;
  name: string;
  /** Ids it had before, so that old addresses keep working */
  formerly: string[];
  /** Coaches behind the locomotive; a platform may be shorter, and then only the first ones are beside it */
  coaches: number;
  stations: StationInfo[];
  lines: LineInfo[];
}

export type Pattern = 'local' | 'express';
/** What the player picks. Everything else about a trip is worked out from it. */
export interface Journey {
  region: string;
  from: string;
  /** In open mode, the end of the line to head for */
  to: string;
  /** `open` is driving freely, without a timetable or score */
  pattern: Pattern | 'open';
}

export const stationOf = (n: Network, id: string) => n.stations.find((s) => s.id === id);

/** Stations that can be chosen, from south to north. */
export const choices = (n: Network): StationInfo[] =>
  n.lines[0].stops.map((id) => stationOf(n, id)!).filter((s) => s.service !== 'closed');

/** Regular stations a train passes between two others, in the order it meets them. */
export function between(n: Network, from: string, to: string): StationInfo[] {
  const line = n.lines.find((l) => l.stops.includes(from) && l.stops.includes(to));
  if (!line) return [];
  const [a, b] = [line.stops.indexOf(from), line.stops.indexOf(to)];
  const ids = line.stops.slice(Math.min(a, b) + 1, Math.max(a, b));
  if (a > b) ids.reverse();
  return ids.map((id) => stationOf(n, id)!).filter((s) => s.service === 'regular');
}

/** Ids of the stations a journey calls at, ending with its destination. In open mode, every one where it could. */
export function callsOf(n: Network, { from, to, pattern }: Journey): string[] {
  if (pattern === 'open') {
    const ids = choices(n).map((s) => s.id);
    const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
    return b > a ? ids.slice(a + 1, b + 1) : ids.slice(b, a).reverse();
  }
  return [...(pattern === 'local' ? between(n, from, to).map((s) => s.id) : []), to];
}

/** The stations at either end, south first. */
export function endsOf(n: Network): [StationInfo, StationInfo] {
  const all = choices(n);
  return [all[0], all[all.length - 1]];
}

/**
 * With no station between, both patterns are the same trip, and it counts as an express: if a station
 * is added between one day, trips already saved ran past it. In open mode, any destination means the end
 * of the line that way, wherever that is by now.
 */
export function tidy(n: Network, { from, to, pattern }: Journey): Journey {
  const line = { region: n.id, from };
  if (pattern !== 'open') return { ...line, to, pattern: between(n, from, to).length ? pattern : 'express' };
  const ids = choices(n).map((s) => s.id);
  const [south, north] = endsOf(n);
  return { ...line, to: (ids.indexOf(to) > ids.indexOf(from) ? north : south).id, pattern };
}

export const possible = (n: Network, { from, to }: Pick<Journey, 'from' | 'to'>) => {
  const ids = choices(n).map((s) => s.id);
  return from !== to && ids.includes(from) && ids.includes(to);
};

export const same = (a: Journey, b: Journey) =>
  a.region === b.region && a.from === b.from && a.to === b.to && a.pattern === b.pattern;

/** Every way to start in open mode: from each station towards each end. */
export const openRuns = (n: Network): Journey[] => choices(n).flatMap(({ id: from }) =>
  endsOf(n).filter((e) => e.id !== from).map(({ id: to }) => ({ region: n.id, from, to, pattern: 'open' as const })));

/** Every journey for Career in a region: each pair of stations both ways, and each pattern where they differ. */
export const journeys = (n: Network): Journey[] => choices(n).flatMap(({ id: from }) => choices(n).flatMap(({ id: to }) => {
  if (from === to) return [];
  const patterns: Pattern[] = between(n, from, to).length ? ['express', 'local'] : ['express'];
  return patterns.map((pattern) => ({ region: n.id, from, to, pattern }));
}));
