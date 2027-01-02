/** Works out how much brake would keep the train clear of an automatic stop, and how long is left to use it. */
import { peakAdhesion } from './adhesion';
import { ADVICE, AIR, BRAKE_FADE, CURVE_DRAG, SAFETY, SCORE, TRACTION } from './config';
import type { Limit } from './route';
import type { Train } from './train';
import { approach, clamp, G, MPH } from './units';

export interface Advice {
  cause: 'signal' | 'track' | 'limit' | 'stop';
  /** Speed to come down to; 0 to stop */
  mph: number;
  /** For a lower limit, where it begins (chainage, m) */
  at?: number;
  /** Brake handle position that is enough, 0..1 */
  brake: number;
  /** Seconds left to begin; null if nothing is running out */
  left: number | null;
  /** What `left` was at first */
  total: number;
  /** The brake now applied will do */
  enough: boolean;
}

/** Highest speed (m/s) from which `target` can be reached in `distance` after a delay. */
export function curveSpeed(target: number, distance: number, delay: number, a: number = SAFETY.curve): number {
  // Close to the limit the delay alone would ask for less than the target, but a train at the target need not brake.
  return Math.max(target, -a * delay + Math.sqrt((a * delay) ** 2 + target * target + 2 * a * Math.max(distance, 0)));
}

/** The other way round: how far before `target` a train at `v` (m/s) is told to brake for it, m. */
export const warningDistance = (v: number, target: number) => (v * v - target * target) / (2 * SAFETY.curve) + v * SAFETY.alarmDelay;

/**
 * Of the limits ahead that are lower than `mph`, the one that a driver must begin to brake for first. That need not be
 * the nearest: 15 mph close behind 30 comes first. It is the same one at any speed, as the speed adds as much to the
 * distance for each of them, so it cannot change back and forth.
 */
export function hardest(limits: Limit[], front: number, mph: number): Limit | undefined {
  const key = (l: Limit) => l.s - warningDistance(0, l.mph * MPH);
  return limits.reduce<Limit | undefined>((a, l) => (l.s <= front || l.mph >= mph || (a && key(a) <= key(l)) ? a : l), undefined);
}

/** Speed above which the train stops itself, `distance` before a lower limit or (target 0) a stop. */
export const penaltySpeed = (target: number, distance: number, rate?: number) =>
  curveSpeed(target, distance, SAFETY.penaltyDelay, rate) + (target > 0 ? SAFETY.alarmOver * MPH : SAFETY.stopOver);

/** Whether the train will be too fast for a lower limit or stop in `after` seconds if it keeps gaining speed like this. */
export function willExceed(target: number, distance: number, v: number, rising: number, after: number, rate?: number): boolean {
  const then = v + Math.max(rising, 0) * after;
  return then > target && then > penaltySpeed(target, distance - ((v + then) / 2) * after, rate);
}

/** Mean slope from here to a stop, never counting on a climb: 0 or less. */
export function slopeTo(train: Train, distance: number): number {
  const parts = 8;
  let sum = 0;
  for (let i = 0; i < parts; i++) sum += train.route.grade(train.front - train.length / 2 + ((i + 0.5) / parts) * Math.max(distance, 0));
  return Math.min(sum / parts, 0);
}

/** Share of `stopRate` that a careful driver plans a stop with */
export const CALM = 0.7;

/** Deceleration to count on for a complete stop, m/s^2: less than usual where the rail is slippery. */
export const stopRate = (rail: Train['rail'], v: number, slope: number) =>
  clamp(G * (SAFETY.usableGrip * peakAdhesion(v, rail, false) + slope), 0.1, SAFETY.curve);

/** Share of full braking that a handle position gives. */
const force = (brake: number) => brake > 0
  ? (AIR.minReduction - AIR.dead + (AIR.fullReduction - AIR.minReduction) * brake) / (AIR.fullReduction - AIR.dead) : 0;

const STEP = 0.2;

/** How far the train runs until it stands, m, if the brake goes to this position after `react` seconds and stays there. Infinity if it does not stop it, or not `within` this many metres. */
export function stopsIn(train: Train, brake: number, react: number, within = Infinity): number {
  const { vehicles, brakes, route, front } = train;
  const mass = vehicles.reduce((m, u) => m + u.spec.mass * (1 + u.spec.rotating), 0);
  const full = vehicles.reduce((f, u) => f + u.spec.serviceBrake, 0) / mass;
  const weight = (vehicles.reduce((m, u) => m + u.spec.mass, 0) * G) / mass;
  const [a, b, c] = (['a', 'b', 'c'] as const).map((k) => vehicles.reduce((f, u) => f + u.spec.davis[k], 0) / mass);
  const middle = front - train.length / 2;
  const held = train.controls.brake;
  const travel = AIR.fullReduction - AIR.dead;
  // Time to read it and move the lever, unless that has been done.
  const wait = Math.abs(held - brake) < 0.01 ? 0 : react;
  let share = brakes.cylinder[brakes.count - 1] / AIR.fullCylinder;
  let v = train.speed;
  let gone = 0;
  for (let t = 0; v > 0; t += STEP) {
    if (t > 400 || gone > within) return Infinity;
    // Until then the brakes go on doing what the lever says now.
    const target = force(t >= wait + (wait ? ADVICE.lag : 0) ? brake : held);
    share = approach(share, target, (target > share ? AIR.reduceRate / travel : AIR.releaseRate / AIR.fullCylinder) * STEP);
    const grip = peakAdhesion(v, train.rail, false) * G;
    const slowing = Math.min(share * full * (1 - (BRAKE_FADE * v) / (TRACTION.maxSpeed * MPH)), grip)
      + a + b * v + c * v * v + weight * (route.grade(middle + gone) + CURVE_DRAG * Math.abs(route.curvature(middle + gone)));
    const next = Math.max(v - slowing * STEP, 0);
    gone += ((v + next) / 2) * STEP;
    v = next;
  }
  return gone;
}

/** The lightest brake, in tenths, that stops the train within `distance`; 1 if nothing less will. For stations, which nothing enforces. `off`: how far from it this hand sets the lever. */
export function stationBrake(train: Train, distance: number, react: number = ADVICE.react, off = 0): number {
  let tenths = 1;
  while (tenths < 10 && stopsIn(train, clamp(tenths / 10 + off, 0, 1), react, distance) > distance) tenths++;
  return tenths / 10;
}

/** The hardest brake, in tenths, that passengers do not mind on level track at any speed. */
export function gentleBrake({ vehicles }: Train): number {
  const mass = vehicles.reduce((m, u) => m + u.spec.mass * (1 + u.spec.rotating), 0);
  const full = vehicles.reduce((f, u) => f + u.spec.serviceBrake, 0);
  const slowing = (brake: number, share: number) => {
    const v = share * TRACTION.maxSpeed * MPH;
    return (force(brake) * full * (1 - BRAKE_FADE * share) + vehicles.reduce((f, { spec: { davis: d } }) => f + d.a + d.b * v + d.c * v * v, 0)) / mass;
  };
  let tenths = 10;
  while (tenths > 1 && [0, 0.5, 1].some((share) => slowing(tenths / 10, share) > SCORE.push)) tenths--;
  return tenths / 10;
}

/** Whether it is too early for a stop to matter: even gentle braking, begun in 10 s, would do. */
export const farOff = (v: number, distance: number, spare = 10) => distance > (v * v) / (2 * ADVICE.furthest) + v * spare;

/** Whether braking at `brake`, begun after `wait` seconds at this speed, avoids the automatic stop. */
function clears(train: Train, target: number, distance: number, brake: number, wait: number): boolean {
  const { vehicles, brakes, route, front } = train;
  const mass = vehicles.reduce((m, u) => m + u.spec.mass * (1 + u.spec.rotating), 0);
  const full = vehicles.reduce((f, u) => f + u.spec.serviceBrake, 0) / mass;
  const centre = front - train.length / 2;
  const slope = target > 0 ? 0 : slopeTo(train, distance);
  // The last car: the locomotive's cylinder is low while its motors brake.
  let share = brakes.cylinder[brakes.count - 1] / AIR.fullCylinder;
  let v = train.speed;
  let gone = v * wait;
  for (let t = 0; t < 200; t += STEP) {
    if (gone >= distance) return target > 0 && v <= target + ADVICE.spareSpeed;
    if (v > penaltySpeed(target, distance - gone, target > 0 ? undefined : stopRate(train.rail, v, slope)) - (target > 0 ? ADVICE.spareSpeed : 0)) return false;
    if (v <= target) return true;
    if (t >= ADVICE.lag) share = approach(share, force(brake), (AIR.reduceRate / (AIR.fullReduction - AIR.dead)) * STEP);
    const grip = peakAdhesion(v, train.rail, false) * G;
    const slowing = Math.min(share * full * (1 - (BRAKE_FADE * v) / (TRACTION.maxSpeed * MPH)), grip) + G * route.grade(centre + gone);
    v = Math.max(v - slowing * STEP, 0);
    gone += v * STEP;
  }
  return false;
}

/** Advice for one lower limit or stop ahead, or null if it is too early to matter. `was` is the advice given just before.
 *  `now` gives it even if gentle braking would still do, as the train is gaining speed. */
export function advise(train: Train, cause: 'limit' | 'stop', target: number, distance: number, was: Advice | null, now = false): Advice | null {
  const v = train.speed;
  const c = train.controls;
  if (v <= target + 0.2 || distance > (v * v - target * target) / (2 * ADVICE.furthest) + v * 10) return null;
  const mph = Math.round(target / MPH);
  const ok = (brake: number, wait: number) => clears(train, target, distance, brake, wait);
  const enough = c.emergency || (c.brake > 0 && ok(c.brake, 0));
  if (enough) return was && { ...was, cause, mph, left: null, enough };
  let tenths = 1;
  while (tenths < 10 && !ok(tenths / 10, ADVICE.react)) tenths++;
  const brake = tenths / 10;
  if (!was && !now && brake < ADVICE.from) return null;
  // Full braking still works after waiting this long.
  let low = 0;
  let high = ADVICE.longest;
  if (!ok(1, 0)) high = 0;
  else for (let i = 0; i < 8; i++) {
    const mid = (low + high) / 2;
    if (ok(1, mid)) low = mid; else high = mid;
  }
  return { cause, mph, brake, left: high, total: Math.max(was?.total ?? 0, high), enough };
}

/** Of several, the one to show: whatever runs out first, and those already dealt with last. */
export const urgent = (all: (Advice | null)[]): Advice | null =>
  all.reduce((a, b) => (!b || (a && rank(a) <= rank(b)) ? a : b), null);
const rank = (a: Advice) => (a.enough ? 1e6 : a.left ?? 1e3);

/** For being over the limit now. `rising` is how fast the speed grows, m/s^2. */
export function overTrack(train: Train, mph: number, rising: number, was: Advice | null): Advice {
  const enough = train.controls.brake >= ADVICE.overTrack || train.controls.emergency;
  const room = (mph + SAFETY.penaltyOver) * MPH - train.speed;
  const left = !enough && rising > 0.02 ? clamp(room / rising, 0, ADVICE.longest) : null;
  return { cause: 'track', mph, brake: ADVICE.overTrack, left, total: Math.max(was?.total ?? 0, left ?? 0), enough };
}
