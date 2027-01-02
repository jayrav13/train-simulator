"""Write data/<region>/map.json, the small map beside the train and in Career (src/ui/map, src/ui/career-map.ts).

It is made from what is already there: streets from the map data in the cache, side tracks and water from the
finished region in public/route. So it can run alone, after a build: `npm run route:map -- <region>`. The line
is there for Career, which shows regions that are not loaded: the map beside the train draws it from the route.
`length` and `stations` are also there to notice a file that no longer fits (tests/map-data.test.ts).
"""

import json
import math
import subprocess
import sys
from collections import Counter, defaultdict

import numpy as np
from scipy.ndimage import label
from shapely import LineString

import pack
from config import CACHE, CONF, OUT, REGION, REGIONS, ROOT

# Streets by size, and how far each may be moved to save points, m
SIZES = [
    ({"motorway", "trunk", "motorway_link", "trunk_link"}, 12),
    ({"primary", "secondary", "primary_link"}, 8),
    ({"tertiary", "residential", "unclassified", "secondary_link", "tertiary_link"}, 6),
]
STRAIGHT = 0.5  # ways that meet end to end become one if they turn by less than this, radians
SIDE = 1.5  # how far a side track may be moved, m
MAIN = 2  # and the line, m
# Water is flat land near sea level in the wide view, looked at in steps of this many of its 50 m cells
COARSE = 2
SEA = 0.35  # no water of the sea is higher than this, m
LEAST = (40, 25)  # smaller patches of water, or of land in it, are left out, in cells


def encode(ways):
    """Ways as text: whole metres, each point as its difference from the one before."""
    return ",".join(" ".join(map(str, np.diff(w, axis=0, prepend=[[0, 0]]).ravel().tolist())) for w in ways).replace(" -", "-")


def simple(points, off):
    return np.round(np.array(LineString(points).simplify(off, preserve_topology=False).coords)).astype(int)


def joined(ways):
    """Ways that run on into each other as one, so that there is less to store."""
    ways = [[tuple(p) for p in w.tolist()] for w in ways]
    ends = defaultdict(set)
    for i, w in enumerate(ways):
        for q in (w[0], w[-1]):
            ends[q].add(i)
    gone = set()

    def heading(a, b):
        return math.atan2(b[1] - a[1], b[0] - a[0])

    def turn(way, other):
        """How much the way bends where it runs into the other one, which begins or ends there."""
        on = other if other[0] == way[-1] else other[::-1]
        return abs((heading(*on[:2]) - heading(*way[-2:]) + math.pi) % (2 * math.pi) - math.pi)

    for i in range(len(ways)):
        if i in gone:
            continue
        for _ in range(2):  # from its end, then turned round, from its start
            while True:
                q = ways[i][-1]
                # Those that have grown past this point since no longer end here.
                others = [j for j in ends[q] if j != i and j not in gone and q in (ways[j][0], ways[j][-1])]
                j = min(others, key=lambda j: turn(ways[i], ways[j]), default=None)
                if j is None or turn(ways[i], ways[j]) > STRAIGHT:
                    break
                more = ways[j] if ways[j][0] == q else ways[j][::-1]
                ends[more[-1]].add(i)
                gone.add(j)
                ways[i] = ways[i] + more[1:]
            ways[i].reverse()
    return [w for i, w in enumerate(ways) if i not in gone]


def pieces(ways):
    """Every stretch between two points, whichever way it runs, and how often it is there."""
    return Counter(tuple(sorted(map(tuple, ab))) for w in ways for ab in zip(np.asarray(w).tolist(), np.asarray(w).tolist()[1:]))


def one(ways):
    """`joined`, making sure that no street was lost or made up."""
    out = joined(ways)
    if (made := pieces(out) - pieces(ways)) or pieces(ways) - pieces(out):
        raise SystemExit(f"ROUTE INVALID\njoining the streets of the map made up {len(made)} pieces")
    return out


def streets(geometry):
    kinds = [[] for _ in SIZES]
    for way in json.loads((CACHE / "streets.json").read_text())["elements"]:
        kind = next((k for k, (names, _) in enumerate(SIZES) if way.get("tags", {}).get("highway") in names), None)
        if kind is not None and "geometry" in way:
            w = simple(geometry(way), SIZES[kind][1])
            if len(w) > 1 and (w != w[0]).any():
                kinds[kind].append(w)
    return [[simple(w, off) for w in one(ways)] for ways, (_, off) in zip(kinds, SIZES)]


KEPT = CACHE / "far_heights.npz"
GRID = ("x0", "y0", "cell", "nx", "ny")


def keep(heights, grid):
    """Keep the heights of the wide view to the centimetre, as water is found by them and the published ones are coarser.
    The grid goes with them, as the data in use may come from another build."""
    np.savez(KEPT, heights=heights, grid=[grid[k] for k in GRID])


def far_heights(grid):
    if not KEPT.exists():
        raise SystemExit(f"{KEPT.name} of {REGION} is missing. Run: npm run route -- {REGION}")
    kept = np.load(KEPT)
    if kept["grid"].tolist() != [grid[k] for k in GRID]:
        raise SystemExit(f"{KEPT.name} of {REGION} is from a build of another area. Run: npm run route -- {REGION}")
    return kept["heights"] * 0.01


def outlines(wet):
    """Rings around the cells that are true, holes too, by the corners of the cells."""
    padded = np.pad(wet, 1)
    after = defaultdict(list)
    # Each edge between water and land, with the water on its left
    for (dy, dx), (a, b) in {(-1, 0): ((0, 0), (1, 0)), (0, 1): ((1, 0), (1, 1)), (1, 0): ((1, 1), (0, 1)), (0, -1): ((0, 1), (0, 0))}.items():
        edge = wet & ~np.roll(padded, (-dy, -dx), (0, 1))[1:-1, 1:-1]
        for j, i in np.argwhere(edge).tolist():
            after[i + a[0], j + a[1]].append((i + b[0], j + b[1]))
    rings = []
    while after:
        ring = [next(iter(after))]
        while True:
            to = after[ring[-1]].pop()
            if not after[ring[-1]]:
                del after[ring[-1]]
            if to == ring[0]:
                break
            ring.append(to)
        rings.append(np.array(ring, float))
    return rings


def water(far):
    """Outlines of the sea, and of salt ponds a little above it where the region has them."""
    h = far_heights(far)[::COARSE, ::COARSE]

    def level(within, least):
        """Cells with neighbours as high as they are, within some metres; a cell counts itself."""
        around = np.pad(h, 1, constant_values=np.inf)
        ny, nx = h.shape
        return sum(np.abs(around[j:j + ny, i:i + nx] - h) < within for j in range(3) for i in range(3)) >= least

    wet = (h <= SEA) & level(0.06, 4)
    if ponds := CONF.get("ponds"):
        wet |= (h > SEA) & (h <= ponds) & level(0.025, 6)
    for value, least in zip((True, False), LEAST):
        patches, _ = label(wet == value)
        small = np.bincount(patches.ravel()) < least
        small[0] = False
        wet[small[patches]] = not value
    size = far["cell"] * COARSE
    # At the edge of what is known, water runs on out of sight.
    (x0, x1), (y0, y1) = [(far[o], far[o] + (n - 1) * size) for o, n in (("x0", h.shape[1]), ("y0", h.shape[0]))]
    beyond = 40_000
    rings = []
    for ring in outlines(wet):
        if len(ring) < 16:
            continue
        # The middle of each edge is smoother than the corners.
        middle = (ring + np.roll(ring, -1, 0)) / 2
        half = len(middle) // 2
        parts = [LineString(p).simplify(0.75, preserve_topology=False).coords for p in (middle[:half + 1], np.vstack([middle[half:], middle[:1]]))]
        p = np.array([*parts[0][:-1], *parts[1]]) - 0.5
        x, y = far["x0"] + p[:, 0] * size, far["y0"] + p[:, 1] * size
        x = np.where(x < x0 + size, x0 - beyond, np.where(x > x1 - size, x1 + beyond, x))
        y = np.where(y < y0 + size, y0 - beyond, np.where(y > y1 - size, y1 + beyond, y))
        rings.append(np.round(np.column_stack([x, y])).astype(int))
    return rings


def write(geometry):
    """`geometry` gives the points of a way of the map data, in metres of the region."""
    route = pack.read_route((OUT / "route.bin").read_bytes())
    sides = pack.read_line((OUT / "line.json").read_text())["sides"]
    north = route["directions"]["north"]
    way = route.get("paths", {}).get("north") or route["tracks"][north["track"]]

    def at(s):
        return [round(float(np.interp(s / route["step"], np.arange(len(way[k])), way[k]))) for k in "xy"]

    parts = {
        "line": encode([simple(np.column_stack([way["x"], way["y"]]), MAIN)]),
        "streets": [encode(ways) for ways in streets(geometry)],
        "sides": encode([w for t in sides if len(w := simple(np.column_stack([t["x"], t["y"]]), SIDE)) > 1]),
        "water": encode(water(route["terrain"]["far"])),
    }
    text = json.dumps({
        "length": round((len(way["x"]) - 1) * route["step"]),
        "stations": {s["id"]: at(s["mark"]) for s in north["stations"]},
        **parts,
    }, separators=(",", ":"))
    (ROOT / "data" / REGION / "map.json").write_text(text + "\n")
    print(f"{REGION}: map.json {len(text) / 1e3:.0f} kB, " + ", ".join(f"{k} {len(json.dumps(v)) / 1e3:.0f}" for k, v in parts.items()))


if __name__ == "__main__":
    if len(sys.argv) > 1:
        from build import geometry
        write(geometry)
    else:
        for region in REGIONS:
            subprocess.run([sys.executable, __file__, region], check=True)
