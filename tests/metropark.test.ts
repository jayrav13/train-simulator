import { describe, expect, it } from 'vitest';
import { make } from '../src/render/landmarks/metropark';
import { ANCHOR, BRIDGE, EDGE, FOUR, GARAGES, HOUSE, JOINS, LIFT, LINK, NAMES, OFFICE, POLE, POLES, ROOF, SHELTERS, STAIRS, TICKETS, TOWER, TWO } from '../src/render/landmarks/metropark/plan';
import { across, bays, SIDES, Site } from '../src/render/landmarks/metropark/site';
import { routeFor } from '../src/route-file';
import { readRegion } from './world';

/** The station made by hand (#151). That it leaves every track and wire free is looked at in station-clearance.test.ts. */
describe('Metropark', () => {
  const { file, line, squares } = readRegion('new-jersey');
  const site = new Site(file);
  const station = make({ file, line } as Parameters<typeof make>[0]);

  it('has track 4 where the map has it, all along its platform', () => {
    const { x, y } = file.tracks['4'];
    const beside = x.flatMap((v, i) => (Math.hypot(v - ANCHOR[0], y[i] - ANCHOR[1]) < 400 ? [site.where(v, y[i])] : [])).filter(([u]) => u > TWO.from && u < TWO.to);
    expect(beside.length).toBeGreaterThan(40);
    for (const [u, o] of beside) expect(Math.abs(o - FOUR), `at ${u}`).toBeLessThan(0.15);
  });

  it('takes the place of the platforms and of its own buildings, and leaves those around it', () => {
    const { platform, building } = station.replaces!;
    expect(squares.flatMap((s) => s.platforms).filter((p) => platform!(p))).toHaveLength(2);
    const gone = squares.flatMap((s) => s.buildings).filter((b) => building!(b));
    expect(gone.length).toBeGreaterThan(15);
    for (const { p } of gone) expect(Math.hypot(p[0][0] - ANCHOR[0], p[0][1] - ANCHOR[1])).toBeLessThan(420);
  });

  it('leaves no building of the map where it builds its own', () => {
    const { building, tree } = station.replaces!;
    const box = ({ u, o }: { u: readonly number[]; o: readonly number[] }) => ({ u: [Math.min(...u), Math.max(...u)], o: [Math.min(...o), Math.max(...o)] });
    const own = [
      ...SHELTERS, TICKETS, HOUSE, TOWER, LIFT, OFFICE, ...JOINS,
      ...GARAGES.map(({ p }) => ({ u: p.map(([u]) => u), o: p.map(([, o]) => o) })),
      ...STAIRS.map(({ u, half, path }) => ({ u: [u - half, u + half], o: path.map(([o]) => o) })),
      ...[BRIDGE, LINK].map(({ from, to, half }) => ({ u: [from[0] - half, from[0] + half], o: [from[1], to[1]] })),
      ...(['one', 'two'] as const).map((way) => ({ u: [SIDES[way].from, SIDES[way].to], o: [across(way, EDGE), across(way, SIDES[way].back)] })),
    ].map(box);
    const left = squares.flatMap((s) => s.buildings).filter((b) => Math.hypot(b.p[0][0] - ANCHOR[0], b.p[0][1] - ANCHOR[1]) < 450 && !building!(b));
    const over = left.flatMap(({ p }) => {
      // Its corners, and places within it between them and its middle
      const at = p.map(([x, y]) => site.where(x, y));
      const middle = [0, 1].map((k) => at.reduce((s, q) => s + q[k], 0) / at.length);
      const spots = at.flatMap((q) => [0.05, 0.35, 0.65, 1].map((t) => q.map((v, k) => v + (middle[k] - v) * t)));
      return own.filter(({ u, o }) => spots.some(([a, b]) => a > u[0] && a < u[1] && b > o[0] && b < o[1])).map(({ u, o }) => `${u.map((v) => v.toFixed(0)).join(' to ')}, ${o.map((v) => v.toFixed(0)).join(' to ')}`);
    });
    expect(over).toEqual([]);
    expect(tree!(...site.flat(7, -15))).toBe(true);
    expect(tree!(...site.flat(150, 18))).toBe(true);
    expect(tree!(...site.flat(150, 60))).toBe(false);
  });

  it('lets every pole of the wires past the edge of its roof', () => {
    for (const way of ['one', 'two'] as const) for (const u of POLES) {
      const bay = bays(SIDES[way]).find((b) => u > b.u[0] - 0.3 && u < b.u[1] + 0.3);
      if (bay) expect(bay.notch ? ROOF.notch : ROOF.out - 0.07, `pole at ${u} of platform ${way}`).toBeGreaterThan(POLE.out + POLE.half);
    }
  });

  it('has its name in front of the driver at the stop, both ways', () => {
    for (const [way, board] of [['north', [NAMES.across.one, across('one', EDGE + 2)]], ['south', [NAMES.across.two, across('two', EDGE + 2)]]] as const) {
      const route = routeFor(file, way);
      const { mark } = route.data.stations.find((s) => s.name === 'Metropark')!;
      const ahead = route.locate([site.flat(board[0], board[1])])[0] - mark;
      expect(ahead, way).toBeGreaterThan(6);
      expect(ahead, way).toBeLessThan(25);
    }
  });
});
