import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepare } from '../src/regions';
import type { RouteFile } from '../src/route-file';
import { SCORE } from '../src/sim/config';
import { Driver } from '../src/sim/driver';
import { Simulation } from '../src/sim/simulation';
import { DT, Train } from '../src/sim/train';
import { MPH } from '../src/sim/units';
import { CONSIST, setSpeed, straightRoute } from './helpers';

interface Start { left: number; speed: number; slope: number; rail: Train['rail']; held: number }

/** Comes to rest from `left` metres before a place, and says how far past it that is. Without a driver, the brake goes fully on at once. */
function stop({ left, speed, slope, rail, held }: Start, aim: 'mark' | 'signal' | null): number {
  const train = new Train(straightRoute(20_000, slope), CONSIST, 10_000);
  setSpeed(train, speed / MPH);
  train.rail = rail;
  Object.assign(train.controls, { throttle: 0, brake: held });
  // The brakes have been on for a while.
  if (held) for (let i = 0; i < 2000; i++) {
    train.step();
    for (const u of train.vehicles) { u.v = speed; u.rim.fill(speed); }
  }
  const place = train.front + left;
  const driver = aim && new Driver(train, { mark: aim === 'mark' ? place : Infinity });
  if (driver && aim === 'signal') driver.stopSignal = place;
  const { controls } = train;
  for (let i = 0, still = 0; still < 480; i++) {
    if (i > 480 * 240) throw new Error('never came to rest');
    if (driver) driver.update(); else controls.brake = 1;
    train.step();
    still = Math.abs(train.speed) < 0.005 && controls.brake === 1 ? still + 1 : 0;
  }
  return train.front - place;
}

describe.each(['mark', 'signal'] as const)('taking over close to a %s', (aim) => {
  it.each((['dry', 'wet', 'leaves'] as const).flatMap((rail) => [0, 0.006, -0.006, 0.015, -0.015].map((slope) => ({ rail, slope }))))('stops at it, or as soon as the brakes can, rail $rail, slope $slope', ({ rail, slope }) => {
    const wrong: string[] = [];
    for (const held of [0, 0.4]) for (const left of [0.4, 2, 5, 10, 20, 35, 60, 200]) for (const speed of [0.5, 1, 1.75, 2.5, 3, 5, 8]) {
      const start = { left, speed, slope, rail, held };
      const past = stop(start, aim);
      // Where it is too late to stop, no driver does better than with the brake fully on from the first moment.
      const best = past > 0.5 ? stop(start, null) : 0;
      if (past > Math.max(best, 0) + 0.5 || past < -1) wrong.push(`${speed} m/s, ${left} m before, brake ${held}: ${past.toFixed(1)} m past, at best ${best.toFixed(1)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

describe.each(['wet', 'leaves'] as const)('on slippery rail, %s', (rail) => {
  it.each([0, 0.015, -0.015])('gains speed without letting the wheels slip, and sands steadily, slope %s', (slope) => {
    const train = new Train(straightRoute(40_000, slope), CONSIST, 1000);
    train.rail = rail;
    const driver = new Driver(train, { mark: Infinity });
    let slipped = 0;
    let switched = 0;
    for (let i = 0; i < 150 / DT; i++) {
      const was = train.controls.sand;
      driver.update();
      train.step();
      slipped += Number(train.vehicles[0].slipping) * DT;
      switched += Number(train.controls.sand !== was);
    }
    expect(slipped).toBe(0);
    expect(switched).toBeLessThanOrEqual(4);
    expect(train.speed).toBeGreaterThan(20);
  }, 30_000);

  // A climb from below a river, short hops, and lower signals at full speed.
  it.each([
    ['new-jersey', 'new-york-penn', 'secaucus', 'express'],
    ['maryland', 'new-carrollton', 'odenton', 'local'],
    ['bay-area', 'san-francisco', 'bayshore', 'express'],
    ['bay-area', 'burlingame', 'hayward-park', 'local'],
  ] as const)('%s: %s to %s, %s, keeps every point', (region, from, to, pattern) => {
    const file: RouteFile = JSON.parse(readFileSync(`public/route/${region}/route.json`, 'utf8'));
    const { route, trip } = prepare(file, { region, from, to, pattern });
    const sim = new Simulation(route, trip);
    sim.train.rail = rail;
    sim.autopilot = new Driver(sim.train, sim.next);
    while (!sim.score!.result) {
      sim.step();
      if (sim.train.penalty) throw new Error(`penalty: ${sim.safety.penalty} at ${sim.train.front}`);
      if (sim.time > trip.calls.at(-1)!.arrive + 600) throw new Error(`stuck at ${sim.train.front}`);
    }
    expect(sim.score!.result.smooth).toBe(SCORE.smooth);
    for (const { off, late } of sim.score!.stops) {
      expect(Math.abs(off!)).toBeLessThan(1);
      // In time, also on leaves, which the timetable allows for.
      expect(late).toBeLessThan(-5);
    }
  }, 60_000);
});
