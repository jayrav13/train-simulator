import { pullHeld, type RailCondition } from './adhesion';
import { CALM, stopRate } from './advice';
import { TRACTION, type VehicleSpec } from './config';
import type { Route } from './route';
import { availableEffort, type Train } from './train';
import { MPH } from './units';

/** How a brisk but comfortable driver would run: braking rate, m/s^2, and margin under limits, mph */
const BRAKING = 0.5;
const MARGIN = 2;
const STEP = 10;
/** From this close, m, the way is looked at metre by metre: in steps of 10 m, a train at a stand would need half a minute for the last 9 */
const CLOSE = 50;

/**
 * Seconds needed to reach a place and stop there from where the train is now, if every
 * signal ahead is clear. Wet rail counts as dry, which the timetable has room for; leaves do not.
 */
export const timeTo = ({ route, front, vehicles, speed, rail }: Train, mark: number) =>
  runTime(route, vehicles.map((u) => u.spec), front, mark, speed, rail, mark - front < CLOSE ? 1 : STEP);

/** The same for any train, from standing unless `speed` is given. */
export function runTime(route: Route, vehicles: VehicleSpec[], front: number, mark: number, speed = 0, rail: RailCondition = 'dry', step = STEP): number {
  const distance = mark - front;
  // Past it: the train has to back up slowly.
  if (distance <= 0) return -distance / 2;
  const { ds, v } = run(route, vehicles, front, distance, speed, rail, step);
  let time = 0;
  for (let i = 1; i < v.length; i++) time += seconds(v, i, ds);
  return time;
}

/** Seconds for the piece of a run that ends at a point */
const seconds = (v: Float64Array, i: number, ds: number) => (2 * ds) / Math.max(v[i - 1] + v[i], 0.5);

/** Speeds along the quickest sensible run, at points `ds` apart. */
function run(route: Route, vehicles: VehicleSpec[], front: number, distance: number, speed: number, rail: RailCondition, step = STEP) {
  const length = vehicles.reduce((m, u) => m + u.length, 0);
  const n = Math.max(Math.ceil(distance / step), 1);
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
  const v = new Float64Array(n + 1);
  v[0] = Math.max(speed, 0);
  for (let i = 0; i < n; i++) {
    const now = v[i];
    const resist = vehicles.reduce((f, { davis }) => f + davis.a + davis.b * now + davis.c * now * now, 0);
    const effort = availableEffort(now, TRACTION.continuousPower);
    const pull = ((leaves ? Math.min(effort, pullHeld(vehicles[0], now, rail, true)) : effort) - resist) / mass - 9.81 * route.grade(front + i * ds - length / 2);
    v[i + 1] = Math.max(Math.min(Math.sqrt(Math.max(now * now + 2 * pull * ds, 0)), most[i + 1]), i === n - 1 ? 0 : 0.5);
  }
  return { ds, v };
}

/** What leaves on the rail cost on the way from one stop to the next, against the run on dry rail that the timetable is made for. */
export class LeavesCost {
  private readonly ds: number;
  /** Seconds on dry rail for each piece of the way, and how many more on leaves */
  private readonly dry: Float64Array;
  private readonly more: Float64Array;
  /** Seconds that leaves cost from the start of each piece to the stop */
  private readonly rest: Float64Array;

  constructor(route: Route, vehicles: VehicleSpec[], private readonly from: number, to: number) {
    const [dry, slow] = (['dry', 'leaves'] as const).map((rail) => run(route, vehicles, from, to - from, 0, rail));
    const n = dry.v.length - 1;
    this.ds = dry.ds;
    this.dry = new Float64Array(n);
    this.more = new Float64Array(n);
    this.rest = new Float64Array(n + 1);
    for (let i = n - 1; i >= 0; i--) {
      this.dry[i] = seconds(dry.v, i + 1, dry.ds);
      this.more[i] = Math.max(seconds(slow.v, i + 1, dry.ds) - this.dry[i], 0);
      this.rest[i] = this.rest[i + 1] + this.more[i];
    }
  }

  /** Seconds they would cost from here on */
  left(s: number): number {
    const at = (s - this.from) / this.ds;
    if (at <= 0) return this.rest[0];
    const i = Math.floor(at);
    return i >= this.more.length ? 0 : this.rest[i] - (at - i) * this.more[i];
  }

  /** Seconds they did cost over the last `ds` metres, which took `dt`: what was lost against dry rail, but never more than a careful driver loses there. */
  lost(s: number, ds: number, dt: number): number {
    const i = Math.floor((s - ds / 2 - this.from) / this.ds);
    if (ds <= 0 || i < 0 || i >= this.more.length) return 0;
    const share = ds / this.ds;
    return Math.min(Math.max(dt - share * this.dry[i], 0), share * this.more[i]);
  }
}

/** What leaves cost on each stretch of a trip with these stops */
export const leavesCosts = (route: Route, vehicles: VehicleSpec[], from: number, marks: number[]) =>
  marks.map((mark, i) => new LeavesCost(route, vehicles, i ? marks[i - 1] : from, mark));
