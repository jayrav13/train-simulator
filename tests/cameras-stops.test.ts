import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { Cameras } from '../src/render/cameras';
import { catenary } from '../src/render/catenary';
import { without } from '../src/render/landmarks';
import { make } from '../src/render/landmarks/new-york-penn';
import { make as makeMetropark } from '../src/render/landmarks/metropark';
import { make as makeDiridon } from '../src/render/landmarks/san-jose-diridon';
import { poleBefore, sees, Sight, type Orbit } from '../src/render/sight';
import { Tracks } from '../src/render/signal-place';
import { at, type TrainView } from '../src/render/train-view';
import { routeFor, type Direction } from '../src/route-file';
import type { Train } from '../src/sim/train';
import { HALF } from './ride';
import { readRegion } from './world';

afterEach(() => { vi.unstubAllGlobals(); });

describe.each(REGIONS)('cameras at every stop of $name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const york = id === 'new-jersey' ? make({ file, line } as Parameters<typeof make>[0]) : null;
  const diridon = id === 'bay-area' ? makeDiridon({ file, line } as Parameters<typeof makeDiridon>[0]) : null;
  const metropark = york && makeMetropark({ file, line } as Parameters<typeof makeMetropark>[0]);
  /** The one whose own poles and bridges stand in place of the map's */
  const own = diridon ?? metropark;
  const sight = new Sight();
  for (const s of squares) sight.add(own ? without(s, [own]) : s, york?.ceiling);
  if (york) sight.add(york.sight!);
  if (own) sight.add(own.sight!);
  const tracks = new Tracks([...Object.values(file.tracks), ...line.sides]);
  const poles = [...catenary({ file, line }, own?.roofs).poles, ...(own?.poles ?? [])];

  /** A camera beside a train, and a step to the next picture with the train somewhere at some speed */
  function beside(way: Direction) {
    let now = 1000;
    vi.stubGlobal('performance', { now: () => now });
    const route = routeFor(file, way);
    const hands = new Map<string, (e: unknown) => void>();
    const cameras = new Cameras(new THREE.PerspectiveCamera(), { addEventListener: (name: string, f: (e: unknown) => void) => hands.set(name, f) } as unknown as HTMLElement);
    cameras.begin(route.locate(line.supports.map(([, x, y]) => [x, y])), sight, (x, y) => tracks.away(x, y), poles);
    const step = (front: number, speed: number) => {
      now += 1000 / 60;
      const view = { loco: new THREE.Object3D(), nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }), centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)) } as unknown as TrainView;
      cameras.update({ front, speed, length: 200, route } as unknown as Train, view, 0);
      const { x, y, z } = cameras.camera.position;
      return [x, -z, y] as [number, number, number];
    };
    return { route, cameras, hands, step };
  }

  // In parts, as all of New Jersey in one test takes longer than a test may on a slow computer
  const PARTS = [0, 1, 2, 3];
  it.each(PARTS.flatMap((part) => [['north', part], ['south', part]] as [Direction, number][]))('camera 3 shows the locomotive going %s, chosen there or before, part %i', (way, part) => {
    const faults: string[] = [];
    const { stations, signals } = routeFor(file, way).data;
    // A signal holds a train a little before it.
    const held = signals.map((g) => ({ name: `signal at ${g.s.toFixed(0)}`, mark: g.s - 15 })).filter(({ mark }) => mark > 30);
    for (const { name, mark } of [...stations, ...held].filter((_, i) => i % PARTS.length === part)) {
      for (const from of [mark, Math.max(mark - 1500, 60)]) {
        const { route, cameras, step } = beside(way);
        cameras.mode = 'trackside';
        for (let s = from; s < mark; s += 20) step(s, 20);
        const eye = step(mark, 0);
        const train = route.position(mark - HALF);
        const far = Math.hypot(eye[0] - train.x, eye[1] - train.y);
        // Written so that NaN is a fault as well
        if (!(far < 320) || !sees(sight, route, eye, mark)) faults.push(`${name}, from ${from.toFixed(0)}: ${far.toFixed(0)} m`);
      }
    }
    expect(faults).toEqual([]);
  });

  it.each(['north', 'south'] as Direction[])('camera 3 looks again at a train that came to a stand while another camera was on, going %s', (way) => {
    const faults: string[] = [];
    const { stations } = routeFor(file, way).data;
    for (const { name, mark } of stations) {
      const { route, cameras, step } = beside(way);
      // Chosen for a stand a little way back, near enough for the place to be kept
      for (const back of [250, 180, 120]) {
        if (mark - back < 60) continue;
        cameras.begin(route.locate(line.supports.map(([, x, y]) => [x, y])), sight, (x, y) => tracks.away(x, y), poles);
        cameras.mode = 'trackside';
        step(mark - back, 0);
        cameras.mode = 'front';
        for (let s = mark - back; s < mark; s += 20) step(s, 20);
        cameras.mode = 'trackside';
        if (!sees(sight, route, step(mark, 0), mark)) faults.push(`${name}, from ${back} m before`);
      }
    }
    expect(faults).toEqual([]);
  });

  it.each(['north', 'south'] as Direction[])('camera 1 turns a little aside for a pole once the train stands, going %s, and back as it leaves', (way) => {
    const [turned, left]: string[][] = [[], []];
    const faults: string[] = [];
    for (const { name, mark } of routeFor(file, way).data.stations) {
      const { route, cameras, step } = beside(way);
      const inner = cameras as unknown as { aside: Orbit; low: number; target: object; wanted: object; shown: { yaw: number; pitch: number; distance: number } };
      for (let s = Math.max(mark - 60, 20); s < mark; s += 5 / 60) step(s, 5);
      if (inner.aside.yaw || inner.aside.pitch || inner.aside.distance) faults.push(`${name}: turned while moving`);
      let last = 0;
      for (let i = 0; i < 480; i++) {
        step(mark, 0);
        // 0.1 rad a second at 38 m is a walking pace.
        if (Math.abs(inner.aside.yaw - last) * 60 > 0.2) faults.push(`${name}: turned at ${(Math.abs(inner.aside.yaw - last) * 60).toFixed(2)} rad/s`);
        last = inner.aside.yaw;
      }
      if (Math.abs(last) > 0.33) faults.push(`${name}: turned by ${last.toFixed(2)}`);
      if (inner.low > 0.6) continue;
      const p = route.position(mark - HALF);
      // Neither a building nor the roof over a platform is in front of the locomotive.
      const eye = step(mark, 0);
      if (![-6, 0, 6].every((d) => { const q = route.position(mark - HALF + d); return sight.clear([q.x, q.y, q.z + 2.5], eye, false); })) faults.push(`${name}: hidden`);
      if (Math.abs(last) > 0.01) turned.push(name);
      if (poleBefore(poles, [p.x, p.y, p.z + 2.5], step(mark, 0))) left.push(name);
      for (let i = 0; i < 360; i++) step(Math.min(mark + i / 12, route.length), 5);
      if (Math.abs(inner.aside.yaw) > 0.01 || Math.abs(inner.aside.distance) > 0.5) faults.push(`${name}: still turned as it leaves`);
      if (!turned.includes(name)) continue;

      // At the start of a trip it is there at once. The player's own view stays, and starts from what is seen.
      const trip = beside(way);
      const mine = trip.cameras as unknown as typeof inner;
      for (let i = 0; i < 60; i++) trip.step(mark, 0);
      if (Math.abs(mine.aside.yaw - last) > 0.01) faults.push(`${name}: ${mine.aside.yaw.toFixed(2)} at the start, not ${last.toFixed(2)}`);
      // Back from another camera it is there in the first picture.
      const there = trip.step(mark, 0);
      trip.cameras.mode = 'front';
      trip.step(mark, 0);
      trip.cameras.mode = 'chase';
      const jump = Math.hypot(...trip.step(mark, 0).map((v, i) => v - there[i]));
      if (jump > 0.3) faults.push(`${name}: ${jump.toFixed(1)} m off when coming back`);
      const own = mine.target === mine.wanted;
      const seen = mine.shown.yaw + mine.aside.yaw;
      trip.hands.get('pointermove')!({ buttons: 1, movementX: 2, movementY: 0 });
      const moved = Math.hypot(...trip.step(mark, 0).map((v, i) => v - there[i]));
      if (moved > 1) faults.push(`${name}: jumps ${moved.toFixed(1)} m under the player's hand`);
      // Where a building holds another view, the player's own is not the one seen.
      if (!own) continue;
      for (let i = 0; i < 120; i++) trip.step(mark, 0);
      if (mine.aside.yaw !== 0 || Math.abs(mine.shown.yaw - seen) > 0.011) faults.push(`${name}: turned from the player's view`);
    }
    expect(faults).toEqual([]);
    // Going south in New Jersey the only pole was at Metuchen, where the roof now sends the view to the other side.
    if (!(id === 'new-jersey' && way === 'south')) expect(turned.length).toBeGreaterThan(0);
    // Where poles stand on both sides, or a building, the view stays as it is. San Jose going north is one: the pole is behind the locomotive there, and hides nothing.
    expect(left.filter((name) => !(way === 'north' && name === 'San Jose Diridon')).length, left.join(', ')).toBeLessThan(3);
  });
});
