import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Cameras, DISTANCE, PITCH } from '../src/render/cameras';
import { catenary } from '../src/render/catenary';
import { without } from '../src/render/landmarks';
import { make as makeFrancisco } from '../src/render/landmarks/san-francisco';
import { barred, Sight, type Orbit, type Place } from '../src/render/sight';
import { at, type TrainView } from '../src/render/train-view';
import { routeFor, type Direction } from '../src/route-file';
import type { Train } from '../src/sim/train';
import { HALF } from './ride';
import { readRegion } from './world';

afterEach(() => { vi.unstubAllGlobals(); });

it('knows how much of the picture a bar takes up', () => {
  // Level across the whole picture, 10 m ahead and 0.2 m thick: 0.2 of the 9.32 m that are seen there
  const across = { from: [10, -50, 0] as Place, to: [10, 50, 0] as Place, half: 0.1 };
  expect(barred([across], [0, 0, 0], [38, 0, 0], 1.6)).toBeCloseTo(0.2 / 9.32, 3);
  // Behind the camera, above the picture, and far away
  for (const [x, z] of [[-10, 0], [10, 8], [60, 0]]) expect(barred([{ ...across, from: [x, -50, z], to: [x, 50, z] }], [0, 0, 0], [38, 0, 0], 1.6)).toBe(0);
  // A pole beside the picture of a narrow window is in that of a wide one.
  const pole = { from: [10, 9, -20] as Place, to: [10, 9, 20] as Place, half: 0.1 };
  expect([1.6, 21 / 9].map((aspect) => barred([pole], [0, 0, 0], [38, 0, 0], aspect) > 0)).toEqual([false, true]);
});

// Stops where more than 3% of the picture was behind a beam or a pole close to the lens (#293). Newark Liberty Airport is one in a very wide window only
describe.each([
  ['new-jersey', [['south', 'Newark Liberty Airport', 2.33]]],
  ['bay-area', [['north', 'Santa Clara', 1.6], ['north', 'Santa Clara', 2.33], ['north', 'Redwood City', 1.6], ['north', 'Bayshore', 1.6], ['north', 'San Francisco', 1.6], ['south', 'Hayward Park', 1.6]]],
  ['maryland', [['north', 'New Carrollton', 1.6], ['north', 'Bowie State', 1.6], ['north', 'Bowie State', 1.78], ['north', 'Bowie State', 2.33], ['north', 'Bowie State', 1.33]]],
] as [string, [Direction, string, number][]][])('camera 1 and the wires at stops of %s', (id, stops) => {
  const { file, line, squares } = readRegion(id);
  const own = id === 'bay-area' ? [makeFrancisco({ file, line } as Parameters<typeof makeFrancisco>[0])] : [];
  const sight = new Sight();
  for (const s of squares) sight.add(without(s, own));
  for (const l of own) sight.add(l.sight!);
  const wires = catenary({ file, line }, own.flatMap((l) => l.roofs ?? []));
  const poles = [...wires.poles, ...own.flatMap((l) => l.poles ?? [])];
  const bars = [...wires.bars, ...own.flatMap((l) => l.bars ?? [])];

  it.each(stops)('going %s, no beam or pole runs large across the picture at %s in a window of %s to 1', (way, name, aspect) => {
    let now = 1000;
    vi.stubGlobal('performance', { now: () => now });
    const route = routeFor(file, way);
    const { mark } = route.data.stations.find((s) => s.name === name)!;
    const hands = new Map<string, (e: unknown) => void>();
    const cameras = new Cameras(new THREE.PerspectiveCamera(50, aspect), { addEventListener: (n: string, f: (e: unknown) => void) => hands.set(n, f) } as unknown as HTMLElement);
    const { aside } = cameras as unknown as { aside: Orbit };
    const moved = () => Math.abs(aside.yaw) + Math.abs(aside.pitch) + Math.abs(aside.distance);
    const step = (front: number, speed: number): Place => {
      now += 1000 / 60;
      const view = { loco: new THREE.Object3D(), nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }), centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)) } as unknown as TrainView;
      cameras.update({ front, speed, length: 200, route } as unknown as Train, view, 0);
      const { x, y, z } = cameras.camera.position;
      return [x, -z, y];
    };
    const p = route.position(mark - HALF);
    const share = (eye: Place) => barred(bars, eye, [p.x, p.y, p.z + 2.5], aspect);

    cameras.begin([], sight, () => Infinity, poles, bars);
    for (let s = mark - 30; s < mark; s += 5 / 60) step(s, 5);
    expect(moved()).toBe(0);
    let eye = step(mark, 0);
    let fastest = 0;
    for (let i = 0; i < 480; i++) {
      const last = { ...aside };
      eye = step(mark, 0);
      // Of this move alone: for the roof over a platform it may go round to the other side at the same time.
      fastest = Math.max(fastest, Math.hypot((aside.yaw - last.yaw) * 38, (aside.pitch - last.pitch) * 38, aside.distance - last.distance) * 60);
    }
    expect(share(eye)).toBeLessThan(0.01);
    expect(moved()).toBeGreaterThan(0.01);
    // A brisk walk, at most
    expect(fastest).toBeLessThan(6);
    // Once: it does not go on looking.
    const rest = { ...aside };
    for (let i = 0; i < 120; i++) step(mark, 0);
    for (const k of ['yaw', 'pitch', 'distance'] as const) expect(aside[k]).toBeCloseTo(rest[k], 1);
    // Back as the train leaves, where the line goes on, and never backwards along the track, which would bring the beam in again
    const ahead = route.position(Math.min(mark, route.length - 1) + 1);
    const q = route.position(Math.min(mark, route.length - 1));
    const along = ([x, y]: Place) => x * (ahead.x - q.x) + y * (ahead.y - q.y);
    let [front, speed, furthest, back] = [mark, 0, along(eye), 0];
    for (let i = 0; i < 960 && front < route.length - 40; i++) {
      speed = Math.min(speed + 0.65 / 60, 7);
      front += speed / 60;
      const now = along(step(front, speed));
      back = Math.max(back, furthest - now);
      furthest = Math.max(furthest, now);
    }
    expect(back).toBeLessThan(1);
    // At the end of the line there is nowhere to go.
    if (name !== 'San Francisco') expect(moved()).toBeLessThan(0.1);

    // The player's own view goes on from what is seen, and is left alone.
    cameras.begin([], sight, () => Infinity, poles, bars);
    for (let i = 0; i < 60; i++) eye = step(mark, 0);
    hands.get('pointermove')!({ buttons: 1, movementX: 1, movementY: 0 });
    expect(Math.hypot(...step(mark, 0).map((v, k) => v - eye[k]))).toBeLessThan(1);
    // Where a building holds another view, that one goes back slowly.
    for (let i = 0; i < 420; i++) step(mark, 0);
    expect(moved()).toBeLessThan(0.1);
    // However fast the wheel turns, it stays within its limits, and so does the next turn from there.
    const { wanted, shown } = cameras as unknown as { wanted: Orbit; shown: Orbit };
    for (const turns of [[-3000, 300], [3000, -300]]) {
      cameras.begin([], sight, () => Infinity, poles, bars);
      (cameras as unknown as { mine: boolean }).mine = false;
      Object.assign(wanted, { yaw: 0.35, pitch: 0.22, distance: 38 });
      for (let i = 0; i < 60; i++) step(mark, 0);
      for (const deltaY of turns) {
        const before = wanted.distance + aside.distance;
        hands.get('wheel')!({ deltaY, preventDefault() { /* no page to scroll */ } });
        for (const { distance } of [wanted, shown]) {
          expect(distance).toBeGreaterThanOrEqual(DISTANCE[0]);
          expect(distance).toBeLessThanOrEqual(DISTANCE[1]);
        }
        // From what was seen, by as much as the wheel turned
        if (shown.yaw === wanted.yaw) expect(wanted.distance).toBeCloseTo(Math.min(Math.max(before * Math.exp(deltaY / 1000), DISTANCE[0]), DISTANCE[1]), 1);
      }
      hands.get('pointermove')!({ buttons: 1, movementX: 0, movementY: -1000 });
      for (const { pitch } of [wanted, shown]) expect(pitch).toBeGreaterThanOrEqual(PITCH[0]);
    }
  });
});
