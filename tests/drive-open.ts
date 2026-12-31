import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { choices, type Journey } from '../src/network';
import { nextTrip } from '../src/ui/trip-chooser';
import { prepare, regionOf } from '../src/regions';
import { directionOf, type Direction, type RouteFile } from '../src/route-file';
import { PLAN } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { shortOf } from '../src/sim/signals';
import { Simulation } from '../src/sim/simulation';
import { DT } from '../src/sim/train';
import { openToDrive } from './sample';

/** Open mode from every station one way, driven in different ways. Slow, so split like `drive-trips.ts`. */
export function driveOpen(id: string, way: Direction) {
  const file: RouteFile = JSON.parse(readFileSync(`public/route/${id}/route.json`, 'utf8'));
  const region = regionOf(id);
  const runs = openToDrive(region, (j) => directionOf(file, j) === way);
  /** The track ends at the last station, so there is no way on from it. */
  const terminal = prepare(file, runs[0]).route.data.signals.at(-1)!.s > prepare(file, runs[0]).route.length;
  const ids = choices(region).map((s) => s.id);
  if (way === 'south') ids.reverse();
  /** Longest a run may take behind a train that stops everywhere, s */
  const patience = Math.max(4000, prepare(file, runs[0]).route.length / 8);
  /** The shortest run to the end of the line */
  const nearest = runs.find((j) => j.from === ids.at(-2))!;

  const begin = (j: Journey) => {
    const { route, trip } = prepare(file, j);
    const sim = new Simulation(route, trip);
    const last = route.data.signals.find((s) => s.kind === 'end')!.s;
    /** Step for a while, or until something is so, checking that nothing goes wrong. */
    const run = (seconds: number, done = () => false, penalties = false) => {
      const until = sim.time + seconds;
      while (!done()) {
        if (sim.time > until) return false;
        sim.step();
        if (sim.train.penalty && !penalties) throw new Error(`penalty: ${sim.safety.penalty} at ${sim.train.front}`);
        if (sim.traffic && sim.train.front > sim.traffic.rear) throw new Error('collision');
        if (sim.train.front >= last) throw new Error('passed the last signal');
      }
      return true;
    };
    return { sim, run, last, ahead: ids.slice(ids.indexOf(j.from) + 1) };
  };
  /** Take the train past every station that `calls` does not name, minding the signals. */
  const drive = (sim: Simulation, calls: string[]) => {
    const driver = new Driver(sim.train, { mark: Infinity });
    return () => {
      driver.stop = calls.includes(sim.next.id) ? sim.next : { mark: Infinity };
      driver.cabLimit = sim.safety.cab.mph;
      driver.stopSignal = shortOf(sim.signals.nextStop(sim.train.front), sim.route.length);
      sim.safety.acknowledge();
      driver.update();
    };
  };

  /** Sand while climbing, as from below a river on leaves, but never while braking, which would hide a train that slides. */
  const climb = ({ train }: Simulation) => { train.controls.sand = !train.penalty && train.vehicles[0].slipping; };

  describe.each(runs)('from $from toward $to', (j) => {
    it('starts with a clear signal, a train ahead and no score', () => {
      const { sim, ahead } = begin(j);
      expect(sim.score).toBeNull();
      expect(sim.signals.held.size).toBe(0);
      expect(sim.traffic).not.toBeNull();
      expect(sim.calls.map((c) => c.id)).toEqual(ahead);
      expect(sim.signals.nextStop(sim.train.front)?.s ?? Infinity).toBeGreaterThan(sim.train.front + (sim.route.limitAt(sim.train.front) < 20 ? 700 : 1500));
      expect([sim.atEnd, sim.doors]).toEqual([false, null]);
    });

    it('opens the doors at each stop, offers a run back at the last station and again at the last signal', () => {
      const { sim, run, last, ahead } = begin(j);
      sim.autopilot = new Driver(sim.train, sim.next);
      for (const [i, station] of ahead.entries()) {
        expect(run(1500, () => sim.doors !== null)).toBe(true);
        expect(sim.next.id).toBe(station);
        expect(Math.abs(sim.next.mark - sim.train.front)).toBeLessThan(1);
        run(1);
        expect(sim.atEnd).toBe(i === ahead.length - 1);
        expect(run(PLAN.doors + 1, () => sim.doors === null)).toBe(true);
      }
      if (terminal) {
        run(120);
        expect(sim.atEnd).toBe(true);
        return;
      }
      // Drive on from there.
      expect(sim.next.id).toBe('end');
      expect(run(120, () => !sim.atEnd)).toBe(true);
      expect(run(600, () => sim.atEnd)).toBe(true);
      expect(last - sim.train.front).toBeLessThan(PLAN.end);
      expect(sim.doors).toBeNull();
    }, 120_000);

    it('can run through every station without a stop, up to the last signal', () => {
      const { sim, run, ahead } = begin(j);
      const steer = drive(sim, []);
      const met: string[] = [];
      expect(run(patience, () => {
        steer();
        if (met.at(-1) !== sim.next.id) met.push(sim.next.id);
        if (sim.doors !== null && !(terminal && sim.next.id === ahead.at(-1))) throw new Error('doors opened');
        return sim.atEnd;
      })).toBe(true);
      expect(met).toEqual(terminal ? ahead : [...ahead, 'end']);
      expect(sim.atEnd).toBe(true);
    }, 120_000);

    it('can stop at only the last station', () => {
      const { sim, run, ahead } = begin(j);
      const steer = drive(sim, [ahead.at(-1)!]);
      const opened: string[] = [];
      expect(run(patience, () => { steer(); if (sim.doors !== null) opened.push(sim.next.id); return sim.atEnd; })).toBe(true);
      expect(new Set(opened)).toEqual(new Set([ahead.at(-1)]));
    }, 120_000);

    it('goes back the other way, from the platform to the other end', () => {
      const back = nextTrip(region, j);
      expect([back.pattern, back.from]).toEqual(['open', j.to]);
      expect(directionOf(file, back)).not.toBe(way);
      const { sim, run } = begin(back);
      expect(sim.train.front).toBeCloseTo(sim.origin.mark, 3);
      sim.autopilot = new Driver(sim.train, sim.next);
      run(60);
      expect(sim.train.speed).toBeGreaterThan(3);
    }, 30_000);
  });

  it.each(['dry', 'wet', 'leaves'] as const)('is stopped by the train itself before the last signal if the driver does nothing, rail %s', (rail) => {
    const { sim, run, last } = begin(nearest);
    sim.train.rail = rail;
    // Start near the end, at the speed limit, with power still on.
    // From 125 mph the signals slow a train sooner, so start before they do.
    const place = last - (sim.route.limitAt(last - 3000) > 110 ? 6000 : 3000);
    const shift = place - sim.train.front;
    for (const u of sim.train.vehicles) {
      u.s += shift;
      u.v = sim.route.limitAt(place) * 0.44;
      u.rim.fill(u.v);
    }
    sim.traffic = null;
    Object.assign(sim.train.brakes, { equalizing: 110 });
    sim.train.brakes.pipe.fill(110);
    sim.train.brakes.cylinder.fill(0);
    Object.assign(sim.train.controls, { brake: 0, throttle: 0.5 });
    // It answers alarms but never brakes; after a penalty it sets off again.
    let from = 0;
    for (let i = 0; i < 20 && !sim.atEnd; i++) {
      run(400, () => { climb(sim); if (!sim.train.penalty) sim.safety.acknowledge(); return sim.train.penalty && sim.train.speed < DT; }, true);
      from = sim.train.front;
      run(1, () => false, true);
      if (sim.atEnd) break;
      sim.safety.acknowledge();
      Object.assign(sim.train.controls, { brake: 0, throttle: 0.5 });
      run(30, () => { climb(sim); return false; }, true);
    }
    if (terminal) {
      // It stands before the buffers, wherever the last of its stops was.
      expect(sim.train.front).toBeLessThan(sim.route.length + 0.1);
      expect(sim.route.length - sim.train.front).toBeLessThan(400);
    } else expect(sim.atEnd).toBe(true);
    expect(last - from).toBeGreaterThan(0);
  }, 120_000);

  it.each([150, 700, 1300])('cannot slide past the last signal on leaves, setting off %i m before it', (back) => {
    const { sim, run, last } = begin(nearest);
    const { train, safety } = sim;
    const shift = last - back - train.front;
    for (const u of train.vehicles) u.s += shift;
    sim.traffic = null;
    train.rail = 'leaves';
    Object.assign(train.controls, { brake: 0, throttle: 0.5 });
    expect(run(400, () => { climb(sim); if (!train.penalty) safety.acknowledge(); return train.penalty && train.speed < DT; }, true)).toBe(true);
    expect(train.front).toBeLessThan(last);
  }, 30_000);

  it('the autopilot stops on the mark and before the last signal on leaves', () => {
    const { sim, run, last } = begin(nearest);
    sim.train.rail = 'leaves';
    sim.autopilot = new Driver(sim.train, sim.next);
    expect(run(1500, () => sim.doors !== null)).toBe(true);
    expect(Math.abs(sim.next.mark - sim.train.front)).toBeLessThan(1);
    run(PLAN.doors + 60);
    expect(run(900, () => sim.atEnd && sim.next.id === 'end')).toBe(true);
    expect(sim.train.front).toBeLessThan(last);
  }, 120_000);
}
