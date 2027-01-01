import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Cab, type Outside } from '../src/render/cab';
import { Interior } from '../src/render/cab/interior';
import { places } from '../src/render/cab/light';
import { CONTROLS } from '../src/render/cab/plan';
import { Cameras } from '../src/render/cameras';
import type { TrainView } from '../src/render/train-view';
import type { Simulation } from '../src/sim/simulation';
import type { Train } from '../src/sim/train';

// The pictures on the screens need a page to be drawn in.
vi.mock('../src/render/cab/faces', () => ({ *faces() { yield; return new THREE.Texture(); } }));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const OUTSIDE: Outside = { sun: new THREE.Color(1, 1, 1), sky: new THREE.Color(1, 1, 1), deep: 0 };
const QUIET = { horn: false, bell: false };
const standing = () => {
  const train = {
    speed: 0, heat: 0.051, deliveredEffort: 0, electricBrake: 0, penalty: false, controls: { throttle: 0, brake: 0, independent: 0, emergency: false, reverser: 1 },
    brakes: { count: 2, pipe: [110, 110], equalizing: 110, cylinder: [0, 0], main: 140 },
  };
  return { train, sim: { train, safety: { cab: { mph: 125, name: 'Clear' }, track: 110, limitedBy: 'track', alarm: null, penalty: false, pending: false } } as unknown as Simulation };
};
function built() {
  const work = Interior.make();
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

it('says so for as long as a lever or a screen changes, and no longer', () => {
  const interior = built();
  const { train, sim } = standing();
  expect(interior.update(sim, QUIET, 0.016)).toBe(true);
  expect(interior.update(sim, QUIET, 0.016)).toBe(false);
  train.controls.brake = 1;
  let steps = 0;
  while (interior.update(sim, QUIET, 0.016)) steps++;
  expect(steps).toBeGreaterThan(15);
  expect(steps).toBeLessThan(25);
  // Less than a tenth of the whole, but another number on the screen
  train.heat = 0.063;
  expect(interior.update(sim, QUIET, 0.016)).toBe(true);
});

it.each(['horn', 'bell', 'reverser'] as const)('moves the control of the %s with the game, there and back, and then rests', (name) => {
  const interior = built();
  const { train, sim } = standing();
  const at = places[Object.keys(CONTROLS).indexOf(name) + 1];
  const settle = (calls = QUIET) => {
    let steps = 0;
    while (interior.update(sim, calls, 0.016)) steps++;
    return steps;
  };
  settle();
  const before = at.clone();
  if (name === 'reverser') train.controls.reverser = -1;
  // Within a third of a second, but not at once
  const steps = settle({ ...QUIET, [name]: true });
  expect(steps).toBeGreaterThan(4);
  expect(steps).toBeLessThan(22);
  expect(at.equals(before)).toBe(false);
  train.controls.reverser = 1;
  settle();
  for (const [i, v] of at.elements.entries()) expect(v).toBeCloseTo(before.elements[i], 6);
  expect(places[0].equals(new THREE.Matrix4())).toBe(true);
});

function wanted(load: () => Promise<{ Interior: Pick<typeof Interior, 'make'> }>) {
  const failed = vi.fn();
  const cab = new Cab(new THREE.Scene(), () => Promise.resolve(), failed, load);
  const pass = async (seconds: number) => { for (let i = 0; i < seconds * 10; i++) { cab.prepare(); await vi.advanceTimersByTimeAsync(100); } };
  return { cab, failed, pass };
}

it('asks for the cab again when a download failed', async () => {
  const load = vi.fn(() => Promise.resolve({ Interior })).mockRejectedValueOnce(new Error('no connection'));
  const { cab, failed, pass } = wanted(load);
  await pass(1);
  expect(cab.ready).toBe(false);
  await pass(10);
  expect(cab.ready).toBe(true);
  expect(load).toHaveBeenCalledTimes(2);
  expect(failed).not.toHaveBeenCalled();
  expect(cab.update(new THREE.Group(), standing().sim, QUIET, OUTSIDE, 0.016)).toBe(true);
});

it('gives up after a few times and says so once', async () => {
  const load = vi.fn(() => Promise.reject(new Error('gone')));
  const { cab, failed, pass } = wanted(load);
  await pass(300);
  expect(cab.ready).toBe(false);
  expect(load).toHaveBeenCalledTimes(4);
  expect(failed).toHaveBeenCalledTimes(1);
});

it.each([['front', true], ['front', false], ['nose', false]] as const)('keeps looking ahead against the buffers, camera %s with the cab: %s', (mode, cab) => {
  const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener: () => {} } as unknown as HTMLElement);
  [cameras.mode, cameras.cab] = [mode, cab];
  const loco = new THREE.Object3D();
  const end = new THREE.Vector3(100, 5, -300);
  const way = new THREE.Vector3(1, 0, -2).normalize();
  loco.position.copy(end).addScaledVector(way, -10);
  loco.lookAt(end);
  const look = (ahead: number) => {
    cameras.update({} as Train, { loco, nose: () => ({ position: end.clone(), ahead: end.clone().addScaledVector(way, ahead) }) } as unknown as TrainView, 0);
    return cameras.camera.getWorldDirection(new THREE.Vector3());
  };
  const before = look(30);
  expect(before.dot(way)).toBeGreaterThan(0.9);
  expect(look(0).angleTo(before)).toBeLessThan(1e-3);
});
