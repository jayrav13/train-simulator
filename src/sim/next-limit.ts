import { SAFETY } from './config';
import type { Route } from './route';
import { MPH } from './units';

/** The next change of the track limit that matters to the driver */
export interface NextLimit {
  mph: number;
  /** How much further the train has to go until then, m */
  away: number;
  /** The front is there already: the limit rises once the rest of the train has left the slower part. */
  clearing: boolean;
}

/** How far before a lower limit a train that runs at `from` is told to brake, m */
const warning = (from: number, to: number) => ((from * MPH) ** 2 - (to * MPH) ** 2) / (2 * SAFETY.curve) + from * MPH * SAFETY.alarmDelay;

/**
 * What changes next. The limit is the lowest one anywhere under the train, so where it rises, that comes only once the
 * last coach is through. Until then this is what one waits for, unless the front comes to a lower limit before that, or
 * has to brake for one soon.
 */
export function nextLimit(route: Route, rear: number, front: number): NextLimit | undefined {
  const limits = route.data.speedLimits;
  const next = route.nextLimitChange(front);
  const ahead = next && { mph: next.mph, away: next.s - front, clearing: false };
  const now = route.limitOver(rear, front);
  // The end of the last stretch under the train that holds it back
  const held = limits.findLastIndex((l, i) => l.s <= front && l.mph === now && (limits[i + 1]?.s ?? Infinity) > rear);
  const end = limits[held + 1];
  if (!end || end.s > front) return ahead;
  const then = { mph: route.limitOver(end.s, front), away: end.s - rear, clearing: true };
  const lower = limits.find((l) => l.s > front && l.mph < then.mph && l.s - front <= Math.max(then.away, l.mph < now ? warning(now, l.mph) : 0));
  if (lower) return { mph: lower.mph, away: lower.s - front, clearing: false };
  return then;
}
