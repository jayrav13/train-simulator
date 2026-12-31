import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { Cameras } from '../src/render/cameras';
import { Frame } from '../src/render/landmarks/newark-penn/frame';
import { close, EAST, H, WEST } from '../src/render/landmarks/newark-penn/plan';
import { make } from '../src/render/landmarks/new-york-penn';
import { Sight, type Close, type Place } from '../src/render/sight';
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
function* ride(route: Route, sight: Sight, from: number, to: number, speed: number, drag?: (front: number) => number) {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const hands = new Map<string, (e: unknown) => void>();
  const el = { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f) };
  const cameras = new Cameras(new THREE.PerspectiveCamera(), el as unknown as HTMLElement);
  cameras.begin([], sight, () => Infinity);
  for (let front = from; front < to; front += speed / 60, now += 1000 / 60) {
    const train = { front, speed, length: 200, route } as unknown as Train;
    const view = {
      nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }),
      centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)),
    } as unknown as TrainView;
    if (drag) hands.get('pointermove')!({ buttons: 1, movementX: drag(front), movementY: 0 });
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
    for (const { front, eye, focus } of ride(route, sight, s, s + 0.4, 0.05, (f) => (Math.floor((f - s) / 0.1) % 2 ? 1 : -1))) {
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

  it.each([['south', 'New York', 0, 500, 3], ['north', 'New York', -500, 0, 3], ['north', 'Newark Penn', 0, 250, 1], ['south', 'Newark Penn', -250, 0, 1]] as [Direction, string, number, number, number][])(
    'seldom changes sides while rolling %s at %s', (way, name, from, to, most) => {
      const { route, s } = stop(way, name);
      let [changes, last] = [0, 0];
      for (const { front, eye, focus } of ride(route, sight, s + from, s + to, 10)) {
        const on = route.position(front - HALF + 5);
        const left = (on.x - focus[0]) * (eye[1] - focus[1]) - (on.y - focus[1]) * (eye[0] - focus[0]);
        if (left * last < 0) changes++;
        last = left;
      }
      expect(changes).toBeLessThanOrEqual(most);
    });
});
