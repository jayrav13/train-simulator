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
  const inner = cameras as unknown as { shown: Orbit; target: Orbit; low: number };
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
  type Scene = Partial<Parameters<Sight['add']>[0]>;
  const scene = (more: Scene) => { const sight = new Sight(); sight.add({ buildings: [roof(900, 1040)], decks: [], blocks: [], ...more }); return sight; };
  const sightOf = (...buildings: ReturnType<typeof roof>[]) => scene({ buildings });
  /** What stands on the other side, 9 to 20 m from the track, up to some height */
  const tall = (from: number, to: number, top: number) => ({ ...roof(from, to, 1), p: [[from, 9], [to, 9], [to, 20], [from, 20]] as [number, number][], top });
  const deck = (kind: 'road' | 'rail', x: [number, number], y: [number, number], z: number) => ({ kind, depth: 1.3, sections: x.map((u): [number, number, number, number, number] => [u, y[1], u, y[0], z]) });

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

  it('goes on from what is shown when the player zooms or turns there', () => {
    for (const [name, event, yaw] of [['wheel', { deltaY: -50, preventDefault() { /* no page to scroll */ } }, 0], ['pointermove', { buttons: 1, movementX: -10, movementY: 0 }, 0.05]] as [string, object, number][]) {
      const { hands, step, stop } = beside(route, scene({}));
      const { standing } = stop(1000);
      expect(standing).toBeCloseTo(-0.35, 2);
      hands.get(name)!(event);
      for (let i = 0; i < 300; i++) expect(Math.abs(step(1000, 0) - standing - yaw)).toBeLessThan(0.02);
    }
  });

  it('goes back once at most as the train leaves, whatever it comes past', () => {
    const { inner, step, stop } = beside(route, scene({ buildings: [roof(900, 1040), tall(1000, 1012, 14), tall(1060, 1070, 14)] }));
    expect(stop(1000).standing).toBeCloseTo(-0.35, 2);
    const sides = [-1];
    for (let [s, v] = [1000, 0]; s < 1400; v = Math.min(v + 0.5 / 60, 20), s += v / 60) { step(s, v); const side = Math.sign(inner.target.yaw); if (side !== sides[sides.length - 1]) sides.push(side); }
    expect(sides).toEqual([-1, 1]);
  });

  it('stays on its side low under a bridge, also in the first picture of a trip', () => {
    const sight = scene({ decks: [deck('road', [940, 1040], [-20, 20], 8)] });
    const arrived = beside(route, sight);
    expect(arrived.stop(1000).standing).toBe(0.35);
    expect(arrived.inner.low).toBeGreaterThan(0.9);
    const begun = beside(route, sight);
    for (let i = 0; i < 120; i++) expect(begun.step(1000, 0)).toBe(0.35);
  });

  it('does not go where trains or columns take up as much, nor for the bridge that carries the train', () => {
    const row = (y: number) => ({ p: [[900, y], [1040, y], [1040, y + 3], [900, y + 3]] as [number, number][], z: 0, top: 4.6 });
    expect(beside(route, scene({ full: [row(5), row(9), row(17), row(21)] })).stop(1000).standing).toBe(0.35);
    const columns = Array.from({ length: 30 }, (_, i) => ({ from: [960 + i, 7] as [number, number], to: [960 + i, 14] as [number, number], half: 0.5, z: 0, top: 5 }));
    expect(beside(route, scene({ close: columns })).stop(1000).standing).toBe(0.35);
    expect(beside(route, scene({ buildings: [], decks: [deck('rail', [800, 1200], [-30, 2.15], 0)] })).stop(1000).standing).toBe(0.35);
  });

  it('looks again after rolling up to the mark', () => {
    const { step, stop } = beside(route, scene({ buildings: [roof(962, 1040)] }));
    expect(stop(975).standing).toBe(0.35);
    for (let s = 975; s < 1000; s += 1 / 60) step(s, 1);
    for (let i = 0; i < 360; i++) step(1000, 0);
    expect(step(1000, 0)).toBeCloseTo(-0.35, 2);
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
