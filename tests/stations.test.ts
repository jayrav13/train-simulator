import { describe, expect, it, vi } from 'vitest';
import { REGIONS } from '../src/regions';
import { routeFor, type Platform } from '../src/route-file';
import { clear as clearFrom, EYE } from '../src/render/cab/plan';
import { BOARD } from '../src/render/textures';
import { readRegion } from './world';

/** From the middle of the locomotive to its nose, m */
const NOSE = 10.16;

vi.setConfig({ testTimeout: 60_000 });

/** These stations are made by hand, with boards of their own, or stand in a hall below ground. */
const BY_HAND = ['secaucus', 'newark-penn', 'new-york-penn', 'new-brunswick'];
/**
 * Where no board can be read. At Broadway the train going north stands at a platform between the tracks that is too narrow
 * for one. At the others the platform ends just ahead of the train, above a high bank: the name is read while rolling in.
 */
const NOT_READ: Record<string, string[]> = {
  'new-jersey': ['rahway north cab standing', 'linden north cab standing', 'north-elizabeth north cab standing'],
  maryland: [],
  'bay-area': ['broadway north cab standing'],
};

/** Where a place right of the track, above the rails and ahead of the nose is on the screen, and how many points a metre takes there, if it is in the picture */
const shown = (right: number, up: number, ahead: number, scale: number) => {
  const [at, above] = [(right / ahead) * scale, (up / ahead) * scale];
  return ahead > 3 && Math.abs(at) < 590 && Math.abs(above) < 365 ? { at, scale: scale / ahead } : undefined;
};
/** Camera 2, in the driver's seat */
const cab = (right: number, up: number, ahead: number) => {
  const [r, u, a] = [right - EYE[0], up - EYE[1], ahead + NOSE - EYE[2]];
  return a > 3 && clearFrom(r / a, u / a) ? shown(r, u, a, 375 / Math.tan(Math.PI / 6)) : undefined;
};
/** Camera 1 as it stands at first: to the right behind the locomotive, which it looks at */
const behind = (right: number, up: number, ahead: number) => {
  const [yaw, pitch, far] = [0.35, 0.22, 38];
  const [r, u, a] = [right - far * Math.cos(pitch) * Math.sin(yaw), up - 2.5 - far * Math.sin(pitch), ahead + NOSE + far * Math.cos(pitch) * Math.cos(yaw)];
  const [side, level] = [r * Math.cos(yaw) + a * Math.sin(yaw), a * Math.cos(yaw) - r * Math.sin(yaw)];
  return shown(side, u * Math.cos(pitch) + level * Math.sin(pitch), level * Math.cos(pitch) - u * Math.sin(pitch), 375 / Math.tan((25 * Math.PI) / 180));
};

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

  it('a name can be read at every stop, standing and rolling in, from the cab and from behind', () => {
    const unread: string[] = [];
    for (const way of ['north', 'south'] as const) {
      const route = routeFor(file, way);
      for (const stop of file.directions[way].stations) {
        if (BY_HAND.includes(stop.id)) continue;
        const boards = platforms.filter((p) => p.name === stop.name).flatMap((p) => p.boards ?? []);
        /** Whether one is large enough for a view from the train with its nose at `s`: 60 x 12 points on a picture of 1200 x 750 */
        const read = (view: typeof cab, s: number) => {
          const [a, b] = [route.position(s), route.position(s + 12)];
          const long = Math.hypot(b.x - a.x, b.y - a.y);
          const [fx, fy] = [(b.x - a.x) / long, (b.y - a.y) / long];
          return boards.some((board) => {
            const tall = board[3] / BOARD;
            const seen = ends(board).map(([x, y]) => view((x - a.x) * fy - (y - a.y) * fx, board[4] + tall / 2 - a.z, (x - a.x) * fx + (y - a.y) * fy));
            if (!seen[0] || !seen[1]) return false;
            return Math.abs(seen[0].at - seen[1].at) >= 60 && tall * Math.min(seen[0].scale, seen[1].scale) >= 12;
          });
        };
        const rolling = [5, 10, 15, 30, 45, 60, 75, 90].map((back) => stop.mark - back);
        for (const [name, view] of [['cab', cab], ['behind', behind]] as const) {
          if (!read(view, stop.mark)) unread.push(`${stop.id} ${way} ${name} standing`);
          if (!rolling.some((s) => read(view, s))) unread.push(`${stop.id} ${way} ${name} rolling in`);
        }
      }
    }
    expect(unread).toEqual(NOT_READ[id]);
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
    const inside = (x: number, y: number, p: [number, number][]) => p.reduce((odd, [x0, y0], i) => {
      const [x1, y1] = p[(i + 1) % p.length];
      return y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0) ? !odd : odd;
    }, false);
    for (const d of squares.flatMap((s) => s.decks)) {
      if (d.kind === 'rail') continue; // the line's own, which carries the platform
      for (const [lx, ly, rx, ry, z] of d.sections) {
        const [x, y] = [(lx + rx) / 2, (ly + ry) / 2];
        for (const p of platforms) {
          if (!inside(x, y, p.p)) continue;
          const floor = Math.max(...p.top.flat().map((q) => q[2])) + high;
          expect(z > floor + 2 || z < floor - 1, `${p.name}: bridge at ${z}, floor at ${floor}`).toBe(true);
        }
      }
    }
  });
});
