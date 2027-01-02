import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { choices, type Journey } from '../src/network';
import { prepare, REGIONS } from '../src/regions';
import { EYES, NOSE } from '../src/render/cameras';
import { CONTACT } from '../src/render/catenary';
import { landmarks, without } from '../src/render/landmarks';
import type { Look as SanFrancisco } from '../src/render/landmarks/san-francisco/look';
import { Site as FourthStreet } from '../src/render/landmarks/san-francisco/site';
import { wires as sanFrancisco } from '../src/render/landmarks/san-francisco/wires';
import type { Look as Diridon } from '../src/render/landmarks/san-jose-diridon/look';
import { Site as DiridonSite } from '../src/render/landmarks/san-jose-diridon/site';
import { wires as sanJose } from '../src/render/landmarks/san-jose-diridon/wires';
import type { TrainModels, VehicleModel } from '../src/render/models';
import { APART, berths, choose, keyOf, lowered, ParkedView, placeOn, solids, type Standing } from '../src/render/parked';
import { sees, Sight, trackside, type Place } from '../src/render/sight';
import { beside, placeSignal, Tracks } from '../src/render/signal-place';
import { wayOf, type Rails } from '../src/route-file';
import { buriedIn } from '../src/render/tunnels';
import type { Route } from '../src/sim/route';
import { ACS64, AMFLEET } from '../src/sim/config';
import { JOLT, ride } from './ride';
import { readRegion } from './world';

afterEach(() => { vi.unstubAllGlobals(); });

/** The terminals where trains stand, and on which tracks at most */
const PLACES = [
  { id: 'bay-area', station: 'san-francisco', tracks: ['1', '2', '3', '4', '7', '8', '9', '10', '11', '12'] },
  { id: 'bay-area', station: 'san-jose-diridon', tracks: ['5', '6', '7', '8', '9'] },
  { id: 'new-jersey', station: 'new-york-penn', tracks: ['5', '6', '7', '8', '9', '11', '13', '14', '16'] },
];
/** Far more than a camera looks from a train within 800 m of the mark, m */
const NEAR = 1500;
/** Half the width of a train, m */
const SIDE = 1.6;

const spot = (rails: Rails, at: [number, number]) => Math.min(...rails.x.slice(1).map((x, i) => {
  const [dx, dy] = [x - rails.x[i], rails.y[i + 1] - rails.y[i]];
  const u = Math.min(Math.max(((at[0] - rails.x[i]) * dx + (at[1] - rails.y[i]) * dy) / (dx * dx + dy * dy || 1), 0), 1);
  return Math.hypot(rails.x[i] + dx * u - at[0], rails.y[i] + dy * u - at[1]);
}));

/** What the cameras look past at each station */
const sights = new Map<string, Sight>();
/** What is built of a region, once for all tests */
const built = new Map<string, Promise<Awaited<ReturnType<typeof build>>>>();
async function build(id: string) {
  const region = readRegion(id);
  const special = await landmarks({ region: id, ...region } as unknown as Parameters<typeof landmarks>[0]);
  const ceiling = (t: Parameters<NonNullable<(typeof special)[number]['ceiling']>>[0]) => special.reduce<number | undefined>((h, l) => h ?? l.ceiling?.(t), undefined);
  /** What stands within `NEAR` of a place: a camera looks no further, and each of its looks goes through all there is */
  const sightAt = ([x, y]: [number, number]) => {
    const sight = new Sight();
    for (const s of region.squares) {
      const some = [...s.buildings, ...s.platforms].flatMap((b) => b.p).concat(s.decks.flatMap((d) => d.sections.map(([a, b]): [number, number] => [a, b])), s.blocks.map(([a, b]): [number, number] => [a, b]), s.tunnels.flatMap((t) => t.sections.map(([a, b]): [number, number] => [a, b])), (s.steel ?? []).flatMap((t) => t.ends.map(([a, b]): [number, number] => [a, b])));
      if (some.some(([a, b]) => Math.hypot(a - x, b - y) < NEAR)) sight.add({ ...without(s, special), tunnels: s.tunnels }, ceiling);
    }
    for (const l of special) if (l.sight) sight.add(l.sight);
    return sight;
  };
  return { ...region, sightAt, special: special.filter((l) => l.parked).map((l) => ({ how: l.parked!, berths: berths(region, l.parked!.stands) })) };
}
const get = (id: string) => { if (!built.has(id)) built.set(id, build(id)); return built.get(id)!; };

describe.each(PLACES)('trains standing at $station', ({ id, station, tracks }) => {
  const region = REGIONS.find((r) => r.id === id)!;
  /** All trips that begin or end here */
  const journeys = choices(region).map((s) => s.id).filter((s) => s !== station)
    .flatMap((other) => (['local', 'express', 'open'] as const).flatMap((pattern): Journey[] => [{ region: id, from: other, to: station, pattern }, { region: id, from: station, to: other, pattern }]));

  const all = async () => {
    const data = await get(id);
    const index = data.special.findIndex((s) => s.berths.some((b) => tracks.includes(b.track) && Math.hypot(b.to[0] - at(data)[0], b.to[1] - at(data)[1]) < 900));
    const place = data.special[index];
    if (!sights.has(station)) sights.set(station, data.sightAt(at(data)));
    return { ...data, place, sight: sights.get(station)!, trips: journeys.map((journey) => {
      const { route, trip, direction } = prepare(data.file, journey);
      return { journey, route, direction, arrives: journey.to === station, trains: choose(place.how, place.berths, `${index} ${keyOf(trip)}`) };
    }) };
  };
  /** Where our own train stops there */
  const at = ({ file }: Awaited<ReturnType<typeof get>>): [number, number] => {
    const { route } = prepare(file, journeys[0]);
    const p = route.position(route.data.stations.find((s) => s.id === station)!.mark);
    return [p.x, p.y];
  };
  const name = ({ from, to, pattern }: Journey) => `${from} to ${to}, ${pattern}`;
  /** Both ends and the middle of each vehicle */
  const points = (t: Standing) => t.cars.flatMap(({ s, loco }) => [-0.5, 0, 0.5].map((k) => placeOn(t.berth, s + k * (loco ? ACS64 : AMFLEET).length)));

  /** The way in or out, and the part of it near standing trains: camera 1 minds what comes in the next 150 m, and further from all of them it goes as without them */
  const stretch = (route: Route, mark: number, arrives: boolean, trains: Standing[]) => {
    const [from, to] = arrives ? [Math.max(mark - 500, 30), mark] : [mark, Math.min(mark + 500, route.length - 1)];
    const all = trains.flatMap(points);
    const beside = Array.from({ length: Math.ceil((to - from) / 5) + 1 }, (_, i) => Math.min(from + 5 * i, to))
      .filter((s) => { const p = route.position(s); return all.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < 200); });
    return { from, to, beside };
  };

  it('has rails for them that none of our trains uses, on any trip and either way', async () => {
    const { file, place } = await all();
    expect(place.berths.map((b) => b.track).sort((a, b) => Number(a) - Number(b))).toEqual(tracks);
    const own = [...Object.values(file.tracks), wayOf(file, 'north'), wayOf(file, 'south')];
    for (const b of place.berths) {
      expect(own).not.toContain(b.rails);
      const [from, to] = b.s;
      for (let k = 0; k <= 40; k++) {
        const [x, y] = placeOn(b, from + ((to - from) * k) / 40);
        for (const t of own) expect(spot(t, [x, y]), `track ${b.track}`).toBeGreaterThan(APART - 0.1);
      }
    }
  });

  it('chooses a few of them for each trip, always the same ones, and leaves a platform empty', async () => {
    const { place, trips } = await all();
    const seen = new Set<string>();
    const often = new Map<string, number>();
    for (const { journey, trains } of trips) {
      const { trip } = prepare((await get(id)).file, journey);
      expect(choose(place.how, place.berths, `${(await get(id)).special.indexOf(place)} ${keyOf(trip)}`)).toEqual(trains);
      expect(trains.length, name(journey)).toBeGreaterThanOrEqual(place.how.trains[0]);
      expect(trains.length, name(journey)).toBeLessThanOrEqual(place.how.trains[1]);
      const used = new Set(trains.map((t) => t.berth.platform));
      expect(used.size).toBeLessThan(new Set(place.berths.map((b) => b.platform)).size);
      seen.add(trains.map((t) => `${t.berth.track} ${t.cars.length} ${t.cars[0].way}`).sort().join());
      for (const t of trains) often.set(t.berth.track, (often.get(t.berth.track) ?? 0) + 1);
    }
    expect(seen.size).toBeGreaterThan(trips.length * 0.7);
    // Each track has one now and then, and none nearly always.
    for (const t of tracks) expect((often.get(t) ?? 0) / trips.length, `track ${t}`).toBeGreaterThan(0.05);
    for (const t of tracks) expect((often.get(t) ?? 0) / trips.length, `track ${t}`).toBeLessThan(0.85);
  });

  it('stands them whole beside their platform, on the rails, and apart from each other', async () => {
    const { trips } = await all();
    for (const { journey, trains } of trips) {
      for (const t of trains) {
        const [lo, hi] = [Math.min(...t.berth.s), Math.max(...t.berth.s)];
        for (const { s, loco } of t.cars) {
          const half = (loco ? ACS64 : AMFLEET).length / 2;
          expect(s - half, name(journey)).toBeGreaterThan(lo - 0.01);
          expect(s + half, name(journey)).toBeLessThan(hi + 0.01);
        }
        for (const [x, y, z] of points(t)) {
          expect(spot(t.berth.rails, [x, y])).toBeLessThan(0.01);
          expect(Math.min(...t.berth.rails.z)).toBeLessThanOrEqual(z + 1e-6);
          expect(Math.max(...t.berth.rails.z)).toBeGreaterThanOrEqual(z - 1e-6);
        }
      }
      trains.forEach((t, i) => trains.slice(0, i).forEach((o) => {
        for (const p of points(t)) for (const q of points(o)) expect(Math.hypot(p[0] - q[0], p[1] - q[1]), `${t.berth.track} and ${o.berth.track}, ${name(journey)}`).toBeGreaterThan(2 * SIDE + 0.15);
      }));
    }
  });

  it('has its pantograph up only where a wire lies on it, by the wires that are drawn', async () => {
    const { file, line, place } = await all();
    /** Stands in for the colours, which are not looked at */
    const look = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() });
    const material = new THREE.ShaderMaterial();
    const made = station === 'san-francisco' ? [...sanFrancisco(new FourthStreet({ file, line }), look as SanFrancisco, line, material)]
      : station === 'san-jose-diridon' ? [...sanJose(new DiridonSite({ file, line }), look as Diridon, line, material)] : [];
    const pieces: [THREE.Vector3, THREE.Vector3][] = [];
    for (const m of made) {
      if (!(m instanceof THREE.Mesh) || !m.geometry.attributes.along) continue;
      const { position, edge } = m.geometry.attributes as Record<string, THREE.BufferAttribute>;
      // Four points for each piece. The wire that trains touch is the one this thick.
      for (let i = 0; i < position.count; i += 4) if (Math.abs(edge.getY(i) - 0.011) < 1e-6) pieces.push([0, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, i + k).add(m.position)) as [THREE.Vector3, THREE.Vector3]);
    }
    const faults = new Set<string>();
    const count = { up: 0, down: 0 };
    const near = new THREE.Vector3();
    const index = (await get(id)).special.indexOf(place);
    // Every trip of the region, as they stand there also when one only passes
    const stations = choices(region).map((s) => s.id);
    const every = stations.flatMap((from) => stations.filter((to) => to !== from).flatMap((to) => (['local', 'express', 'open'] as const).map((pattern): Journey => ({ region: id, from, to, pattern }))));
    for (const journey of every) for (const { berth, cars: [loco], down } of choose(place.how, place.berths, `${index} ${keyOf(prepare(file, journey).trip)}`)) {
      count[down ? 'down' : 'up']++;
      const [x, y, z] = placeOn(berth, loco.s - loco.way * 4.56);
      const head = new THREE.Vector3(x, z + CONTACT, -y);
      // Right at the limit either will do.
      const [side, high] = down ? [0.55, 0.05] : [0.65, 0.07];
      const on = pieces.some(([a, b]) => {
        new THREE.Line3(a, b).closestPointToPoint(head, true, near);
        return Math.hypot(near.x - head.x, near.z - head.z) < side && Math.abs(near.y - head.y) < high;
      });
      if (on === down) faults.add(`${down ? 'down below a wire' : 'up without one'} on ${berth.track}, ${name(journey)}`);
    }
    expect([...faults]).toEqual([]);
    // All of them at San Francisco, and none below ground
    expect([count.up > 0, count.down > 0]).toEqual({ 'san-francisco': [true, false], 'san-jose-diridon': [true, true], 'new-york-penn': [false, true] }[station]);
  });

  it('hides neither a signal nor the mark nor the platform from the driver', async () => {
    const { file, line, trips } = await all();
    const tracksNear = new Tracks([...Object.values(file.tracks), ...line.sides]);
    const faults = new Set<string>();
    const buried = buriedIn({ file, line });
    /** Where the lights of each signal are, looked up once for each way, as that takes long */
    const lights = new Map<string, { s: number; at: Place }[]>();
    for (const { journey, route, direction, trains } of trips) {
      const { mark, platform } = route.data.stations.find((s) => s.id === station)!;
      if (!lights.has(direction)) {
        lights.set(direction, route.data.signals.filter((g) => g.kind !== 'end' && g.s > mark - 1200 && g.s < mark + 1000)
          .map((g) => {
            const p = route.position(g.s);
            const inside = buried(p.x, p.y);
            const { head, post, low } = placeSignal(route, tracksNear, g.s, inside);
            // As high as in signals-view.ts
            return { s: g.s, at: [...beside(route, g.s, head), p.z + (head !== post ? 6.2 : low ? 0.55 : inside ? 2.9 : 4.6)] };
          }));
      }
      const sight = new Sight();
      // To the roof, and as wide as they are
      sight.add({
        buildings: solids(trains).close!.map(({ from: [ax, ay], to: [bx, by], half, z, top }) => {
          const l = Math.hypot(bx - ax, by - ay);
          const [u, v] = [((by - ay) / l) * half, ((ax - bx) / l) * half];
          return { p: [[ax + u, ay + v], [bx + u, by + v], [bx - u, by - v], [ax - u, ay - v]] as [number, number][], z, top };
        }), decks: [], blocks: [],
      });
      for (let s = Math.max(mark - 1200, 0); s < Math.min(mark + 600, route.length - 31); s += 15) {
        const p = route.position(s + NOSE);
        const eye: Place = [p.x, p.y, p.z + EYES];
        const sure = (to: Place, what: string) => { if (!sight.clear(eye, to)) faults.add(`${what} from ${(s - mark).toFixed(0)}, ${name(journey)}`); };
        for (const g of lights.get(direction)!) {
          // Further off, at San Jose, one lies behind the bend. Trains are slow there, and the cab shows it as well.
          if (g.s < s + 5 || g.s > s + 400) continue;
          sure(g.at, `signal at ${g.s.toFixed(0)}`);
        }
        if (s < mark) {
          const m = route.position(mark);
          // On a curve a train beside the track hides what lies behind the bend, as it would in life: from 250 m on all of it must show.
          if (mark - s < 250) sure([m.x, m.y, m.z + 1], 'mark');
          sure([m.x, m.y, m.z + 8], 'arrow over the mark');
          if (mark - s < 250) for (const side of [-1, 1]) for (const along of [0.1, 0.5, 0.9]) {
            const on = platform[0] + (platform[1] - platform[0]) * along;
            if (on > s + 5 && on < route.length) sure([...beside(route, on, side * 1.7), route.position(on).z + 1.3], 'platform');
          }
        }
      }
    }
    expect([...faults]).toEqual([]);
  });

  it('keeps camera 1 as calm as without them, and out of them', async () => {
    const { sight, trips } = await all();
    const faults: string[] = [];
    const done = new Set<string>();
    /** How much the speed of the camera beside the train changes at each picture of a ride, m/s */
    const jolts = (p: { front: number; eye: readonly number[]; focus: readonly number[] }[]) => {
      const out: { front: number; by: number }[] = [];
      let last: number[] = [];
      for (let i = 1; i < p.length; i++) {
        const v = [0, 1, 2].map((k) => (p[i].eye[k] - p[i].focus[k] - p[i - 1].eye[k] + p[i - 1].focus[k]) * 60);
        if (i > 1) out.push({ front: p[i].front, by: Math.hypot(...v.map((a, k) => a - last[k])) });
        last = v;
      }
      return out;
    };
    /** Those without standing trains, once for each way and view */
    const bare = new Map<string, ReturnType<typeof jolts>>();
    for (const { journey, route, direction, arrives, trains } of trips) {
      const key = `${arrives} ${trains.map((t) => t.berth.track).sort().join()}`;
      if (done.has(key)) continue;
      done.add(key);
      if (done.size > 10) break;
      const { mark } = route.data.stations.find((s) => s.id === station)!;
      const { from, to, beside } = stretch(route, mark, arrives, trains);
      if (!beside.length) continue;
      for (const look of [{}, { yaw: -0.35 }]) {
        const run = (a: number, b: number) => [...ride(route, sight, a, b, 8, look)];
        const way = `${direction} ${arrives} ${JSON.stringify(look)}`;
        if (!bare.has(way)) bare.set(way, jolts(run(from, to)));
        const own = solids(trains);
        sight.add(own);
        const full = run(beside[0], beside.at(-1)!);
        for (const { eye, front } of full) if (sight.filled([...eye] as Place)) { faults.push(`in a train at ${(front - mark).toFixed(0)}, ${name(journey)}`); break; }
        sight.remove(own);
        const most = (some: ReturnType<typeof jolts>) => Math.max(...some.map(({ by }) => by));
        const [now, before] = [most(jolts(full)), most(bare.get(way)!)];
        if (now > Math.max(before, JOLT) + 0.01) faults.push(`jolt ${now.toFixed(2)}, without ${before.toFixed(2)}, ${name(journey)} ${JSON.stringify(look)}`);
      }
    }
    expect(faults).toEqual([]);
  });

  // From the usual views camera 1 is above them. Low at the side it would ride along inside one, if it did not know of them.
  it('does not let camera 1 stay in one from low at the side', async () => {
    const { sight, trips } = await all();
    const faults: string[] = [];
    const done = new Set<string>();
    for (const { journey, route, arrives, trains } of trips) {
      const key = `${arrives} ${trains.map((t) => t.berth.track).sort().join()}`;
      if (done.has(key)) continue;
      done.add(key);
      if (done.size > 6) break;
      const { beside } = stretch(route, route.data.stations.find((s) => s.id === station)!.mark, arrives, trains);
      if (!beside.length) continue;
      const own = solids(trains);
      sight.add(own);
      for (const yaw of [1.2, -1.2]) {
        const inside = [...ride(route, sight, beside[0], beside.at(-1)!, 8, { yaw, pitch: 0.06, distance: 20 })].filter(({ eye }) => sight.filled([...eye] as Place)).length;
        // It may pass through one on its way round to the other side, for less than a second.
        if (inside >= 60) faults.push(`${inside} pictures in a train, ${name(journey)}, ${yaw}`);
      }
      sight.remove(own);
    }
    expect(faults).toEqual([]);
  });

  it('shows our train to camera 3 past them, and never from inside one', async () => {
    const { file, line, sight, trips } = await all();
    const near = new Tracks([...Object.values(file.tracks), ...line.sides]);
    const faults: string[] = [];
    for (const { journey, route, trains } of trips) {
      const { mark } = route.data.stations.find((s) => s.id === station)!;
      const own = solids(trains);
      sight.add(own);
      const masts = route.locate(line.supports.map(([, x, y]) => [x, y]));
      const toTrack = (x: number, y: number) => near.away(x, y);
      const stand = trackside(sight, route, mark + 180, masts, toTrack, mark);
      if (!sees(sight, route, stand.place, mark) || sight.filled(stand.place)) faults.push(`at the stand, ${name(journey)}`);
      for (let s = Math.max(mark - 800, 20); s < Math.min(mark + 500, route.length); s += 90) {
        const { place, seen } = trackside(sight, route, s + 180, masts, toTrack);
        if (sight.filled(place)) faults.push(`inside from ${(s - mark).toFixed(0)}, ${name(journey)}`);
        if (seen < 0.7) faults.push(`${(seen * 100).toFixed(0)}% seen from ${(s - mark).toFixed(0)}, ${name(journey)}`);
      }
      sight.remove(own);
    }
    expect(faults).toEqual([]);
  });
});

describe('the shapes of standing trains', () => {
  const vehicle = (): VehicleModel => {
    const box = () => new THREE.BoxGeometry(3, 1.5, 20).translate(0, 4, 0);
    const mesh = (name: string) => Object.assign(new THREE.Mesh(box(), new THREE.MeshStandardMaterial()), { name });
    const truck = (k: number) => {
      const t = mesh(`truck${k}`);
      t.position.z = k ? -5 : 5;
      for (const a of [0, 1]) { const w = mesh(`axle${2 * k + a}`); w.position.set(0, 0.5, a ? -1.2 : 1.2); t.add(w); }
      return t;
    };
    return { body: mesh('body'), trucks: [truck(0), truck(1)] };
  };
  const sides = [0, 1, 2].map((n): Rails => ({ x: [0, 100, 200, 300], y: [0, 0, 0, 0].map(() => n * 10), z: [5, 5, 5, 5] }));
  const stands = [0, 1, 2].map((n) => ({ track: `${n}`, platform: n, from: [10, n * 10] as [number, number], to: [290, n * 10] as [number, number] }));
  /** Over all of their tracks, or none */
  const some = (wired: boolean) => choose({ trains: [2, 2], coaches: [3, 3], ends: true, wire: wired ? (n) => [new THREE.Vector3(0, 5 + CONTACT, -10 * Number(n)), new THREE.Vector3(300, 5 + CONTACT, -10 * Number(n))] : undefined }, berths({ file: { tracks: {} }, line: { sides } }, stands), 'a trip');

  // What `keepOnCard` or `free` did to them would leave them blank in the next region (#294).
  it('are those of the models, which keep their points and are never freed, whatever becomes of a trip or a region', () => {
    const models: TrainModels = { loco: vehicle(), coach: vehicle() };
    const shapes = new Set<THREE.BufferGeometry>();
    for (const { body, trucks } of Object.values(models) as VehicleModel[]) for (const o of [body, ...trucks]) o.traverse((m) => { if (m instanceof THREE.Mesh) shapes.add(m.geometry as THREE.BufferGeometry); });
    let freed = 0;
    for (const g of shapes) g.addEventListener('dispose', () => { freed++; });
    for (const wired of [true, false, true]) {
      const view = new ParkedView(some(wired), models);
      const meshes = view.group.children as THREE.InstancedMesh[];
      // One draw for each shape, however many vehicles there are
      expect(meshes.length).toBeLessThanOrEqual(9);
      expect(meshes.reduce((n, m) => n + m.count, 0)).toBeGreaterThan(40);
      let gone = 0;
      for (const m of meshes) {
        m.addEventListener('dispose', () => { gone++; });
        expect(m.geometry.attributes.position.array.length).toBeGreaterThan(0);
        for (const a of Object.values(m.geometry.attributes)) expect((a as THREE.BufferAttribute).onUploadCallback.toString()).not.toContain('constructor');
        if (shapes.has(m.geometry)) continue;
        for (const [k, a] of Object.entries(m.geometry.attributes)) if (k !== 'position' && m.geometry.attributes.position.count > 100) expect([...shapes].some((g) => g.attributes[k] === a)).toBe(true);
      }
      view.dispose();
      expect(gone).toBe(meshes.length);
    }
    expect(freed).toBe(0);
  });

  it('have the pantograph down where there is no wire, under the low ceiling of New York', () => {
    const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 4.1, 0, 0, 5.79, 0], 3));
    const low = lowered(shape);
    expect(low.attributes.position.getY(0)).toBeCloseTo(4.1);
    expect(low.attributes.position.getY(1)).toBeLessThan(4.7);
    expect(shape.attributes.position.getY(1)).toBeCloseTo(5.79);
    expect(lowered(shape)).toBe(low);
  });

  it('stand on their rails with the front where the locomotive is', () => {
    const models: TrainModels = { loco: vehicle(), coach: vehicle() };
    const [train] = some(true);
    const view = new ParkedView([train], models);
    const place = new THREE.Matrix4();
    (view.group.children[0] as THREE.InstancedMesh).getMatrixAt(0, place);
    const at = new THREE.Vector3().applyMatrix4(place.premultiply(view.group.matrixWorld));
    expect(at.x).toBeCloseTo(train.cars[0].s, 1);
    expect(at.y).toBeCloseTo(5, 3);
    const ahead = new THREE.Vector3(0, 0, 1).transformDirection(place);
    expect(ahead.x).toBeCloseTo(train.cars[0].way, 3);
    expect(Math.sign(train.cars[0].s - train.cars[1].s)).toBe(train.cars[0].way);
  });
});
