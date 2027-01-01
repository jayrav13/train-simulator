import { pullHeld, type RailCondition } from './adhesion';
import { CALM, stopRate } from './advice';
import { PLAN, TRACTION, type VehicleSpec } from './config';
import type { Route } from './route';
import { availableEffort, type Train } from './train';
import { MPH } from './units';

/** How a brisk but comfortable driver would run: braking rate, m/s^2, and margin under limits, mph */
const BRAKING = 0.5;
const MARGIN = 2;
const STEP = 10;

/**
 * Seconds needed to reach a place and stop there from where the train is now, if every
 * signal ahead is clear. Wet rail counts as dry, which the timetable has room for; leaves do not.
 */
export const timeTo = ({ route, front, vehicles, speed, rail }: Train, mark: number) =>
  runTime(route, vehicles.map((u) => u.spec), front, mark, speed, rail);

/** The same for any train, from standing unless `speed` is given. */
export function runTime(route: Route, vehicles: VehicleSpec[], front: number, mark: number, speed = 0, rail: RailCondition = 'dry'): number {
  const length = vehicles.reduce((m, u) => m + u.length, 0);
  const distance = mark - front;
  // Past it: the train has to back up slowly.
  if (distance <= 0) return -distance / 2;
  const n = Math.max(Math.ceil(distance / STEP), 1);
  const ds = distance / n;
  const mass = vehicles.reduce((m, u) => m + u.mass, 0);

  const leaves = rail === 'leaves';
  const braking = (v: number, s: number) => (leaves ? Math.min(BRAKING, CALM * stopRate(rail, v, Math.min(route.grade(s - length / 2), 0))) : BRAKING);

  // Backwards: the fastest speed at each point that still allows for everything after it.
  const most = new Float64Array(n + 1);
  for (let i = n - 1; i >= 0; i--) {
    const s = front + i * ds;
    most[i] = Math.min((route.limitOver(s - length, s) - MARGIN) * MPH, Math.sqrt(most[i + 1] ** 2 + 2 * braking(most[i + 1], s) * ds));
  }

  // Forwards: as fast as the locomotive can pull it.
  let v = Math.max(speed, 0);
  let time = 0;
  for (let i = 0; i < n; i++) {
    const resist = vehicles.reduce((f, { davis }) => f + davis.a + davis.b * v + davis.c * v * v, 0);
    const effort = availableEffort(v, TRACTION.continuousPower);
    const pull = ((leaves ? Math.min(effort, pullHeld(vehicles[0], v, rail, true)) : effort) - resist) / mass - 9.81 * route.grade(front + i * ds - length / 2);
    const next = Math.max(Math.min(Math.sqrt(Math.max(v * v + 2 * pull * ds, 0)), most[i + 1]), i === n - 1 ? 0 : 0.5);
    time += (2 * ds) / Math.max(v + next, 0.5);
    v = next;
  }
  return time;
}

/**
 * Seconds that leaves on the rail add to the arrival at each of these stops, from where the train is now. The
 * timetable is made for dry rail; this is what it allows on top.
 */
export function leavesCost(route: Route, vehicles: VehicleSpec[], front: number, marks: number[], speed = 0): number[] {
  let sum = 0;
  return marks.map((mark, i) => {
    const way = [i ? marks[i - 1] : front, mark, i ? 0 : speed] as const;
    return sum += (runTime(route, vehicles, ...way, 'leaves') - runTime(route, vehicles, ...way)) * (1 + PLAN.slack);
  });
}
