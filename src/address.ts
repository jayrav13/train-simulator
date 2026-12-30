/** Trips in the page's address, such as ?region=bay-area&from=mountain-view&to=santa-clara&pattern=express */
import { endsOf, possible, tidy, type Journey, type Network } from './network';

export interface Address {
  journey: Journey | null;
  /** Let the scripted driver take the train */
  auto: boolean;
  /** What was wrong with it, for the player */
  problem: string | null;
}

/** A region by its id, or one it had before. */
export const findRegion = <N extends Network>(regions: N[], id: string | null) => regions.find((r) => r.id === id || (id !== null && r.formerly.includes(id)));

/** Addresses used to give stations by name and no region; those still work. */
export function readAddress(search: string, regions: Network[]): Address {
  const query = new URLSearchParams(search);
  const auto = query.has('auto');
  const [region, from, to] = ['region', 'from', 'to'].map((k) => query.get(k));
  if (region === null && from === null && to === null && !auto) return { journey: null, auto, problem: null };
  const wrong = (problem: string): Address => ({ journey: null, auto, problem });

  const idIn = (n: Network, x: string) => n.stations.find((s) => s.id === x || s.name === x)?.id;
  const named = [from, to].filter((x) => x !== null);
  const n = region !== null ? findRegion(regions, region) : regions.find((r) => named.every((x) => idIn(r, x)));
  if (!n) return wrong(region !== null ? `There is no region “${region}”.` : 'That address names stations that are not here.');
  const missing = named.find((x) => !idIn(n, x));
  if (missing !== undefined) return wrong(`${n.name} has no station “${missing}”.`);

  const [first, last] = endsOf(n).map((s) => s.id);
  const pattern = query.get('pattern');
  const a = from === null ? null : idIn(n, from)!;
  const b = to === null ? null : idIn(n, to)!;
  const journey: Journey = {
    region: n.id, from: a ?? (b === first ? last : first), to: b ?? (a === last ? first : last),
    pattern: pattern === 'local' || pattern === 'open' ? pattern : 'express',
  };
  if (!possible(n, journey)) return wrong('That address does not name two different stations to run between.');
  return { journey: tidy(n, journey), auto, problem: null };
}

export function writeAddress({ region, from, to, pattern }: Journey, auto = false): string {
  return `?${new URLSearchParams({ region, from, to, pattern }).toString()}${auto ? '&auto' : ''}`;
}
