import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { Frame } from '../src/render/landmarks/newark-penn/frame';
import { close, EAST, H, WEST } from '../src/render/landmarks/newark-penn/plan';
import { make } from '../src/render/landmarks/new-york-penn';
import { without, type Landmark } from '../src/render/landmarks';
import { make as makeCut } from '../src/render/landmarks/22nd-street';
import { make as makeMetropark } from '../src/render/landmarks/metropark';
import { make as makeDiridon } from '../src/render/landmarks/san-jose-diridon';
import { make as makeTerminal } from '../src/render/landmarks/san-francisco';
import { make as makeSecaucus } from '../src/render/landmarks/secaucus';
import { LEVEL, PLAN, toLocal } from '../src/render/landmarks/secaucus/site';
import { Sight, type Place } from '../src/render/sight';
import { routeFor, type Direction } from '../src/route-file';
import { JOLT, ride, type Look } from './ride';
import { readRegion } from './world';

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
  const secaucus = york && makeSecaucus({ file, line } as Parameters<typeof makeSecaucus>[0]).sight!;
  const terminal = id === 'bay-area' ? makeTerminal({ file, line } as Parameters<typeof makeTerminal>[0]).sight! : null;
  const cut: Landmark | null = id === 'bay-area' ? makeCut({ file, line } as Parameters<typeof makeCut>[0]) : null;
  const diridon: Landmark | null = id === 'bay-area' ? makeDiridon({ file, line } as Parameters<typeof makeDiridon>[0]) : null;
  const metropark = york && makeMetropark({ file, line } as Parameters<typeof makeMetropark>[0]);
  const sight = new Sight();
  // Without the roads and piers that a station by hand takes the place of
  for (const s of squares) sight.add({ ...(cut && diridon ? without(s, [cut, diridon]) : metropark ? without(s, [metropark]) : s), buildings: [] }, york?.ceiling);
  if (york) sight.add(york.sight!);
  if (secaucus) sight.add(secaucus);
  if (metropark) sight.add(metropark.sight!);
  if (terminal) sight.add(terminal);
  if (cut) sight.add(cut.sight!);
  if (diridon) sight.add(diridon.sight!);
  if (newark) {
    const across = Array.from({ length: 31 }, (_, i) => -215 + i * 11);
    sight.add({
      buildings: [], blocks: [], close: close(newark),
      decks: [{ kind: 'road', depth: H.deck - H.beam, sections: across.map((s) => [...newark.route(s, WEST(s), 0).slice(0, 2), ...newark.route(s, EAST(s), 0).slice(0, 2), newark.route(s, 0, H.deck)[2]] as [number, number, number, number, number]) }],
    });
  }
  const slim = [...(york?.sight?.close ?? []), ...(newark ? close(newark) : []), ...(secaucus?.close ?? []), ...(metropark?.sight?.close ?? []), ...(terminal?.close ?? []), ...(cut?.sight?.close ?? []), ...(diridon?.sight?.close ?? [])];
  const bores = squares.flatMap((s) => s.tunnels).filter((t) => !t.hall).flatMap((t) => t.sections.slice(1).map((b, i) => [t.sections[i], b]));

  const [slimNear, boresNear] = [nearby(slim, (c) => c.from), nearby(bores, ([a]) => a)];

  /** Room between a place and the nearest column or girder at its height, m */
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

  /** Room below the building at Secaucus, for a place in it or above it, m */
  const toCeiling = ([x, y, z]: Place) => {
    const [u, v] = toLocal(x, y);
    return secaucus && u > PLAN.face && u < PLAN.end && v > PLAN.south && v < PLAN.north ? LEVEL.soffit - z : Infinity;
  };

  const rides = (['north', 'south'] as Direction[]).flatMap((way) => {
    const route = routeFor(file, way);
    const main = file.tracks[file.main];
    const mouths = line.tunnels.flat().map((s) => Math.round(s / file.step)).filter((i) => i * file.step < route.length - 20 && i < main.x.length)
      .map((i) => route.locate([[main.x[i], main.y[i]]])[0]).map((s) => ['a tunnel mouth', s - 200, s + 200] as const);
    const halt = (name: string) => route.data.stations.find((st) => st.name.startsWith(name))!.mark;
    const stations = york ? [['Metropark', halt('Metropark') - 400, halt('Metropark') + 450], ['Newark Penn', halt('Newark Penn') - 350, halt('Newark Penn') + 350], ['Secaucus', halt('Secaucus') - 450, halt('Secaucus') + 450], ['New York Penn', ...(way === 'north' ? [halt('New York') - 1300, halt('New York')] : [halt('New York'), halt('New York') + 1300])]] as const
      : terminal ? [['San Francisco', halt('San Francisco') - (way === 'north' ? 700 : 0), halt('San Francisco') + (way === 'north' ? 0 : 700)], ['22nd Street', halt('22nd Street') - 350, halt('22nd Street') + 350], ['San Jose Diridon', halt('San Jose Diridon') - 350, halt('San Jose Diridon') + 350]] as const : [];
    return [...stations, ...mouths].flatMap(([name, from, to]) => [1, -1].map((sign) => ({ way, name, route, from: Math.max(from, 40), to: Math.min(to, route.length - 5), sign, does: sign > 0 ? 'running' : 'backing up' })));
  });

  if (secaucus) it.each(['north', 'south'] as Direction[])('zooms out to an overview while the train stands below the building at Secaucus, going %s', (way) => {
    const route = routeFor(file, way);
    const { mark } = route.data.stations.find((st) => st.name.startsWith('Secaucus'))!;
    for (const pitch of [0.22, 0.6, 1.2]) {
      // It hardly moves for 15 s, and the player scrolls out after 3.
      let last = { low: 1, far: 0 };
      for (const { low, eye, focus } of ride(route, sight, mark, mark + 0.015, 0.001, {}, { at: mark + 0.003, to: { pitch, distance: 200 } })) last = { low, far: Math.hypot(...eye.map((v, i) => v - focus[i])) };
      expect(last.low).toBeCloseTo(0, 3);
      expect(last.far).toBeGreaterThan(150);
    }
  });

  if (!rides.length) return it('has no tunnels and no stations made by hand', () => { expect(line.tunnels).toEqual([]); });
  it.each(rides)('keeps clear of columns and walls, $does $way at $name, $from to $to', ({ name, route, from, to, sign }) => {
    const limit = Math.max(route.limitAt((from + to) / 2) * 0.44704, 8);
    // Slowly only from where a trip starts: that takes the most pictures.
    const faults: string[] = [];
    const views: [Look, number][] = [[{ yaw: 0.35 }, 5], [{ yaw: 0.35 }, limit], [{ yaw: -0.35 }, limit]];
    if (name !== 'a tunnel mouth') views.push([{ yaw: 2.8 }, limit]);
    // Below a building it goes in from everywhere, also from high up, as the train would be hidden for long.
    if (name === 'Secaucus' || name === '22nd Street') views.push(...[{ yaw: 0.35, distance: 60 }, { yaw: 1.4, pitch: 0.6 }, { yaw: -1.4, pitch: 0.6 }, { yaw: 0.35, pitch: 1.2, distance: 60 },
      // Flat ones too: halfway down they would ride through its pillars and signs.
      { yaw: -1.57, pitch: 0.1, distance: 30 }, { yaw: 1.57, pitch: 0.1, distance: 30 }, { yaw: 0.8, pitch: 0.1, distance: 25 }, { yaw: -0.8, pitch: 0.1, distance: 25 }, { yaw: 0.35, pitch: 0.05 }].map((look): [Look, number] => [look, limit]));
    for (const [look, speed] of views) {
      let [last, step]: (number[] | null)[] = [null, null];
      for (const { front, low, eye, focus } of ride(route, sight, sign > 0 ? from : to, sign > 0 ? to : from, sign * speed, look)) {
        const fault = (what: string, size: number) => faults.push(`${what} ${size.toFixed(2)}, view ${Object.values(look).join(' ')}, ${speed.toFixed(0)} m/s, ${front.toFixed(0)}`);
        const [column, wall] = [toColumn([...eye]), toWall([...eye])];
        if (!(column > CORNER)) fault('column', column);
        // Seen from high up, the columns of 22nd Street draw it up to 20 cm nearer to the wall in the tunnel beside them, for a moment.
        if (!(wall > (name === '22nd Street' && look.pitch === 1.2 ? 0.25 : CORNER))) fault('wall', wall);
        const ceiling = toCeiling([...eye]);
        if (!(ceiling > CORNER)) fault('ceiling', ceiling);
        if (name === 'Secaucus' && !sight.clear([...focus], [...eye])) fault('train hidden', Math.hypot(...eye.map((v, i) => v - focus[i])));
        // On its way up or down it moves with the view of the player, which cameras-line.test.ts is about.
        if (low < 1) { [last, step] = [null, null]; continue; }
        const beside = [0, 1, 2].map((i) => eye[i] - focus[i]);
        const now: number[] | null = last && beside.map((v, i) => v - last![i]);
        const jolt = now && step ? Math.hypot(...now.map((v, i) => v - step![i])) * 60 : 0;
        if (jolt >= 1.6 * JOLT) fault('jolt', jolt);
        [last, step] = [beside, now];
      }
    }
    expect(faults).toEqual([]);
  }, 60_000);
});
