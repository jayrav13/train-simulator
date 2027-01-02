import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cameras } from '../src/render/cameras';
import { Sight, type Orbit, type Place } from '../src/render/sight';
import { at, type TrainView } from '../src/render/train-view';
import { routeFor } from '../src/route-file';
import type { Route } from '../src/sim/route';
import type { Train } from '../src/sim/train';
import { HALF } from './ride';
import { readRegion } from './world';

afterEach(() => { vi.unstubAllGlobals(); });

/** Camera 1 beside a train, and a step to the next picture */
function beside(route: Route, sight: Sight) {
  let now = 1000;
  vi.stubGlobal('performance', { now: () => now });
  const hands = new Map<string, (e: unknown) => void>();
  const cameras = new Cameras(new THREE.PerspectiveCamera(50, 1.6), { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f) } as unknown as HTMLElement);
  cameras.begin([], sight, () => Infinity);
  const inner = cameras as unknown as { shown: Orbit; target: Orbit };
  const step = (front: number, speed: number) => {
    now += 1000 / 60;
    const view = { nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }), centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)) } as unknown as TrainView;
    cameras.update({ front, speed, length: 200, route } as unknown as Train, view, 0);
    return inner.shown.yaw;
  };
  /** Run up to a stop, and stand there for some seconds */
  const stop = (mark: number, seconds = 6) => {
    for (let s = mark - 100; s < mark;) { const v = Math.max(Math.sqrt(1.3 * (mark - s)), 0.1); step(s, v); s += v / 60; }
    const moving = inner.target.yaw;
    for (let i = 0; i < seconds * 60; i++) step(mark, 0);
    return { moving, standing: inner.shown.yaw };
  };
  return { cameras, hands, inner, step, stop };
}

describe('camera 1 over the roof of a low building', () => {
  const route = { length: 10_000, position: (s: number) => ({ x: s, y: 0, z: 0 }), locate: () => [0, 0] } as unknown as Route;
  /** A long house beside the line, on the side where the player's view is */
  const roof = (from: number, to: number, side = -1) => ({ p: [[from, 6], [to, 6], [to, 30], [from, 30]].map(([x, y]): [number, number] => [x, y * side]), z: -1, top: 4.5 });
  const sightOf = (...buildings: ReturnType<typeof roof>[]) => { const sight = new Sight(); sight.add({ buildings, decks: [], blocks: [] }); return sight; };

  it('looks from the other side once the train stands, and goes back as it leaves', () => {
    const { step, stop, inner } = beside(route, sightOf(roof(900, 1040)));
    const { moving, standing } = stop(1000);
    expect(moving).toBe(0.35);
    expect(standing).toBeCloseTo(-0.35, 2);
    let [s, v, last, fastest] = [1000, 0, inner.shown.yaw, 0];
    for (; s < 1400; v = Math.min(v + 0.6 / 60, 20), s += v / 60) { const yaw = step(s, v); fastest = Math.max(fastest, Math.abs(yaw - last) * 60); last = yaw; }
    expect(last).toBeCloseTo(0.35, 2);
    // About what a turn for a building in the way takes
    expect(fastest).toBeLessThan(1);
  });

  it('stays where both sides are alike, where the train only passes, and where the player set the view', () => {
    expect(beside(route, sightOf(roof(900, 1040), roof(900, 1040, 1))).stop(1000).standing).toBe(0.35);
    const passing = beside(route, sightOf(roof(900, 1040)));
    for (let s = 800; s < 1100; s += 5 / 60) expect(passing.step(s, 5)).toBe(0.35);
    const mine = beside(route, sightOf(roof(900, 1040)));
    mine.step(800, 5);
    mine.hands.get('pointermove')!({ buttons: 1, movementX: -10, movementY: 0 });
    expect(mine.stop(1000).standing).toBeCloseTo(0.4, 5);
  });

  it('looks again at the next stand, also if the train was slow in between', () => {
    const { stop } = beside(route, sightOf(roof(900, 1040)));
    expect(stop(800).standing).toBe(0.35);
    expect(stop(1000).standing).toBeCloseTo(-0.35, 2);
  });
});

it('shows the other platform at San Mateo going south, and not the roof of the station (#318)', () => {
  const { file, squares } = readRegion('bay-area');
  const sight = new Sight();
  for (const s of squares) sight.add(s);
  const route = routeFor(file, 'south');
  const { mark } = route.data.stations.find((s) => s.name === 'San Mateo')!;
  const { cameras, stop } = beside(route, sight);
  stop(mark);
  const { x, y, z } = cameras.camera.position;
  const p = route.position(mark - HALF);
  expect(sight.covered([x, -z, y] as Place, [p.x, p.y, p.z + 2.5], 1.6)).toBeLessThan(0.14);
});
