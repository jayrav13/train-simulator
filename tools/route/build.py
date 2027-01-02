"""Build public/route from cached raw data (downloading whatever is missing).

Name a region from data/ to build only that one, and a place with --near to try something there (trial.py). Coordinates are UTM metres relative to the
region's first station: x east, y north, z up (NAVD88).
UTM distances here are about 0.04% short of true ground distance, which is ignored.
"""

import hashlib
import heapq
import inspect
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

import numpy as np
import shapely
import tifffile
from PIL import Image
from pyproj import Transformer
from scipy.interpolate import CubicSpline, make_smoothing_spline, splev, splprep
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, maximum_filter, maximum_filter1d
from scipy.spatial import cKDTree
from shapely import LineString, MultiPoint, Point, Polygon, make_valid, prepare, unary_union

import courtyards
import fetch
import horizon
import land
import linemap
import pack
import railways
import scenery
import stations as furnishing
import streets
import trial
import work
from config import CACHE, COACHES, COARSE_BOUNDS, COARSE_RES, CONF, CRS, IDS, OUT, REGIONS
from work import spread, stage

STEP = 5.0  # track sample spacing
MAX_GRADE = 0.025
EASE_OWN = 150.0  # over which a main track comes to a height of its own, and back to that of the others, m
SIDE_REACH = 120.0  # side tracks are drawn this far from the main ones
KNOWN = 60.0  # every track this close to the line is in the map data, as `MORE` in fetch.py asks for it
MAX_SHIFT = 1.5  # furthest the smoothed track may move from the OSM line
CHUNK, CELL, FAR_CELL = 500, 5, 50  # terrain chunk size, near and far grid spacing
ALONG = CONF.get("along", "lat")  # what rises all the way from the first station: "lat", or "lon" for a line that runs east
SQUARE = 1000  # everything beside the track is stored, and loaded, in squares of this size
QUALITY = 75  # of the aerial photos
SMALL = 256  # pixels a side of a chunk's photo for the middle distance
FINE_CELL = 2.5  # grid spacing in chunks the line passes through. For anything steeper cut the land along the edge and put a wall there (#92)
SMOOTH = 2.0  # a sheer step in the survey is spread by this for that grid, m: it comes to lie over about 6 m
SHEER = (0.25, 0.5)  # where that would move the land by this much, in part and in full, m
EVENED = (60.0, 80.0)  # and up to so far from a track, m
FINE_REACH = 60.0  # chunks this close to a track are fine
TURNOUT = 60  # length of the turning side of a switch, to where the tracks run side by side again, m; estimated
PARKED = 300  # parking bays and cars along streets are drawn this close to the line, m
LED, EVENLY = 60, 1000  # see `to_buffers`, m
BUFFERS = 10  # between a train and the end of the track
FLUSH = 0.45  # from the rails down to the land in a yard, m
YARD = 6.0  # beside which it takes this far to be as the survey has it, m
OVERPASS = 6.6  # underside of structures over the track, above the rail
STOREY = 3.3  # of a building whose floors are counted on the map, m
DEPOT = 1300  # footprint up to which the building of a station is a depot of its own, m2
EAVES = 3.5  # no pitched roof of a depot whose walls are closer than this to the middle of a track, m
TOWER = 60  # and up to which one of several floors beside a platform holds its stairs or lift, m2
LARGE = 2500  # footprint of a building taken for a warehouse if nothing says otherwise, m2
COURTS = 100  # courtyards together from which it is none, as they are there to give light to windows, m2
TALL = 4 * STOREY + 1  # no building this high has the walls of one, m
LIVED_IN = {"house", "residential", "detached", "semidetached_house", "terrace", "static_caravan"}
NO_WAREHOUSE = {*LIVED_IN, "apartments", "dormitory", "hotel", "office"}  # however large
STRUCTURES = " More buildings, changed by us: USA Structures, Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office (CC BY 4.0)."
NEAR = 400.0  # near terrain extends this far from the track
# Levels of the aerial photos (red, green, blue) that become black and white
HAZE, BRIGHT = CONF["levels"]

to_utm = Transformer.from_crs("EPSG:4326", CRS)
OX, OY = to_utm.transform(*CONF.get("origin", next(iter(CONF["stations"].values()))))


def project(lat, lon):
    x, y = to_utm.transform(lat, lon)
    return np.column_stack([np.asarray(x) - OX, np.asarray(y) - OY])


def geometry(way):
    """The points of a way, worked out once for each: many stages ask for the same ones."""
    kept = way.get("xy")
    if kept is None or kept[0] is not way["geometry"] or len(kept[1]) != len(way["geometry"]):
        kept = way["xy"] = (way["geometry"], project([p["lat"] for p in way["geometry"]], [p["lon"] for p in way["geometry"]]))
        kept[1].flags.writeable = False
    return kept[1]


def straighten(ways):
    """Put points that are out of order on the map back in order, where a track doubles back on itself."""
    def turns(w, i):
        if not 0 < i < len(w["nodes"]) - 1:
            return False
        a, b = np.diff(geometry({"geometry": w["geometry"][i - 1:i + 2]}), axis=0)
        return a @ b < -0.9 * np.hypot(*a) * np.hypot(*b)
    for w in ways:
        for _ in range(10):
            i = next((i for i in range(1, len(w["nodes"]) - 2) if turns(w, i)), None)
            if i is None:
                break
            print(f"track {w['id']} doubles back at node {w['nodes'][i]}: put in order")
            for of in (w["nodes"], w["geometry"]):
                of[i], of[i + 1] = of[i + 1], of[i]


def chainage(p):
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])


def stitch(ways):
    """Join ways sharing end nodes into one polyline running south to north."""
    left = list(ways)
    nodes, pts, tags = [], None, []

    def oriented(w, first):
        g = geometry(w)
        return (w["nodes"], g) if w["nodes"][0] == first else (w["nodes"][::-1], g[::-1])

    ends = {}
    for w in left:
        for n in (w["nodes"][0], w["nodes"][-1]):
            ends[n] = ends.get(n, 0) + 1
    loose = [n for n, c in ends.items() if c == 1]
    if len(loose) != 2:
        raise SystemExit(f"track is not one continuous line: {len(loose)} loose ends")
    lat = {n: p[ALONG] for w in left for n, p in zip(w["nodes"], w["geometry"])}
    at = min(loose, key=lat.get)
    while left:
        w = next((w for w in left if at in (w["nodes"][0], w["nodes"][-1])), None)
        if w is None:
            raise SystemExit("gap in track")
        left.remove(w)
        n, g = oriented(w, at)
        start = 0 if pts is None else len(pts) - 1
        pts = g if pts is None else np.vstack([pts, g[1:]])
        nodes += n if not nodes else n[1:]
        tags.append((start, len(pts) - 1, w["tags"]))
        at = n[-1]
    return pts, tags


def follow(ways, line, wanted):
    """A main track as a path through the rail network, for lines where track numbers change on the
    way. `wanted` lists the track number to follow up to each latitude, south to north (or longitude, west to east, as `along` says).
    The path ends with the last track of that number before the last limit."""
    def numbered(w, ref):
        if w["tags"].get("name") == ref:
            return True  # a siding has a name instead of a number
        return w["tags"].get("railway:track_ref") == ref and re.search(CONF.get("names", f"^{re.escape(line)}$"), w["tags"].get("name", ""))

    def cost(w):
        lat = np.mean([p[ALONG] for p in w["geometry"]])
        return 1 if numbered(w, next((ref for limit, ref in wanted if lat < limit), wanted[-1][1])) else 6

    at, joins = {}, {}
    for w in ways:
        g, c = geometry(w), cost(w)
        for n, p in zip(w["nodes"], g):
            at[n] = p
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            joins.setdefault(a, []).append((b, w, c))
            joins.setdefault(b, []).append((a, w, c))

    def end(ref, pick):
        return pick((p[ALONG], n) for w in ways if numbered(w, ref) for p, n in zip(w["geometry"], w["nodes"]) if p[ALONG] < wanted[-1][0])[1]

    start, goal = end(wanted[0][1], min), end(wanted[-1][1], max)
    # Steps between nodes, so that the path never turns sharply at a switch.
    queue, came, count = [(0.0, 0, None, start)], {}, 0
    done = set()
    while queue:
        so_far, _, before, n = heapq.heappop(queue)
        if (before, n) in done:
            continue
        done.add((before, n))
        if n == goal:
            break
        for m, w, c in joins[n]:
            step = at[m] - at[n]
            if before is not None:
                last = at[n] - at[before]
                if last @ step < 0.94 * np.hypot(*last) * np.hypot(*step):
                    continue
            if (n, m) not in done:
                far = so_far + c * np.hypot(*step)
                if far < came.get((n, m), (np.inf,))[0]:
                    came[(n, m)] = (far, before, w)
                    count += 1
                    heapq.heappush(queue, (far, count, n, m))
    else:
        raise SystemExit("no path for a main track")
    back = []
    while before is not None:
        _, earlier, w = came[(before, n)]
        back.append((before, n, w))
        before, n = earlier, before
    back.reverse()
    pts = np.array([at[back[0][0]], *(at[b] for _, b, _ in back)])
    tags = []
    for i, (_, _, w) in enumerate(back):
        if tags and tags[-1][2] is w["tags"]:
            tags[-1] = (tags[-1][0], i + 1, w["tags"])
        else:
            tags.append((i, i + 1, w["tags"]))
    return pts, tags, {frozenset((a, b)) for a, b, _ in back}


def turnouts(osm, rails, raw, edges):
    """Where a path takes the turning side of a switch whose limit is on the map: s from, s to, mph."""
    at, joins, own, out = {}, {}, {}, []
    for w in rails:
        at.update(zip(w["nodes"], geometry(w)))
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            joins.setdefault(a, set()).add(b)
            joins.setdefault(b, set()).add(a)
    for a, b in edges:
        own.setdefault(a, []).append(b)
        own.setdefault(b, []).append(a)
    for e in osm:
        limit = mph(e.get("tags", {}).get("railway:maxspeed:diverging"))
        n = e["id"]
        if not limit or len(own.get(n, [])) != 2 or len(joins[n]) != 3:
            continue
        way = {m: scenery.unit(at[m] - at[n]) for m in joins[n]}
        other = next(m for m in joins[n] if m not in own[n])
        # Both sides of a switch leave its single end about straight ahead; the turning one bends more.
        single, mine = sorted(own[n], key=lambda m: way[other] @ way[m])
        if way[single] @ way[mine] > way[single] @ way[other]:
            s, on = nearest_s(raw, np.array([at[n], at[mine]]))[:, 0]
            out.append((*sorted((s, s + np.sign(on - s) * TURNOUT)), limit))
    return out


def lowered(limits, a, b, limit):
    """Limits with a lower one from a to b."""
    def value(s):
        return next(v["mph"] for v in reversed(limits) if v["s"] <= s)

    a = max(a, 0)
    at = sorted({v["s"] for v in limits} | {round(float(a), 1), round(float(b), 1)})
    out = []
    for s in at:
        v = min(value(s), limit) if a - 0.1 <= s < b - 0.1 else value(s)
        if not out or out[-1]["mph"] != v:
            out.append({"s": s, "mph": v})
    return out


def chains(ways, used):
    """Side tracks as lists of nodes. Edges in `used` belong to the main tracks. At every switch
    the two straightest edges carry on as one track, and any other track ends there."""
    at, joins, bridge, below = {}, {}, {}, {}
    for w in ways:
        for n, p in zip(w["nodes"], geometry(w)):
            at[n] = p
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            if a != b and frozenset((a, b)) not in used:
                joins.setdefault(a, set()).add(b)
                joins.setdefault(b, set()).add(a)
                bridge[frozenset((a, b))] = w["tags"].get("bridge", "no") != "no"
                below[frozenset((a, b))] = w["tags"].get("tunnel") == "yes"
    main_nodes = {n for e in used for n in e}
    onward = {}
    for n, ends in joins.items():
        way = {m: scenery.unit(at[m] - at[n]) for m in ends}
        pairs = sorted((float(way[a] @ way[b]), a, b) for a in ends for b in ends if a < b)
        for straight, a, b in pairs:
            # A switch on a main track is where side tracks end, unless they cross it.
            if straight < (-0.995 if n in main_nodes else -0.93) and (a, n) not in onward and (b, n) not in onward:
                onward[(a, n)], onward[(b, n)] = b, a
    left, out = set(bridge), []

    def walk(a, b):
        nodes = [a, b]
        while (m := onward.get((nodes[-2], nodes[-1]))) is not None and frozenset((nodes[-1], m)) in left:
            left.discard(frozenset((nodes[-1], m)))
            nodes.append(m)
        return nodes

    while left:
        a, b = sorted(min(left, key=sorted))
        left.discard(frozenset((a, b)))
        nodes = walk(a, b)
        nodes = walk(nodes[1], nodes[0])[::-1][:-2] + nodes
        both = [(bridge[frozenset(e)], below[frozenset(e)]) for e in zip(nodes, nodes[1:])]
        out.append((nodes, np.array([at[n] for n in nodes]), both))
    return out


PASS = 7.0  # between the rails of two tracks where one passes over the other
PASS_LEAST = 5.0  # the same, where the survey shows both
LEVEL = (0.8, 1.6)  # a side track this much above or below the main ones in the survey begins to, and does, follow the survey, m
BESIDE = 20.0  # what carries the main tracks may carry a side track this close to them, m
JOIN = 150.0  # over which a side track comes to the height of the one it joins, m
CLIMB = 0.04  # the steepest that a side track between two others gets to stay at the height of both for longer
TOGETHER = 2.0  # up to this far apart two tracks that join are at one height, m
LEAD = 18.0  # a track leaves another one this far before the mapped switch, in a smooth curve
EASE = 7.0  # evens out bends over about this distance


def nearest_on(line, p):
    """Closest point of a polyline, and the distance along it."""
    a, d = line[:-1], np.diff(line, axis=0)
    t = np.clip(((p - a) * d).sum(1) / (d * d).sum(1), 0, 1)
    c = a + d * t[:, None]
    k = int(np.hypot(*(c - p).T).argmin())
    return c[k], chainage(line)[k] + t[k] * np.hypot(*d[k])


def curves_of(found, mains, main_nodes, rounds):
    """Smooth curves for tracks as `chains` finds them. Each end that meets another track lies exactly on it. `main_nodes` are those of
    each of the `mains`, and with more `rounds` longer rows of tracks that join each other come to lie right."""
    def smooth(pts):
        s = chainage(pts)
        n = max(int(round(s[-1])), 4)
        at = np.linspace(0, s[-1], n + 1)
        fine = np.column_stack([np.interp(at, s, pts[:, k]) for k in (0, 1)])
        # Mirrored through its ends, so that they stay where they are.
        pad = min(n, int(EASE * 4))
        whole = np.vstack([2 * fine[0] - fine[pad:0:-1], fine, 2 * fine[-1] - fine[-2:-pad - 2:-1]])
        return gaussian_filter(whole, (min(EASE, n / 5), 0))[pad:-pad]

    def beyond(line, p):
        """The switch is past the end of the modelled part of that track."""
        at = nearest_on(line, p)[0]
        return min(np.hypot(*(at - line[k])) for k in (0, -1)) < 0.01 and np.hypot(*(at - p)) > 2

    def lead_in(pts, line):
        """`pts` starts at a switch on `line`: begin a little earlier, along that track."""
        start, s = nearest_on(line, pts[0])
        total = chainage(line)
        ahead = scenery.unit(pts[min(len(pts) - 1, 1)] - pts[0])
        # From a switch past the end of the line, a track that runs on is stretched back to the end, but one that
        # comes back beside the line would be folded over itself (further off than 150 m the fold is not drawn).
        if beyond(line, pts[0]) and 40 < ahead @ (start - pts[0]) < 150:
            return pts
        point = lambda v: np.array([np.interp(v, total, line[:, k]) for k in (0, 1)])
        along = scenery.unit(point(min(s + 1, total[-1])) - point(max(s - 1, 0)))
        turn = along @ ahead
        moved = pts.copy()
        # Carry the small shift of the joining point into the track, fading out.
        moved += (start - pts[0]) * np.clip(1 - chainage(pts) / 40, 0, 1)[:, None]
        if abs(turn) < 0.9:
            return moved
        back = s - np.sign(turn) * np.arange(LEAD, 0, -2.0)
        back = back[(back >= 0) & (back <= total[-1])]
        return np.vstack([*[point(v)[None] for v in back], moved])

    def dense(pts):
        s = chainage(pts)
        at = np.linspace(0, s[-1], max(int(s[-1] / 4), 1) + 1)
        return np.column_stack([np.interp(at, s, pts[:, k]) for k in (0, 1)])

    curves = [smooth(pts) for _, pts, _ in found]
    # Twice, as a track can join one that itself moves to meet a third; more often in a large station.
    for _ in range(rounds):
        before = curves
        curves = []
        for k, (nodes, pts, _) in enumerate(found):
            line = dense(pts)
            for end in (0, -1):
                n = nodes[end]
                host = next((t["q"] for t, own in zip(mains, main_nodes) if n in own), None)
                if host is None:
                    host = next((before[j] for j, c in enumerate(found) if j != k and n in c[0][1:-1]), None)
                if host is not None:
                    line = lead_in(line[::-1], host)[::-1] if end else lead_in(line, host)
            curves.append(smooth(line))

    # Every end mapped as joining another track must do so.
    for (nodes, pts, _), curve in zip(found, curves):
        for end in (0, -1):
            others = [t["q"] for t, own in zip(mains, main_nodes) if nodes[end] in own and not beyond(t["q"], curve[end])]
            others += [c for c, f in zip(curves, found) if f[0] is not nodes and nodes[end] in f[0]]
            gap = min((np.hypot(*(nearest_on(o, curve[end])[0] - curve[end])) for o in others), default=0)
            if gap > 0.3:
                raise SystemExit(f"ROUTE INVALID\na side track misses the track it joins by {gap:.1f} m near {curve[end]}")
    return curves


def side_tracks(ways, mains, dem, main_z, ref):
    """Side tracks near the main ones. Each end that meets another track lies exactly on it. The heights of the main ones are
    those of `ref`."""
    main_dark, main_hall, main_bridge = (np.concatenate([t[k] for t in mains]) for k in ("tunnel", "hall", "bridge"))
    meets = {}
    for w in ways:
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            meets.setdefault(a, set()).add(b)
            meets.setdefault(b, set()).add(a)
    rise = np.abs(np.concatenate([t.get("rise", np.zeros(len(t["q"]))) for t in mains]))
    used = {e for t in mains for e in t["edges"]}
    main_nodes = [{n for e in t["edges"] for n in e} for t in mains]
    found = [c for c in chains(ways, used) if chainage(c[1])[-1] > 4]

    curves = curves_of(found, mains, main_nodes, 6 if main_hall.any() else 2)

    out, ends_of, tips, inner = [], [], [], []
    tree = cKDTree(np.vstack([t["q"] for t in mains]))
    main_q = tree.data
    # Where the main tracks stand on something that the survey leaves out, it says nothing about those close beside them.
    main_s = nearest_s(ref["q"], main_q)[:, 0] / STEP
    carried = (np.abs(dem(*ref["q"].T) - ref["z"]) > 1)[np.minimum(main_s.round().astype(int), len(ref["q"]) - 1)]
    own = np.concatenate([np.full(len(t["q"]), "path" not in t) for t in mains])  # a path lies on them, or on a side track
    off, j = cKDTree(main_q[own]).query(main_q)
    carried |= (off < 1) & (np.abs(dem(*main_q[own].T) - main_z[own]) > 1)[j]
    # Nor does it near a tunnel of the line, where the pit between two is dug deeper than it has, beyond the ends of the
    # line, and at stations whose surroundings are made by hand (`built`).
    blind = cKDTree([t["q"][k] for t in mains for k in (0, -1)]).query(main_q)[0] < 1
    if main_dark.any():
        blind |= cKDTree(main_q[main_dark]).query(main_q)[0] < 300
    blind |= by_hand(ref["q"], main_s * STEP)

    def apart(a, b, bridge, i, far, q, passes):
        """How far a side track lies above or below the main ones, by the survey. Yards and flyovers are on their own level."""
        at = np.arange(a, b)
        own = dem(*q[a:b].T)
        away = maximum_filter1d(bridge.astype(np.uint8), 7, mode="constant") > 0
        for m in passes:
            away |= np.abs(at - m) * STEP < 30
        away |= np.isnan(own)
        if away.all():
            return np.zeros(b - a)
        off = np.interp(at, at[~away], own[~away]) - main_z[i[a:b]]
        known = (np.abs(off) < LEVEL[0]) | ~(blind[i[a:b]] | carried[i[a:b]] & (far[a:b] < BESIDE))
        if not known.any():
            return np.zeros(b - a)
        off = gaussian_filter(np.interp(at, at[known], off[known]), 3, mode="nearest")
        u = np.clip((np.abs(off) - LEVEL[0]) / (LEVEL[1] - LEVEL[0]), 0, 1)
        # Beside a main track on a level of its own nothing says that they are at one height.
        u = np.maximum(u, np.clip(rise[i[a:b]] / LEVEL[0], 0, 1))
        return off * u * u * (3 - 2 * u)

    for (nodes, pts, both), curve in zip(found, curves):
        bridges, below = zip(*both)
        s = chainage(curve)
        # Steps of nearly STEP that end exactly at both ends.
        at = np.linspace(0, s[-1], max(int(round(s[-1] / STEP)), 2) + 1)
        q = np.column_stack([np.interp(at, s, curve[:, k]) for k in (0, 1)])
        far, i = tree.query(q)
        raw = chainage(pts)
        middle = (pts[:-1] + pts[1:]) / 2
        edge = np.array([np.argmin(np.hypot(*(middle - p).T) - np.diff(raw) / 2) for p in q])
        ground = gaussian_filter(dem(*q.T) + land.BELOW - dem.below(*q.T), 8, mode="nearest")
        near = far < SIDE_REACH
        deep, over = np.array(below)[edge], main_dark[i]
        # What the map has as a tunnel below a bridge of the line is a passage that is open to see.
        for a, b in np.flatnonzero(np.diff(np.concatenate([[0], deep, [0]]))).reshape(-1, 2):
            if (main_bridge[i] & ~over & (far < 3))[a:b].any():
                deep[a:b] = False
        if main_hall.any():
            # Those below ground are only there in the hall of the station, where they are open to see.
            near &= ~deep | main_hall[i]
        # Where it crosses a main track without being joined to it on the map, it runs above or below it.
        passes = []
        for t, own in zip(mains, main_nodes):
            joined = [p for n, p in zip(nodes, pts) if n in own]
            for p in shapely.get_coordinates(LineString(q).intersection(LineString(t["q"]))):
                m = int(np.hypot(*(q - p).T).argmin())
                if over[m]:
                    continue  # above a tunnel, or in the hall
                if all(np.hypot(*(p - j)) > 40 for j in [*joined, t["q"][0], t["q"][-1]]):
                    passes.append((m, bool(bridges[edge[m]])))
        for a, b in np.flatnonzero(np.diff(np.concatenate([[0], near, [0]]))).reshape(-1, 2):
            if b - a < 3 or far[a:b].max() < 1:
                continue
            bridge = np.array(bridges)[edge[a:b]]
            runs = np.flatnonzero(np.diff(np.concatenate([[0], bridge, [0]]))).reshape(-1, 2)
            # Level with the main tracks beside them unless the survey says otherwise, and at ground height further away.
            level = CONF.get("levelTo", 15)
            w = np.clip((far[a:b] - level) / 45, 0, 1)
            if main_hall.any():
                w = np.where(deep[a:b], 0, np.where(over[a:b], 1, w))
            z = gaussian_filter(main_z[i[a:b]] + apart(a, b, bridge, i, far, q, [m for m, _ in passes]), 4, mode="nearest") * (1 - w) + ground[a:b] * w
            for m, above in passes:
                # On its own height where it passes, and back to the usual one over the next 180 m.
                away = np.abs(np.arange(a, b) - m) * at[1]
                rail, slope = main_z[i[m]], 0.02 * np.maximum(away - 30, 0)
                if not a <= m < b:
                    pass
                elif abs(up := z[m - a] - main_z[i[m]]) > PASS_LEAST and not blind[i[m]]:
                    continue  # the survey has it above or below already
                elif abs(up) < 1.5 and not above and not blind[i[m]]:
                    continue  # it runs straight across, on one level, unless the map has a bridge there
                free = np.maximum(ground[a:b], rail + PASS - slope) if above else np.minimum(ground[a:b], rail - PASS + slope)
                u = np.clip((300 - away) / 180, 0, 1)
                u = u * u * (3 - 2 * u)
                z = z * (1 - u) + gaussian_filter(free, 4, mode="nearest") * u
            # Where the track really ends. Further off than KNOWN it may go on, as the map was only fetched near the line. In a hall below ground src/render/buffers.ts decides.
            stop = [int(whole and len(meets[n]) == 1 and far[k] < KNOWN and not deep[k]) for n, k, whole in ((nodes[0], 0, a == 0), (nodes[-1], -1, b == len(q)))]
            # Or it goes on below the line in a tunnel of its own, which is not drawn: then its mouth stands there (#306).
            stop = [2 if 0 <= k < len(q) and deep[k] and not near[k] and not main_dark[i[k]] and far[k] < KNOWN else v for v, k in zip(stop, (a - 1, b))]
            # A little lower than the main tracks, so that the two never flicker where they meet.
            out.append({"stop": stop, "q": q[a:b], "z": z - 0.03, "bridge": bridge, "tunnel": deep[a:b] & over[a:b], "spans": [(float(m * STEP), float((n - 1) * STEP)) for m, n in runs if n - m > 1]})
            ends_of.append([nodes[k] if whole and not blind[i[at_end]] else None for k, whole, at_end in ((0, a == 0, a), (-1, b == len(q), b - 1))])
            tips.append([nodes[k] if whole else None for k, whole in ((0, a == 0), (-1, b == len(q)))])
            inner.append(set(nodes[1:-1]))
    # The survey is not the same to the decimetre from track to track, but where they join they are at one height, for as long as
    # they lie almost on top of each other.
    def joined(k, n, here):
        """The heights along track `k` of the one that it joins at node `n`, and how far that is away."""
        lower = 0.03  # than a main track, as above
        host = next((t for t, own in zip(mains, main_nodes) if n in own and nearest_s(t["q"], here)[0, 1] < 3), None)
        if host is None:
            lower = 0
            host = next((o for o, own in zip(out, inner) if n in own and nearest_s(o["q"], here)[0, 1] < 3), None)
        if host is None:
            # Where all of them end, the others follow one, which is one whose height is fixed if there is any.
            met = [m for m, t in enumerate(tips) if n in t and np.hypot(*(out[m]["q"][-t.index(n)] - here)) < 3]
            first = min(met, key=lambda m: (n in ends_of[m], m))
            if first == k:
                return None
            host = out[first]
        s, d = nearest_s(host["q"], out[k]["q"]).T
        return np.interp(s, chainage(host["q"]), host["z"]) - lower, d

    for _ in range(4):
        for k, t in enumerate(out):
            along = chainage(t["q"])
            shared = {}
            for end, n in zip((0, -1), ends_of[k]):
                if n is not None and (other := joined(k, n, t["q"][end])):
                    level, d = (v[::-1] if end else v for v in other)
                    apart_at = np.flatnonzero(d > TOGETHER)
                    shared[end] = level, max(apart_at[0] if len(apart_at) else len(d), 1)
            if len(shared) == 2:
                # Between two tracks at different heights it needs room to climb, so it leaves both sooner.
                (one, a), (two, b) = shared[0], shared[-1]
                b = min(b, len(along) - 1)
                while a + b > 2 and (a + b >= len(along) or abs(one[a - 1] - two[b - 1]) > CLIMB * (along[-b] - along[a - 1])):
                    a, b = (a - 1, b) if a >= b else (a, b - 1)
                shared = {0: (one, a), -1: (two, b)}
            shift = np.zeros(len(along))
            for end, (level, n) in shared.items():
                z, away = (t["z"][::-1], along[-1] - along[::-1]) if end else (t["z"], along)
                last = n - 1
                # Not into the part that the other end shares with its own neighbour
                room = away[len(z) - max(shared[-1 - end][1] if -1 - end in shared else 0, 1)] - away[last]
                more = np.clip(1 - (away - away[last]) / max(min(JOIN, room), 0.1), 0, 1) * (level - z)[last]
                more[:n] = (level - z)[:n]
                shift += more[::-1] if end else more
            t["z"] = t["z"] + shift
    return out


def by_hand(q, s):
    """Which chainages lie where the surroundings of a station are made by hand (`built`)."""
    out = np.zeros(len(s), bool)
    for first, last in built(q.tobytes()):
        out |= (s > first) & (s < last)
    return out


@lru_cache(4)
def built(q):
    """From where to where that is along a track, whose points come as bytes, to be known again: this is asked for very often."""
    q = np.frombuffer(q).reshape(-1, 2)
    return [sorted(nearest_s(q, project(*zip(*stretch)))[:, 0]) for stretch in CONF.get("built", [])]


def carry_over(laid, tree, z, inside):
    """A track that crosses well above another one is on a bridge there, also where the map does not say so."""
    start = 0
    # Points every STEP metres of two tracks at a right angle can miss each other by more than a track beside may be away: what
    # counts is how far the point is off the line of the other track.
    ahead = np.vstack([scenery.unit(np.gradient(t["q"], axis=0)) for t in laid.values()])
    off = lambda p, j: abs(ahead[j, 0] * (p[1] - tree.data[j, 1]) - ahead[j, 1] * (p[0] - tree.data[j, 0]))
    for t in laid.values():
        n = len(t["q"])
        near = tree.query_ball_point(t["q"], 0.72 * STEP)
        over = np.array([any(t["z"][k] - z[j] > 4 and not inside[j] and off(t["q"][k], j) < 3 for j in some) for k, some in enumerate(near)]) & ~inside[start:start + n]
        start += n
        for a, b in np.flatnonzero(np.diff(np.concatenate([[0], over & ~t["bridge"], [0]]))).reshape(-1, 2):
            a, b = max(a - 1, 0), min(b + 1, n - 1)
            if b - a > 1:
                t["bridge"][max(a - 3, 0):b + 4] = True
                t["spans"] = join_spans([*t["spans"], (float(a * STEP), float(b * STEP))])


def nearest_s(p, points):
    """Chainage and distance of the closest point on polyline p."""
    p, points = np.asarray(p, float), shapely.points(np.atleast_2d(points))
    if len(p) * len(points) < 20_000:
        line = LineString(p)
        return np.column_stack([shapely.line_locate_point(line, points), shapely.distance(line, points)])
    pieces, start = pieces_of(np.ascontiguousarray(p).tobytes())
    (i, k), d = pieces.query_nearest(points, return_distance=True)
    # Where two pieces are as near, the first counts.
    order = np.lexsort((k, i))
    first = order[np.concatenate([[True], np.diff(i[order]) > 0])]
    return np.column_stack([start[k[first]] + shapely.line_locate_point(pieces.geometries[k[first]], points), d[first]])


@lru_cache(16)
def pieces_of(p):
    """The pieces of a polyline between its points, which come as bytes, and the chainage of each. To look at all of a long line for
    each place took a quarter of the build."""
    p = np.frombuffer(p).reshape(-1, 2)
    return shapely.STRtree(shapely.linestrings(np.stack([p[:-1], p[1:]], 1))), np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])


def smooth_plan(p):
    """Curvature-continuous track sampled every STEP metres, with signed curvature."""
    s = chainage(p)
    grid = np.arange(0, s[-1], 10.0)
    dense = np.column_stack([np.interp(grid, s, p[:, k]) for k in (0, 1)])
    tck, u = splprep(dense.T, u=grid, s=len(grid) * 0.15**2, k=5)
    fine = np.arange(0, grid[-1], 0.5)
    q = np.column_stack(splev(fine, tck))
    arc = chainage(q)
    t = np.interp(np.arange(0, arc[-1], STEP), arc, fine)
    q = np.column_stack(splev(t, tck))
    (dx, dy), (ex, ey) = splev(t, tck, 1), splev(t, tck, 2)
    return q, (dx * ey - dy * ex) / np.hypot(dx, dy) ** 3


def to_buffers(q, curv, raw):
    """The track on to its very end on the map. Its curve is not fitted anew for that, or the whole line would move by centimetres, and
    with it the gravel in every photo beside it. The points of the last `EVENLY` metres are apart by a little more or less, for one to lie at the end. Over the last `LED` it is led there."""
    n = len(q) - 1 - int(LED / STEP)
    total = chainage(raw)
    end, before = raw[-1], np.array([np.interp(total[-1] - LED / 2, total, raw[:, k]) for k in (0, 1)])
    long = np.hypot(*(end - q[n]))
    u = np.arange(STEP, long - STEP / 2, STEP)[:, None] / long
    # From where it goes there to where the map has the end, in both directions
    now, then = scenery.unit(q[n + 1] - q[n - 1]), scenery.unit(end - before)
    more = (1 + 2 * u) * (1 - u) ** 2 * q[n] + u * (1 - u) ** 2 * long * now + u * u * (3 - 2 * u) * end + u * u * (u - 1) * long * then
    k = max(len(q) - 1 - int(EVENLY / STEP), 0)
    path = np.vstack([q[k:n + 1], more, end])
    arc = chainage(path)
    at = np.linspace(0, arc[-1], round(arc[-1] / STEP) + 1)
    curve = CubicSpline(arc, path)
    (dx, dy), (ex, ey) = curve(at, 1).T, curve(at, 2).T
    bend = (dx * ey - dy * ex) / np.hypot(dx, dy) ** 3
    return np.vstack([q[:k], curve(at)]), np.concatenate([curv[:k], bend])


def run_ins(tracks):
    """Where a main track ends at a switch on another one, which goes on: the last piece, curved evenly into that track.
    Smoothing leaves the end a few metres before the switch and beside the other rails."""
    pieces = []
    for ref, t in tracks.items():
        for turned in (False, True):
            q, z, bridge, tunnel = (t[k][::-1] if turned else t[k] for k in ("q", "z", "bridge", "tunnel"))
            for host in tracks.values():
                line, height = (host[k][::-1] if turned else host[k] for k in ("q", "z"))
                (sa, off), (sb, before) = nearest_s(line, q[[-1, -3]])
                total = chainage(line)
                if host is t or off > 1.5 or total[-1] - sa < 100:
                    continue
                if off < 0.02:
                    break  # it ends on the other track already
                # Beside the other track, the distance to it shrinks by this much a metre. An even curve goes on
                # for twice as long as it would take straight ahead, and then lies on that track. From close by that
                # is too short for a curve: the track then bends off a little where the piece begins.
                long = 2 * off / max((before - off) / (sa - sb), 1e-9)
                long = max(long, 10, np.sqrt(2 * off * CONF["minRadius"]))
                if long > 80:
                    raise SystemExit(f"ROUTE INVALID\ntrack {ref} ends {off:.1f} m beside another, {long:.0f} m from meeting it")
                s = sa + np.append(np.arange(STEP, long, STEP), long)
                on = np.column_stack([np.interp(s, total, line[:, k]) for k in (0, 1)])
                at = np.array([np.interp(sa, total, line[:, k]) for k in (0, 1)])
                ahead = np.column_stack([np.interp(s + 1, total, line[:, k]) - np.interp(s - 1, total, line[:, k]) for k in (0, 1)])
                ahead /= np.hypot(*ahead.T)[:, None]
                left = np.column_stack([-ahead[:, 1], ahead[:, 0]])
                side = np.sign((q[-1] - at) @ left[0])
                on += left * (side * off * (1 - (s - sa) / long) ** 2)[:, None]
                n = len(s)
                # Level with the track it goes on from, and 3 cm below the other one by the time they meet: two rails in one
                # place would flicker.
                level = np.interp(s, total, height)
                level += (z[-1] - np.interp(sa, total, height)) * (1 - (s - sa) / long) - 0.03 * np.minimum((s - sa) / 8, 1)
                pieces.append({"q": np.vstack([q[-1:], on]), "z": np.append(z[-1:], level), "spans": [],
                               "bridge": np.repeat(bridge[-1], n + 1), "tunnel": np.repeat(tunnel[-1], n + 1)})
                print(f"track {ref} runs into another one over {long:.0f} m, from {off:.2f} m beside it, radius {long**2 / (2 * off):.0f} m")
                break
    return pieces


def weld(q, curv, host, shared):
    """Lay the path of trains exactly on the track they use, where it is the same on the map: each is smoothed by itself,
    which leaves them some decimetres apart in curves. `shared` is that part of the map."""
    def fine(t):
        s = np.arange(len(t)) * STEP
        return CubicSpline(s, t)(np.arange(0, s[-1] + 0.01, 0.5))
    path, track = fine(q), fine(host["q"])
    total = chainage(track)
    # The closest place on the track: on the pieces to either side of its closest point.
    k = np.clip(cKDTree(track).query(path)[1], 1, len(track) - 2)
    options = []
    for a in (k - 1, k):
        d = track[a + 1] - track[a]
        u = np.clip(((path - track[a]) * d).sum(1) / (d * d).sum(1), 0, 1)
        options.append((np.hypot(*(track[a] + d * u[:, None] - path).T), total[a] + u * np.hypot(*d.T)))
    on = np.where(options[0][0] < options[1][0], options[0][1], options[1][1])
    off = np.minimum(options[0][0], options[1][0])
    area = shared.buffer(1.5)
    shapely.prepare(area)
    same = off < 1.5
    same[same] = shapely.contains_xy(area, *path[same].T)
    keep, weight = np.ones(len(path), bool), np.zeros(len(path))
    for a, b in np.flatnonzero(np.diff(np.concatenate([[0], same.astype(int), [0]]))).reshape(-1, 2):
        i = np.arange(a, b)
        # Eased in over 40 m from where they part, but not at the end of the line.
        near = np.minimum(i - a if a else np.inf, b - 1 - i if b < len(path) else np.inf)
        u = np.clip(near / 80, 0, 1)
        weight[a:b] = u * u * (3 - 2 * u)
        keep[a:b] = (on[a:b] > 0.01) & (on[a:b] < total[-1] - 0.01)
    to = np.column_stack([np.interp(on, total, track[:, k]) for k in (0, 1)])
    s = np.arange(len(path)) * 0.5
    bend = np.interp(s, np.arange(len(curv)) * STEP, curv) * (1 - weight) + np.interp(on, np.arange(len(host["curv"])) * STEP, host["curv"]) * weight
    path, bend = (path + (to - path) * weight[:, None])[keep], bend[keep]
    if weight[keep][-1] == 1:  # on to where the track ends, as smoothing cuts a few metres off each
        rest = total > on[keep][-1] + 0.25
        path = np.vstack([path, track[rest]])
        bend = np.concatenate([bend, np.interp(total[rest], np.arange(len(host["curv"])) * STEP, host["curv"])])
    arc = chainage(path)
    at = np.arange(0, arc[-1] + 0.5, STEP)  # not losing the last step to rounding
    return CubicSpline(arc, path)(at), np.interp(at, arc, bend)


def read_grid(name):
    a = tifffile.imread(CACHE / name).astype(float)
    a[(a < -1000) | (a > 1000)] = np.nan
    return np.maximum(a, -5)  # the floor of the sea is measured too, but water is flat


class Dem:
    """1 m tiles where available, 10 m grid elsewhere. Input is local metres."""

    def __init__(self, tiles):
        self.fine = {t: read_grid(f"dem_{t[0]}_{t[1]}.tif") for t in tiles}
        self.smooth = {}  # as they are asked for
        self.coarse = read_grid("dem_coarse.tif")
        # Where the survey is wrong, see `survey` and `yards` in region.json
        outline = lambda f: shapely.polygons(project(*zip(*f["at"])))
        self.gaps = [(g, shapely.get_coordinates(shapely.segmentize(g.exterior, 3))) for g in map(outline, CONF.get("survey", []))]
        self.rims = [self.as_surveyed(*rim.T) for _, rim in self.gaps]
        self.yards = [((g := outline(f)), f["rails"], g.bounds) for f in CONF.get("yards", [])]

    def evened(self, p, share):
        """The land for the grid of the ground, which has a point every 2.5 m: a wall or a sheer bank in the survey comes out of that as a row of cones and
        teeth (#132, #318), so there it is smoothed first. Elsewhere, and where `share` is 0, it is exactly as surveyed."""
        z = self(*p.T)
        # What was mended in the survey has none of its steps any more.
        for g, *_ in self.gaps:
            share = np.where(shapely.contains_xy(g, *p.T), 0, share)
        for g, _, bounds in self.yards:
            share = share * (1 - self.within(g, bounds, *p.T))
        i = np.flatnonzero(share > 0)
        x, y = p[i].T + np.array([[OX], [OY]])
        tx, ty = np.floor(x / 1000).astype(int), np.floor(y / 1000).astype(int)
        for k in set(zip(tx.tolist(), ty.tolist())) & self.fine.keys():
            if k not in self.smooth:
                self.smooth[k] = self.smoothed(*k)
            m = np.flatnonzero((tx == k[0]) & (ty == k[1]))
            z[i[m]] += self.pick(self.smooth[k], x[m], y[m], k[0] * 1000, (k[1] + 1) * 1000, 1) * share[i[m]]
        return z

    def smoothed(self, i, j):
        """How much higher the smoothed land is than the survey in one tile, where that is steep, and 0 elsewhere"""
        by = 16
        rows, columns = self.fine[i, j].shape
        whole = np.full((rows + 2 * by, columns + 2 * by), np.nan)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                o = self.fine.get((i + a, j + b))
                if o is not None and o.shape == (rows, columns):
                    to = [slice(None, by), slice(by, -by), slice(-by, None)]
                    of = [slice(-by, None), slice(None), slice(None, by)]
                    whole[to[1 - b], to[a + 1]] = o[of[1 - b], of[a + 1]]
        known = ~np.isnan(whole)
        off = gaussian_filter(np.where(known, whole, 0), SMOOTH) / np.maximum(gaussian_filter(known.astype(float), SMOOTH), 1e-6) - np.where(known, whole, 0)
        off[~known] = 0
        sheer = gaussian_filter(maximum_filter(np.abs(off), 7), 1.5)
        return (off * np.clip((sheer - SHEER[0]) / (SHEER[1] - SHEER[0]), 0, 1))[by:-by, by:-by].astype(np.float32)

    @staticmethod
    def pick(a, x, y, x0, y1, res):
        return map_coordinates(a, [(y1 - y) / res - 0.5, (x - x0) / res - 0.5], order=1, mode="nearest")

    def __call__(self, x, y):
        z = self.as_surveyed(x, y)
        x, y = np.asarray(x, float), np.asarray(y, float)
        for (g, rim), edge in zip(self.gaps, self.rims):
            i = np.flatnonzero(shapely.contains_xy(g, x, y))
            if len(i):
                # Evenly from edge to edge
                w = ((np.column_stack([x[i], y[i]])[:, None] - rim) ** 2).sum(2) + 0.01
                z[i] = (edge / w).sum(1) / (1 / w).sum(1)
        for g, rails, bounds in self.yards:
            part = self.within(g, bounds, x, y)
            z = z * (1 - part) + (rails - FLUSH) * part
        return z

    @staticmethod
    def within(g, bounds, x, y):
        """1 inside an outline, and 0 from a little way outside."""
        out = np.zeros(len(x))
        x0, y0, x1, y1 = bounds
        i = np.flatnonzero((x > x0 - YARD) & (x < x1 + YARD) & (y > y0 - YARD) & (y < y1 + YARD))
        out[i] = np.clip(1 - shapely.distance(g, shapely.points(x[i], y[i])) / YARD, 0, 1)
        return out

    def below(self, x, y):
        """From the rails down to the land that carries them: less in a yard, where there is no bank."""
        out = np.full(len(x), land.BELOW)
        for g, _, bounds in self.yards:
            out -= (land.BELOW - FLUSH) * self.within(g, bounds, x, y)
        return out

    def as_surveyed(self, x, y):
        x, y = np.asarray(x, float) + OX, np.asarray(y, float) + OY
        z = self.pick(self.coarse, x, y, COARSE_BOUNDS[0], COARSE_BOUNDS[3], COARSE_RES)
        tx, ty = np.floor(x / 1000).astype(int), np.floor(y / 1000).astype(int)
        for (i, j), a in self.fine.items():
            m = (tx == i) & (ty == j)
            if m.any():
                f = self.pick(a, x[m], y[m], i * 1000, (j + 1) * 1000, 1)
                z[m] = np.where(np.isnan(f), z[m], f)
        return z


def approaches(q, tunnel, dem, reach=120):
    """Tunnels with the track before each mouth from where the ground is lowest. Mouths are mapped up to 100 m
    too far in, and the ground climbs to the hill before them, which the rails do not."""
    z, out, n = dem(q[:, 0], q[:, 1]), tunnel.copy(), int(reach / STEP)
    for i in np.flatnonzero(np.diff(tunnel.astype(int)) == 1):
        first = max(i + 1 - n, 0)
        out[first + int(np.nanargmin(z[first:i + 1])) + 1:i + 1] = True
    for i in np.flatnonzero(np.diff(tunnel.astype(int)) == -1):
        out[i + 1:i + 1 + int(np.nanargmin(z[i + 1:i + 1 + n]))] = True
    return out


def profile(q, away, dem):
    """Rail height: bare-earth DEM, carried across bridges and through tunnels, where the ground is not at the rails, then smoothed."""
    s = np.arange(len(q)) * STEP
    z = dem(q[:, 0], q[:, 1])
    ok = ~away & ~np.isnan(z)
    # Where rails stand on a structure that is not marked as a bridge, like a station, the ground is not at them either.
    for ends in CONF.get("raised", []):
        a, b = sorted(nearest_s(q, project(*zip(*ends)))[:, 0])
        ok &= (s < a) | (s > b)
    known = CONF.get("heights", [])
    for g, rails, _ in dem.yards:
        z[shapely.contains_xy(g, *q.T)] = rails
    at, up = s[ok], z[ok]
    if known:
        at = np.concatenate([at, nearest_s(q, project([k[0] for k in known], [k[1] for k in known]))[:, 0]])
        up = np.concatenate([up, [k[2] for k in known]])
        order = np.argsort(at)
        at, up = at[order], up[order]
    z = np.interp(s, at, up)
    spline = make_smoothing_spline(s, z, lam=3e6)
    return spline(s), spline.derivative()(s), z


def own_heights(tracks, paths, dem):
    """Main tracks that lie on a level of their own for a while, such as on a flyover (`ownHeight`): there they get a profile from the
    survey, and so does a path that runs on them. A path can be named too, for where it runs on a track that is no main one. Everywhere
    else they keep the one that all of them share, to the last digit."""
    for name, ends in CONF.get("ownHeight", {}).items():
        t = {**tracks, **paths}[name]
        s = np.arange(len(t["q"])) * STEP
        a, b = sorted(nearest_s(t["q"], project(*zip(*ends)))[:, 0])
        on = (s > a) & (s < b)
        if name in paths and min(nearest_s(m["q"], t["q"][on])[:, 1].min() for m in tracks.values()) < 1:
            raise SystemExit(f"ROUTE INVALID\n`ownHeight` of path {name} reaches on to a main track: name that one, or both would not be at one height")
        rails, slope, _ = profile(t["q"], t["bridge"] | t["tunnel"], dem)
        u = np.clip(np.minimum(s - a, b - s) / EASE_OWN, 0, 1)
        w, turn = u * u * (3 - 2 * u), 6 * u * (1 - u) / EASE_OWN * np.where(s - a < b - s, 1, -1)
        off = rails - t["z"]
        t["own"], t["rise"] = t.get("own", False) | on, np.where(on, w * off, t.get("rise", 0))
        t["z"], t["grade"] = t["z"] + w * off, t["grade"] + w * (slope - t["grade"]) + turn * off
        print(f"{'path' if name in paths else 'track'} {name}: a height of its own from {a:.0f} to {b:.0f} m along it, up to {np.abs(w * off).max():.1f} m from the others, "
              f"grade {t['grade'][on].min():.2%} to {t['grade'][on].max():.2%}")
        for p in paths.values() if name in tracks else []:
            at, far = nearest_s(t["q"], p["q"]).T
            here = (at > a) & (at < b) & (far < 1)
            p["own"] = p.get("own", False) | here
            p["rise"] = np.where(here, np.interp(at, s, t["rise"]), p.get("rise", 0))
            for k in ("z", "grade"):
                p[k] = np.where(here, np.interp(at, s, t[k]), p[k])


def place_of(tags):
    """The place a signal belongs to. Some have only its number there as `ref`, like 2E, and the place as `name`."""
    ref = tags.get("ref", "")
    return tags.get("name", "").title() if re.fullmatch(r"\d+[A-Z]?", ref) else ref


def signals(osm, tagged, north, q, hidden, conf):
    """Signals facing a train that follows q along a track: real ones from OSM, gaps filled by rule."""
    found = {}
    # Names for signals that have none on the map, by a point on each for this direction
    heading = "north" if north else "south"
    homes = {k: project([v[heading][0]], [v[heading][1]])[0] for k, v in conf.get("homes", {}).items() if heading in v}
    for e in osm:
        if e["type"] != "node" or e["tags"].get("railway") != "signal":
            continue
        way = next((w for w in tagged if e["id"] in w["nodes"]), None)
        if way is None:
            continue
        faces = e["tags"].get("railway:signal:direction")
        with_way = faces == "forward"
        way_north = way["geometry"][-1][ALONG] > way["geometry"][0][ALONG]
        s, d = nearest_s(q, project([e["lat"]], [e["lon"]]))[0]
        if (faces in ("both", None) or (with_way == way_north) == north) and d < 5 and 10 < s < len(q) * STEP - 100:
            here = project([e["lat"]], [e["lon"]])
            name = place_of(e["tags"]) or next((k for k, p in homes.items() if np.hypot(*(p - here[0])) < 15), None)
            found[round(float(s), 1)] = {"name": name or "", "kind": "home" if name else "block", "source": "osm"}
    if missing := homes.keys() - {v["name"] for v in found.values()}:
        raise SystemExit(f"homes: no signal facing {heading} within 15 m of {', '.join(sorted(missing))}")
    margin = conf["endSignalMargin"]
    end = (len(q) - 1) * STEP - (margin["north" if north else "south"] if isinstance(margin, dict) else margin)
    real = [0, *sorted(found), end]
    long = np.zeros(len(hidden), bool)
    for a, b in np.flatnonzero(np.diff(np.concatenate([[0], hidden, [0]]))).reshape(-1, 2):
        long[a:b] = (b - a) * STEP > 2 * conf["blockLength"]
    for a, b in zip(real, real[1:]):
        n = max(round((b - a) / conf["blockLength"]), 1)
        for k in range(1, n):
            at = a + (b - a) * k / n
            # Not in a tunnel, but before it, unless it is so long that trains must follow each other in it.
            while hidden[int(at / STEP)] and not long[int(at / STEP)]:
                at -= STEP
            found[round(at, 1)] = {"name": "", "kind": "block", "source": "rule"}
    found[end] = {"name": "End of route", "kind": "end", "source": "rule"}
    return [{"s": s, **found[s]} for s in sorted(found)]


def direction(name, track, north, stops, stop_xy, mileposts, platforms, osm, ref, conf):
    """What a train running one way along a track needs, with s measured the way it runs."""
    flip = 1 if north else -1
    q = track["q"][::flip]
    length = (len(q) - 1) * STEP
    limits = track["limits"]
    if not north:
        ends = [v["s"] for v in limits[1:]] + [length]
        limits = [{"s": round(length - e, 1), "mph": v["mph"]} for v, e in zip(limits, ends)][::-1]
    sites = signals(osm, track["ways"], north, q, track["tunnel"][::flip], conf)
    stations, wrong = [], []
    for stop, (s, _) in list(zip(stops, nearest_s(q, stop_xy)))[::flip]:
        spans = []
        for pl in platforms:
            near = nearest_s(q, np.array(pl["p"]))
            if near[:, 1].min() < 4 and abs(near[:, 0].mean() - s) < 300:
                spans.append((near[:, 0].min(), near[:, 0].max()))
        # One platform can be mapped in pieces, end to end.
        whole = []
        for a, b in sorted(spans):
            if whole and a < whole[-1][1] + 5:
                whole[-1] = (whole[-1][0], max(b, whole[-1][1]))
            else:
                whole.append((a, b))
        spans = whole
        if len(spans) != 1:
            wrong.append(f"{stop}, {name}: expected one platform beside track {ref}, found {len(spans)}; " + "platforms here: " + "; ".join(
                f"{pl['name']} {d:.1f} m from the track, middle {m - s:+.0f} m along" for pl in platforms
                for d, m in [(nearest_s(q, np.array(pl["p"]))[:, 1].min(), nearest_s(q, np.array(pl["p"]))[:, 0].mean())] if abs(m - s) < 600))
            continue
        # Trains stop with the nose 20 m short of the far platform end, and of any signal near it.
        a, b = spans[0]
        # A platform about as long as the train, or shorter, is used closer to its end.
        spare = min(max(b - a - 20.7 - 26 * COACHES - 1, 5), 20)
        mark = min([b, *(v["s"] for v in sites if (a + b) / 2 < v["s"] < b + 20)]) - spare
        # Closer to a signal in the platform, if the last coach would not fit otherwise.
        ahead = [v["s"] for v in sites if (a + b) / 2 < v["s"] < b + 20]
        if ahead and b - a > 175:
            mark = min(max(mark, a + 20.7 + 26 * COACHES), min(ahead) - 10, max(mark, b - spare))
        # At the end of the track they stop short of the buffers, and start with the whole train in front of them.
        if b > length - 30:
            mark = length - BUFFERS
        mark = max(mark, 20.7 + 26 * COACHES + BUFFERS)
        stations.append({"id": IDS[stop], "name": stop, "s": round(float(s), 1), "platform": r([a, b], 1), "mark": round(float(mark), 1)})
    if wrong:
        raise SystemExit("ROUTE INVALID\n" + "\n".join(wrong))
    print(f"{name}: track {ref}, limits {limits}")
    print("  stations", stations)
    print("  signals", [(v["s"], v["name"] or v["kind"], v["source"]) for v in sites])
    miles = [{"mile": m["mile"], "s": round(float(nearest_s(q, m["at"])[0, 0]), 1)} for m in mileposts][::flip]
    return {"track": ref, "reversed": not north, "speedLimits": limits, "stations": stations, "mileposts": miles, "signals": sites}


def mph(tag):
    return int(tag.split()[0]) if tag and tag.endswith("mph") else None


def join_spans(spans):
    """Merge stretches that touch."""
    out = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1] + 1:
            out[-1] = (out[-1][0], max(b, out[-1][1]))
        else:
            out.append((a, b))
    return out


def tank(tags):
    """Round and without windows. The basins of a sewage works are none."""
    return tags.get("man_made") in ("storage_tank", "silo", "gasometer") and tags.get("content") != "sewage"


def use(tags, area, courts=0):
    """Broad kind of building, which decides how its walls look. `courts` is the area of its courtyards, which is not in `area`."""
    t = tags["building"]
    if tank(tags):
        return "tank"
    if t in ("roof", "carport") or (tags.get("amenity") == "shelter" and area < 120):
        return "roof"
    if t == "parking" or (tags.get("amenity") == "parking" and area > 400):
        return "garage"
    if furnishing.station(tags):
        # What the map says is of brick and as large as an office looks like one.
        large = area > DEPOT or scenery.number(tags, "building:levels") > 2
        return "commercial" if large and "building:material" in tags else "hall" if large else "depot"
    if t in ("garage", "garages", "shed", "greenhouse", "storage_tank"):
        return "shed"
    plain = t in ("industrial", "warehouse") or (area > LARGE and courts < COURTS and t not in NO_WAREHOUSE and "office" not in tags)
    if plain and height(tags, area) < TALL:
        return "industrial"
    if (t in LIVED_IN and area <= LARGE) or (t == "yes" and area < 260):
        return "house"
    return "commercial"


def height(tags, area):
    """Few buildings are tagged with a height, so guess from use and footprint."""
    try:
        if "height" in tags:
            return float(tags["height"].split()[0])
        if "building:levels" in tags:
            return float(tags["building:levels"]) * STOREY + 1
    except ValueError:
        pass
    if tank(tags):
        return 10.0 if area > 100 else 6.0
    if tags["building"] in ("garage", "garages", "shed", "carport"):
        return 3.0
    if tags["building"] == "roof":
        # One over people who wait is low, however long: a bus stop of 50 m looked like a frame without a purpose (#318).
        return 5.0 if area > 60 and tags.get("amenity") != "shelter" else 3.5
    if furnishing.station(tags) and area <= DEPOT:
        return 4.4  # one floor below a pitched roof
    return 9.0 if area > 2000 else 7.0 if area > 60 else 3.5


def outlines(rings):
    """The outer rings of a shape as ArcGIS gives it, which run clockwise. Courtyards run the other way, and may have more points."""
    turn = lambda g: float((g[:-1, 0] * g[1:, 1] - g[1:, 0] * g[:-1, 1]).sum())
    rings = [np.array(g, float) for g in rings]
    return [g for g in rings if turn(g - g[0]) < 0] or [max(rings, key=lambda g: abs(turn(g - g[0])))]


def unmapped(found, mapped, keep, ways, bridges, dem, skip):
    """Buildings of USA Structures where the map has none. The map always wins, and so do tracks, platforms and streets, as nothing
    says which outline is an overpass."""
    roads = [LineString(geometry(w)).buffer(s[1] / 2 - 0.5) for w in ways
             if w["type"] == "way" and len(w["geometry"]) > 1 and (s := streets.shape(w["tags"])) and s[0] == streets.ROAD]
    shapes, about = [], []
    for f in found:
        for g in outlines(f["geometry"]["rings"]):
            p = make_valid(Polygon(project(g[:, 1], g[:, 0]))).simplify(0.4)
            if p.geom_type == "Polygon" and p.area > 30:
                shapes.append(p)
                about.append(f["attributes"])
    if not shapes:
        return []
    good = ~skip(np.array([p.centroid.coords[0] for p in shapes]))
    prepare(keep)
    good &= ~shapely.intersects(keep, shapes)
    size = shapely.area(shapes)
    for others in (mapped, roads):
        i, j = shapely.STRtree(others).query(shapes, predicate="intersects")
        both = shapely.area(shapely.intersection(np.array(shapes)[i], np.array(others)[j]))
        good[i[both > 0.1 * np.minimum(size[i], shapely.area(np.array(others)[j]))]] = False
    # What is mostly the deck of a bridge is one, also for walking. A building may well touch one.
    decks = unary_union([LineString(geometry(w)).buffer(s[1] / 2 + 1) for w in bridges
                         if len(w["geometry"]) > 1 and (s := streets.shape({k: v for k, v in w["tags"].items() if k not in ("bridge", "layer", "covered")}))])
    good &= shapely.area(shapely.intersection(shapes, decks)) < 0.3 * size
    i, j = shapely.STRtree(shapes).query(shapes, predicate="intersects")
    both = shapely.area(shapely.intersection(np.array(shapes)[i], np.array(shapes)[j]))
    for a, b in sorted(zip(*(k[(i > j) & (both > 0.1 * np.minimum(size[i], size[j]))].tolist() for k in (i, j)))):
        good[a] &= not good[b]
    out = []
    for k in np.flatnonzero(good):
        p, t, area = shapes[k], about[k], float(size[k])
        lived = t["OCC_CLS"] == "Residential"
        tags = {"building": ("house" if area < 260 else "apartments") if lived else {"Industrial": "industrial", "Unclassified": "yes"}.get(t["OCC_CLS"], "commercial")}
        # What cannot be the height of a building is guessed, as if there were none.
        measured = isinstance(t["HEIGHT"], (int, float)) and 2 <= t["HEIGHT"] <= 300
        if measured:
            tags["height"] = str(t["HEIGHT"])
        g = np.array(p.exterior.coords)
        kind, high = use(tags, area), height(tags, area)
        ridge = scenery.house_roof(p) if kind == "house" else None
        if ridge and measured:
            high -= min(ridge[5] * 0.36, 4) / 2  # measured somewhere between the eaves and the ridge
        ground_z = round(float(np.nanmin(dem(*g.T))), 1)
        b = {"p": r(g[:-1], 1), "z": ground_z - 1, "top": round(ground_z + max(high, 3), 1), "kind": kind}
        out.append({**b, "ridge": ridge} if ridge else b)
    print(f"{len(out)} buildings that the map does not have, of {len(found)}")
    return out


def around_courtyards(relations, found, ways):
    """Buildings that the map has as relations, in the form of `found`: (id, tags, outline, courtyards, whole) in metres. `whole` is None,
    or the outline and the courtyards before something was cut off, so that all pieces get the same look and height. What `found` has
    of them is left out, and gets its courtyards there."""
    ids, parts = {name: k for k, (name, *_) in enumerate(found)}, []
    for e in relations:
        new, known = courtyards.pieces(e, ids)
        parts.append((e, new))
        for name, inner in known.items():
            k = ids[name]
            found[k] = (*found[k][:3], [project(*zip(*i)) for i in inner], None)
    there = [make_valid(Polygon(g, courts)) for _, _, g, courts, _ in found if len(g) > 3]
    index = shapely.STRtree(there)
    roads = [(LineString(geometry(w)), s[1]) for w in ways if w["type"] == "way" and len(w["geometry"]) > 1 and "highway" in w["tags"]
             and (s := streets.shape(w["tags"])) and s[0] != streets.PATH and w["tags"].get("layer", "0") >= "0"]
    crossing = shapely.STRtree([line for line, _ in roads])
    out, twice = [], 0
    for e, new in parts:
        twice += not new
        for o, inner in new:
            uncut = project(*zip(*o)), [project(*zip(*i)) for i in inner]
            whole = make_valid(Polygon(*uncut))
            left = courtyards.apart(whole, [there[k] for k in index.query(whole)], [roads[k] for k in crossing.query(whole)])
            twice += not left
            out += [(f"relation {e['id']}", e["tags"], np.array(p.exterior.coords), [np.array(y.coords) for y in p.interiors], uncut)
                    for g in left for p in scenery.steady([q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > courtyards.SMALL])]
    print(f"{len(out)} buildings from {len(relations)} relations, of which {sum(bool(y) for *_, y, _ in out)} have courtyards; {twice} are there as ways or too small")
    return out


def measure(g, courts, whole=None):
    """The outline that says how high a building is and what it looks like, its area without courtyards, and the area of those."""
    g, courts = whole or (g, courts)
    in_courts = sum(Polygon(y).area for y in courts)
    return g, abs(np.dot(g[:-1, 0], g[1:, 1]) - np.dot(g[1:, 0], g[:-1, 1])) / 2 - in_courts, in_courts


def outline_of(b):
    """The ground that a building stands on, without its courtyards."""
    return Polygon(b["p"], b.get("courts"))


def polygons(shape):
    """Simple outlines of a shape's polygon parts, ignoring slivers."""
    parts = getattr(shape, "geoms", [shape])
    return [np.array(p.exterior.coords) for p in parts if p.geom_type == "Polygon" and p.area > 2]


def r(a, n=3):
    return np.round(np.asarray(a, float), n).tolist()


def tone(a):
    """Take the blue haze out of the aerial photos and lift them a little."""
    a = np.asarray(a, np.float32)
    black, white = np.array(HAZE, np.float32), np.array(BRIGHT, np.float32)
    return 255 * np.clip((a - black) / (white - black), 0, 1) ** 0.9


def photos(tmp, keys, fine, rails):
    """One picture per terrain chunk, sharper beside the line. Trains, road bridges and wires in
    the photo would lie flat across the rails, so the track bed is painted over with gravel.
    Finished pictures are kept, and used again if nothing that goes into them has changed."""
    tree = cKDTree(rails)
    out = tmp / "photo"
    out.mkdir()
    kept = CACHE / "finished"
    kept.mkdir(exist_ok=True)
    recipe = repr((inspect.getsource(photos), inspect.getsource(tone), HAZE, BRIGHT, QUALITY, SMALL, CHUNK))
    used = set()

    def block(b):
        source = CACHE / f"photo_{b[0]}_{b[1]}.jpg"
        whole = Image.open(source)
        size = whole.width // 2
        stamp = (recipe, source.stat().st_size, source.stat().st_mtime_ns)
        for k in keys:
            if (k[0] // 2, k[1] // 2) != b:
                continue
            p = rails[tree.query_ball_point([(k[0] + 0.5) * CHUNK, (k[1] + 0.5) * CHUNK], CHUNK * 0.75)]
            key = hashlib.sha256(repr((stamp, k, k in fine)).encode() + p.round(2).tobytes()).hexdigest()[:24]
            names = {kept / f"{key}{end}": out / f"{k[0]}_{k[1]}{end}" for end in (".webp", ".small.webp")}
            used.update(names)
            if all(f.exists() for f in names):
                for f, to in names.items():
                    shutil.copyfile(f, to)
                continue
            i, j = k[0] % 2, 1 - k[1] % 2
            a = tone(whole.crop((i * size, j * size, (i + 1) * size, (j + 1) * size)))
            px = CHUNK / size
            pad = 48
            col = ((p[:, 0] - k[0] * CHUNK) / px).astype(int) + pad
            row = (((k[1] + 1) * CHUNK - p[:, 1]) / px).astype(int) + pad
            ok = (col >= 0) & (row >= 0) & (col < size + 2 * pad) & (row < size + 2 * pad)
            if ok.any():
                free = np.ones((size + 2 * pad,) * 2, bool)
                free[row[ok], col[ok]] = False
                d = distance_transform_edt(free)[pad:-pad, pad:-pad] * px
                w = np.clip((7 - d) / 2.5, 0, 1)[..., None] * 0.92
                noise = np.random.default_rng([k[0] + 1000, k[1] + 1000]).normal(size=(size, size))
                grain = (noise * 9 + gaussian_filter(noise, 6) * 90)[..., None]
                a = a * (1 - w) + (np.array([122, 116, 108]) + grain) * w
            im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
            if k not in fine:
                im = im.resize((size // 2,) * 2, Image.LANCZOS)
            im.save(out / f"{k[0]}_{k[1]}.webp", quality=QUALITY, method=5)
            # For the middle distance, between the sharp photos and the one of the whole area
            im.resize((SMALL,) * 2, Image.LANCZOS).save(out / f"{k[0]}_{k[1]}.small.webp", quality=60, method=5)
            for f, to in names.items():
                shutil.copyfile(to, f.with_suffix(".part"))
                f.with_suffix(".part").rename(f)

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(block, sorted({(k[0] // 2, k[1] // 2) for k in keys})))
    for f in kept.iterdir():
        if f not in used:
            f.unlink()


def wide_view(points, dem):
    """The photo and the land out to the horizon, as `far.webp` and `far.bin` hold them, where the land is, and its heights to the centimetre"""
    x0, y0 = np.ceil((np.array(COARSE_BOUNDS[:2]) + 50 - [OX, OY]) / FAR_CELL) * FAR_CELL
    x1, y1 = np.floor((np.array(COARSE_BOUNDS[2:]) - 50 - [OX, OY]) / FAR_CELL) * FAR_CELL
    xs, ys = np.arange(x0, x1 + 1, FAR_CELL), np.arange(y0, y1 + 1, FAR_CELL)
    gx, gy = np.meshgrid(xs, ys)
    z = dem(gx.ravel(), gy.ravel()).reshape(gx.shape)
    points = horizon.steady(points, CACHE / "far_line.npy")
    first, data = pack.grid(horizon.heights(z, pack.FAR_HEIGHT, points, x0, y0, FAR_CELL), pack.FAR_HEIGHT)
    # It takes long, so the last one is kept and used again if nothing that goes into it has changed.
    source, area = CACHE / "photo_far.jpg", (np.array(COARSE_BOUNDS) - [OX, OY, OX, OY]).tolist()
    recipe = repr((inspect.getsource(horizon), inspect.getsource(tone), HAZE, BRIGHT, area, source.stat().st_size, source.stat().st_mtime_ns))
    kept = CACHE / f"far_photo_{hashlib.sha256(recipe.encode() + points.tobytes()).hexdigest()[:24]}.webp"
    if not kept.exists():
        photo = horizon.photo(Image.fromarray(tone(Image.open(source)).astype(np.uint8)), points, *area, 60)
        for old in CACHE.glob("far_photo_*.webp"):
            old.unlink()
        kept.write_bytes(photo)
    photo = kept.read_bytes()
    return photo, pack.bundle({"first": first}, [data]), {"x0": float(x0), "y0": float(y0), "cell": FAR_CELL, "nx": len(xs), "ny": len(ys)}, np.round(z * 100).astype(np.int32)


def main():
    conf, asked = CONF, trial.wanted()
    if asked:
        trial.begin()
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as ex:
        list(ex.map(lambda f: print(f()), [fetch.fetch_osm, fetch.fetch_coarse, fetch.fetch_streets, fetch.fetch_tanks, fetch.fetch_courtyards]))
    if "railways" in conf:
        print(fetch.fetch_railways())
    osm, ways = (json.loads((CACHE / f).read_text())["elements"] for f in ("osm.json", "streets.json"))
    for w in [*osm, *ways]:
        if w["id"] in conf.get("bridges", []):
            w["tags"]["bridge"] = "yes"
    rails = [e for e in osm if e["type"] == "way" and e["tags"].get("railway") == "rail"]
    straighten(rails)
    stops = conf["stations"]
    stop_xy = np.vstack([project([a], [b]) for a, b in stops.values()])

    tracks, errors = {}, []
    # A path is how trains run one way where they change tracks. The tracks themselves stay as they are.
    paths = conf.get("paths", {})
    for ref, wanted in [*conf["tracks"].items(), *((k, v["follow"]) for k, v in paths.items())]:
        if isinstance(wanted, str):
            own = [w for w in rails if w["tags"].get("railway:track_ref") == wanted and w["tags"].get("name") == conf["line"]]
            raw, tags = stitch(own)
            edges = {frozenset(e) for w in own for e in zip(w["nodes"], w["nodes"][1:])}
        else:
            raw, tags, edges = follow(rails, conf["line"], wanted)
        mine = {id(t) for _, _, t in tags}
        rs = chainage(raw)
        at = nearest_s(raw, stop_xy)[:, 0]
        lo, hi = at[0] - conf["marginBefore"], min(at[-1] + conf["marginAfter"], rs[-1] - 0.5)  # some lines end at buffers
        ends = np.column_stack([np.interp([lo, hi], rs, raw[:, k]) for k in (0, 1)])
        clip = np.vstack([ends[:1], raw[(rs > lo) & (rs < hi)], ends[1:]])
        q, curv = smooth_plan(clip)
        if conf.get("toBuffers"):
            clip = np.vstack([clip, raw[rs > hi]])
            q, curv = to_buffers(q, curv, clip)
        for host in tracks.values() if ref in paths else []:
            places = {n: p for w in host["ways"] for n, p in zip(w["nodes"], geometry(w))}
            both = [LineString([places[n] for n in e]) for e in host["edges"] & edges if all(n in places for n in e)]
            if both:
                q, curv = weld(q, curv, host, shapely.unary_union(both))
        s = np.arange(len(q)) * STEP
        shift = nearest_s(clip, q[::4])[:, 1].max()

        bridge, tunnel = np.zeros(len(q), bool), np.zeros(len(q), bool)
        limits, last, spans = [], None, []
        for a, b, t in tags:
            sa, sb = (max(v - lo, 0) for v in (rs[a], rs[b]))
            if t.get("bridge", "no") != "no":
                bridge |= (s > sa - 15) & (s < sb + 15)
                spans.append((sa, sb))
            if t.get("tunnel") == "yes":
                tunnel |= (s >= sa) & (s <= sb)
            crossing = paths[ref]["crossoverMph"] if ref in paths and t.get("service") == "crossover" else None
            limit = mph(t.get("maxspeed")) or crossing or last
            if sb > 0 and sa < s[-1] and limit and (limit != last or not limits):
                limits.append({"s": round(float(sa), 1), "mph": limit})
            last = limit
        limits[0]["s"] = 0
        for a, b, limit in turnouts(osm, rails, raw, edges):
            if a - lo > 0 and b - lo < s[-1]:
                limits = lowered(limits, a - lo, b - lo, limit)
        tracks[ref] = {"q": q, "curv": curv, "bridge": bridge, "tunnel": tunnel, "limits": limits, "spans": join_spans(spans), "edges": edges,
                       "ways": [w for w in rails if id(w["tags"]) in mine]}
        radius = 1 / np.abs(curv).max()
        print(f"track {ref}: {s[-1]:.0f} m, min radius {radius:.0f} m, max shift {shift:.2f} m, limits {limits}")
        if radius < conf["minRadius"]:
            errors.append(f"track {ref}: radius {radius:.0f} m")
        if shift > MAX_SHIFT:
            errors.append(f"track {ref}: smoothing moved it {shift:.2f} m")

    paths = {k: {**tracks.pop(k), "path": True} for k in paths}
    every = np.vstack([t["q"] for t in tracks.values()])
    tree = cKDTree(every)
    pad = np.array([[dx, dy] for dx in (-100, 0, 100) for dy in (-100, 0, 100)])
    km = np.floor((every[::10, None] + pad + [OX, OY]) / 1000).astype(int).reshape(-1, 2)
    tiles = sorted(set(map(tuple, km.tolist())))
    print(f"{len(tiles)} fine DEM tiles")
    fetch.fetch_fine(tiles)
    dem = Dem(tiles)

    # The four tracks share one formation, so they share the profile of the northbound one.
    ref = tracks[conf["directions"]["north"]]
    zref, gref, zraw = profile(ref["q"], ref["bridge"] | approaches(ref["q"], ref["tunnel"], dem), dem)
    ref_tree = cKDTree(ref["q"])
    # From here to the end of the line the tunnel is the wide hall of a station, and from a little further there are other tracks.
    hall, wide = np.zeros(len(ref["q"]), bool), np.zeros(len(ref["q"]), bool)
    if "hall" in conf:
        for mask, s in zip((hall, wide), nearest_s(ref["q"], project(*zip(*conf["hall"])))[:, 0]):
            mask[int(s / STEP):] = True
    for t in [*tracks.values(), *paths.values()]:
        i = ref_tree.query(t["q"])[1]
        t["z"], t["grade"] = zref[i], gref[i]
        # The map may have one track enter a tunnel before the other. They share one mouth, straight across.
        t["tunnel"], t["hall"] = ref["tunnel"][i], wide[i]
    own_heights(tracks, paths, dem)
    print(f"max grade {np.abs(gref).max():.2%}, profile vs DEM: median {np.median(np.abs(zref - zraw)):.2f} m, "
          f"max {np.abs(zref - zraw).max():.2f} m, z {zref.min():.1f} to {zref.max():.1f}")
    steepest = max(np.abs(t["grade"]).max() for t in [*tracks.values(), *paths.values()])
    if steepest > MAX_GRADE:
        errors.append(f"grade {steepest:.2%}")

    stage("map data, main tracks and their heights")
    sides = []
    if conf.get("sides"):
        mains = [*tracks.values(), *paths.values()]
        sides = side_tracks(rails, mains, dem, np.concatenate([t["z"] for t in mains]), ref)
        # Where a path crosses over, its own line is the track, so that wheels and rails agree.
        for t in paths.values():
            off = tree.query(t["q"])[0]
            alone = np.min([nearest_s(m["q"], t["q"])[:, 1] for m in tracks.values()], axis=0) > 0.05
            for a, b in np.flatnonzero(np.diff(np.concatenate([[0], alone, [0]]))).reshape(-1, 2):
                a, b = max(a - 3, 0), min(b + 3, len(off))
                sides.append({"q": t["q"][a:b], "z": t["z"][a:b] - 0.03, "bridge": t["bridge"][a:b], "spans": [], "tunnel": t["tunnel"][a:b],
                              **({"own": t["own"][a:b]} if "own" in t else {})})
        sides += run_ins(tracks)
        for t in sides:
            if not hall.any():
                far, i = ref_tree.query(t["q"])
                t["tunnel"] = ref["tunnel"][i] & (far < 12)
        print(f"{len(sides)} side tracks, {sum(len(t['q']) for t in sides) * STEP / 1000:.1f} km")
    stage("side tracks")
    # Those of other railways come last, as side tracks with a gauge. Which land there is and where its photos are goes by our own.
    own_sides, mouths = list(sides), []
    for other in conf.get("railways", []):
        if other["current"] != "third rail":
            raise SystemExit(f"{other['name']}: only railways with a third rail can be built so far, not with {other['current']}")
        theirs = railways.chosen(other, json.loads((CACHE / "railways.json").read_text())["elements"])
        found = [c for c in chains(theirs, set()) if chainage(c[1])[-1] > 4]
        driven = [LineString(geometry(w)) for w in ways if w["type"] == "way" and len(w["geometry"]) > 1 and w["tags"].get("bridge", "no") == "no" and (k := streets.shape(w["tags"])) and k[0] != streets.PATH]
        beside = cKDTree(np.vstack([LineString(pts).segmentize(STEP).coords for _, pts, _ in found]))
        built_over = unary_union([Polygon(g).buffer(0) for w in osm if w["type"] == "way" and len(w["geometry"]) > 3 and "building" in w["tags"]
                                  and np.isfinite(beside.query(LineString(g := geometry(w)).segmentize(STEP).coords, distance_upper_bound=20)[0]).any()])
        more, ends = railways.tracks(other, theirs, found, curves_of(found, [], [], 2), STEP, lambda p: ref_tree.query(p)[0], dem, [*tracks.values(), *sides], driven, built_over)
        sides += more
        mouths += ends
        print(f"{other['name']}: {len(more)} tracks, {sum(len(t['q']) for t in more) * STEP / 1000:.1f} km, {sum(len(t['q'][t['bridge']]) for t in more) * STEP / 1000:.1f} km of it on viaducts, {len(ends)} mouths of tunnels")
    guests = sides[len(own_sides):]
    own_every = np.vstack([t["q"] for t in [*tracks.values(), *own_sides]])
    # Everything with rails on it, for whatever must keep clear of trains or carry them.
    laid = {**tracks, **{f"side {i}": t for i, t in enumerate(sides)}}
    every = np.vstack([t["q"] for t in laid.values()])
    tree = cKDTree(every)
    inside = np.concatenate([t.get("tunnel", np.zeros(len(t["q"]), bool)) for t in laid.values()])
    # What stands on the land only minds the tracks that are not in a tunnel below it.
    open_tree = cKDTree(every[~inside])
    # Under open tracks, as at the yard before New York Penn, a tunnel is not where the nearest track is.
    dug = np.flatnonzero(inside) if hall.any() else np.arange(len(every))
    dug_tree = cKDTree(every[dug])

    def in_the_open(t):
        shut = t.get("tunnel", np.zeros(len(t["q"]), bool))
        # What stands below a viaduct of another railway has nothing to do with it.
        hidden = np.concatenate([[True], shut | t["bridge"] if "line" in t else shut, [True]]).astype(int)
        return [LineString(t["q"][a:b]) for a, b in zip(np.flatnonzero(np.diff(hidden) == -1), np.flatnonzero(np.diff(hidden) == 1)) if b - a > 1]

    q = ref["q"]
    stations = [{"name": n, "s": round(float(v[0]), 1)} for n, v in zip(stops, nearest_s(q, stop_xy))]
    miles, loose = {}, 0.005
    for e in osm:
        if e["type"] == "node" and e["tags"].get("railway") == "milestone":
            v, d = nearest_s(q, project([e["lat"]], [e["lon"]]))[0]
            if d < 25 and 0 < v < len(q) * STEP - 10:
                miles.setdefault(int(e["tags"]["railway:position"][3:]), []).append(v)
    if len(miles) > 1 and max(miles) - min(miles) >= len(miles):
        # Only some are mapped here, so the ones between are spaced evenly.
        # One marker 67 m out, as in Maryland, then weighs more.
        known, loose = sorted(miles), 0.01
        at = [float(np.mean(miles[m])) for m in known]
        slope = (at[-1] - at[0]) / (known[-1] - known[0])
        place = lambda m: float(np.interp(m, known, at)) + slope * (min(m - known[0], 0) + max(m - known[-1], 0))
        miles = {m: [place(m)] for m in range(known[0] - 20, known[-1] + 21) if 0 < place(m) < len(q) * STEP - 10}
    if conf.get("milesFromStations"):
        # The mapped markers are up to 600 m off here, but the mileposts of the stations fit the track.
        # Except where a station was moved and kept its old milepost.
        known = [(e["tags"].get("name"), float(e["tags"]["railway:position"][3:]), *nearest_s(q, project([e["lat"]], [e["lon"]]))[0])
                 for e in osm if e["type"] == "node" and e["tags"].get("railway") == "stop" and "railway:position" in e["tags"]
                 and e["tags"].get("name") not in conf.get("moved", [])]
        names, at, v = zip(*[(n, m, v) for n, m, v, d in known if d < 6])
        at, v = np.array(at), np.array(v)
        slope, start = np.polyfit(at, v, 1)
        wrong = np.abs(start + slope * at - v)
        off = wrong.max()
        print(f"{len(at)} station mileposts, {abs(slope):.0f} m per mile, at most {off:.0f} m off, at {names[wrong.argmax()]}")
        if off > 200:  # Millbrae is 192 m off
            errors.append("the stations' mileposts do not fit the track: " + ", ".join(f"{n} {w:.0f} m" for n, w in zip(names, wrong) if w > 100))
        ends = sorted(((0 - start) / slope, (len(q) * STEP - start) / slope))
        miles = {m: [start + slope * m] for m in range(int(np.ceil(ends[0])), int(ends[1]) + 1)}
    if "milesRestart" in conf:
        # Two railroads' miles meet here, so a number can come twice. Each count is laid out from its own markers.
        change = nearest_s(q, project(*zip(conf["milesRestart"])))[0, 0]
        seen = {}
        for e in osm:
            if e["type"] == "node" and e["tags"].get("railway") == "milestone":
                v, d = nearest_s(q, project([e["lat"]], [e["lon"]]))[0]
                if d < 25 and 0 < v < len(q) * STEP - 10:
                    seen.setdefault(bool(v > change), {}).setdefault(int(e["tags"]["railway:position"][3:]), []).append(v)
        mileposts, gaps = [], []
        for after, posts in seen.items():
            known = sorted(posts)
            at = [float(np.mean(posts[m])) for m in known]
            slope = (at[-1] - at[0]) / (known[-1] - known[0]) if len(known) > 1 else -1609.34
            count = [{"mile": m, "s": round(at[0] + slope * (m - known[0]), 1)} for m in range(known[0] - 20, known[-1] + 21)]
            count = [m for m in count if 0 < m["s"] < len(q) * STEP - 10 and (m["s"] > change - 1) == after]
            mileposts += count
            gaps.append(abs(slope))
        mileposts.sort(key=lambda m: m["s"])
        gaps, loose = np.array(gaps), 0.025  # mile 8 stands about 130 m off, perhaps from before the line was moved
    else:
        mileposts = sorted(({"mile": m, "s": round(float(np.mean(v)), 1)} for m, v in miles.items()), key=lambda m: m["s"])
        gaps = np.diff([m["s"] for m in mileposts])
    print("stations", stations)
    print("milepost spacing", gaps.round())
    # Single markers can be misplaced (MP 54 is about 250 m off), but the total must agree.
    if abs(gaps.mean() / 1609.34 - 1) > loose or np.abs(gaps - 1609.34).max() > 300:
        errors.append("track length disagrees with the mileposts")
    if errors:
        raise SystemExit("ROUTE INVALID\n" + "\n".join(errors))

    all_z = np.concatenate([t["z"] for t in laid.values()])
    carry_over(laid, tree, all_z, inside)
    all_bridge = np.concatenate([t["bridge"] for t in laid.values()])
    if all_bridge.any():
        # A siding that ends just before a bridge of the others must not fill the street below them.
        beside_bridge = cKDTree(every[all_bridge]).query(every, distance_upper_bound=14)[0] < 14
        all_bridge |= beside_bridge & (np.arange(len(every)) >= sum(len(t["q"]) for t in tracks.values()))

    levels = land.Beside(laid, all_z, np.concatenate([t["bridge"] for t in laid.values()]), inside)

    dark_ends = np.flatnonzero(np.diff(np.concatenate([[0], ref["tunnel"].astype(int), [0]]))).reshape(-1, 2) - 0.5
    dark_ends[dark_ends == len(ref["q"]) - 0.5] += 300 / STEP  # a line that ends below ground has no mouth there
    ahead = scenery.unit(np.gradient(ref["q"], axis=0))

    def in_tunnel(p):
        """Whether places beside the track are past the mouth of a tunnel: to the exact line, straight across all tracks."""
        if not len(dark_ends):
            return np.zeros(len(p), bool)
        i = ref_tree.query(p)[1]
        along = i + ((p - ref["q"][i]) * ahead[i]).sum(1) / STEP
        return np.any([(along > a) & (along < b) for a, b in dark_ends], axis=0)

    beside_mains = land.Nearest(list(tracks.values()), np.ones(sum(len(t["q"]) for t in tracks.values()), bool))

    lines = [line for t in tracks.values() for line in in_the_open(t)]
    main_lines, lines = lines, [line for t in laid.values() for line in in_the_open(t)]
    # In a hall below ground there are platforms too, which nothing on the land has to mind.
    halls_of = lambda some: [LineString(t["q"][a:b]) for t in some for inside in [t["tunnel"] & (hall[ref_tree.query(t["q"])[1]])]
                             for a, b in np.flatnonzero(np.diff(np.concatenate([[0], inside, [0]]))).reshape(-1, 2) if b - a > 1] if hall.any() else []
    main_deep, deep_lines = halls_of(tracks.values()), halls_of(laid.values())
    areas = scenery.platform_areas([geometry(e) for e in osm if e["type"] == "way" and e["tags"].get("railway") == "platform"
                                    and e["id"] not in conf.get("skipPlatforms", [])], [*main_lines, *main_deep])
    deep_areas = scenery.beside(areas, deep_lines)
    # All that stands in a hall, which is as wide as this, and the land that lies on its roof
    room = np.vstack([shapely.get_coordinates(shapely.segmentize(g, 4)) for g in [*deep_lines, *deep_areas]]) if deep_lines else None
    rest = [t for t in tracks.values() if t is not ref]
    roof = scenery.hall_roof(scenery.tunnels(ref, rest, dem, STEP, hall, room)[0]).buffer(1.5 * FINE_CELL) if hall.any() else None

    def bank(x, y):
        """The land beside the track, level below streets that are not beneath a raised line."""
        return beds(np.column_stack([x, y]), beside_track(x, y))

    def even_land(x, y, d=None):
        """The survey without the steps that the grid of the ground cannot follow, near the tracks"""
        p = np.column_stack([x, y])
        return dem.evened(p, np.clip((EVENED[1] - (tree.query(p)[0] if d is None else d)) / (EVENED[1] - EVENED[0]), 0, 1))

    def beside_track(x, y):
        """DEM, levelled to just under the rails beside the track. At bridges it is only
        lowered, so roads and rivers keep their depth but abutments never cover the rails."""
        p = np.column_stack([x, y])
        d, i = tree.query(p)
        z = even_land(x, y, d)
        d, i = levels.nearest(p, d, i)
        hidden = in_tunnel(p)
        w = np.clip((14 - d) / 8, 0, 1)
        eased = z
        below = dem.below(x, y)
        level = all_z[i] - below
        level = np.where(all_bridge[i], np.minimum(z, level), level)
        z = z * (1 - np.where(hidden, 0, w)) + level * np.where(hidden, 0, w)
        clear = 1 - houses(p, d)
        if (at := np.flatnonzero(clear)).size:
            z[at] -= np.maximum(z[at] - np.minimum(eased[at], dem(x[at], y[at])), 0) * clear[at]
        gone, out = behind(p, i)
        if (at := np.flatnonzero(gone)).size:
            # The highest of these places: a ramp down to a subway beside a platform is no foot of its back, and was drawn as wide as the bank there.
            foot = np.max([dem(*(p[at] + out[at] * v).T) for v in land.OUTWARDS], axis=0)
            z[at] -= np.maximum(z[at] - foot, 0) * gone[at]
        # The survey has what is left of a station, up to its roof, between the tracks.
        z = np.where(hidden, z, np.minimum(z, all_z[i] - below + yard(p)))
        # The bank of a track that passes over the main ones never spills on to them. Halfway between two of them, one on a level of its own, it belongs to the higher.
        own = (i < len(beside_mains.q)) & (levels.off(p, i) < (to_main := beside_mains(p))[0] + 0.3)
        d, rails = to_main
        z = np.where(hidden | own | (d > 8), z, np.minimum(z, rails - below + 2 * np.maximum(d - 5, 0)))
        z = np.where(hidden, z, np.minimum(z, levels.below(p)))
        # The land stays above a tunnel, where it is thin near the ends.
        d, i = dug_tree.query(p)
        z = np.where(hidden & (d < 9), np.maximum(z, all_z[dug[i]] + scenery.CROWN + 0.8), z)
        if roof is None:
            return z
        return np.where(shapely.contains_xy(roof, x, y), np.maximum(z, zref[ref_tree.query(p)[1]] + scenery.CROWN + 0.8), z)

    def ground(x, y):
        """The bank, except where a street beside or below the line keeps its own height. What stands on finished land asks this or `drawn`, never
        the elevation data: a ramp was 4 m deep in the ground (#273)."""
        return low_streets(np.column_stack([x, y]), bank(x, y))

    # Near terrain, in chunks of 500 m.
    around = np.array([[a, b] for a in (-NEAR, 0, NEAR) for b in (-NEAR, 0, NEAR)])
    keys = sorted(set(map(tuple, np.floor((own_every[::10, None] + around) / CHUNK).astype(int).reshape(-1, 2).tolist())))

    reach = np.array([[a, b] for a in (-FINE_REACH, 0, FINE_REACH) for b in (-FINE_REACH, 0, FINE_REACH)])
    fine = set(map(tuple, np.floor((own_every[:, None] + reach) / CHUNK).astype(int).reshape(-1, 2).tolist()))

    def is_fine(p):
        of, which = np.unique(np.floor(p / CHUNK).astype(int), axis=0, return_inverse=True)
        return np.array([tuple(k) in fine for k in of.tolist()], bool)[which.ravel()]
    # Chunks whose land is laid out and cut, and squares with trees. All of them, unless this is a trial: then those that it is about,
    # with all beside them that reaches into them.
    laid_out = cut_up = keys
    blocks = sorted({(k[0] // 2, k[1] // 2) for k in keys})
    only, all_ways = None, ways
    if asked:
        only = trial.Trial(asked, [trial.find(p, stations, q, STEP, project) for p in asked], keys, [FINE_CELL if k in fine else CELL for k in keys],
                           SQUARE, lambda x, y: to_utm.transform(np.array(x) + OX, np.array(y) + OY, direction="INVERSE"))
        osm, ways = only.keep(osm), only.keep(ways)
        laid_out, cut_up = only.chunks(keys), only.chunks(keys, 1)
        blocks = sorted({(k[0] // 2, k[1] // 2) for k in cut_up})
        only.photographed(blocks)
        tmp = only.begin()
    else:
        fetch.fetch_photos(blocks, (OX, OY))
        tmp = OUT.with_name(OUT.name + ".tmp")
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)

    def chunk(k):
        cell = FINE_CELL if k in fine else CELL
        n = round(CHUNK / cell) + 1
        gx, gy = np.meshgrid(k[0] * CHUNK + np.arange(n) * cell, k[1] * CHUNK + np.arange(n) * cell)
        z = ground(gx.ravel(), gy.ravel()).reshape(n, n)
        if k in fine:
            # Where a coarser chunk adjoins, match its straight edges so no gaps show. The browser
            # does so again, since stored heights are rounded.
            for (dx, dy), edge in {(-1, 0): z[:, 0], (1, 0): z[:, -1], (0, -1): z[0], (0, 1): z[-1]}.items():
                if (k[0] + dx, k[1] + dy) not in fine:
                    edge[1::2] = (edge[:-1:2] + edge[2::2]) / 2
        return z

    if not only:
        dense = np.vstack([
            np.column_stack([np.interp(np.arange(0, len(t["q"]) - 1, 0.04), np.arange(len(t["q"])), t["q"][:, i]) for i in (0, 1)])
            [~np.repeat((t["bridge"] | t.get("tunnel", False))[:-1], 25)] for t in [*tracks.values(), *own_sides]])
        stage("mileposts, platforms and what is where")
        photos(tmp, keys, fine, dense)

        stage("aerial photos")
        photo, far, far_grid, exact = wide_view(np.vstack([t["q"] for t in [*tracks.values(), *paths.values()]]), dem)
        (tmp / "photo" / "far.webp").write_bytes(photo)
        (tmp / "far.bin").write_bytes(far)

        stage("far photo and land")

    buildings, slabs, overpasses, halls = [], [], [], []
    clearance = unary_union([line.buffer(2.2) for line in main_lines])
    prepare(clearance)
    # Tracks plus platforms: structures crossing the line are open underneath here.
    corridor = unary_union([line.buffer(11) for line in lines])
    eaves = unary_union([line.buffer(EAVES) for line in lines])
    if "platformReach" in conf:
        # Those of a hall below ground are drawn in full on the map.
        near = [a for a in areas if a not in deep_areas and min(line.distance(a) for line in main_lines) < 100]
        areas = [*deep_areas, *scenery.reach_out(near, main_lines, conf["platformReach"])]
    # Those that are not on the map are described by hand, beside a main track and away from the others. Their middle is
    # at the station's own point, or at `at`, as two sides of a station can lie apart along the line.
    for w in conf.get("platforms", []):
        along = tracks[w["track"]]["q"]
        middle = nearest_s(along, project([w["at"][0]], [w["at"][1]]) if "at" in w else stop_xy[list(stops).index(w["station"])])[0, 0]
        at = np.linspace(middle - w["length"] / 2, middle + w["length"] / 2, round(w["length"] / STEP) + 1)
        beside = LineString(np.column_stack([np.interp(at, np.arange(len(along)) * STEP, along[:, k]) for k in (0, 1)]))
        others = unary_union([LineString(t["q"]) for n, t in tracks.items() if n != w["track"]])
        pick = min if w.get("between") else max
        areas.append(pick((beside.buffer(side * w["width"], single_sided=True) for side in (1, -1)), key=lambda a: a.centroid.distance(others)))
    # Those of another railway stand beside its nearest track, on the side of ours, and end where one of ours begins.
    for w in (w for other in conf.get("railways", []) for w in other.get("platforms", [])):
        at = project([w["at"][0]], [w["at"][1]])
        along = min((t["q"] for t in guests), key=lambda p: nearest_s(p, at)[0, 1])
        middle = nearest_s(along, at)[0, 0]
        v = np.linspace(middle - w["length"] / 2, middle + w["length"] / 2, round(w["length"] / STEP) + 1)
        beside = LineString(np.column_stack([np.interp(v, np.arange(len(along)) * STEP, along[:, k]) for k in (0, 1)]))
        ours_all = unary_union(main_lines)
        shape = min((beside.buffer(side * w["width"], single_sided=True) for side in (1, -1)), key=lambda a: a.centroid.distance(ours_all))
        shape = shape.difference(unary_union(areas).buffer(0.15, join_style="mitre"))
        areas.append(max(getattr(shape, "geoms", [shape]), key=lambda g: g.area))
    standing = unary_union(areas)
    on_platforms = []  # roofs and shelters, which belong to their platform
    for a in areas:
        if tree.query(np.array(a.exterior.coords))[0].min() < 6:
            slabs.append(a)
    on_map = {e["id"] for e in osm}
    tanks = json.loads((CACHE / "tanks.json").read_text())["elements"]
    tanks = [{**e, "tags": {"building": "yes", **e["tags"]}} for e in (only.keep(tanks) if only else tanks)
             if e["id"] not in on_map and e["tags"].get("location") != "underground" and tank(e["tags"])]
    mapped = []  # outlines of all buildings on the map
    found = [e for e in [*osm, *tanks] if e["type"] == "way" and "geometry" in e and "building" in e["tags"] and e["tags"].get("railway") != "platform"]
    found = [(e["id"], e["tags"], geometry(e), [], None) for e in found]
    relations = json.loads((CACHE / "courtyards.json").read_text())["elements"]
    with_courts = around_courtyards(only.keep(relations) if only else relations, found, ways)
    roofed = railways.taken(mouths)

    def theirs_at(platform):
        """The railway that a platform belongs to, if it is not ours: none of our main tracks is beside it, and one of theirs is the nearest"""
        if not guests or any(LineString(t["q"]).distance(platform) < 6 for t in tracks.values()):
            return None
        off, name = min(((LineString(t["q"]).distance(platform), t.get("line")) for t in laid.values()), key=lambda m: m[0])
        return next((o for o in conf["railways"] if off < 6 and o["name"] == name), None)
    added = []  # in the files after all others, whose colours go by their place in the list: one put between them changes those of all that follow (#290)
    far, at = tree.query(np.vstack([np.zeros((0, 2)), *(g for _, _, g, *_ in [*found, *with_courts])]))
    of = np.cumsum([len(g) for _, _, g, *_ in [*found, *with_courts]])[:-1]
    for n, ((name, t, g, courts, whole), d, i) in enumerate(zip([*found, *with_courts], np.split(far, of), np.split(at, of))):
        if d.min() > 1000 or len(g) < 4:
            continue
        about, area, in_courts = measure(g, courts, whole)
        mapped.append(make_valid(Polygon(g, courts)))
        ground_z = round(float(np.nanmin(dem(about[:, 0], about[:, 1]))), 1)
        shape = mapped[-1] if d.min() < 100 else None
        if shape is not None and any(shape.intersection(r).area > 0.7 * shape.area for r in roofed):
            print(f"building {name}: the roof of a tunnel")
            continue
        kind = use(t, area, in_courts)
        if shape is not None and (what := furnishing.part(t, shape, standing)):
            on_platforms.append((what, {**t, "id": name}, shape))
            continue
        if shape is not None and area < TOWER and scenery.number(t, "building:levels") >= 2 and shape.distance(standing) < 6:
            kind = "tower"
        if shape is not None and t.get("layer", "0") < "1" and (free := furnishing.beside_trains(shape, standing, lines)) is not None:
            shape, g = free, np.array(free.exterior.coords)
        if shape is None or not shape.intersects(clearance):
            if shape is not None and shape.intersection(standing).area > 0.6 * shape.area:
                # It begins at the floor of its platform.
                theirs = theirs_at(max(slabs, key=lambda a: a.intersection(shape).area))
                ground_z = max(ground_z, round(float(all_z[i[d.argmin()]]) + (theirs or conf["look"])["platformHeight"], 1))
            if deep_lines and shape is not None:
                # Foundations end above the ceiling of a tunnel or hall below them.
                under_it = shapely.contains_xy(shape.buffer(4), *every[dug].T)
                if under_it.any():
                    ground_z = max(ground_z, round(float(all_z[dug][under_it].max()) + scenery.CROWN + 1.5, 1))
            b = {"p": r(g[:-1], 1), "z": ground_z - 1, "top": round(ground_z + height(t, area), 1), "kind": kind}
            if courts:
                b["courts"] = [r(y[:-1], 1) for y in courts]
            # The eaves of a depot reach far out, which there is no room for right beside a track.
            if not courts and (kind == "house" or kind == "depot" and not (shape is not None and shape.intersects(eaves))) and (ridge := scenery.house_roof(Polygon(g), 6 if kind == "depot" else 2.6)):
                b["ridge"] = ridge
            (buildings if n < len(found) else added).append(b)
            continue
        if t.get("layer", "0") < "1":
            print(f"skipped building {name}: on the track, not marked as an overpass")
            continue
        # A station concourse over the line: open below across the tracks, solid beside them.
        rail = float(all_z[i[d.argmin()]])
        # Where lines cross below it, the highest one counts.
        below = shapely.contains_xy(shape.buffer(5), *every.T)
        if below.any() and all_z[below].max() > rail + 2:
            rail = float(all_z[below].max())
        deck = rail + OVERPASS
        halls.append((shape, deck))
        top = round(max(deck + 4, ground_z + height(t, area)), 1)
        overpasses.append(shape)
        over_line = "hall" if furnishing.station(t) else "commercial"
        for p in polygons(shape.intersection(corridor)):
            buildings.append({"p": r(p[:-1], 1), "z": round(deck, 1), "top": top, "kind": over_line, "over": 1})
        for p in polygons(shape.difference(corridor)):
            buildings.append({"p": r(p[:-1], 1), "z": ground_z - 1, "top": top, "kind": over_line})
        print(f"overpass: {t.get('name', name)}")

    if "structures" in conf:
        lat, lon = to_utm.transform(*(q + [OX, OY]).T, direction="INVERSE")
        first, last = np.reshape(conf["structures"], (2, 2))
        there = np.flatnonzero((lat > first[0]) & (lon > first[1]) & (lat < last[0]) & (lon < last[1]))[::20]
        fetch.fetch_structures(np.column_stack([lat, lon])[there].round(6).tolist())
        more = json.loads((CACHE / "structures.json").read_text())
        buildings += unmapped(only.outlines(more) if only else more, mapped, unary_union([*(line.buffer(6) for line in lines), *areas]), ways,
                              [w for w in {w["id"]: w for w in [*osm, *ways] if w["type"] == "way"}.values() if w["tags"].get("bridge", "no") != "no" and "highway" in w["tags"]],
                              dem, lambda p: by_hand(q, ref_tree.query(p)[1] * STEP))

    buildings += added
    scenery.doors(buildings, [t for t in own_sides if not t["tunnel"].any()])
    stage("buildings")
    # The land depends on the platforms and streets, so it is only laid out here.
    in_open = [g for g in slabs if not any(line.distance(g) < 6 for line in deep_lines)]
    at_hand = lambda p: by_hand(q, ref_tree.query(p)[1] * STEP)
    yard = land.yard(in_open, lines, at_hand)
    houses = land.Houses([outline_of(b) for b in buildings if "over" not in b and b["kind"] != "roof" and not at_hand(np.array([b["p"][0][:2]], float))[0]], lines)
    behind = land.Behind(in_open, laid, at_hand)
    carried = [LineString(t["q"][max(int(a / STEP), 0):int(np.ceil(b / STEP)) + 1]) for t in laid.values() for a, b in t["spans"] if b - a > STEP and a < (len(t["q"]) - 2) * STEP]

    in_sight = land.Nearest(list(laid.values()), ~inside)

    def nearest_open(p):
        d, z = in_sight(p)
        return np.where(in_tunnel(p), np.inf, d), z
    # From all streets, also in a trial: their outlines run together over the whole region, and are made simpler as one.
    beds = land.Beds(all_ways, geometry, main_lines, dem, nearest_open, is_fine, lambda p: at_hand(p).astype(float))
    stage("beds of streets")
    low_streets = land.Streets(all_ways, geometry, lines, carried, dem, nearest_open, levels, land.Abutments(laid, all_bridge, dem, at_hand(every), even_land), at_hand, beds, beside_track, in_open)
    stage("where the land is cut beside streets")
    heights = dict(zip(laid_out, spread(chunk, laid_out)))
    stage("heights of the land")
    # Beside a street the finished land can be lower than the survey, and a building would float.
    walls = [(b, shapely.get_coordinates(shapely.segmentize(outline_of(b).boundary, 1))) for b in buildings if "over" not in b]
    walls = [(b, p) for b, p in walls if tree.query(p[:1])[0][0] < land.WIDE + 150]
    # One that stands over tracks well below it, in a tunnel or a cut, keeps its foot, or its walls would stand between the tracks.
    def spans_tracks(b, p):
        d, i = tree.query(p)
        return bool(((d < 6) & (all_z[i] < b["z"] - 3)).any())
    walls = [(b, p) for b, p in walls if not spans_tracks(b, p)]
    along = np.vstack([np.zeros((0, 2)), *(p for _, p in walls)])
    floor = np.minimum.reduceat(np.concatenate(spread(lambda p: ground(*p.T), np.array_split(along, len(along) // 20_000 + 1))), np.cumsum([0, *(len(p) for _, p in walls)])[:-1]) if walls else []
    for (b, _), z in zip(walls, floor):
        b["z"] = min(b["z"], round(float(z) - 0.5, 1))

    stage("feet of buildings")
    platforms, shapes, to_furnish = [], [], []
    of_others = {}  # the railway that a platform belongs to, if it is not ours
    named = stations + [{"name": n, "s": round(float(nearest_s(q, project([a], [b]))[0, 0]), 1)} for n, (a, b) in conf["passing"].items()]
    for g in slabs:
        beside = [t for t in laid.values() if LineString(t["q"]).distance(g) < 6]
        # A platform beside a main track has nothing to do with tracks that pass on another level.
        def level_at(t):
            far, i = cKDTree(t["q"]).query(np.array(g.exterior.coords))
            return float(t["z"][i[far.argmin()]])
        theirs = theirs_at(g)
        if main := [level_at(t) for t in tracks.values() if LineString(t["q"]).distance(g) < 6]:
            beside = [t for t in beside if min(abs(level_at(t) - z) for z in main) < 3 and "line" not in t]
        elif theirs:
            beside = [t for t in beside if t.get("line") == theirs["name"]]
        high = (theirs or conf["look"])["platformHeight"]
        rails, z = cKDTree(np.vstack([t["q"] for t in beside])), np.concatenate([t["z"] for t in beside])
        deep = any(line.distance(g) < 6 for line in deep_lines)
        rail = lambda p, rails=rails, z=z: z[rails.query(p)[1]]
        shape, more = scenery.platform(g, deep_lines if deep else lines, named, LineString(q), rail, deep)
        if min(line.distance(shape) for line in (deep_lines if deep else lines)) < scenery.PLATFORM_GAP - 0.02:
            raise SystemExit(f"ROUTE INVALID\na platform blocks the track near {shape.centroid.coords[0]}")
        if deep:
            more["hall"] = 1
        else:
            shapes.append(shape)
        edge = np.array(shape.segmentize(4).exterior.coords)[:-1]
        # Its walls go down to the ground, but not into a road that the line crosses.
        level = z[rails.query(edge)[1]]
        low = np.where(all_bridge[tree.query(edge)[1]], level - 1, np.minimum(level - 1, ground(edge[:, 0], edge[:, 1]) - 0.3))
        platforms.append({"p": r(edge, 2), "wall": r(np.column_stack([level, low]), 2), **more, **({"high": high} if high != conf["look"]["platformHeight"] else {})})
        if theirs:
            of_others[id(shape)] = theirs["name"]
        if not deep and (not only or only.within(edge, trial.FITTED).any()):
            # Stations made by hand bring their own.
            own = by_hand(q, ref_tree.query([shape.centroid.coords[0]])[1] * STEP)[0]
            to_furnish.append((furnishing.Platform(shape, more["name"], lines, rail, high), None if own else platforms[-1]))

    stage("platforms")
    points = [{"mile": m["mile"], "at": [np.interp(m["s"], np.arange(len(q)) * STEP, q[:, i]) for i in (0, 1)]} for m in mileposts]
    # A narrow platform between two tracks belongs to the one without another beside it, as at Broadway.
    def along_platforms(track):
        near = [p for p in platforms if LineString(tracks[track]["q"]).distance(Polygon(p["p"])) < 4]
        own = [p for p in near if all(t == track or LineString(tracks[t]["q"]).distance(Polygon(p["p"])) > 4 for t in tracks)]
        return [p for p in near if p in own or all(Polygon(o["p"]).distance(Polygon(p["p"])) > 30 for o in own)]

    directions = {k: direction(k, paths.get(k, tracks[v]), k == "north", stops, stop_xy, points, platforms if k in paths else along_platforms(v), osm,
                               conf["paths"][k]["name"] if k in paths else v, conf)
                  for k, v in conf["directions"].items()}

    stage("stops, signals and limits")
    over = unary_union(overpasses)
    steel = scenery.steelwork(conf.get("steel", []), project, ref)
    rail_decks, rail_blocks = scenery.rail_bridges(laid, dem, STEP, conf["directions"], steel)
    road_decks, road_blocks, lifted = scenery.road_bridges(osm, geometry, lines, tree, all_z, dem, ground, OVERPASS, over, ways, np.column_stack([every, all_z])[inside], shapes)
    decks = [scenery.outline(d) for d in road_decks]
    above = unary_union(decks).buffer(0.3)
    prepare(above)
    stage("bridges")
    parted = {k: ([], []) for k in keys}
    first = [k for k in cut_up if k in fine]
    for k, (pieces, edges_of, walled) in zip(first, spread(lambda k: low_streets.cuts(k, CHUNK, FINE_CELL, bank, above), first)):
        parted[k] = pieces, edges_of
        low_streets.walled += walled
    print(f"{sum(len(w) for _, w in parted.values())} pieces of wall between streets and the line")
    cells_cut = {(*k, *piece[:2]) for k, (pieces, _) in parted.items() for piece in pieces}

    def drawn(x, y):
        """The ground as the browser draws it: in two triangles between the points of its grid. Squares that a wall runs through are cut exactly.
        What stands on a slope asks this, at its edges too: on steep banks it is half a metre below the exact ground (#212)."""
        p = np.column_stack([x, y])
        exact = ground(x, y)
        out = exact.copy()
        for k in set(map(tuple, np.floor(p / CHUNK).astype(int).tolist())) & heights.keys():
            at = np.flatnonzero((np.floor(p / CHUNK) == k).all(1))
            h, cell = heights[k], FINE_CELL if k in fine else CELL
            (i, j), (u, v) = np.array(np.divmod((p[at] - np.array(k) * CHUNK) / cell, 1)).transpose(0, 2, 1)
            i, j = i.astype(int), j.astype(int)
            a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            flat = np.where(u + v <= 1, a + (b - a) * u + (c - a) * v, d + (c - d) * (1 - u) + (b - d) * (1 - v))
            out[at] = np.where([(*k, *c) in cells_cut for c in zip(i.tolist(), j.tolist())], exact[at], flat)
        return out
    stage("cuts and walls of the land")
    crossings = scenery.crossings(osm, geometry, main_lines, lines, tree, all_z, ground, ways) if sides else []
    crossed = [scenery.outline(c) for c in crossings]
    bores, dark = scenery.tunnels(ref, rest, ground, STEP, hall, room)
    print(f"tunnels {dark}")
    stage("level crossings and tunnels")
    footprints = [outline_of(b).buffer(0) for b in buildings]
    wider = corridor.buffer(30)
    prepare(wider)
    near_line = [p for p, near in zip(footprints, shapely.intersects(wider, footprints)) if near]
    piers = [scenery.footprint(b) for b in road_blocks]
    structures = unary_union([over, *decks])
    # Plain poles also fit below a high bridge.
    low = unary_union([over, *scenery.low_over(road_decks, tree, all_z, 10.5)]) if conf["look"].get("wires") == "modern" else structures
    # Paths have wires of their own where they leave the tracks.
    wired = {**tracks, **paths}
    masts, hung, ended, tilted, parted_from = scenery.supports(ref, wired, low, [*near_line, *piers, *crossed], shapes, lines, STEP, conf.get("wireReach", 15), road_decks, hall, steel, halls, conf.get("longBridge", 200), piers)
    rail_blocks += scenery.crossbeams(masts, hung, ref, STEP, conf.get("longBridge", 200))
    bare = scenery.bare(masts, wired, tracks, ended, {k: project([v], [next(iter(stops.values()))[1]])[0, 1] for k, v in conf.get("unwired", {}).items()})
    stage("supports of wires")
    # Platforms are furnished once everything is known that their stairs lead to, or that stands in their way.
    platform_tags = [(make_valid(Polygon(g)) if len(g) > 3 and np.array_equal(g[0], g[-1]) else LineString(g), e["tags"]) for e in osm
                     if e["type"] == "way" and e["tags"].get("railway") == "platform" for g in [geometry(e)]]
    tags_of = lambda shape: {k: v for g, t in platform_tags if shape.buffer(0.5).intersection(g).length > 20 for k, v in t.items() if k in ("covered", "shelter") and v != "no"}
    foot_ways = [w for w in {w["id"]: w for w in [*osm, *ways] if w["type"] == "way" and "highway" in w["tags"] and len(w["geometry"]) > 1}.values()
                 if w["tags"]["highway"] in scenery.FOOT or w["tags"]["highway"] == "corridor"]

    def height_on(deck):
        s = np.array(deck["sections"])
        middle = (s[:, :2] + s[:, 2:4]) / 2
        return lambda p: float(s[np.hypot(*(middle - p).T).argmin(), 4])
    poles = scenery.poles(masts, tilted, parted_from)
    posts = [Point(m[1] - m[4] * o, m[2] + m[3] * o).buffer(0.5) for m in poles for o in m[6:8]]
    for p, b in zip(footprints, buildings):
        if "over" not in b and b["kind"] != "roof" and (t := next((t for t in guests if any(line.intersects(p) for line in in_the_open(t))), None)):
            print(f"a building near {p.centroid.coords[0]} stands on the tracks of {t['line']}, which run through its walls")
    # What stands over the line is no obstacle on a platform below it.
    in_the_way = [p for p, b in zip(footprints, buildings) if "over" not in b and wider.intersects(p)]
    ways_of = {k: LineString(paths.get(k, tracks[v])["q"]) for k, v in conf["directions"].items()}

    def side_of(shape):
        """Which way the trains run that stop at a platform: `north`, `south`, `both` at an island, or `none`. At those of another railway its name"""
        if id(shape) in of_others:
            return of_others[id(shape)] + (", island" if sum(LineString(t["q"]).distance(shape) < 4 for t in guests) > 1 else "")
        beside = [k for k, line in ways_of.items() if line.distance(shape) < 4]
        return "both" if len(beside) > 1 else next(iter(beside), "none")
    furnishing.furnish(to_furnish, on_platforms, foot_ways, geometry, tags_of, {k: conf.get(k, {}) for k in ("canopies", "shelters", "fittings")}, side_of, [(scenery.outline(d), height_on(d)) for d in road_decks if d["kind"] == "foot"],
                       halls, ground, land.BELOW, [*in_the_way, *piers, *crossed, *posts], conf["look"]["canopyWidth"])
    if wrong := [w for p, _ in to_furnish for w in furnishing.blocked(p)]:
        raise SystemExit("ROUTE INVALID\ntoo close to a track:\n" + "\n".join(wrong))
    stage("furniture of stations")
    lids = railways.roofs(mouths, ground)
    lid_shapes = [Polygon([a[:2] for a in t] + [a[2:4] for a in t][::-1]) for t in lids]
    # Walls only stand beside tracks on the ground, and a viaduct over those can be nearer to one.
    low = [(t["q"][k], t["z"][k]) for t in guests for k in [~t["bridge"] & ~t["under"]]]
    theirs, low_z = (cKDTree(np.vstack([q for q, _ in low])), np.concatenate([z for _, z in low])) if guests else (None, None)
    barriers = railways.walls(guests, [*[p.buffer(2.9) for p in shapes], *[line.buffer(3.4) for line in main_lines], *posts, *piers, *lid_shapes, *crossed], ground,
                              lambda p: low_z[theirs.query(p)[1]])
    for t in guests:
        t["third"] = railways.third_rails(t, [o for o in guests if o is not t], shapes, STEP)
    if guests:
        print(f"{sum(LineString([p[:2] for p in b]).length for b in barriers):.0f} m of walls beside tracks of other railways, {sum(b - a for t in guests for a, b, _ in t['third']):.0f} m of third rail")
    # Stairs, ramps and shelters beside the platforms
    fitted = [*lid_shapes, *(s for p, about in to_furnish if about is not None for s in furnishing.beside(p))]
    painted, marks, walks = streets.streets(ways, geometry, lines, [scenery.outline(d) for d in rail_decks], shapes, crossed, lifted, all_ways, drawn)
    rail_blocks += scenery.feet(poles, hung, [*shapes, *[scenery.outline(d) for d in rail_decks]], drawn, [(w, p) for _, w, p in painted], conf.get("longBridge", 200), ref, STEP)
    stage("streets")
    fences = scenery.fences(lines, [*near_line, *shapes, *decks, *crossed, *fitted], [scenery.outline(d) for d in rail_decks], painted, ground, shapes)
    print(f"{sum(p.length for *_, p in painted) / 1000:.0f} km of streets and paths, {len(marks)} marked stretches, {len(walks)} crosswalks")
    stage("fences")
    plants = scenery.trees(blocks, tone, open_tree, ground,
                           [*footprints, *decks, *shapes, *crossed, *fitted, *streets.ground(painted)])
    stage("trees")
    # Cars may stand under a roof on posts.
    solid = [p for p, b in zip(footprints, buildings) if b["kind"] != "roof"]
    solid += [*decks, *shapes, *crossed, *fitted, *piers, *[LineString([p[:2] for p in f]) for f in fences], *[line.buffer(6) for line in lines]]
    near = unary_union([line.buffer(PARKED).simplify(5) for line in main_lines])
    rows = streets.bays(ways, geometry, near, solid, plants[:, :2], ground)
    kerbs = streets.kerbs(ways, geometry, near, solid, walks)
    print(f"{sum(p.length for p in kerbs) / 1000:.0f} km of kerbs to park at")
    print(f"{sum(p.length for p in rows) / streets.BAY:.0f} parking bays")
    painted += [(streets.SERVICE, streets.DEEP, p) for p in rows]
    painted += low_streets.bare(lines)
    paved = streets.by_square(painted, marks, walks, rows, kerbs, SQUARE, {(a // 2, b // 2) for a, b in keys})

    stage("parking, and streets by square")
    # Nothing may stand on or hang into the space the trains need.
    solid = [("building", p, b["z"]) for p, b in zip(footprints, buildings)]
    solid += [("bridge support", p, b[5]) for p, b in zip(piers, road_blocks)]
    # Piece by piece, as a footbridge can come down to the land beside the line
    solid += [("road deck", MultiPoint([a[:2], a[2:4], b[:2], b[2:4]]).convex_hull, min(a[4], b[4]) - d["depth"]) for d in road_decks for a, b in zip(d["sections"], d["sections"][1:])]
    for m in poles:
        x, y, dx, dy = m[1:5]
        solid += [("mast", Point(x - dy * o, y + dx * o).buffer(0.4), m[5]) for o in m[6:8]]
    solid += [("fence", LineString([p[:2] for p in f]), f[0][2]) for f in fences]
    solid += [("roof of a tunnel", shape, t[0][4] - railways.ROOF) for t, shape in zip(lids, lid_shapes)]
    solid += [("wall", LineString([p[:2] for p in b]), b[0][2]) for b in barriers]
    for name, shape, z in solid:
        if not clearance.intersects(shape):
            continue
        near = tree.query(np.array(shape.intersection(clearance).representative_point().coords[0]))
        if z < all_z[near[1]] + OVERPASS - 0.1:
            raise SystemExit(f"ROUTE INVALID\na {name} blocks the track near {shape.centroid.coords[0]}")
    if len(plants) and open_tree.query(plants[:, :2])[0].min() < scenery.TREE_CLEAR - 0.01:
        raise SystemExit("ROUTE INVALID\na tree stands too close to the track")

    print(f"{len(plants)} trees, {len(masts)} overhead line supports, {len(fences)} fences, "
          f"longest wire span {np.diff([m[0] for m in masts]).max():.0f} m")

    stage("checks")
    # What stands beside the track, by the square its middle is in.
    squares = {}

    def put(kind, thing, points):
        middle = (np.min(points, 0) + np.max(points, 0)) / 2
        k = tuple(np.floor(middle / SQUARE).astype(int).tolist())
        squares.setdefault(k, {}).setdefault(kind, []).append(thing)

    def edges(d):
        return np.vstack([np.array(d["sections"])[:, i:i + 2] for i in (0, 2)])

    for b in buildings:
        put("buildings", b, b["p"])
    for p in platforms:
        put("platforms", p, p["p"])
    for d in rail_decks + road_decks:
        put("decks", d, edges(d))
    for t in steel:
        put("steel", t, np.array(t["ends"])[:, :2])
    for b in bores:
        put("tunnels", b, edges(b))
    for c in crossings:
        put("crossings", c, edges(c))
    for b in rail_blocks + road_blocks:
        put("blocks", b, [b[:2]])
    for t in lids:
        put("lids", t, np.vstack([np.array(t)[:, i:i + 2] for i in (0, 2)]))
    for b in barriers:
        for i in range(0, len(b) - 1, 12):
            put("barriers", b[i:i + 13], [p[:2] for p in b[i:i + 13]])
    for f in fences:
        # Fences run for kilometres, so they are cut where they pass from one square to the next.
        home = np.floor(np.array(f)[:-1, :2] / SQUARE).astype(int)
        cuts = [0, *(np.flatnonzero((np.diff(home, axis=0) != 0).any(1)) + 1).tolist(), len(home)]
        for i, j in zip(cuts, cuts[1:]):
            put("fences", f[i:j + 1], [f[i][:2]])
    home = np.floor(plants[:, :2] / SQUARE).astype(int)
    (tmp / "world").mkdir(exist_ok=True)
    index = []
    for k in sorted(only.squares if only else {(a // 2, b // 2) for a, b in keys} | set(squares)):
        own = [c for c in keys if (c[0] // 2, c[1] // 2) == k]
        stored = [pack.grid(heights[c]) for c in own]
        # Trees are drawn chunk by chunk.
        mine = plants[(home == k).all(1)]
        spot = np.floor(mine[:, :2] / CHUNK).astype(int)
        order = np.lexsort((spot[:, 1], spot[:, 0]))
        mine, spot = mine[order], spot[order]
        spots, counts = np.unique(spot, axis=0, return_counts=True)
        low, data = pack.trees(mine, k[0] * SQUARE, k[1] * SQUARE)
        body = pack.bundle({
            **{n: squares.get(k, {}).get(n, []) for n in ("buildings", "platforms", "decks", "blocks", "crossings", "fences", "tunnels")},
            **{n: squares[k][n] for n in ("steel", "lids", "barriers") if n in squares.get(k, {})},
            **paved.get(k, {"streets": [], "marks": [], "walks": [], "rows": [], "kerbs": []}),
            "ground": [[*c, first] for c, (first, _) in zip(own, stored)],
            **({"cuts": some} if (some := [[*c, *parted[c]] for c in own if parted[c][0]]) else {}),
            "trees": {"low": low, "chunks": [[*c, n] for c, n in zip(spots.tolist(), counts.tolist())]},
        }, [*[d for _, d in stored], data])
        (tmp / "world" / f"{k[0]}_{k[1]}.bin").write_bytes(body)
        index.append([*k, len(body)])

    def points_of(t):
        return {"x": r(t["q"][:, 0]), "y": r(t["q"][:, 1]), "z": r(t["z"]), "grade": r(t["grade"], 6), "curvature": r(t["curv"], 7)}

    about = {
        "sides": [{"x": r(t["q"][:, 0]), "y": r(t["q"][:, 1]), "z": r(t["z"]), **({"stop": t["stop"]} if any(t.get("stop", [])) else {}),
                   **({"gauge": t["gauge"], "third": t["third"]} if "line" in t else {})} for t in sides],
        "supports": masts, "hung": hung, **({"tilted": tilted} if tilted else {}), **({"apart": parted_from} if parted_from else {}), "bare": bare, "under": sorted(scenery.under(ref, structures, STEP) + dark), "tunnels": dark,
        **({"hall": [round(float(np.flatnonzero(hall)[0] * STEP), 1), round((len(hall) - 1) * STEP, 1)]} if hall.any() else {}),
    }
    if only:
        about, index, far_grid = only.line(about, q, STEP), only.index(index), only.old["terrain"]["far"]
    (tmp / "line.json").write_text(pack.line(about))

    (tmp / "route.bin").write_bytes(pack.route({
        "name": conf["name"],
        "attribution": "Track, stations and buildings © OpenStreetMap contributors (ODbL)." + (STRUCTURES if "structures" in conf else "") + " Elevation: USGS 3DEP. Aerial photos: USDA NAIP.",
        "step": STEP,
        "look": conf["look"],
        "files": {n: (tmp / n).stat().st_size for n in ("line.json", "far.bin", "photo/far.webp")},
        "world": {"square": SQUARE, "squares": index},
        "directions": directions,
        "main": conf["directions"]["north"],
        "terrain": {"chunk": CHUNK, "keys": keys,
                    "cells": [FINE_CELL if k in fine else CELL for k in keys],
                    "photo": {"x0": COARSE_BOUNDS[0] - OX, "y0": COARSE_BOUNDS[1] - OY,
                              "x1": COARSE_BOUNDS[2] - OX, "y1": COARSE_BOUNDS[3] - OY},
                    "far": far_grid},
    }, {kind: {k: points_of(t) for k, t in each.items()} for kind, each in (("tracks", tracks), ("paths", paths)) if each}))
    if only:
        stage("files written")
        mine, old = points_of(ref), only.old["tracks"][conf["directions"]["north"]]
        return only.end(tmp, any(mine[k] != old[k] for k in "xyz"))
    shutil.rmtree(OUT, ignore_errors=True)
    tmp.rename(OUT)
    shutil.rmtree(trial.DONE, ignore_errors=True)  # it is compared with the last full build, which is now another
    linemap.keep(exact, far_grid)
    print(f"{len(keys)} terrain chunks, {len(buildings)} buildings, {len(platforms)} platforms")
    for f in sorted(p for p in OUT.rglob("*") if p.parent == OUT and p.is_file()):
        print(f"  {f.name} {f.stat().st_size / 1e6:.2f} MB")
    print(f"  world {sum(n for *_, n in index) / 1e6:.2f} MB in {len(index)} squares")
    linemap.write(geometry)
    stage("files written")
    print(f"at most {work.memory()} GB of memory, in this process and its largest helper, of up to {work.WORKERS} at once")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        main()
    else:
        size = lambda region: f.stat().st_size if (f := CACHE.with_name(region) / "streets.json").exists() else 1
        share = work.shares({region: size(region) for region in REGIONS})
        running = [subprocess.Popen([sys.executable, __file__, region], env={**os.environ, "ROUTE_WORKERS": str(share[region])}) for region in REGIONS]
        # A list, to wait for all of them. One that was killed ends with a number below 0.
        failed = [region for region, code in zip(REGIONS, [p.wait() for p in running]) if code]
        sys.exit(f"Not built: {', '.join(failed)}, whose files are still those of the build before" if failed else 0)
