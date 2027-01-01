import type { Kind, Raw } from './check';

/**
 * How many spots of each kind there are. Spots are what the checks find before those that belong together are joined,
 * about every 2.5 m of road: to repair half of a long fault leaves fewer of them, but can leave two faults.
 */
export function count(raws: Raw[]): Partial<Record<Kind, number>> {
  const spots: Partial<Record<Kind, number>> = {};
  for (const { kind } of raws) spots[kind] = (spots[kind] ?? 0) + 1;
  return Object.fromEntries(Object.entries(spots).sort(([a], [b]) => a.localeCompare(b)));
}
