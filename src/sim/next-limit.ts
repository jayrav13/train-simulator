import { hardest, warningDistance, type Advice } from './advice';
import type { Limit, Route } from './route';
import { MPH } from './units';

/** The next change of the track limit that matters to the driver */
export interface NextLimit {
  mph: number;
  /** How much further the train has to go until then, m */
  away: number;
  /** The front is there already: the limit rises once the rest of the train has left the slower part. */
  clearing: boolean;
}

/** A higher limit is named only if the train can use it for this long before it must brake for a lower one, s. A choice made
 *  for this simulator: even a short rise is told if it is of any use. */
const WORTH = 5;

/**
 * What changes next. The limit is the lowest one anywhere under the train, so where it rises, that comes only once the
 * last coach is through. Until then this is what one waits for.
 *
 * A lower limit further on takes its place where that is what one must brake for. Which one that is depends only on the
 * place and the limit in force, not on the speed, so the panel does not change back and forth. A rise that would be of no
 * use is passed over from the start. While the safety system gives `advice` for a limit, that is the one, whatever the
 * speed: the two are read together.
 */
export function nextLimit(route: Route, rear: number, front: number, advice: Pick<Advice, 'at'> | null = null): NextLimit | undefined {
  const limits = route.data.speedLimits;
  const ahead = (l: Limit) => ({ mph: l.mph, away: l.s - front, clearing: false });
  const advised = advice?.at === undefined ? undefined : limits.find((l) => l.s === advice.at && l.s > front);
  if (advised) return ahead(advised);

  const now = route.limitOver(rear, front);
  // The end of the last stretch under the train that holds it back
  const held = limits.findLastIndex((l, i) => l.s <= front && l.mph === now && (limits[i + 1]?.s ?? Infinity) > rear);
  const end = limits[held + 1];
  const clearing = end !== undefined && end.s <= front;
  const next = clearing ? end : route.nextLimitChange(front);
  if (!next) return undefined;

  const mph = clearing ? route.limitOver(end.s, front) : next.mph;
  const brake = hardest(limits, front, now);
  if (brake && mph <= now) return ahead(brake);
  /** Where the limit rises, for the front of the train */
  const from = next.s + front - rear;
  if (brake && brake.s - from <= warningDistance(now * MPH, brake.mph * MPH) + WORTH * now * MPH) return ahead(brake);
  // The limit never rises as far as that if a lower one comes before the train is clear.
  const lower = limits.find((l) => l.s > front && l.s <= from && l.mph < mph);
  if (lower) return ahead(lower);
  return clearing ? { mph, away: from - front, clearing } : ahead(next);
}
