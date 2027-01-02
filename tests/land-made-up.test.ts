import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PYTHON = 'tools/route/.venv/bin/python';

/** Made-up tracks and streets of a region, with and without something far away, and a bridge over uneven land. All heights are in metres. */
const MADE_UP = `
import json, sys
sys.path.insert(0, "tools/route")
import numpy as np
import shapely
from shapely import LineString
import land, scenery

STEP = 5.0
out = {}

class Hills:
    def __call__(self, x, y): return 8 + np.sin(x / 40) * 1.5 + np.sin(y / 23)
    def below(self, x, y): return np.full(len(x), land.BELOW)

def region(tracks, streets):
    """The land by the rules of the build: for each track its x and where it runs from and to, and for each street its points"""
    laid = {}
    for n, (x, a, b) in enumerate(tracks):
        y = np.arange(a, b + 1, STEP)
        q = np.column_stack([x + np.sin(y / 300) * 4, y])
        laid[n] = {"q": q, "z": np.full(len(q), 11.0) + np.sin(y / 200), "bridge": np.zeros(len(q), bool)}
    lines, none = [LineString(t["q"]) for t in laid.values()], np.zeros(sum(len(t["q"]) for t in laid.values()), bool)
    near, dem = land.Nearest(list(laid.values()), ~none), Hills()
    ways = [{"type": "way", "tags": {"highway": "secondary", "lanes": "2"}, "nodes": [(n, k) for k in range(len(g))], "geometry": g} for n, g in enumerate(streets)]
    at = lambda w: np.array(w["geometry"], float)
    nobody = lambda p: np.zeros(len(p), bool)
    beds = land.Beds(ways, at, lines, dem, near, lambda p: np.ones(len(p), bool), lambda p: np.zeros(len(p)))
    bank = lambda p: np.where((d := near(p))[0] < 14, d[1] - land.BELOW, dem(*p.T))
    low = land.Streets(ways, at, lines, [], dem, near, land.Beside(laid, np.concatenate([t["z"] for t in laid.values()]), none, none),
                       land.Abutments(laid, none, dem, none, dem), nobody, beds, lambda x, y: bank(np.column_stack([x, y])), [])
    cuts = lambda chunk: low.cuts(chunk, 500, 2.5, lambda x, y: bank(np.column_stack([x, y])), shapely.Polygon())[:2]
    return low, lambda p: low(p, beds(p, bank(p))), cuts

# A street that winds along the line for 2 km, some of it below the line and some above, and ones that meet it
wind = [(11 + np.sin(y / 31) * 3, y) for y in range(0, 2001, 7)]
side = [[(11, y), (30, y + 9), (80, y + 4)] for y in range(100, 2000, 90)]
here = np.stack(np.meshgrid(np.arange(-40, 60, 1.0), np.arange(0, 900, 1.0)), -1).reshape(-1, 2)
few, one, cuts_one = region([(0, 0, 2000)], [wind, *side])
# Another track and street at the far end, so that the outlines run together, and a line with a street of its own on the other side
more, two, cuts_two = region([(0, 0, 2000), (-300, -300, 100), (20, 1700, 2400)], [wind, *side, [(-290, -300), (-289, 100)], [(-9, 1600), (-10, 2300)]])
window = shapely.box(-60, 0, 60, 900)
shape = lambda low: shapely.union_all([*low.parts, *low.high]).intersection(window)
out["far away"] = [float(np.abs(one(here) - two(here)).max()), shape(few).symmetric_difference(shape(more)).area, shape(few).area > 1000]
ones, twos = ([json.dumps(c(k)) for k in ((0, 0), (0, 1))] for c in (cuts_one, cuts_two))
# The same pieces, each of which begins at another corner
def turned(g):
    ring = lambda r: np.roll(shapely.get_coordinates(r)[:-1], 3, axis=0)
    return shapely.Polygon(ring(g.exterior), [ring(h) for h in g.interiors])
few.parts = np.array([turned(g) for g in few.parts])
few.high = [turned(g) for g in few.high]
few.tree, few.ledge = shapely.STRtree(few.parts), shapely.STRtree(few.high)
ones = ones if ones == [json.dumps(cuts_one(k)) for k in ((0, 0), (0, 1))] else "another order"
out["the file of a square"] = [ones == twos, min(map(len, ones)) > 1000]

t = {"q": np.column_stack([np.zeros(21), np.arange(21) * 5.0]), "z": np.arange(21) * 0.05}
d, z = land.Nearest([t], np.ones(21, bool))(np.array([[5, 40], [5, 42.5], [-5, 44], [3, 104]], float))
out["beside a track"] = [d.round(3).tolist(), z.round(3).tolist()]

g = LineString([(0, 0), (30, 0.02), (60, 0), (130, 0), (130, 40), (0, 40)]).buffer(3)
less = land.simpler(g, 0.05)
# Two tracks 4 m apart whose points are not side by side, and places 1.5 m from the lower one
pair = [{"q": np.column_stack([np.full(21, x), np.arange(21) * 5.0 + y]), "z": np.full(21, h)} for x, y, h in ((0, 0, 10.0), (4, 2.5, 12.0))]
d, z = land.Nearest(pair, np.ones(42, bool))(np.column_stack([np.full(80, 1.5), np.linspace(10, 50, 80)]))
out["between two tracks"] = [float(np.ptp(d)) < 1e-9, round(float(d[0]), 6), sorted({*z.tolist()})]

out["simpler"] = [less.is_valid, len(shapely.get_coordinates(less)) < len(shapely.get_coordinates(g)), less.hausdorff_distance(g) < 0.1]
# One that reaches 8 cm over the border of a chunk
over = land.simpler(shapely.Polygon([(470, 0), (499.7, 9), (500.08, 10), (499.7, 11), (470, 20)]), 0.15)
c = shapely.get_coordinates(over)
out["on a border"] = int(((np.diff(c[:, 0]) == 0) & (np.abs(np.diff(c[:, 1])) > 0.1) & (c[1:, 0] == 500)).sum())

def bridge(land_at, fixed=()):
    at = np.arange(0, 61, 6.0)
    z = scenery.clear_of_land(np.column_stack([at, at * 0]), at, np.full(len(at), 10.0), 5, lambda x, y: np.where(np.abs(x - land_at[0]) < 1, land_at[1], 2.0), fixed)
    return z.round(2).tolist()
out["a ridge between two cross-sections"] = bridge((27, 10.2))
out["what is left of the bridge in the survey"] = bridge((27, 12))
out["at its end"] = bridge((1, 10.2))
out["where it meets another"] = [bridge((24 + off, 10 + up), [24]) for off in (0, 2, 4, -3) for up in (0.2, 0.5, 0.55)]
out["close to its end"] = [bridge((off, 10 + up)) for off in (2, 2.8, 4) for up in (0.2, 0.55)]
print(json.dumps(out))
`;

describe.skipIf(!existsSync(PYTHON))('the land of a made-up region', () => {
  const { stdout, stderr } = spawnSync(PYTHON, ['-c', MADE_UP], { encoding: 'utf8' });
  const made = (stdout ? JSON.parse(stdout) : {}) as Record<string, never>;

  it('is made without a word of complaint', () => expect(stderr).toBe(''));

  it('stays as it is where nothing was added, to the last digit', () => {
    const [height, area, some] = made['far away'] as [number, number, boolean];
    expect(Math.max(height, area)).toBeLessThan(1e-6);
    expect(some).toBe(true);
  });

  it('goes by the line of a track and not by its points', () => {
    expect(made['beside a track']).toEqual([[5, 5, 5, 5], [0.4, 0.425, 0.44, 1]]);
  });

  it('takes the nearer of two tracks all the way, wherever their points are', () => expect(made['between two tracks']).toEqual([true, 1.5, [10]]));

  it('writes the same file for a square where nothing was added', () => expect(made['the file of a square']).toEqual([true, true]));

  it('lifts a bridge no more than a little, and no steeper than a ramp beside its end or another bridge', () => {
    for (const z of [...(made['where it meets another'] as number[][]), ...(made['close to its end'] as number[][])]) {
      expect(Math.max(...z)).toBeLessThanOrEqual(10.6);
      expect([z[0], z[10]]).toEqual([10, 10]);
      for (let k = 1; k < z.length; k++) expect(Math.abs(z[k] - z[k - 1])).toBeLessThanOrEqual(0.07 * 6 + 0.011);
    }
    for (const z of made['where it meets another'] as number[][]) expect(z[4]).toBe(10);
  });

  it('has outlines with fewer corners that are hardly moved', () => expect(made.simpler).toEqual([true, true, true]));

  it('has no edge on the border of two chunks, where no wall could stand', () => expect(made['on a border']).toBe(0));

  it('never lies on a bridge, which rises over it a little', () => {
    const over = made['a ridge between two cross-sections'] as number[];
    expect(Math.min(over[4], over[5])).toBeGreaterThanOrEqual(10.24);
    expect([over[0], over[10]]).toEqual([10, 10]);
    expect(Math.max(...over)).toBeLessThan(10.3);
    for (const what of ['what is left of the bridge in the survey', 'at its end']) expect(made[what]).toEqual(Array(11).fill(10));
  });
});
