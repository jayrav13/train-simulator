import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PYTHON = 'tools/route/.venv/bin/python';

/** Made-up streets beside a track, and how high the land is that is kept high for them. All heights are in metres. */
const MADE_UP = `
import json, sys
sys.path.insert(0, "tools/route")
import numpy as np
import shapely
from shapely import LineString
import land

class Flat:
    def __call__(self, x, y): return np.full(len(x), 8.0)
    def below(self, x, y): return np.full(len(x), land.BELOW)

def beds(streets, track):
    """Each street as its tags, its nodes, where they are, and its height from x and y. The rails are at 5 m, along x = track."""
    line = LineString([(track, -100), (track, 100)])
    ways = [{"type": "way", "tags": t, "nodes": n, "geometry": g} for t, n, g, _ in streets]
    nearest = lambda p: (np.abs(p[:, 0] - track), np.full(len(p), 5.0))
    b = land.Beds(ways, lambda w: np.array(w["geometry"], float), [line], Flat(), nearest, lambda p: np.ones(len(p), bool), lambda p: np.zeros(len(p)))
    b.heights = np.concatenate([streets[k][3](*shapely.get_coordinates(g).T) for k, g in zip(b.of, b.pieces)])
    b.ledges([line], [])
    return lambda p: b(np.array(p, float), np.full(len(p), 8.0), True).round(2).tolist()

service, wide, lane = {"highway": "service"}, {"highway": "secondary", "lanes": "3"}, {"highway": "secondary_link"}  # 5.5, 12.7 and 5.9 m wide
level = lambda z: lambda x, y: np.full(len(x), float(z))
along = lambda x, n=(1, 2): (n, [(x, -60), (x, 60)])
out = {}
# A street 11 m from the track, and a bridge over it that ends 2 m past its middle
out["bridge"] = beds([(service, *along(0), level(10)), (wide, (3, 4), [(-2, 0), (60, 0)], level(15))], -11)([(x, 0) for x in np.arange(-2.7, 2.71, 0.1)])
# A level street, and a ramp that leaves it and climbs by 10 %
way = np.array([np.sin(0.12), np.cos(0.12)])
out["ramp"] = beds([(service, (1, 5, 2), [(0, -60), (0, 0), (0, 60)], level(10)), (lane, (5, 6), [(0, 0), tuple(way * 60)], lambda x, y: 10 + 0.1 * np.hypot(x, y))], -11)([way * v for v in (10, 15, 20, 25, 30, 40)])
# Two streets side by side, half a metre apart, the higher one further from the track
beside = lambda high, track: beds([(service, *along(0), level(10)), (service, *along(6, (3, 4)), level(high))], track)
out["low step"] = beside(11.9, -11)([(x, 0) for x in np.arange(0, 6.01, 0.25)])
# The same far from the track, where only the higher one is kept high: the top of the wall, as exactly as its outline is known
out["wall"] = beside(14, -60)([(x, 0) for x in np.arange(2.65, 3.26, 0.05)])
print(json.dumps(out))
`;

// The checks on GitHub only have the built data.
describe.skipIf(!existsSync(PYTHON))('land that is kept high for a street', () => {
  const { stdout, stderr } = existsSync(PYTHON) ? spawnSync(PYTHON, ['-c', MADE_UP], { encoding: 'utf8' }) : { stdout: '', stderr: '' };
  const heights = (name: string) => {
    expect(stdout, stderr).toContain(name);
    return (JSON.parse(stdout) as Record<string, number[]>)[name];
  };

  it('does not rise to the end of a bridge over it, not even at its edges', () => {
    for (const z of heights('bridge')) expect(Math.abs(z - 10)).toBeLessThan(0.3);
  });

  it('climbs with a ramp that leaves another street', () => {
    heights('ramp').forEach((z, i) => expect(Math.abs(z - [11, 11.5, 12, 12.5, 13, 14][i]), `${i}: ${z}`).toBeLessThan(0.35));
  });

  it('slopes between two that lie side by side, as no wall can stand there', () => {
    const z = heights('low step');
    z.slice(1).forEach((v, i) => expect(Math.abs(v - z[i])).toBeLessThan(0.8));
    expect([z[0], z[z.length - 1]].map((v) => Math.round(v * 10) / 10)).toEqual([10, 11.9]);
  });

  it('is as high as the street all along the top of a wall', () => {
    for (const z of heights('wall')) expect(Math.abs(z - 14)).toBeLessThan(0.1);
  });
});
