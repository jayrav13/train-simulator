import { expect, it } from 'vitest';
import { make as makeNewark } from '../src/render/landmarks/newark-penn';
import { make as makeYork } from '../src/render/landmarks/new-york-penn';
import { make as makeSecaucus } from '../src/render/landmarks/secaucus';
import { Sight } from '../src/render/sight';
import { routeFor, type Direction } from '../src/route-file';
import { HALF, ride } from './ride';
import { readRegion } from './world';

const { file, line, squares } = readRegion('new-jersey');
const data = { file, line } as Parameters<typeof makeNewark>[0];
const stations = [makeNewark(data), makeYork(data), makeSecaucus(data)];
// With all buildings, as in the simulator: beside some the camera is only partly down.
const sight = new Sight();
for (const s of squares) sight.add({ ...s, buildings: s.buildings.filter((b) => !stations.some((l) => l.replaces?.building?.(b))) }, stations[1].ceiling);
for (const l of stations) sight.add(l.sight!);

it.each([['south', 'Newark Penn', -600, -230], ['north', 'Newark Penn', -400, 150], ['south', 'New York', 300, 700], ['north', 'New York', -1000, -400], ['south', 'Secaucus', -450, 450], ['north', 'Secaucus', -450, 450]] as [Direction, string, number, number][])(
  'lets some seconds pass between two changes of side, going %s at %s', (way, name, from, to) => {
    const route = routeFor(file, way);
    const s = route.data.stations.find((st) => st.name.startsWith(name))!.mark;
    const faults: string[] = [];
    for (const yaw of [0.35, 1.4]) for (const distance of [16, 38]) {
      const speed = 16;
      let [last, when, time] = [0, -Infinity, 0];
      for (const { front, eye, focus } of ride(route, sight, Math.max(s + from, 60), Math.min(s + to, route.length - 20), speed, { yaw, distance })) {
        time += 1 / 60;
        const on = route.position(front - HALF + 5);
        const left = ((on.x - focus[0]) * (eye[1] - focus[1]) - (on.y - focus[1]) * (eye[0] - focus[0])) / Math.hypot(on.x - focus[0], on.y - focus[1]);
        // Straight over the track it is on neither side.
        if (Math.abs(left) < 0.3) continue;
        if (left * last < 0) {
          if (time - when < 5) faults.push(`yaw ${yaw}, ${distance} m, ${speed} m/s: ${(time - when).toFixed(1)} s, at ${(front - s).toFixed(0)} m`);
          when = time;
        }
        last = left;
      }
    }
    expect(faults).toEqual([]);
  });
