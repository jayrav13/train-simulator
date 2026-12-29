import { ACS64, AIR, AMFLEET } from '../src/sim/config';
import { Route, type RouteData } from '../src/sim/route';
import type { Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';

export const CONSIST = [ACS64, ...Array(7).fill(AMFLEET)];

export function straightRoute(length = 60_000, grade = 0): Route {
  const step = 100;
  const n = length / step + 1;
  const fill = (f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
  const data: RouteData = {
    name: 'test', attribution: '', track: '1', step,
    x: fill((i) => i * step), y: fill(() => 0), z: fill((i) => i * step * grade),
    grade: fill(() => grade), curvature: fill(() => 0),
    speedLimits: [{ s: 0, mph: 125 }], stations: [], mileposts: [], signals: [],
  };
  return new Route(data);
}

/** Put the train at a steady speed with brakes fully charged and released. */
export function setSpeed(t: Train, mph: number) {
  for (const u of t.vehicles) {
    u.v = mph * MPH;
    u.rim.fill(u.v);
  }
  t.brakes.equalizing = AIR.pipe;
  t.brakes.pipe.fill(AIR.pipe);
  t.brakes.cylinder.fill(0);
}
