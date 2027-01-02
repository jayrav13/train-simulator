import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import type { Close } from '../../sight';
import { wireMaterial } from '../../wires';
import { depot, huts, tank } from './depot';
import { cuts, platforms, railing } from './ground';
import { lookOf, type Look } from './look';
import { DEPOT, HUTS, LAMP, LAMPS, NAMES, PLATFORMS, POLE, POLES, ROOF, ROOFS, SHELTERS, TANK, TOP, WAY, WAYS, type Span } from './plan';
import { columns, sheds } from './sheds';
import { Site } from './site';
import { furniture } from './things';
import { hung, pole, side, wires } from './wires';

/** San Jose Diridon (#152): a brick depot of 1935, red-brown sheds over low platforms, and nine tracks below black poles. */
export function make({ file, line }: WorldData): Landmark {
  const site = new Site({ file, line });
  const look = stepwise(lookOf);
  // One for the world, however often the part with the wires comes and goes; the world tells it the height of the picture.
  const wire = wireMaterial();
  const part = (reach: number, [u, v]: Span, ...makers: ((site: Site, look: Look) => Making)[]) => ({
    centre: site.at(u, v, 0), reach,
    *make(): Making {
      const materials = yield* look();
      for (const m of makers) yield* m(site, materials);
    },
  });
  const middle = site.flat(0, 50);
  const close = ([x, y]: readonly [number, number], far = 500) => Math.hypot(x - middle[0], y - middle[1]) < far;
  const flat = (u: Span, v: Span) => ([[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]] as const).map(([a, b]) => site.flat(a, b));
  const slim = (from: Span, to: Span, half: number, [low, high]: Span): Close => ({ from: site.flat(...from), to: site.flat(...to), half, z: site.rail(...from) + low, top: site.rail(...from) + high });
  const spot = (u: number, v: number, half: number, high: number) => slim([u, v], [u, v], half, [-1, high]);
  const ground = site.rail(-20, 18);
  const { hall, wings, wing, annex, concourse, foot } = DEPOT;

  return {
    replaces: {
      // Not those of the trams, which are the map's.
      platform: (p) => p.name === 'San Jose Diridon' && close(p.p[0]) && site.where(...p.p[0])[1] < 93,
      building: (b) => { if (!close(b.p[0], 200)) return false; const [u, v] = site.where(...b.p[0]); return (u > -96 && u < 27 && v > -11 && v < 19.5) || (u > -132 && u < -112 && v > 9 && v < 23); },
      tree: (x, y) => {
        if (!close([x, y])) return false;
        const [u, v] = site.where(x, y);
        // The lawn before the doors is open, as in every photograph.
        return (u > -97 && u < 29 && v > -9 && v < 20) || (u > -12 && u < 16 && v > -36 && v < -8) || Math.hypot(u - TANK.u, v - TANK.v) < 9;
      },
    },
    parts: [
      part(3500, [-40, 50], platforms, sheds, depot, huts),
      part(3500, [TANK.u, TANK.v], tank),
      part(2000, [-40, 60], (s, l) => wires(s, l, line, wire)),
      part(1500, [-20, 50], furniture, railing),
    ],
    // Our own trains use 2 and 3. Platform 1 bends with its track 1 towards theirs, and on 4, right beside 3, a train would hide the signals beyond the bends.
    parked: {
      stands: PLATFORMS.flatMap(({ u: [from, to], tracks }, platform) => tracks.filter((n) => n > 4).map((n) => ({
        track: `${n}`, platform, from: site.flat(from + 3, site.across(n, from + 3)), to: site.flat(to - 3, site.across(n, to - 3)),
      }))),
      trains: [2, 4], coaches: [4, 6], ends: false, wire: (track) => side(site, Number(track)).contact,
    },
    roofs: hung(site, line),
    poles: POLES.map((p) => site.flat(p.u, pole(site, p))),
    resize: (height) => { wire.uniforms.height.value = height; },
    sight: {
      decks: [], blocks: [],
      buildings: [
        { p: flat(hall.u, hall.v), z: ground + foot, top: ground + 13 },
        ...wings.map(({ u, v }) => ({ p: flat(u, v), z: ground + foot, top: ground + wing + 2.3 })),
        { p: flat(annex.u, annex.v), z: ground + foot, top: ground + annex.eaves + 2.5 },
        { p: flat(concourse.u, concourse.v), z: ground + foot, top: ground + concourse.top },
        ...HUTS.map(({ u, v, ridge }) => ({ p: flat(u, v), z: ground - 1, top: ground + ridge })),
        // Camera 1 takes the free side of the train, rather than look down on a roof or in below it. At the height of
        // the eyes a slot is left for camera 3, which stands on a platform.
        ...ROOFS.flatMap(({ u }, n) => cuts(u, 50).flatMap(([a, b]) => {
          const m = (a + b) / 2;
          const [lo, hi] = site.roof(n, m);
          const c = (lo + hi) / 2;
          const z = site.rail(m, c);
          return [{ p: flat([a, b], [lo, hi]), z: z + TOP + 1.83, top: z + ROOF.edge + 0.2 }, { p: flat([a, b], [c - 0.2, c + 0.2]), z: z + TOP, top: z + TOP + 1.63 }];
        })),
      ],
      close: [
        ...ROOFS.flatMap((_, n) => columns(site, n).flatMap(({ u, v }) => v.map((x) => spot(u, x, 0.14, ROOF.edge)))),
        ...POLES.map((p) => spot(p.u, pole(site, p), 0.2, POLE.high)),
        ...WAYS.flatMap(({ platform, north, south }) => { const c = site.middle(platform, WAY.deep[0]); return cuts([south, north], 18).map(([a, b]) => slim([a, c], [b, c], WAY.half + 0.1, [-1, TOP + WAY.high + 0.25])); }),
        ...LAMPS.flatMap(({ platform: k, u }) => u.map((x) => { const [lo, hi] = site.edges(k, x); return spot(x, k ? (lo + hi) / 2 : lo + 0.5, 0.15, LAMP.high); })),
        ...NAMES.posts.map(({ platform: k, u }) => { const c = site.middle(k, u); return slim([u, c - 1.2], [u, c + 1.2], 0.1, [0, 2.75]); }),
        ...SHELTERS.map(({ platform: k, u }) => { const c = site.middle(k, u); return slim([u - 2.3, c], [u + 2.3, c], 1.4, [0, 3.45]); }),
      ],
    },
  };
}
