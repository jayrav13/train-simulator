import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import { house, SOLID } from './house';
import { lookOf, type Look } from './look';
import { CHURCH, FOUR, OFFICE, ONE, PARK, PARK_TOP, REPLACED, ROOF, skew, TOP, TOWN, TWO } from './plan';
import { Clock, furniture, platforms, roofs } from './platforms';
import { Site, type Flat } from './site';
import { stone, ways } from './stone';
import { church, office, step, town, truck } from './town';

/** What the station is made of, and from how far each part is there, m */
export const PARTS: { reach: number; at: Flat; makers: ((site: Site, look: Look, clock?: Clock) => Making)[] }[] = [
  { reach: 3500, at: [-87, 0], makers: [town, office, church] },
  { reach: 2500, at: [-60, 0], makers: [house, stone, platforms, roofs] },
  { reach: 1200, at: [-10, 0], makers: [ways, furniture, truck] },
];

/** Whether a place on the map lies within an outline */
function inside(p: [number, number][], x: number, y: number) {
  let odd = false;
  p.forEach(([x0, y0], i) => {
    const [x1, y1] = p[(i + 1) % p.length];
    if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  });
  return odd;
}

/** New Brunswick (#150): the brick house of 1903 on its bank of brown stone, the two long platforms, and the town close around them. */
export function make({ file }: WorldData): Landmark {
  const site = new Site(file);
  const look = stepwise(lookOf);
  /** Part of the platform by the house, between two distances from its track */
  const strip = ({ from, to }: { from: number; to: number }, a: number, b: number): Flat[] => [[from, -a], [to, -a], [to, -b], [from, -b]];
  const clock = new Clock();
  const middle = site.at(-60, 0, 0);
  const flat = (p: Flat[]) => p.map(([u, o]) => site.route(u, o, 0).slice(0, 2) as [number, number]);
  const rail = (u: number) => site.route(u, 0, 0)[2];
  const taken = flat(REPLACED);
  const nave = skew(CHURCH);
  const { one, two } = ROOF;
  const solid = (p: Flat[], u: number, [low, high]: Flat) => ({ p: flat(p), z: rail(u) + low, top: rail(u) + high });

  return {
    replaces: {
      platform: (p) => p.name === 'New Brunswick',
      // Asked for every building of the region: the distance first, as outlines take long.
      building: (b) => Math.hypot(b.p[0][0] - middle.x, b.p[0][1] + middle.z) < 500 && taken.some(([x, y]) => inside(b.p, x, y)),
    },
    parts: PARTS.map(({ reach, at, makers }) => ({
      centre: site.at(at[0], at[1], 0), reach,
      *make(): Making {
        const materials = yield* look();
        for (const m of makers) yield* m(site, materials, clock);
      },
    })),
    update: (eye) => clock.update(eye, middle),
    sight: {
      buildings: [
        ...SOLID.map(({ u, o, h }) => solid([[u[0], o[0]], [u[1], o[0]], [u[1], o[1]], [u[0], o[1]]], (u[0] + u[1]) / 2, h)),
        // Camera 1 takes the free side of the train, rather than look down on the roof of its platform or in below it.
        solid([[two.from, FOUR + ROOF.front], [two.to, FOUR + ROOF.front], [two.to, TWO.back], [two.from, TWO.back]], two.from, [TOP + 1, ROOF.low + ROOF.deep]),
        // By the house, a slot at eye level is left for camera 3, which stands there to watch the trains on the other side.
        solid(strip(one, ROOF.front, -ONE.back), one.from, [TOP + 1.83, ROOF.low + ROOF.deep]),
        solid(strip(one, ROOF.front, ROOF.front + 0.45), one.from, [TOP, TOP + 1.63]),
        // Nor is one taken from among the cars on the upper deck of the car park.
        solid(PARK, 0, [-10, PARK_TOP + 2]),
        ...TOWN.map(({ p, h }) => solid(p, p[0][0], h)),
        solid(step(23, 18).map(([x, y]) => skew(OFFICE)(x, y)), OFFICE.u, [0, 40]),
        solid([nave(-1.5, -4), nave(6, -4), nave(6, 4), nave(-1.5, 4)], 0, [CHURCH.foot, CHURCH.tower]),
        solid([nave(0, -9), nave(CHURCH.long + 5, -9), nave(CHURCH.long + 5, 9), nave(0, 9)], 0, [CHURCH.foot, CHURCH.ridge - 3]),
      ],
      decks: [],
      blocks: [],
    },
  };
}
