import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import { columns, freeway, soffit } from './freeway';
import type { Close } from '../../sight';
import { platforms, slope, steps, wall } from './cut';
import { lookOf, type Look } from './look';
import { AMBER, ANCHOR, at, COLUMNS, DECK, EAST, EAST_STAIR, LAMPS, MOUTH, NAMES, NORTHBOUND, OVER, POLE, POLES, PUMPS, RAMP, SHELTERS, SOUTHBOUND, STREET, WALL, WEST, WEST_STAIR } from './plan';
import { Site } from './site';
import { furniture, hung, poles } from './things';
import { bridge, mouth, stairs } from './ways';
import { surface } from '../../streets';
import { wireMaterial } from '../../wires';

/** 22nd Street in San Francisco (#185): two low platforms in a cut beside Iowa Street, between the columns of a freeway. */
export function make({ file, line }: WorldData): Landmark {
  const site = new Site(file);
  const look = stepwise(lookOf);
  // One for the world, however often the part with the wires comes and goes; the world tells it the height of the picture.
  const wire = wireMaterial();
  const part = (reach: number, u: number, ...makers: ((site: Site, look: Look) => Making)[]) => ({
    centre: site.at(u, 0, 0), reach,
    *make(): Making {
      const materials = yield* look();
      for (const m of makers) yield* m(site, materials);
    },
  });
  const close = (x: number, y: number, far = 400) => Math.hypot(x - ANCHOR[0], y - ANCHOR[1]) < far;
  /** Of the freeway and its columns, not of the streets below */
  const ours = (x: number, y: number) => { if (!close(x, y)) return false; const [u, o] = site.where(x, y); return u > OVER.from && u < OVER.to && Math.abs(o) < 50; };
  const slim = (from: [number, number], to: [number, number], half: number, [low, high]: [number, number]): Close => ({ from: site.flat(...from), to: site.flat(...to), half, z: site.rail(from[0]) + low, top: site.rail(from[0]) + high });
  const spot = (u: number, o: number, half: number, high: number) => slim([u, o], [u, o], half, [-1, high]);
  // Up to the tunnel, over which the freeway of the map goes on: a camera must not rise in the gap between the two.
  const rows = steps(OVER.from, MOUTH.u + 1, 14).flat().filter((_, i) => !i || i % 2);

  return {
    replaces: {
      platform: (p) => p.name === '22nd Street',
      // Only what lies within it with all four corners: one that reaches out further would leave a hole there.
      span: (a, b) => Math.min(a[4], b[4]) > 18 && [a, b].every(([lx, ly, rx, ry]) => ours(lx, ly) && ours(rx, ry)),
      pier: ([x, y, , , , , top]) => (top > 17 ? ours(x, y) : close(x, y, 120) && Math.abs(site.where(x, y)[1]) < 12),
      tree: (x, y) => { if (!close(x, y, 200)) return false; const [, o] = site.where(x, y); return o > -40 && o < 24.5; },
    },
    parts: [
      part(3500, 0, freeway, columns, platforms, wall),
      part(2000, 40, stairs, bridge, mouth, (s, l) => poles(s, l, line, wire)),
      part(1500, 0, furniture),
    ],
    ground: function* (square, [kx, ky]) {
      const size = file.world.square;
      if (!close((kx + 0.5) * size, (ky + 0.5) * size, size)) return;
      const height = surface(square, [kx, ky], file);
      yield;
      const inside = (x: number, y: number) => Math.floor(x / size) === kx && Math.floor(y / size) === ky;
      yield* slope(site, yield* look(), (x, y) => (inside(x, y) ? height(x - kx * size, y - ky * size) : null));
    },
    roofs: hung(site, line),
    poles: POLES.map(({ u, o }) => site.flat(u, o)),
    resize: (height) => { wire.uniforms.height.value = height; },
    depth: ({ x, y, z }) => {
      if (!close(x, -z, 260)) return undefined;
      const [u, o] = site.where(x, -z);
      if (y > at(SOUTHBOUND, u) - 1 || u < OVER.from - 12 || u > OVER.to) return undefined;
      const [west, east] = [at(WEST, u) - o, o - at(u < RAMP.to ? RAMP.east : EAST, u)];
      const ease = (d: number, far: number) => Math.min(Math.max(d / far, 0), 1);
      return 0.33 * Math.min(ease(u - OVER.from + 12, 24), ease(OVER.to - u, 24), ease(west + 4, 10), ease(east + 4, 10));
    },
    sight: {
      buildings: [], blocks: [],
      decks: [{
        depth: DECK.deep, roof: true,
        sections: rows.map((u) => [...site.flat(u, at(WEST, u)), ...site.flat(u, u < RAMP.to ? at(RAMP.east, u) : at(EAST, u)), Math.min(at(SOUTHBOUND, u), u < 10 ? at(RAMP.top, u) + 0.3 : 99, at(NORTHBOUND, u))]),
      }],
      close: [
        ...COLUMNS.map((c): Close => ({ from: site.flat(c.u, c.o), to: site.flat(c.u, c.o), half: c.r, z: site.rail(c.u) - 1, top: soffit(c) })),
        ...POLES.map(({ u, o }) => spot(u, o, POLE.wide / 2, POLE.high)),
        ...LAMPS.map((u) => slim([u, 9], [u, 10.3], 0.15, [0, 4.4])),
        ...[...NAMES, ...AMBER].map(({ u, o }) => slim([u, o - 1.25], [u, o + 1.25], 0.1, [0, 3.4])),
        ...SHELTERS.map(({ u: [a, b] }) => slim([a - 0.3, 9.4], [b + 0.3, 9.4], 1.2, [0, 2.9])),
        // The wall in pieces, as it bends with the line, with the fence on top; and what stands on the slope's side.
        ...steps(WALL.from, WALL.to, 12).map(([a, b]) => slim([a, WALL.face - 0.2], [b, WALL.face - 0.2], 0.25, [-1, at(STREET, (a + b) / 2) + WALL.fence])),
        slim([EAST_STAIR.foot, EAST_STAIR.o], [EAST_STAIR.gate, EAST_STAIR.o], EAST_STAIR.half, [0, 5.6]),
        slim([PUMPS.u[0], (PUMPS.o[0] + PUMPS.o[1]) / 2], [PUMPS.u[1], (PUMPS.o[0] + PUMPS.o[1]) / 2], 2.1, [0, 3.1]),
        slim([...WEST_STAIR.foot], [...WEST_STAIR.landing[1]], WEST_STAIR.half, [0, 4.3]),
      ],
    },
  };
}
