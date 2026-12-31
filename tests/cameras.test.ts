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

/** And of a view from further out, as a share of its distance, per second */
const THROWN = 0.08;

afterEach(() => { vi.unstubAllGlobals(); });

/** A view as the player sets it: how far round from behind the train, how far up, and how far away, m */
interface Look { yaw?: number; pitch?: number; distance?: number }

/** Run a train along part of a route at a steady speed and say where the chase camera is in every picture, 60 a second. `turn` is where the player drags and scrolls to another view, `drag` how far the pointer moves at each picture. */
function* ride(route: Route, sight: Sight, from: number, to: number, speed: number, first: Look = {}, turn?: { at: number; to: Look }, drag?: (front: number) => number) {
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
  for (let front = from; speed > 0 ? front < to : front > to; front += speed / 60, now += 1000 / 60) {
    if (turn && front >= turn.at) { set(turn.to); turn = undefined; }
    const train = { front, speed, length: 200, route } as unknown as Train;
    const view = {
      nose: () => ({ position: at(route, front), ahead: at(route, front + 30) }),
      centre: (v: THREE.Vector3) => v.copy(at(route, front - HALF)),
    } as unknown as TrainView;
    if (drag) hands.get('pointermove')!({ buttons: 1, movementX: drag(front), movementY: 0 });
    cameras.update(train, view, 0);
    const { x, y, z } = cameras.camera.position;
    const middle = route.position(front - HALF);
    // How far it has come down, from 0 to 1
    const { low } = cameras as unknown as { low: number };
    yield { front, low, eye: [x, -z, y] as const, focus: [middle.x, middle.y, middle.z + 2.5] as const };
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
  /** Only the steel, as buildings and road bridges move a view from far out in ways of their own */
  const bare = new Sight();
  for (const s of squares) bare.add({ buildings: [], decks: [], blocks: [], steel: s.steel });

  describe.each(['north', 'south'] as Direction[])(`chase camera in the steel bridges of ${name}, going %s`, (way) => {
    const route = routeFor(file, way);
    // Those the train runs through, rather than past. `locate` puts what it is given in order, so one bridge at a time.
    const through = bridges.map((b) => { const [from, to] = route.locate(b.ends.map(([x, y]) => [x, y])); return { b, from, to }; })
      .filter(({ b, from, to }) => { const p = route.position((from + to) / 2); return Math.abs(inside(b, [p.x, p.y, p.z]).left) < b.half; });

    it('goes through every bridge that the line does', () => {
      expect(through.map(({ b }) => b.kind).sort()).toEqual(['arch', 'arch', 'arch', 'lift']);
    });

    /** As fast as the line allows on a bridge, m/s */
    const limit = (at: number) => route.limitAt(at) * 0.44704;
    // The start of a trip, then further out and from other sides
    it.each([
      [{}, true], [{}, false], [{ distance: 60 }, true], [{ distance: 60, yaw: 1.4 }, true], [{ distance: 100, pitch: 0.1, yaw: 0.1 }, true], [{ distance: 100, yaw: 1.4 }, true], [{ distance: 110, yaw: -0.8 }, true],
      [{ distance: 100, yaw: 2.8 }, true],
    ] as [Look, boolean][])('stays between the sides and below the beams, and never jolts, seen from %j, at full speed: %s', (look, fast) => {
      for (const { b, from, to } of through) {
        const speed = fast ? limit((from + to) / 2) : 12;
        const clear = look.distance ? 260 : 200;
        let last: number[] | null = null;
        let step: number[] | null = null;
        let [jolt, seen] = [0, 0];
        for (const { front, eye, focus } of ride(route, look.distance ? bare : sight, from - clear, to + clear, speed, look)) {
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
          // A trip never sets off at full speed: the first second, in which the camera gathers it, does not count.
          if (now && step && front > from - clear + speed) jolt = Math.max(jolt, Math.hypot(...now.map((v, i) => v - step![i])) * 60);
          [last, step] = [beside, now];
        }
        expect(seen).toBeGreaterThan(0);
        // m/s from one picture to the next
        expect(jolt, `${b.kind}`).toBeLessThan(look.distance ? 1.6 * JOLT : JOLT);
      }
    }, 60_000);

    it('leaves an overview where the player put it', () => {
      for (const { from, to } of through) {
        for (const look of [{ distance: 200, pitch: 0.4 }, { distance: 400, pitch: 0.1 }, { distance: 400, pitch: 0.4, yaw: 1.4 }]) {
          for (const { front, eye, focus } of ride(route, bare, from - 100, to + 100, 30, look)) {
            expect(Math.hypot(...[0, 1, 2].map((i) => eye[i] - focus[i])), `${JSON.stringify(look)} at ${front.toFixed(0)}`).toBeGreaterThan(look.distance - 3);
          }
        }
      }
    }, 60_000);

    it('lets the player go up from among the arches, moving or stopped', () => {
      for (const { from, to } of through.filter(({ b }) => b.kind === 'arch')) {
        const middle = (from + to) / 2;
        for (const speed of [0.01, 20]) {
          let up = 0;
          for (const { eye, focus } of ride(route, bare, middle, middle + 4 * speed, speed, {}, { at: middle + speed, to: { pitch: 1.47, distance: 57 } })) up = eye[2] - focus[2];
          expect(up, `${speed} m/s`).toBeGreaterThan(50);
        }
      }
    });

    it('does not mind a steel bridge on another track', () => {
      const others = new Set(bridges.filter((b) => !through.some((t) => t.b === b)));
      expect(others.size).toBe(1);
      const without = new Sight();
      for (const s of squares) without.add({ buildings: [], decks: [], blocks: [], steel: s.steel?.filter((b) => !others.has(b)) });
      for (const b of others) {
        const [from, to] = route.locate(b.ends.map(([x, y]) => [x, y]));
        const look = { distance: 100, pitch: 0.4 };
        const plain = [...ride(route, without, from - 300, to + 400, 30, look)].map((p) => p.eye);
        expect([...ride(route, bare, from - 300, to + 400, 30, look)].map((p) => p.eye)).toEqual(plain);
      }
    });
  });
}

describe.each(REGIONS)('chase camera from further out at the road and foot bridges of $name', ({ id }) => {
  const { file, squares } = readRegion(id);
  // Buildings and rail bridges turn the view in a way of their own, and are slow to search.
  const sight = new Sight();
  for (const s of squares) sight.add({ ...s, buildings: [], decks: s.decks.filter((d) => d.kind !== 'rail') });

  it.each((['north', 'south'] as Direction[]).flatMap((way) => [[way, 60, 1.4], [way, 100, 1.4], [way, 100, -1.4]] as const))('is never thrown about all along the line, going %s, %s m away and turned by %s', (way, distance, yaw) => {
    const route = routeFor(file, way);
    let [last, step]: (number[] | null)[] = [null, null];
    const faults: string[] = [];
    // 45 m/s is 100 mph, more than the line allows in most places.
    for (const { front, eye, focus } of ride(route, sight, 60, route.length - 20, 45, { distance, yaw })) {
      const beside = [0, 1, 2].map((i) => eye[i] - focus[i]);
      const now: number[] | null = last && beside.map((v, i) => v - last![i]);
      const jolt = now && step ? Math.hypot(...now.map((v, i) => v - step![i])) * 60 : 0;
      // A bridge that comes in all at once would set the camera going by a quarter of its way a second, from one picture to the next; before #179 by three times all of it.
      if (jolt > distance * THROWN && front > 105) faults.push(`${front.toFixed(0)}: ${jolt.toFixed(1)} m/s`);
      [last, step] = [beside, now];
    }
    expect(faults).toEqual([]);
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

/** Those of many things within 60 m of a place, looked for again only when it has moved by 20 m */
function nearby<T>(all: T[], spot: (t: T) => readonly number[]) {
  let [at, some]: [readonly number[], T[]] = [[Infinity, Infinity], []];
  return (x: number, y: number) => {
    if (!(Math.hypot(at[0] - x, at[1] - y) < 20)) [at, some] = [[x, y], all.filter((t) => { const [u, v] = spot(t); return Math.hypot(u - x, v - y) < 80; })];
    return some;
  };
}

/** Half the opening of a tunnel this far above the rails, as a share of that at the rails, by its shape in tunnels.ts */
const arched = (up: number) => (up > 3.9 ? Math.sqrt(Math.max(1 - ((up - 3.9) / 3.3) ** 2, 0)) : 1);
/** The corners of the picture reach about 0.4 m to the side of the camera: nothing may come nearer, m */
const CORNER = 0.5;

describe.each(REGIONS)('low chase camera on the way through $name', ({ id }) => {
  const { file, line, squares } = readRegion(id);
  const york = id === 'new-jersey' ? make({ file, line } as Parameters<typeof make>[0]) : null;
  const newark = york && new Frame({ file, line });
  const sight = new Sight();
  for (const s of squares) sight.add({ ...s, buildings: [] }, york?.ceiling);
  if (york) sight.add(york.sight!);
  if (newark) {
    const across = Array.from({ length: 31 }, (_, i) => -215 + i * 11);
    sight.add({
      buildings: [], blocks: [], close: close(newark),
      decks: [{ kind: 'road', depth: H.deck - H.beam, sections: across.map((s) => [...newark.route(s, WEST(s), 0).slice(0, 2), ...newark.route(s, EAST(s), 0).slice(0, 2), newark.route(s, 0, H.deck)[2]] as [number, number, number, number, number]) }],
    });
  }
  const slim = [...(york?.sight?.close ?? []), ...(newark ? close(newark) : [])];
  const bores = squares.flatMap((s) => s.tunnels).filter((t) => !t.hall).flatMap((t) => t.sections.slice(1).map((b, i) => [t.sections[i], b]));

  const [slimNear, boresNear] = [nearby(slim, (c) => c.from), nearby(bores, ([a]) => a)];

  /** Room between a place and the nearest column, girder or board at its height, m */
  const toColumn = ([x, y, z]: Place) => Math.min(Infinity, ...slimNear(x, y).filter((c) => Math.abs(c.from[0] - x) < 15 && Math.abs(c.from[1] - y) < 15 && c.z < z + 0.4 && c.top > z - 0.4).map((c) => {
    const [dx, dy] = [c.to[0] - c.from[0], c.to[1] - c.from[1]];
    const t = Math.min(Math.max(((x - c.from[0]) * dx + (y - c.from[1]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
    return Math.hypot(c.from[0] + dx * t - x, c.from[1] + dy * t - y) - c.half;
  }));
  /** Room between a place in a tunnel and its wall, m */
  const toWall = ([x, y, z]: Place) => {
    for (const [a, b] of boresNear(x, y)) {
      const [mx, my, nx, ny] = [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
      if (Math.abs(mx - x) > 40 || Math.abs(my - y) > 40) continue;
      const l = Math.hypot(nx - mx, ny - my);
      const u = ((x - mx) * (nx - mx) + (y - my) * (ny - my)) / l;
      const v = Math.abs((x - mx) * (ny - my) - (y - my) * (nx - mx)) / l;
      const half = Math.hypot(a[0] - a[2], a[1] - a[3]) / 2;
      if (u > -0.3 && u < l + 0.3 && v < half + 1 && z < a[4] + 7.2) return half * arched(z - a[4]) - v;
    }
    return Infinity;
  };

  const rides = (['north', 'south'] as Direction[]).flatMap((way) => {
    const route = routeFor(file, way);
    const main = file.tracks[file.main];
    const mouths = line.tunnels.flat().map((s) => Math.round(s / file.step)).filter((i) => i * file.step < route.length - 20 && i < main.x.length)
      .map((i) => route.locate([[main.x[i], main.y[i]]])[0]).map((s) => ['a tunnel mouth', s - 200, s + 200] as const);
    const halt = (name: string) => route.data.stations.find((st) => st.name.startsWith(name))!.mark;
    const stations = york ? [['Newark Penn', halt('Newark Penn') - 350, halt('Newark Penn') + 350], ['New York Penn', ...(way === 'north' ? [halt('New York') - 1300, halt('New York')] : [halt('New York'), halt('New York') + 1300])]] as const : [];
    return [...stations, ...mouths].flatMap(([name, from, to]) => [1, -1].map((sign) => ({ way, name, route, from: Math.max(from, 40), to: Math.min(to, route.length - 5), sign, does: sign > 0 ? 'running' : 'backing up' })));
  });

  if (!rides.length) return it('has no tunnels and no stations made by hand', () => { expect(line.tunnels).toEqual([]); });
  it.each(rides)('keeps clear of columns and walls, $does $way at $name, $from to $to', ({ name, route, from, to, sign }) => {
    for (const speed of [5, Math.max(route.limitAt((from + to) / 2) * 0.44704, 8)]) {
      for (const yaw of name === 'a tunnel mouth' ? [0.35, -0.35] : [0.35, -0.35, 2.8]) {
        let [last, step]: (number[] | null)[] = [null, null];
        for (const { front, low, eye, focus } of ride(route, sight, sign > 0 ? from : to, sign > 0 ? to : from, sign * speed, { yaw })) {
          const where = `yaw ${yaw}, ${speed.toFixed(0)} m/s, ${front.toFixed(0)}`;
          expect(toColumn([...eye]), `column, ${where}`).toBeGreaterThan(CORNER);
          expect(toWall([...eye]), `wall, ${where}`).toBeGreaterThan(CORNER);
          // On its way up or down it moves with the view of the player, which the bridges above are about.
          if (low < 1) { [last, step] = [null, null]; continue; }
          const beside = [0, 1, 2].map((i) => eye[i] - focus[i]);
          const now: number[] | null = last && beside.map((v, i) => v - last![i]);
          if (now && step) expect(Math.hypot(...now.map((v, i) => v - step![i])) * 60, `jolt, ${where}`).toBeLessThan(1.6 * JOLT);
          [last, step] = [beside, now];
        }
      }
    }
  }, 60_000);
});
