import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PYTHON = 'tools/route/.venv/bin/python';

/** Small made-up tracks of another railway, one for each thing that could go wrong without a word. All of it lies at 8 m, and the rails BELOW that. */
const MADE_UP = `
import io, json, sys
from contextlib import redirect_stdout
sys.path.insert(0, "tools/route")
import numpy as np
import shapely
from shapely import LineString, Polygon, box
import railways, scenery

STEP = 5.0
conf = {"name": "X", "gauge": 1.676, "current": "third rail"}
flat = lambda x, y: np.full(len(x), 8.0)

def lay(*lines, roads=(), ours=(), built_over=Polygon()):
    """Each line as its nodes, where they are, and for each edge whether it is a bridge and in a tunnel"""
    found = [(n, np.array(p, float), both) for n, p, both in lines]
    with redirect_stdout(io.StringIO()) as said:
        out, mouths = railways.tracks(conf, [{"nodes": n} for n, *_ in lines], found, [p for _, p, _ in found], STEP, lambda p: np.zeros(len(p)), flat,
                                      list(ours), [LineString(r) for r in roads], built_over)
    return out, mouths, said.getvalue()

OPEN, DEEP, BRIDGE = (False, False), (False, True), (True, False)
ends = lambda out: [[*t["q"][0].round(1).tolist(), *t["q"][-1].round(1).tolist()] for t in out]
out = {}

got, mouths, _ = lay(([1, 2, 3], [(0, 0), (0, 600), (0, 610)], [OPEN, DEEP]))
out["switch behind a mouth"] = [ends(got), len(mouths)]

got, mouths, _ = lay(([1, 2, 3], [(0, 0), (0, 200), (0, 500)], [OPEN, DEEP]), ([4, 5, 6], [(5, 0), (5, 230), (5, 500)], [OPEN, DEEP]))
with redirect_stdout(io.StringIO()):
    out["side by side"] = [ends(got), railways.roofs(mouths, lambda x, y: np.full(len(x), 8.0))[0][0][1]]

got, *_ = lay(([1, 2], [(0, 0), (0, 200)], [OPEN]), ([3, 2], [(40, 0), (0, 200)], [OPEN]))
out["one end for two"] = len(got)

# 15 m between two switches, all of it below a building
got, *_ = lay(([1, 2, 3], [(0, 0), (0, 100), (0, 200)], [OPEN] * 2), ([4, 5, 6], [(10, 0), (10, 112), (10, 200)], [OPEN] * 2), ([2, 5], [(0, 100), (10, 112)], [OPEN]), built_over=box(1, 95, 9, 115).buffer(3))
out["unknown"] = [float(v) for t in got for v in t["z"]]

# A viaduct of 600 m over a street after 60 m and a track after 300 m
ours = {"q": np.column_stack([np.linspace(-100, 100, 41), np.full(41, 400.0)]), "z": np.full(41, 8.0)}
got, _, said = lay(([1, 2, 3, 4], [(0, 0), (0, 100), (0, 700), (0, 800)], [OPEN, BRIDGE, OPEN]), roads=[[(-50, 160), (50, 160)]], ours=[ours])
out["over a street"] = [float(np.interp(160, got[0]["q"][:, 1], got[0]["z"])) - scenery.DECK - scenery.RAIL_DEPTH - 8, said.count("too low")]

# In the open from end to end of the map, and on into a tunnel
got, mouths, _ = lay(([1, 2, 3], [(0, 0), (0, 100), (0, 300)], [OPEN, DEEP]))
walls = railways.walls(got, [], lambda x, y: np.full(len(x), 8.0), lambda p: np.full(len(p), 8.0))
out["walls"] = [len(walls), sum(LineString([p[:2] for p in w]).intersects(LineString(got[0]["q"][1:-1])) for w in walls)]

# Two viaducts that part: from one middle to 20 m between them
part = lambda end: {"q": np.column_stack([np.linspace(0, end, 41), np.linspace(0, 200, 41)]), "z": np.full(41, 15.0), "line": "X"}
here, there = part(0), part(20)
deck = scenery.slab(here["q"][::2], here["z"][::2] - scenery.DECK, 2.25, "viaduct", 1)
out["kerbs"] = scenery.over_rails(deck, [there], STEP)
out["kerbs of one below"] = scenery.over_rails(deck, [{**there, "z": there["z"] - 7}], STEP)
print(json.dumps(out))
`;

// The checks on GitHub only have the built data.
describe.skipIf(!existsSync(PYTHON))('tracks of another railway, made up', () => {
  const { stdout, stderr } = existsSync(PYTHON) ? spawnSync(PYTHON, ['-c', MADE_UP], { encoding: 'utf8' }) : { stdout: '', stderr: '' };
  const result = <T>(name: string): T => {
    expect(stdout, stderr).toContain(name);
    return (JSON.parse(stdout) as Record<string, T>)[name];
  };

  it('are drawn 15 m into a tunnel, also where the map has a switch before that', () => {
    expect(result('switch behind a mouth')).toEqual([[[0, 0, 0, 615]], 1]);
  });

  it('reach under the roof that tunnels side by side have between them', () => {
    const [ends, roof] = result<[number[][], number]>('side by side');
    for (const [, , , to] of ends) expect(to).toBeGreaterThanOrEqual(roof + 10);
    expect(roof).toBeGreaterThan(220);
  });

  it('can end two at one place', () => expect(result('one end for two')).toBe(2));

  it('have a height where the survey knows none', () => {
    for (const z of result<number[]>('unknown')) expect(Math.abs(z - 8)).toBeLessThan(1);
  });

  it('are high enough over the first street that a viaduct crosses', () => {
    const [room, warned] = result<[number, number]>('over a street');
    expect(room).toBeGreaterThan(4.4);
    expect(warned).toBe(0);
  });

  it('have no wall across them, also where all walls are one line', () => {
    const [walls, across] = result<[number, number]>('walls');
    expect(walls).toBeGreaterThan(0);
    expect(across).toBe(0);
  });

  it('have no edge of another viaduct across them where two part', () => {
    const open = result<number[]>('kerbs');
    // The other one leaves to the right, and is on that edge up to where there is room for both, about 41 m from the switch.
    expect(open.slice(0, 5)).toEqual([2, 2, 2, 2, 2]);
    expect(open.slice(5).every((k) => k === 0)).toBe(true);
    expect(result<number[]>('kerbs of one below').every((k) => k === 0)).toBe(true);
  });
});
