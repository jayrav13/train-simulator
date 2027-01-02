import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { Cameras } from '../src/render/cameras';
import { toScene } from '../src/render/geometry';
import { away, Sight, type Place } from '../src/render/sight';
import { railed, routeFor, type Direction } from '../src/route-file';
import { readRegion } from './world';

let clock = 0;
const time = vi.spyOn(performance, 'now').mockImplementation(() => clock);
afterAll(() => time.mockRestore());

it('finds how far the train is from a bridge being in the way of the camera', () => {
  // A deck across the line, 40 to 50 m ahead of the locomotive, which faces east.
  const deck: [number, number][] = [[40, -20], [50, -20], [50, 20], [40, 20]];
  const behind = (x: number) => away(deck, [x, 0, 0], [1, 0], [-30, 0, 8]);
  expect(behind(0)).toBeCloseTo(31);
  expect(behind(31)).toBeCloseTo(0);
  expect(behind(80)).toBe(0);
  expect(behind(100)).toBeCloseTo(11);
  // Beside the line, one that stops short of the view never gets in the way.
  expect(away([[0, 10], [5, 10], [5, 20], [0, 20]], [0, 0, 0], [1, 0], [-30, 0, 8])).toBe(Infinity);
});

/** Yaw, pitch and distance, as dragging and scrolling set them */
const VIEWS = { default: [0.35, 0.22, 38], close: [0.35, 0.22, 12], far: [0.35, 0.22, 80], left: [-0.35, 0.22, 38], front: [3.14, 0.22, 38], steep: [0.35, 0.45, 38], high: [0.35, 0.8, 60] } as const;

describe.each(REGIONS)('chase camera at the bridges of $name', ({ id }) => {
  const { file, squares } = readRegion(id);
  // Bridges alone: what the camera does about buildings is in sight.test.ts, and they are slow to search.
  const bridges = new Sight();
  for (const s of squares) bridges.add({ buildings: [], decks: s.decks.filter((d) => !railed(d)), blocks: s.blocks, tunnels: s.tunnels });
  const inside = ([x, y, z]: Place) => !bridges.clear([x, y, z], [x, y, z + 0.001]);

  it.each(['north', 'south'] as Direction[])('goes under them with the train, going %s', (way) => {
    const route = routeFor(file, way);
    const at = (s: number) => { const p = route.position(s); return toScene(p.x, p.y, p.z); };
    let front = 0;
    const train = { route, get front() { return front; }, speed: 30, length: 200 };
    const view = { nose: () => ({ position: at(front), ahead: at(front + 30) }), centre: (t: THREE.Vector3) => t.copy(at(front - 10)) };
    // Stretches around every place where a bridge is over the line.
    const windows: [number, number][] = [];
    for (let s = 200; s < route.length - 200; s += 6) {
      const p = route.position(s);
      if (!bridges.spanned([p.x, p.y, p.z + 8])) continue;
      const last = windows[windows.length - 1];
      if (last && s - 90 <= last[1]) last[1] = s + 90; else windows.push([s - 90, s + 90]);
    }
    expect(windows.length).toBeGreaterThan(5);
    const camera = new THREE.PerspectiveCamera();
    const cameras = new Cameras(camera, { addEventListener() {} } as unknown as HTMLElement);
    const faults: string[] = [];
    for (const [name, [yaw, pitch, distance]] of Object.entries(VIEWS)) {
      Object.assign((cameras as unknown as { wanted: object }).wanted, { yaw, pitch, distance });
      // The default view is driven through; the others are placed afresh at points along the way.
      const [step, fresh] = name === 'default' ? [3, false] : [15, true];
      for (const [a, b] of windows) {
        cameras.begin([], bridges, () => Infinity);
        for (front = a; front <= b; front += step) {
          if (fresh) cameras.begin([], bridges, () => Infinity);
          clock += 100;
          cameras.update(train as never, view as never, 0);
          const place: Place = [camera.position.x, -camera.position.z, camera.position.y];
          const train3 = view.centre(new THREE.Vector3());
          if (!place.every(Number.isFinite)) faults.push(`${name}: nowhere at ${front.toFixed()}`);
          if (inside(place)) faults.push(`${name}: inside a bridge at ${front.toFixed()}`);
          // From high above, a bridge passes between the camera and the train as the train goes under it.
          if (name !== 'high' && !bridges.clear([train3.x, -train3.z, train3.y + 2.5], place)) faults.push(`${name}: train hidden at ${front.toFixed()}`);
        }
      }
    }
    expect(faults.slice(0, 20)).toEqual([]);
  }, 30_000);
});
