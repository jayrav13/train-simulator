import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor } from '../src/route-file';
import { nextLimit } from '../src/sim/next-limit';
import { Route, type RouteData } from '../src/sim/route';

const LONG = 200;
const along = (...limits: [s: number, mph: number][]) => {
  const route = new Route({ x: [0, 1], step: 1, speedLimits: limits.map(([s, mph]) => ({ s, mph })) } as unknown as RouteData);
  return (front: number, long = LONG) => nextLimit(route, front - long, front);
};

describe('what the panel says about the next limit', () => {
  it('counts down to a higher limit, then until the whole train is there, then goes on', () => {
    const at = along([0, 60], [1000, 80], [9000, 70]);
    expect(at(900)).toEqual({ mph: 80, away: 100, clearing: false });
    expect(at(999)).toEqual({ mph: 80, away: 1, clearing: false });
    expect(at(1000)).toEqual({ mph: 80, away: 200, clearing: true });
    expect(at(1080)).toEqual({ mph: 80, away: 120, clearing: true });
    expect(at(1199.5)).toEqual({ mph: 80, away: 0.5, clearing: true });
    expect(at(1200)).toEqual({ mph: 70, away: 7800, clearing: false });
  });

  it('goes on at once after a lower limit, which applies from the front', () => {
    const at = along([0, 80], [1000, 60], [3000, 80]);
    expect(at(990)).toEqual({ mph: 60, away: 10, clearing: false });
    expect(at(1000)).toEqual({ mph: 80, away: 2000, clearing: false });
  });

  it('says nothing where nothing changes, but still waits for the end of the train', () => {
    const at = along([0, 60], [1000, 80]);
    expect(at(1100)).toEqual({ mph: 80, away: 100, clearing: true });
    expect(at(1300)).toBeUndefined();
    expect(along([0, 60])(500)).toBeUndefined();
  });

  it('takes one rise after the other within the length of the train', () => {
    const at = along([0, 15], [1000, 30], [1050, 60]);
    expect(at(1040)).toEqual({ mph: 30, away: 160, clearing: true });
    // The front is at 60, but the part with 30 is still under the train when the one with 15 no longer is.
    expect(at(1100)).toEqual({ mph: 30, away: 100, clearing: true });
    expect(at(1210)).toEqual({ mph: 60, away: 40, clearing: true });
    expect(at(1250)).toBeUndefined();
  });

  it('waits for the end of a short slow stretch that lies wholly under the train', () => {
    const at = along([0, 80], [1000, 50], [1060, 70]);
    expect(at(1030)).toEqual({ mph: 70, away: 30, clearing: false });
    expect(at(1100)).toEqual({ mph: 70, away: 160, clearing: true });
    expect(at(1260)).toBeUndefined();
  });

  it('lets a lower limit win that comes before the train is clear', () => {
    const at = along([0, 60], [1000, 90], [1015, 60]);
    // The limit never rises to 90.
    expect(at(1005)).toEqual({ mph: 60, away: 10, clearing: false });
    expect(at(1015)).toBeUndefined();
    // Higher than now, but lower than where the front is: the train may never do 90.
    const between = along([0, 30], [1000, 90], [1100, 60]);
    expect(between(1050)).toEqual({ mph: 60, away: 50, clearing: false });
    expect(between(1150)).toEqual({ mph: 60, away: 50, clearing: true });
  });

  it('sees a lower limit behind a further rise', () => {
    expect(along([0, 60], [1000, 80], [1100, 90], [1150, 60])(1050)).toEqual({ mph: 60, away: 100, clearing: false });
    expect(along([0, 60], [1000, 80], [1300, 90], [1400, 30])(1120)).toEqual({ mph: 30, away: 280, clearing: false });
  });

  it('lets a lower limit win that one must soon brake for, but none far away or that needs no braking', () => {
    expect(along([0, 60], [1000, 80], [1600, 30])(1050)).toEqual({ mph: 30, away: 550, clearing: false });
    expect(along([0, 60], [1000, 80], [4000, 30])(1050)).toEqual({ mph: 80, away: 150, clearing: true });
    expect(along([0, 60], [1000, 80], [1600, 70])(1050)).toEqual({ mph: 80, away: 150, clearing: true });
  });

  it('never promises a limit that does not come, on any line', () => {
    let promised = 0;
    for (const { id, coaches } of REGIONS) {
      const path = `public/route/${id}/route.json`;
      if (!existsSync(path)) throw new Error('Route data is missing: run `npm run route` first.');
      const file = JSON.parse(readFileSync(path, 'utf8'));
      for (const way of ['north', 'south'] as const) {
        const route = routeFor(file, way);
        const long = 21 + 26 * coaches;
        for (let front = long; front < route.length; front += 7) {
          const next = nextLimit(route, front - long, front);
          if (!next?.clearing) continue;
          promised++;
          const then = front + next.away + 1e-6;
          const where = `${id} ${way} at ${front}`;
          expect(next.away, where).toBeGreaterThan(0);
          expect(next.away, where).toBeLessThanOrEqual(long);
          expect(route.limitOver(then - long, then), where).toBe(next.mph);
          expect(route.limitOver(then - 0.01 - long, then - 0.01), where).toBeLessThan(next.mph);
        }
      }
    }
    expect(promised).toBeGreaterThan(500);
  });
});
