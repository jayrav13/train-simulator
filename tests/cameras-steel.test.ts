import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/regions';
import { Sight } from '../src/render/sight';
import { routeFor, type Direction, type Steel } from '../src/route-file';
import { JOLT, ride, type Look } from './ride';
import { readRegion } from './world';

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
