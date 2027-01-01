import { choices, journeys, openRuns, type Journey, type Network } from '../src/network';

/** Lines with more stations than this have too many trips to drive them all. */
const FEW = 4;

/**
 * The trips to drive in tests. On a long line: from each end to every station, from every station to
 * each end, every hop to the next station, and locals from end to end and over every two hops, where the
 * train ahead is closest. So every start, every stop from
 * full speed and from the station before, and every stretch of track is still covered.
 */
export function tripsToDrive(n: Network): Journey[] {
  const ids = choices(n).map((s) => s.id);
  if (ids.length <= FEW) return journeys(n);
  const end = (i: number) => i === 0 || i === ids.length - 1;
  return journeys(n).filter(({ from, to, pattern }) => {
    const [a, b] = [ids.indexOf(from), ids.indexOf(to)];
    return pattern === 'local' ? (end(a) && end(b)) || Math.abs(a - b) === 2 : end(a) || end(b) || Math.abs(a - b) === 1;
  });
}

/** Open mode one way: on a long line, from the first, a middle and the last station. `runs` go south to north. */
export function openToDrive(n: Network, one: (j: Journey) => boolean): Journey[] {
  const runs = openRuns(n).filter(one);
  return runs.length < FEW ? runs : [runs[0], runs[runs.length >> 1], runs[runs.length - 1]];
}
