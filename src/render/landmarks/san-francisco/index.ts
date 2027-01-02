import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import type { Close, Place } from '../../sight';
import { house, SOLID } from './house';
import { lookOf, type Look } from './look';
import { HOUSE, LAMPS, PLATFORM, REPLACED, ROOF, TOP, WIRES } from './plan';
import { boards, columns, furniture, head, lamps, platforms, roofs } from './platforms';
import { wireMaterial } from '../../wires';
import { Site } from './site';
import { block, tower, TOWN, tram } from './town';
import { bar, beams, ends, hung, over, pole, wires } from './wires';

/** Whether a place on the map lies within an outline */
function inside(p: [number, number][], x: number, y: number) {
  let odd = false;
  p.forEach(([x0, y0], i) => {
    const [x1, y1] = p[(i + 1) % p.length];
    if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  });
  return odd;
}

/**
 * San Francisco, the terminal at 4th and King (#237): six low platforms between twelve tracks that end at a row of
 * buffers, short roofs on five of them and a long one on the first, and the front of glass of the station of 1975.
 */
export function make({ file, line }: WorldData): Landmark {
  const site = new Site({ file, line });
  const look = stepwise(lookOf);
  // One for the world, however often the part with the wires comes and goes; the world tells it the height of the picture.
  const wire = wireMaterial();
  const flat = (u: [number, number], v: [number, number]) => [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]].map(([a, b]) => site.flat(a, b));
  const taken = REPLACED.map(([u, v]) => site.flat(u, v));
  const middle = site.flat(0, 0);
  const rail = (u: number, v: number) => site.rail(u, v);
  const spot = (u: number, v: number, half: number, top: number): Close => ({ from: site.flat(u, v), to: site.flat(u, v), half, z: rail(u, v) - 1, top: rail(u, v) + top });
  const six = [0, 1, 2, 3, 4, 5];
  const part = (reach: number, u: number, ...makers: ((site: Site, look: Look) => Making)[]) => ({
    centre: site.at(u, 0, 0), reach,
    *make(): Making {
      const materials = yield* look();
      for (const m of makers) yield* m(site, materials);
    },
  });

  return {
    replaces: {
      platform: (p) => p.name === 'San Francisco',
      // Asked for every building of the region: the distance first, as outlines take long.
      building: (b) => Math.hypot(b.p[0][0] - middle[0], b.p[0][1] - middle[1]) < 600 && taken.some(([x, y]) => inside(b.p, x, y)),
      buffer: (x, y) => { const [u, v] = site.where(x, y); return u > -30 && u < 10 && Math.abs(v) < 42; },
    },
    parts: [
      part(3500, 0, house, block, platforms, roofs),
      part(2000, -120, (s, l) => wires(s, l, line, wire), tower, tram),
      part(1500, -30, head, furniture),
    ],
    // Our own trains use 5 and 6. From a little inside the platform to where the locomotive's coupler is clear of the buffer.
    parked: {
      stands: site.tracks.flatMap((t, i) => (t.main ? [] : [{ track: `${i + 1}`, platform: i >> 1, from: site.flat(PLATFORM.from + 3, site.across(i + 1, PLATFORM.from + 3)), to: site.flat(t.end - 2, site.across(i + 1, t.end - 2)) }])),
      trains: [3, 5], coaches: [4, 5], ends: true, wire: (track) => over(site, line, Number(track)).contact,
    },
    roofs: hung(site, { file, line }),
    poles: beams(site, line).flatMap((u) => six.map((k) => site.flat(u, pole(site, k, u)))),
    bars: beams(site, line).flatMap((u) => {
      const at = (v: number, h: number): Place => [...site.flat(u, v), rail(u, v) + h];
      const [from, to] = bar(site, u);
      return [{ from: at(from, WIRES.beam), to: at(to, WIRES.beam), half: 0.13 }, ...six.map((k) => ({ from: at(pole(site, k, u), TOP), to: at(pole(site, k, u), WIRES.pole), half: 0.14 }))];
    }),
    resize: (height) => { wire.uniforms.height.value = height; },
    sight: {
      buildings: [
        ...SOLID.map(({ u, v, h }) => ({ p: flat(u, v), z: site.datum + h[0], top: site.datum + h[1] })),
        ...TOWN.map(({ u, v, h, at }) => ({ p: flat(u, v), z: rail(...at) + h[0], top: rail(...at) + h[1] })),
        // Camera 1 takes the free side of the train, rather than look down on the roof of its platform or in below it.
        // A slot at eye level is left for camera 3, which stands on a platform to watch the trains.
        ...six.flatMap((k) => {
          const [m] = site.platform(k, -10);
          const u: [number, number] = [ROOF.from[k], HOUSE.front];
          const z = rail(-10, m);
          return [
            { p: flat(u, [m - ROOF.half, m + ROOF.half]), z: z + TOP + 1.83, top: z + ROOF.ridge },
            { p: flat(u, [m - 0.2, m + 0.2]), z: z + TOP, top: z + TOP + 1.63 },
          ];
        }),
      ],
      decks: [],
      blocks: [],
      close: [
        ...six.flatMap((k) => [
          ...columns(k).map((u) => spot(u, site.platform(k, u)[0], 0.16, ROOF.ridge)),
          ...lamps(k).map((u) => spot(u, site.platform(k, u)[0], 0.2, LAMPS.high)),
          ...beams(site, line).map((u) => spot(u, pole(site, k, u), 0.2, WIRES.pole)),
          ...boards(k).map(({ u, h }): Close => {
            const [m] = site.platform(k, u);
            return { from: site.flat(u, m - 1.2), to: site.flat(u, m + 1.2), half: 0.05, z: rail(u, m) + h, top: rail(u, m) + h + 0.5 };
          }),
        ]),
        ...ends(site).map(({ v }) => spot(WIRES.end, v, 0.3, WIRES.high)),
      ],
    },
  };
}
