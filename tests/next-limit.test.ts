import { describe, expect, it } from 'vitest';
import { prepare, REGIONS } from '../src/regions';
import { routeFor } from '../src/route-file';
import { SCORE } from '../src/sim/config';
import { nextLimit } from '../src/sim/next-limit';
import { Route, type RouteData } from '../src/sim/route';
import { Safety } from '../src/sim/safety';
import { Signals } from '../src/sim/signals';
import { Simulation } from '../src/sim/simulation';
import { Train } from '../src/sim/train';
import { trainOf } from '../src/sim/plan';
import { setSpeed } from './helpers';
import { routeFile } from './route-files';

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
    // The limit never rises to 90, so nothing changes.
    for (const front of [900, 1005]) expect(at(front)).toBeUndefined();
    expect(at(1015)).toBeUndefined();
    // Higher than now, but lower than where the front is: the train may never do 90.
    const between = along([0, 30], [1000, 90], [1100, 60]);
    expect(between(1050)).toEqual({ mph: 60, away: 50, clearing: false });
    expect(between(1150)).toEqual({ mph: 60, away: 50, clearing: true });
  });

  it('sees a lower limit behind a further rise', () => {
    expect(along([0, 60], [1000, 80], [1100, 90], [1150, 50])(1050)).toEqual({ mph: 50, away: 100, clearing: false });
    expect(along([0, 60], [1000, 80], [1300, 90], [1400, 30])(1120)).toEqual({ mph: 30, away: 280, clearing: false });
  });

  it('lets a lower limit win that one must soon brake for, but none far away or that needs no braking', () => {
    expect(along([0, 60], [1000, 80], [1600, 30])(1050)).toEqual({ mph: 30, away: 550, clearing: false });
    expect(along([0, 60], [1000, 80], [4000, 30])(1050)).toEqual({ mph: 80, away: 150, clearing: true });
    expect(along([0, 60], [1000, 80], [1600, 70])(1050)).toEqual({ mph: 80, away: 150, clearing: true });
  });

  it('passes over a rise that ends before the train could use it, from the start', () => {
    // As before New York Penn: the train is clear 65 m before the next limit, and must brake long before that.
    const at = along([0, 75], [5000, 90], [5268, 60]);
    for (const front of [1000, 4900, 5100]) expect(at(front)).toEqual({ mph: 60, away: 5268 - front, clearing: false });
    // With a few seconds for it, the rise is told, and so is one before a lower limit that is not below the one in force.
    const long = along([0, 75], [5000, 90], [6000, 60]);
    expect(long(4900)).toEqual({ mph: 90, away: 100, clearing: false });
    expect(long(5100)).toEqual({ mph: 90, away: 100, clearing: true });
    expect(long(5200)).toEqual({ mph: 60, away: 800, clearing: false });
    expect(along([0, 60], [1000, 90], [1300, 70])(900)).toEqual({ mph: 90, away: 100, clearing: false });
  });

  it('never names the limit in force: it goes on to the next one that differs', () => {
    // As on the way south in New Jersey
    const at = along([0, 90], [1600, 110], [1615, 90], [10000, 110]);
    for (const front of [300, 1599, 1605, 1700, 9000]) expect(at(front)).toEqual({ mph: 110, away: 10000 - front, clearing: false });
    expect(along([0, 90], [1600, 110], [1615, 90], [10000, 50])(1605)).toEqual({ mph: 50, away: 8395, clearing: false });
    // Two rises, both cut short by the same limit
    for (const front of [900, 1050, 1120, 1300]) expect(along([0, 60], [1000, 80], [1100, 90], [1150, 60], [9000, 70])(front)).toEqual({ mph: 70, away: 9000 - front, clearing: false });
  });

  it('names the limit that one must brake for first, not the nearest', () => {
    const at = along([0, 60], [5000, 30], [5008, 15]);
    expect(at(3000)).toEqual({ mph: 15, away: 2008, clearing: false });
    expect(along([0, 60], [5000, 30], [6000, 15])(3000)).toEqual({ mph: 30, away: 2000, clearing: false });
  });

  it('names the limit of the note while there is one, until the front is there', () => {
    const route = new Route({ x: [0, 1], step: 1, speedLimits: [{ s: 0, mph: 60 }, { s: 1000, mph: 50 }, { s: 3000, mph: 20 }] } as unknown as RouteData);
    expect(nextLimit(route, 700, 900, { at: 3000 })).toEqual({ mph: 20, away: 2100, clearing: false });
    expect(nextLimit(route, 2900, 3100, { at: 3000 })).toBeUndefined();
    expect(nextLimit(route, 700, 900, {})).toEqual({ mph: 50, away: 100, clearing: false });
  });

  describe('on a trip that ends before', () => {
    const limits = [{ s: 0, mph: 60 }, { s: 1000, mph: 80 }, { s: 5000, mph: 30 }];
    const route = new Route({ x: [0, 1], step: 1, speedLimits: limits } as unknown as RouteData);
    const at = (front: number, end: number, advice: { at?: number } | null = null) => nextLimit(route, front - LONG, front, advice, end);

    it('leaves out what comes after its end', () => {
      expect(at(2000, 4000)).toBeUndefined();
      expect(at(2000, 5000)).toEqual({ mph: 30, away: 3000, clearing: false });
    });

    it('names a higher limit only if the whole train gets there', () => {
      expect(at(900, 1100)).toBeUndefined();
      expect(at(1050, 1100)).toBeUndefined();
      expect(at(900, 1200)).toEqual({ mph: 80, away: 100, clearing: false });
      expect(at(1050, 1200)).toEqual({ mph: 80, away: 150, clearing: true });
    });

    it('still names what a note says to brake for, and everything once the train is past the end', () => {
      expect(at(3900, 4000, { at: 5000 })).toEqual({ mph: 30, away: 1100, clearing: false });
      expect(at(4000, 4000)).toBeUndefined();
      expect(at(4001, 4000)).toEqual({ mph: 30, away: 999, clearing: false });
    });

    it('ends at the last stop, and nowhere in open mode or once the trip is over', () => {
      const sim = (pattern: 'local' | 'open') => {
        const { route: line, trip } = prepare(routeFile('new-jersey'), { region: 'new-jersey', from: 'trenton', to: 'princeton-junction', pattern });
        return new Simulation(line, trip);
      };
      const local = sim('local');
      expect(local.calls.length).toBe(2);
      expect(local.furthest).toBe(local.destination.mark + SCORE.finishWithin);
      local.score!.result = {} as NonNullable<typeof local.score>['result'];
      expect(local.furthest).toBe(Infinity);
      expect(sim('open').furthest).toBe(Infinity);
    });

    it('names the limit that the alarm is about, also while the brake is enough and there is no advice', () => {
      const far = new Route({ ...routeFor(routeFile('bay-area'), 'north').data, signals: [500, 501, 502].map((k) => ({ s: k * 1000, name: '', kind: 'block' as const })) });
      const end = far.data.stations.find((s) => s.id === 'san-bruno')!.mark + SCORE.finishWithin;
      const beyond = far.data.speedLimits.find((l) => l.s > end)!;
      const signals = new Signals(far);
      signals.update([]);
      let alarms = 0;
      for (let before = 600; before > 100; before -= 20) {
        const train = new Train(far, trainOf(4), beyond.s - before);
        setSpeed(train, 79);
        train.controls.brake = 0.7;
        const safety = new Safety(train, signals);
        safety.step(0.1);
        if (safety.alarm !== 'curve' || safety.advice) continue;
        alarms++;
        expect(nextLimit(far, train.rear, train.front, { at: safety.brakeFor }, end), `${before} m before it`).toMatchObject({ mph: beyond.mph });
      }
      expect(alarms).toBeGreaterThan(0);
    });

    it('names nothing beyond any station, whichever way', () => {
      for (const { id, coaches } of REGIONS) {
        const long = 21 + 26 * coaches;
        for (const way of ['north', 'south'] as const) {
          const line = routeFor(routeFile(id), way);
          for (const { id: station, mark } of line.data.stations) {
            const end = mark + SCORE.finishWithin;
            for (let front = Math.max(mark - 8000, long); front <= end; front += 50) {
              const next = nextLimit(line, front - long, front, null, end);
              if (next) expect(front + next.away, `${id} ${way} to ${station} at ${front}`).toBeLessThanOrEqual(end);
            }
          }
        }
      }
    });
  });

  it('never promises a limit that does not come, on any line', () => {
    let promised = 0;
    for (const { id, coaches } of REGIONS) {
      const file = routeFile(id);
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
