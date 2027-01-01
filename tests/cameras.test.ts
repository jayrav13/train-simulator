import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Cameras } from '../src/render/cameras';
import { Frame } from '../src/render/landmarks/newark-penn/frame';
import { close, EAST, H, WEST } from '../src/render/landmarks/newark-penn/plan';
import { make } from '../src/render/landmarks/new-york-penn';
import { Sight, type Close, type Place } from '../src/render/sight';
import { routeFor, type Direction } from '../src/route-file';
import { at, type TrainView } from '../src/render/train-view';
import type { Route } from '../src/sim/route';
import type { Train } from '../src/sim/train';
import { HALF, ride } from './ride';
import { readRegion } from './world';

describe('chase camera beside buildings on a straight line', () => {
  const route = { length: 10_000, position: (s: number) => ({ x: s, y: 0, z: 0 }), locate: () => [0, 0] } as unknown as Route;
  /** A long house beside the line, on the left if `side` is 1 */
  const house = (from: number, to: number, side: 1 | -1) => ({ p: [[from, 9], [to, 9], [to, 25], [from, 25]].map(([x, y]): [number, number] => [x, y * side]), z: -5, top: 60 });
  const street = (...buildings: ReturnType<typeof house>[]) => { const sight = new Sight(); sight.add({ buildings, decks: [], blocks: [] }); return sight; };
  const side = (eye: readonly number[]) => Math.sign(eye[1]);
  const free = () => side([...ride(route, new Sight(), 1000, 1001, 30, { yaw: 1.2 })][0].eye) as 1 | -1;

  it('goes back in time to the view of the player when the one in use is about to be blocked', () => {
    const own = free();
    const sight = street(house(900, 1400, own), house(1480, 1900, -own as 1 | -1));
    let hidden = 0;
    const sides = new Set<number>();
    for (const { eye, focus } of ride(route, sight, 1200, 1700, 25, { yaw: 1.2 })) {
      sides.add(side(eye));
      if (!sight.clear([...focus], [...eye])) hidden += 1 / 60;
    }
    expect(sides.size).toBe(2);
    expect(hidden).toBeLessThan(0.1);
  });

  /** A camera beside a train that stands somewhere, and what the player does to it */
  const stand = (sight: Sight, yaw: number) => {
    let now = 1000;
    vi.stubGlobal('performance', { now: () => now });
    const hands = new Map<string, (e: unknown) => void>();
    const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f) } as unknown as HTMLElement);
    const inner = cameras as unknown as { wanted: { yaw: number; pitch: number; distance: number }; shown: { yaw: number; pitch: number; distance: number } };
    inner.wanted.yaw = yaw;
    cameras.begin([], sight, () => Infinity);
    const view = { nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }), centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)) } as unknown as TrainView;
    let front = 0;
    const step = (at = 1200) => { front = at; now += 1000 / 60; cameras.update({ front, speed: 0, length: 200, route } as unknown as Train, view, 0); return cameras.camera.position.toArray(); };
    return { cameras, inner, hands, step };
  };

  it('keeps a place for camera 3 that is far ahead while the train stands', () => {
    const { cameras, step } = stand(new Sight(), 0.35);
    // No support of the wires for a kilometre: the middle of that is over 400 m ahead.
    cameras.begin([1000, 2000], new Sight(), () => Infinity);
    cameras.mode = 'trackside';
    const inner = cameras as unknown as { spot: object };
    step(900);
    const { spot } = inner;
    step(900);
    expect(inner.spot).toBe(spot);
  });

  it('takes the best view at once when it is chosen again', () => {
    const { cameras, step } = stand(street(house(1000, 1400, free())), 1.2);
    const best = step();
    for (let i = 0; i < 300; i++) step(500);
    cameras.mode = 'front';
    step();
    cameras.mode = 'chase';
    expect(step()).toEqual(best);
  });

  it('is never in the train nor beyond straight above, also while the view is on its way back', () => {
    const { inner, hands, step } = stand(new Sight(), 0.35);
    step();
    Object.assign(inner.shown, { distance: 20, pitch: 1.4 });
    hands.get('wheel')!({ deltaY: -2000, preventDefault() { /* no page to scroll */ } });
    hands.get('pointermove')!({ buttons: 1, movementX: 0, movementY: 400 });
    for (let i = 0; i < 120; i++) {
      step();
      expect(inner.shown.distance).toBeGreaterThanOrEqual(12);
      expect(inner.shown.pitch).toBeLessThanOrEqual(1.5);
    }
  });
});

describe('chase camera at the platforms of stations made by hand', () => {
  const { file, line, squares } = readRegion('new-jersey');
  const york = make({ file, line } as Parameters<typeof make>[0]);
  const newark = new Frame({ file, line });
  const sight = new Sight();
  for (const s of squares) sight.add(s, york.ceiling);
  sight.add(york.sight!);
  const across = Array.from({ length: 31 }, (_, i) => -215 + i * 11);
  sight.add({
    buildings: [], blocks: [], close: close(newark),
    decks: [{ kind: 'road', depth: H.deck - H.beam, sections: across.map((s) => [...newark.route(s, WEST(s), 0).slice(0, 2), ...newark.route(s, EAST(s), 0).slice(0, 2), newark.route(s, 0, H.deck)[2]] as [number, number, number, number, number]) }],
  });
  const slim: Close[] = [...york.sight!.close!, ...close(newark)];
  /** Distance on the map from the line between camera and locomotive to the nearest slim thing at its height, m */
  const free = (eye: Place, focus: Place) => Math.min(...slim.filter((c) => c.z < eye[2] + 0.5 && c.top > focus[2]).map(({ from, to, half }) => {
    let best = Infinity;
    for (let i = 0; i <= 16; i++) for (let k = 0; k <= 8; k++) {
      const [u, w] = [i / 16, k / 8];
      best = Math.min(best, Math.hypot(eye[0] + (focus[0] - eye[0]) * u - from[0] - (to[0] - from[0]) * w, eye[1] + (focus[1] - eye[1]) * u - from[1] - (to[1] - from[1]) * w));
    }
    return best - half;
  }));
  const stop = (way: Direction, name: string) => { const route = routeFor(file, way); return { route, s: route.data.stations.find((st) => st.name.startsWith(name))!.mark }; };

  it.each([['north', 'Newark Penn'], ['south', 'Newark Penn'], ['north', 'New York'], ['south', 'New York']] as [Direction, string][])('has a free view of the locomotive going %s, at %s', (way, name) => {
    const { route, s } = stop(way, name);
    for (const { eye, focus } of ride(route, sight, s, s + 0.1, 0.05)) expect(free([...eye], [...focus])).toBeGreaterThan(0.6);
  });

  it('changes sides once at most while dragging to and fro, and gently', () => {
    const { route, s } = stop('south', 'New York');
    let [last, step, jolt, changes]: number[] = [NaN, NaN, 0, 0];
    // Two seconds a sweep, all of it on the side where the columns stand.
    for (const { front, eye, focus } of ride(route, sight, s, s + 0.4, 0.05, {}, undefined, (f) => (Math.floor((f - s) / 0.1) % 2 ? 1 : -1))) {
      const on = route.position(front - HALF + 5);
      const l = Math.hypot(on.x - focus[0], on.y - focus[1]);
      const left = ((on.x - focus[0]) * (eye[1] - focus[1]) - (on.y - focus[1]) * (eye[0] - focus[0])) / l;
      if (left * last < 0) changes++;
      if (!Number.isNaN(step)) jolt = Math.max(jolt, Math.abs(left - last - step) * 60);
      [step, last] = [left - last, left];
    }
    expect(changes).toBeLessThanOrEqual(1);
    expect(jolt).toBeLessThan(1);
  });

  it.each([['south', 400, 620], ['north', -1020, -800]] as [Direction, number, number][])('takes the open side where a wall stands close on the other, going %s at New York', (way, from, to) => {
    const { route, s } = stop(way, 'New York');
    let least = Infinity;
    for (const { front, eye } of ride(route, sight, s + from - 200, s + to, 12)) {
      if (front > s + from) for (const { from: [ax, ay], to: [bx, by], half } of slim.filter((c) => c.half === 0)) {
        const t = Math.min(Math.max(((eye[0] - ax) * (bx - ax) + (eye[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0), 1);
        least = Math.min(least, Math.hypot(ax + (bx - ax) * t - eye[0], ay + (by - ay) * t - eye[1]) - half);
      }
    }
    expect(least).toBeGreaterThan(3);
  });

  it.each([['south', 'New York', 0, 1300, 1], ['north', 'New York', -1300, 0, 1], ['north', 'Newark Penn', 0, 250, 1], ['south', 'Newark Penn', -250, 0, 1]] as [Direction, string, number, number, number][])(
    'seldom changes sides while rolling %s at %s', (way, name, from, to, most) => {
      const { route, s } = stop(way, name);
      const faults: string[] = [];
      for (const [yaw, speed] of [[0.35, 10], [0.35, 16], [-0.35, 8], [1.4, 8], [2, 8], [2.8, 8], [2.8, 16]]) {
        let [changes, last] = [0, 0];
        for (const { front, eye, focus } of ride(route, sight, s + from, s + to, speed, { yaw })) {
          const on = route.position(front - HALF + 5);
          const left = ((on.x - focus[0]) * (eye[1] - focus[1]) - (on.y - focus[1]) * (eye[0] - focus[0])) / Math.hypot(on.x - focus[0], on.y - focus[1]);
          // Straight over the track it is on neither side.
          if (Math.abs(left) < 0.3) continue;
          if (left * last < 0) {
            changes++;
            // Before the buffers there is no reason left to.
            if (way === 'north' && name === 'New York' && front > s - 100) faults.push(`yaw ${yaw}, ${speed} m/s: at ${(front - s).toFixed(1)} m`);
          }
          last = left;
        }
        if (changes > most) faults.push(`yaw ${yaw}, ${speed} m/s: ${changes}`);
      }
      expect(faults).toEqual([]);
    });
});
