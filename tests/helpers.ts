import { ACS64, AMFLEET } from '../src/sim/config';
import { Route, type RouteData } from '../src/sim/route';

export const CONSIST = [ACS64, ...Array(7).fill(AMFLEET)];

export function straightRoute(length = 60_000, grade = 0): Route {
  const step = 100;
  const n = length / step + 1;
  const fill = (f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
  const data: RouteData = {
    name: 'test', attribution: '', step,
    x: fill((i) => i * step), y: fill(() => 0), z: fill((i) => i * step * grade),
    grade: fill(() => grade), curvature: fill(() => 0),
    speedLimits: [{ s: 0, mph: 125 }], stations: [], mileposts: [],
  };
  return new Route(data);
}
