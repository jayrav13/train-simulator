import { describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor, type Platform } from '../src/route-file';
import { BOARD } from '../src/render/textures';
import { readRegion } from './world';

vi.setConfig({ testTimeout: 60_000 });

/** These stations are made by hand, with boards of their own, or stand in a hall below ground. */
const BY_HAND = ['secaucus', 'newark-penn', 'new-york-penn', 'new-brunswick'];
/** Places where no board can be read, each for a reason found by looking */
const NOT_READ: string[] = [];

describe.each(REGIONS)('stations of $name', ({ id }) => {
  const { file, line, squares, buried } = readRegion(id);
  const platforms = squares.flatMap((s) => s.platforms);
  const high = file.look.platformHeight;
  const tracks = [...Object.values(file.tracks), ...line.sides].flatMap((t) => t.x.map((x, i): [number, number, number] => [x, t.y[i], t.z[i]])).filter(([x, y]) => !buried(x, y));
  /** Distance from a point to the middle of the nearest track, whose points are 5 m apart or less */
  const clear = (x: number, y: number) => {
    const near = tracks.filter(([u, v]) => Math.abs(u - x) < 9 && Math.abs(v - y) < 9);
    return Math.min(...near.map(([u, v]) => Math.hypot(u - x, v - y)), 9);
  };
  /** Ends of a board */
  const ends = ([x, y, angle, width]: NonNullable<Platform['boards']>[number]) => [-0.5, 0.5].map((k) => [x + Math.cos(angle) * width * k, y + Math.sin(angle) * width * k]);

  it('boards, shelters, lamps, benches and stairs keep clear of every track', () => {
    for (const p of platforms) {
      for (const b of p.boards ?? []) for (const [x, y] of ends(b)) expect(clear(x, y), `${p.name} board`).toBeGreaterThan(1.7);
      for (const [x, y] of [...(p.lamps ?? []), ...(p.benches ?? []), ...(p.shelters ?? [])]) expect(clear(x, y), p.name).toBeGreaterThan(1.7);
      for (const f of p.flights ?? []) for (const [x, y] of f.p) expect(clear(x, y), `${p.name} stairs`).toBeGreaterThan(1.7);
      for (const r of p.rails ?? []) for (const [x, y] of r) expect(clear(x, y), `${p.name} railing`).toBeGreaterThan(1.7);
    }
  });

  it('a name can be read from the cab at every stop, or while rolling in', () => {
    const unread: string[] = [];
    for (const way of ['north', 'south'] as const) {
      const route = routeFor(file, way);
      for (const s of file.directions[way].stations) {
        if (BY_HAND.includes(s.id)) continue;
        const boards = platforms.filter((p) => p.name === s.name).flatMap((p) => p.boards ?? []);
        // From the stop back to where the nose comes along the platform
        const read = [0, 20, 40, 60, 90].some((back) => {
          const [a, b] = [route.position(s.mark - back), route.position(s.mark - back + 12)];
          const long = Math.hypot(b.x - a.x, b.y - a.y);
          const [fx, fy] = [(b.x - a.x) / long, (b.y - a.y) / long];
          return boards.some((board) => {
            // Camera 2: 60 degrees high on a picture of 1200 x 750 points
            const seen = ends(board).map(([x, y]) => [(x - a.x) * fx + (y - a.y) * fy, (x - a.x) * fy - (y - a.y) * fx]);
            if (seen.some(([ahead]) => ahead < 3)) return false;
            const [u, v] = seen.map(([ahead, side]) => (649.5 * side) / ahead);
            const tall = (649.5 * (board[3] / BOARD)) / Math.min(seen[0][0], seen[1][0]);
            return Math.max(Math.abs(u), Math.abs(v)) < 590 && Math.abs(u - v) >= 60 && tall >= 12;
          });
        });
        if (!read) unread.push(`${s.id} ${way}`);
      }
    }
    expect(unread).toEqual(NOT_READ.filter((n) => file.directions.north.stations.some((s) => n.startsWith(s.id))));
  });

  it('warning strips lie only along edges beside a track', () => {
    for (const p of platforms) {
      for (const piece of p.strip) {
        const [x, y] = [0, 1].map((k) => piece.reduce((sum, q) => sum + q[k], 0) / piece.length);
        if (!buried(x, y)) expect(clear(x, y), `${p.name} at ${x.toFixed()}, ${y.toFixed()}`).toBeLessThan(5);
      }
    }
  });

  it('no bridge lies on a platform', () => {
    const floors = platforms.flatMap((p) => p.top.map((t) => ({ name: p.name, x: t.reduce((a, q) => a + q[0], 0) / t.length, y: t.reduce((a, q) => a + q[1], 0) / t.length, z: t.reduce((a, q) => a + q[2], 0) / t.length + high })));
    for (const d of squares.flatMap((s) => s.decks)) {
      if (d.kind === 'rail') continue; // the line's own, which carries the platform
      for (const [lx, ly, rx, ry, z] of d.sections) {
        const [x, y] = [(lx + rx) / 2, (ly + ry) / 2];
        for (const f of floors) if (Math.hypot(f.x - x, f.y - y) < 3) expect(Math.abs(z - f.z) > 2 || z < f.z - 1, `${f.name}: bridge at ${z}, floor at ${f.z}`).toBe(true);
      }
    }
  });
});
