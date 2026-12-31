import * as THREE from 'three';
import { afterEach, vi } from 'vitest';
import { Cameras } from '../src/render/cameras';
import type { Sight } from '../src/render/sight';
import { at, type TrainView } from '../src/render/train-view';
import type { Route } from '../src/sim/route';
import type { Train } from '../src/sim/train';

/** Half the length of the locomotive, m */
export const HALF = 10;
/** The most the speed of the camera beside the train may change from one picture to the next, m/s */
export const JOLT = 0.5;

afterEach(() => { vi.unstubAllGlobals(); });

/** A view as the player sets it: how far round from behind the train, how far up, and how far away, m */
export interface Look { yaw?: number; pitch?: number; distance?: number }

/** Run a train along part of a route at a steady speed and say where the chase camera is in every picture, 60 a second. `turn` is where the player drags and scrolls to another view, `drag` how far the pointer moves at each picture, `rate` how much faster than life the trip runs. */
export function* ride(route: Route, sight: Sight, from: number, to: number, speed: number, first: Look = {}, turn?: { at: number; to: Look }, drag?: (front: number) => number, rate = 1) {
  let now = 1000;
  // Not a spy, which would keep a note of every one of some million calls.
  vi.stubGlobal('performance', { now: () => now });
  const hands = new Map<string, (e: unknown) => void>();
  const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f) } as unknown as HTMLElement);
  let look = { yaw: 0.35, pitch: 0.22, distance: 38 };
  const set = (to: Look) => {
    const next = { ...look, ...to };
    hands.get('pointermove')!({ buttons: 1, movementX: (look.yaw - next.yaw) / 0.005, movementY: (next.pitch - look.pitch) / 0.005 });
    hands.get('wheel')!({ deltaY: Math.log(next.distance / look.distance) * 1000, preventDefault() { /* no page to scroll */ } });
    look = next;
  };
  set(first);
  cameras.begin([], sight, () => Infinity);
  for (let front = from; speed > 0 ? front < to : front > to; front += (speed * rate) / 60, now += 1000 / 60) {
    if (turn && front >= turn.at) { set(turn.to); turn = undefined; }
    const train = { front, speed, length: 200, route } as unknown as Train;
    const view = {
      nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }),
      centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)),
    } as unknown as TrainView;
    if (drag) hands.get('pointermove')!({ buttons: 1, movementX: drag(front), movementY: 0 });
    cameras.update(train, view, 0, rate);
    const { x, y, z } = cameras.camera.position;
    const middle = route.position(front - HALF);
    // How far it has come down, from 0 to 1
    const { low } = cameras as unknown as { low: number };
    yield { front, low, eye: [x, -z, y] as const, focus: [middle.x, middle.y, middle.z + 2.5] as const };
  }
}
