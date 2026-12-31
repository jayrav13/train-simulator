import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { Cameras } from '../src/render/cameras';
import { Sight } from '../src/render/sight';
import { at, type TrainView } from '../src/render/train-view';
import { routeFor, type Direction, type Steel } from '../src/route-file';
import type { Route } from '../src/sim/route';
import type { Train } from '../src/sim/train';
import { readRegion } from './world';

/** Half the length of the locomotive, m */
const HALF = 10;
/** The most the speed of the camera beside the train may change from one picture to the next, m/s */
const JOLT = 0.5;

afterEach(() => { vi.restoreAllMocks(); });

/** Run a train along part of a route at a steady speed and say where the chase camera is in every picture, 60 a second. */
function* ride(route: Route, sight: Sight, from: number, to: number, speed: number) {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener() { /* no one drags */ } } as unknown as HTMLElement);
  cameras.begin([], sight, () => Infinity);
  for (let front = from; front < to; front += speed / 60, now += 1000 / 60) {
    const train = { front, speed, length: 200, route } as unknown as Train;
    const view = {
      nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }),
      centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)),
    } as unknown as TrainView;
    cameras.update(train, view, 0);
    const { x, y, z } = cameras.camera.position;
    const middle = route.position(front - HALF);
    yield { front, eye: [x, -z, y] as const, focus: [middle.x, middle.y, middle.z + 2.5] as const };
  }
}

/** Where a place is in a steel bridge: along it from 0 to 1, to the left of its middle, and above the rails, m */
function inside({ ends: [[ax, ay, az], [bx, by, bz]] }: Steel, [x, y, z]: readonly [number, number, number]) {
  const length = Math.hypot(bx - ax, by - ay);
  const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length ** 2;
  return { along, left: ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length, up: z - az - (bz - az) * along, length };
}

for (const { id, name } of REGIONS) {
  const { file, squares } = readRegion(id);
  const bridges = squares.flatMap((s) => s.steel ?? []);
  if (!bridges.length) continue;
  const sight = new Sight();
  for (const s of squares) sight.add(s);

  describe.each(['north', 'south'] as Direction[])(`chase camera in the steel bridges of ${name}, going %s`, (way) => {
    const route = routeFor(file, way);
    const places = route.locate(bridges.flatMap((b) => b.ends.map(([x, y]) => [x, y] as [number, number])));
    // Those the train runs through, rather than past.
    const through = bridges.map((b, i) => ({ b, from: Math.min(places[2 * i], places[2 * i + 1]), to: Math.max(places[2 * i], places[2 * i + 1]) }))
      .filter(({ b, from, to }) => { const p = route.position((from + to) / 2); return Math.abs(inside(b, [p.x, p.y, p.z]).left) < b.half; });

    it.each([12, 40])('stays between the sides and below the beams, and never jolts, at %i m/s', (speed) => {
      expect(through.length).toBeGreaterThan(0);
      for (const { b, from, to } of through) {
        let last: number[] | null = null;
        let step: number[] | null = null;
        let [jolt, seen] = [0, 0];
        for (const { front, eye, focus } of ride(route, sight, from - 200, to + 200, speed)) {
          // Neither the camera nor anything between it and the train is in the bars.
          for (const share of [0, 0.25, 0.5, 0.75, 1]) {
            const q = inside(b, [0, 1, 2].map((i) => eye[i] + (focus[i] - eye[i]) * share) as [number, number, number]);
            const beyond = b.kind === 'lift' ? 9.4 / q.length : 0;
            if (q.along < -beyond || q.along > 1 + beyond) continue;
            seen++;
            expect(Math.abs(q.left), `${b.kind} at ${front.toFixed(0)}`).toBeLessThan(b.half - 0.8);
            expect(q.up, `${b.kind} at ${front.toFixed(0)}`).toBeLessThan(8.4);
          }
          // Its place beside the train changes evenly: how much faster it moves from one picture to the next.
          const beside = [0, 1, 2].map((i) => eye[i] - focus[i]);
          const now: number[] | null = last && beside.map((v, i) => v - last![i]);
          if (now && step) jolt = Math.max(jolt, Math.hypot(...now.map((v, i) => v - step![i])) * 60);
          [last, step] = [beside, now];
        }
        expect(seen).toBeGreaterThan(0);
        // m/s from one picture to the next
        expect(jolt, `${b.kind}`).toBeLessThan(JOLT);
      }
    }, 60_000);
  });
}
