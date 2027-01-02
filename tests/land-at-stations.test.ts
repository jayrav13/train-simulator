import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PYTHON = 'tools/route/.venv/bin/python';

/** A made-up station on a line that runs north, and what lies beside it. All heights are in metres. */
const MADE_UP = `
import json, sys
sys.path.insert(0, "tools/route")
import numpy as np
import shapely
from shapely import LineString, box
import land, railways, streets

out = {}
y = np.arange(0, 501, 5.0)
track = lambda x: {"q": np.column_stack([np.full(len(y), x), y]), "z": np.full(len(y), 10.0)}
nowhere = lambda p: np.zeros(len(p), bool)
across = lambda at, *x: np.column_stack([x, np.full(len(x), float(at))])

# Two tracks 4 m apart, an outer platform to the right of them, and an island between the left one and another track
laid = {0: track(0), 1: track(4), 2: track(-9)}
outer, island = box(5.7, 200, 9, 300), box(-7.3, 200, -1.7, 300)
lines = [LineString(t["q"]) for t in laid.values()]

rise = land.yard([outer, island], lines, nowhere)
here = np.arange(9, 30, 0.25)
up = rise(across(250, *here))
slopes = np.diff(up[np.isfinite(up)]) / 0.25
out["yard"] = [float(up[0]), float(slopes.max()), bool(np.isinf(up[-1])), bool(np.isinf(land.yard([outer], lines, lambda p: ~nowhere(p))(across(250, 15.0))[0]))]

behind = land.Behind([outer, island], laid, nowhere)
def gone(at, x, track):
    share, way = behind(across(at, x), np.array([track * len(y) + int(at / 5)]))
    return [round(float(share[0]), 2), (way[0].round(2) + 0.0).tolist()]
# At its back, below it, far from it, near its end, and beside the island
out["behind"] = [gone(250, 12, 1), gone(250, 6, 1), gone(100, 12, 1), gone(205, 12, 1), gone(250, -5, 0)]
out["by hand"] = float(land.Behind([outer], laid, lambda p: ~nowhere(p))(across(250, 12.0), np.array([len(y) + 50]))[0][0])

houses = land.Houses([box(14, 100, 25, 120), box(80, 100, 90, 120)], lines)
d = np.array([13.9, 12, 9.5, 5, 9.5])
out["house"] = houses(np.array([[17.9, 110], [16, 110], [9.5 + 4, 110], [9, 110], [13.5, 200]]), d).round(2).tolist()

# A path along a sheer bank, one down it, and one on level land
bank = lambda x, y: np.where(np.asarray(x) > 20, 0.0, 8.0)
out["paths"] = [sum(g.length for g in streets.walkable(LineString(g), 1.8, bank)) for g in ([(20, 0), (20, 60)], [(0, 30), (40, 30)], [(40, 0), (40, 60)])]

# A street along x that goes on as a bridge over a deep place, and the same one where the land below is hardly lower
def ends(low):
    class Survey:
        def __call__(self, x, y): return np.where(np.asarray(x) > 30, low, 10.0) * 1.0
        def below(self, x, y): return np.full(len(x), land.BELOW)
    way = lambda n, g, **tags: {"type": "way", "tags": {"highway": "secondary", "lanes": "2", **tags}, "nodes": [n + k for k in range(len(g))], "geometry": g}
    ways = [way(0, [(-60, 0), (-20, 0), (30, 0)]), way(2, [(30, 0), (80, 0)], bridge="yes")]
    main = [LineString([(45, -300), (45, 300)])]
    far = lambda p: (np.abs(p[:, 0] - 45), np.full(len(p), low))
    beds = land.Beds(ways, lambda w: np.array(w["geometry"], float), main, Survey(), far, lambda p: np.ones(len(p), bool), lambda p: np.zeros(len(p)))
    beds.ledges(main, [], Survey())
    p = np.array([[28, 0], [32, 0], [34, 2], [37, 0]], float)
    return [len(beds.tips), beds(p, Survey()(*p.T)).round(1).tolist()]
out["end at a bridge"], out["end above a low step"] = ends(3.0), ends(9.0)
print(json.dumps(out))
`;

describe.skipIf(!existsSync(PYTHON))('the land at a made-up station', () => {
  const { stdout, stderr } = spawnSync(PYTHON, ['-c', MADE_UP], { encoding: 'utf8' });
  const made = (stdout ? JSON.parse(stdout) : {}) as Record<string, never>;

  it('is made without a word of complaint', () => expect(stderr).toBe(''));

  it('climbs behind a platform as a slope and not at once, but at a station made by hand', () => {
    const [foot, steepest, free, hand] = made.yard as [number, number, boolean, boolean];
    expect(foot).toBe(0);
    expect(steepest).toBeLessThan(0.9);
    expect([free, hand]).toEqual([true, true]);
  });

  it('has no bank behind a platform with only land there, and keeps it everywhere else', () => {
    const [back, below, far, end, island] = made.behind as [number, [number, number]][];
    expect(back).toEqual([1, [1, 0]]);
    expect([below[0], far[0], island[0]]).toEqual([0, 0, 0]);
    expect(end[0]).toBeGreaterThan(0);
    expect(end[0]).toBeLessThan(1);
    expect(made['by hand']).toBe(0);
  });

  it('ends its bank before a house, and never takes it from below the track', () => {
    const [wall, near, before, track, elsewhere] = made.house as number[];
    expect([wall, track, elsewhere]).toEqual([0, 1, 1]);
    expect(near).toBe(0);
    expect(before).toBeLessThan(0.2);
  });

  it('has no path along or down a sheer bank', () => {
    const [along, down, level] = made.paths as number[];
    expect(level).toBe(60);
    expect(along).toBeLessThan(10);
    expect(down).toBeLessThan(40);
  });

  it('ends a street at a bridge far above the land there, without a cone below the bridge', () => {
    const [tips, [street, past, beside, further]] = made['end at a bridge'] as [number, number[]];
    expect([tips, street]).toEqual([1, 10]);
    expect(Math.max(past, beside, further)).toBe(3);
    const [none, [, eased]] = made['end above a low step'] as [number, number[]];
    expect(none).toBe(0);
    expect(eased).toBeGreaterThan(9);
  });
});
