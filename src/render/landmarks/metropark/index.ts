import type { Landmark } from '..';
import { stepwise, type Making } from '../../geometry';
import type { WorldData } from '../../load';
import type { Close } from '../../sight';
import { surface } from '../../streets';
import { wireMaterial } from '../../wires';
import { lookOf, type Look } from './look';
import { ANCHOR, BRIDGE, FLOOR, FOOT, GARAGES, HOUSE, JOINS, LIFT, LINK, NAMES, NARROW, OFFICE, OWN, POLE, POLES, REPLACED, ROOF, STAIRS, TOP, TOWER, type Flat } from './plan';
import { glazing, platforms, roofs, seams } from './platforms';
import { across, SIDES, Site, span, type Way } from './site';
import { furniture, hung, lampSpots, poles } from './things';
import { garages, house, rocks } from './town';
import { bridges, Clocks, stairs, tower } from './ways';

/** Whether a place on the map lies within an outline */
function inside(p: [number, number][], x: number, y: number) {
  let odd = false;
  p.forEach(([x0, y0], i) => {
    const [x1, y1] = p[(i + 1) % p.length];
    if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
  });
  return odd;
}

/** Metropark (#151): two long platforms below dark red roofs, glass walls with colour in them, and the garages on stilts of the bank below. */
export function make({ file, line }: WorldData): Landmark {
  const site = new Site(file);
  const look = stepwise(lookOf);
  const clocks = new Clocks();
  // One for the world, however often the part with the wires comes and goes; the world tells it the height of the picture.
  const wire = wireMaterial();
  const part = (reach: number, u: number, ...makers: ((site: Site, look: Look) => Making)[]) => ({
    centre: site.at(u, 0, 0), reach,
    *make(): Making {
      const materials = yield* look();
      for (const m of makers) yield* m(site, materials);
    },
  });
  const close = (x: number, y: number, far = 420) => Math.hypot(x - ANCHOR[0], y - ANCHOR[1]) < far;
  /** Roughly in the strip along the tracks where trees make way, from a straight line: `where` takes long for the thousands around */
  const [[x0, y0], [x1, y1]] = [site.flat(-45, 0), site.flat(325, 0)];
  const long = Math.hypot(x1 - x0, y1 - y0);
  const beside = (x: number, y: number) => { const o = ((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)) / long; return o > -75 && o < 45; };
  const taken = REPLACED.map(([u, o]) => site.flat(u, o));
  const own = (x: number, y: number) => { const [u, o] = site.where(x, y); return u > OWN.u[0] && u < OWN.u[1] && o > OWN.o[0] && o < OWN.o[1]; };
  const middle = (p: [number, number][]): [number, number] => [p.reduce((s, [x]) => s + x, 0) / p.length, p.reduce((s, [, y]) => s + y, 0) / p.length];
  const clock = site.at((TOWER.u[0] + TOWER.u[1]) / 2, (TOWER.o[0] + TOWER.o[1]) / 2, 0);

  const solid = (p: Flat[], u: number, [low, high]: Flat) => ({ p: p.map(([a, o]) => site.flat(a, o)), z: site.rail(u) + low, top: site.rail(u) + high });
  const block = (u: Flat, o: Flat, h: Flat) => solid([[u[0], o[0]], [u[1], o[0]], [u[1], o[1]], [u[0], o[1]]], (u[0] + u[1]) / 2, h);
  const slim = (from: Flat, to: Flat, half: number, [low, high]: Flat): Close => ({ from: site.flat(...from), to: site.flat(...to), half, z: site.rail(from[0]) + low, top: site.rail(from[0]) + high });
  /** The roof of a platform in pieces, as it falls with the line; the wall behind it leaves a slot at eye level for camera 3, which stands there to watch trains on the other side */
  const cover = (way: Way) => {
    const { roof: [a, b], rear, glass } = SIDES[way];
    const n = Math.ceil((b - a) / 55);
    return Array.from({ length: n }, (_, i): Flat => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n]).flatMap((u) => [
      block(u, span(way, ROOF.out, rear), [TOP + 1.83, ROOF.front + ROOF.deep]),
      // Below the slot too, or camera 1 comes down to look through the glass and has to leave again where the next wall begins.
      block(u, span(way, glass, rear), [-1, TOP + 1.63]),
    ]);
  };

  return {
    replaces: {
      platform: (p) => p.name === 'Metropark',
      // Asked for every building of the region: the distance first, as outlines take long.
      building: ({ p }) => close(p[0][0], p[0][1]) && (own(...middle(p)) || taken.some(([x, y]) => inside(p, x, y))),
      // The foot bridge, and the storeys between the garages, which the map has as roads.
      span: (a, b) => {
        if (!close(a[0], a[1])) return false;
        const [u, o] = site.where((a[0] + a[2] + b[0] + b[2]) / 4, (a[1] + a[3] + b[1] + b[3]) / 4);
        return (u > 88 && u < 102 && o < 0 && o > -58) || (u > 168 && u < 216 && o < -48 && o > -126);
      },
      pier: ([x, y]) => { if (!close(x, y)) return false; const [u, o] = site.where(x, y); return (u > 88 && u < 102 && o < 0 && o > -58) || (u > 168 && u < 216 && o < -48 && o > -126); },
      // Those that stand where a stair, a bridge or the boulders are, or close behind the glass.
      tree: (x, y) => {
        if (!close(x, y) || !beside(x, y)) return false;
        const [u, o] = site.where(x, y);
        if (o > -11.5 && o < 22 && u > -45 && u < 325) return true;
        if (o < -28 || o > 0) return o < -28 && o > -52 && ((u > 88 && u < 101) || (u > 75 && u < 92));
        return STAIRS.some((s) => Math.abs(u - s.u) < 4) || (u > 82 && u < 144) || (u > 208 && u < 220);
      },
    },
    parts: [
      part(3500, 120, garages, platforms, roofs),
      part(2500, 110, (s, l) => tower(s, l, clocks), bridges, stairs, house),
      part(2000, 160, (s, l) => poles(s, l, line, wire), glazing),
      part(1500, 150, furniture, seams),
    ],
    ground: function* (square, [kx, ky]) {
      const size = file.world.square;
      if (!close((kx + 0.5) * size, (ky + 0.5) * size, size)) return;
      const height = surface(square, [kx, ky], file);
      yield;
      const within = (x: number, y: number) => Math.floor(x / size) === kx && Math.floor(y / size) === ky;
      yield* rocks(site, yield* look(), (x, y) => (within(x, y) ? height(x - kx * size, y - ky * size) : null));
    },
    roofs: hung(site, line),
    poles: POLES.flatMap((u) => [site.flat(u, across('one', POLE.out)), site.flat(u, across('two', POLE.out))]),
    resize: (height) => { wire.uniforms.height.value = height; },
    update: (eye) => clocks.update(eye, clock),
    sight: {
      decks: [], blocks: [],
      buildings: [
        ...cover('one'), ...cover('two'),
        ...GARAGES.map(({ p, floors, foot }) => solid(p, p[0][0], [foot - 1, foot + floors * FLOOR + 2])),
        ...JOINS.map(({ u, o }) => block(u, o, [FOOT + FLOOR, FOOT + 4 * FLOOR])),
        block(OFFICE.u, OFFICE.o, [0, OFFICE.top]),
        block(HOUSE.u, HOUSE.o, [FOOT - 1, HOUSE.top]),
        block(TOWER.u, TOWER.o, [FOOT - 1, TOWER.cage]),
        block(LIFT.u, [LIFT.o[1], LIFT.o[0]], [TOP - 0.3, TOP + 3.3]),
        block([BRIDGE.to[0] - 1.9, BRIDGE.from[0] + 1.9], [BRIDGE.to[1], BRIDGE.from[1]], [-1, TOP + 3.3]),
        block([LINK.from[0] - 2, LINK.from[0] + 2], [LINK.to[1], LINK.from[1]], [0, TOP + 3.3]),
        ...STAIRS.map(({ u, half, path }) => block([u - half, u + half], [path.at(-1)![0], path[0][0]], [FOOT, TOP + 2.8])),
      ],
      close: [
        ...POLES.flatMap((u) => (['one', 'two'] as const).map((way) => slim([u, across(way, POLE.out)], [u, across(way, POLE.out)], POLE.half + 0.02, [-1, POLE.high]))),
        ...lampSpots().map((u) => slim([u, across('two', NARROW - 0.9)], [u, across('two', NARROW - 0.1)], 0.12, [TOP, TOP + 3.9])),
        slim([NAMES.across.one, across('one', 5.2)], [NAMES.across.one, across('one', 3)], 0.1, [TOP + 2, TOP + 3.4]),
        slim([NAMES.across.two, across('two', 2.7)], [NAMES.across.two, across('two', 4.4)], 0.1, [TOP, TOP + 2.7]),
      ],
    },
  };
}
