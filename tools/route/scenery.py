"""Things that stand beside, over and under the line: bridges, overhead line supports,
fences, trees and platform details. Coordinates as in build.py; heights are absolute."""

from collections import Counter

import numpy as np
import shapely
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, maximum_filter, minimum_filter
from scipy.spatial import cKDTree
from shapely import LineString, Point, Polygon, STRtree, box, points, unary_union
from shapely.affinity import rotate, translate
from shapely.ops import substring

import streets
from config import CACHE, CONF

ROAD_DEPTH = 1.1  # road deck thickness
RAIL_DEPTH = 1.3
DECK = 0.85  # rail bridge deck below the rail top
OVER_ROAD = 4.9  # from a road to the underside of a bridge over it
BRIDGE_REACH = 300.0  # bridges further from the line than this are not drawn
SPAN = 24.0  # longest road span wanted between supports
RAMP = 0.07  # steepest approach added where a deck had to be raised
LIFT, FREE = 0.6, 2.0  # a deck is lifted over land that comes through it by no more than this, further than that from its ends, m
ROOM = 4.6  # from the middle of a track to where a wall can stand, as in land.py
FOOT_RAMP = 0.28  # and the steepest on a footbridge that has its ramps on the map: some have turns that are not there
RAMP_LONG = 130  # and the longest, m
LONGER = 60  # a bridge is made longer than on the map by this much at most, m
FOOT = {"footway", "path", "cycleway", "steps", "pedestrian"}
LANE = 3.5
CROWN = 7.2  # top of a tunnel above the rails
WALL = 2.7  # from the middle of a track to the wall of a tunnel
BEYOND = 110  # how far the hall of a station goes on past the end of the line
APART = 9  # tracks further apart than this have a tunnel each
SUPPORT = 80.0  # overhead line support spacing
SPLIT = 10.5  # a main track on a level of its own this far from the others has poles of its own, m
TILT = 0.3  # from which difference in height between tracks the wires across them slope, m
POLE = 15.0  # a pole further than this from the outer track is only for where there is no other room
TRUSS = 9.0  # room above the rails inside a lift span, as in src/render/steel.ts
TREE_REACH = 350.0
TREE_CLEAR = 13.5  # no trunks closer to a track than this
FENCE = 12.3  # from the nearest track
FENCE_CLOSEST = 5.0  # to a track, where a street leaves less room
VERGE = 1.0  # between a street and a fence: its kerb, and up to half a metre by which its drawn edge can be off
EDGE_WIDTH = 5.0  # of a platform known only by its edge
PLATFORM_GAP = 1.7  # platform edge to track centre


def unit(v):
    return v / np.maximum(np.hypot(*v.T)[..., None] if v.ndim > 1 else np.hypot(*v), 1e-9)


def left(d):
    return np.stack([-d[..., 1], d[..., 0]], -1)


def turn(a, b):
    """Sine of the angle from a to b."""
    return a[0] * b[1] - a[1] * b[0]


def resample(p, step):
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])
    at = np.linspace(0, s[-1], max(int(np.ceil(s[-1] / step)), 1) + 1)
    return np.column_stack([np.interp(at, s, p[:, k]) for k in (0, 1)]), at


def spaced(p, step, loose=0.0):
    """Like `resample`, but begun anew wherever the line enters another square of 1 km, and straightened there by up to
    `loose`. So a change in one place moves no points further along, and other squares stay as they were."""
    line = LineString(p)
    lo, hi = np.floor(np.min(p, 0) / 1000), np.ceil(np.max(p, 0) / 1000)
    grid = [LineString([(x * 1000, lo[1] * 1000 - 1), (x * 1000, hi[1] * 1000 + 1)]) for x in np.arange(lo[0], hi[0] + 1)]
    grid += [LineString([(lo[0] * 1000 - 1, y * 1000), (hi[0] * 1000 + 1, y * 1000)]) for y in np.arange(lo[1], hi[1] + 1)]
    met = line.intersection(unary_union(grid))
    cuts = [0.0]
    for s in sorted(line.project(g.representative_point()) for g in getattr(met, "geoms", [met]) if not g.is_empty):
        if s - cuts[-1] > step and line.length - s > step:
            cuts.append(s)
    parts = [resample(np.array(substring(line, a, b).simplify(loose).coords), step)[0] for a, b in zip(cuts, [*cuts[1:], line.length])]
    return np.vstack([*[q[:-1] for q in parts[:-1]], parts[-1]])


def slab(xy, z, half, kind, depth, **more):
    """A deck as cross-sections: left x, y, right x, y, top height."""
    n = left(unit(np.gradient(xy, axis=0)))
    a, b = xy + n * half, xy - n * half
    return {"kind": kind, "depth": depth, "sections": np.column_stack([a, b, z]).round(2).tolist(), **more}


def outline(deck):
    s = np.array(deck["sections"])
    return Polygon(np.vstack([s[:, :2], s[::-1, 2:4]])).buffer(0)


def block(x, y, direction, across, along, z0, z1):
    """An upright box: abutment or pier. `direction` points along its thin side."""
    return [round(float(v), 2) for v in (x, y, np.arctan2(direction[1], direction[0]), along, across, z0, z1)]


def footprint(b):
    x, y, angle, along, across = b[:5]
    return translate(rotate(box(-along / 2, -across / 2, along / 2, across / 2), angle, origin=(0, 0), use_radians=True), x, y)


def over_rails(deck, others, step, room=1.9):
    """Where an edge of a viaduct would stand in the way on another track beside it at the same height, as at a switch: for each piece
    1 on the left and 2 on the right, as `open` of a deck says it. `room` is from the middle of that track, m."""
    s, out = np.array(deck["sections"]), np.zeros(len(deck["sections"]) - 1, int)
    u = np.linspace(0, 1, 9)[:, None, None]
    for o in others:
        line = LineString(o["q"])
        if line.distance(LineString(s[:, :2])) > 7:
            continue
        for bit, k in ((1, 0), (2, 2)):
            at = s[:-1, [k, k + 1, 4]] * (1 - u) + s[1:, [k, k + 1, 4]] * u
            p = shapely.points(at[..., :2])
            level = o["z"][np.clip(np.round(shapely.line_locate_point(line, p) / step).astype(int), 0, len(o["z"]) - 1)] - DECK
            out |= ((shapely.distance(line, p) < room) & (np.abs(level - at[..., 2]) < 1.5)).any(axis=0) * bit
    return out.tolist()


def rail_bridges(tracks, dem, step, directions, steel=()):
    decks, blocks = [], []
    # Arches and lift spans carry the tracks from end to end, with nothing below.
    spans = unary_union([LineString([p[:2] for p in t["ends"]]).buffer(t["half"], cap_style="flat").buffer(-1) for t in steel])
    lines = [(LineString(t["q"]), t) for t in tracks.values()]
    index = STRtree([line for line, _ in lines])

    def in_the_way(b):
        """A pier must not stand on a track that passes far below."""
        shape = footprint(b)
        for k in index.query(shape.buffer(2.3), "intersects"):
            line, t = lines[k]
            at = min(int(round(line.project(shape.centroid) / step)), len(t["z"]) - 1)
            if t["z"][at] < b[6] - 1.5 and line.distance(shape) < 2.3:
                return True
        return shape.intersects(spans)
    # Girders stand outside the outermost tracks.
    outer = {directions["north"]: [0, 1], directions["south"]: [1, 0]}
    for ref, t in tracks.items():
        s = np.arange(len(t["q"])) * step
        for a, b in t["spans"]:
            a, b = max(a, 0), min(b, s[-1])
            if b - a < 5:
                continue
            at = np.linspace(a, b, int(np.ceil((b - a) / (2 * step if "line" in t else step))) + 1)
            xy = np.column_stack([np.interp(at, s, t["q"][:, k]) for k in (0, 1)])
            z = np.interp(at, s, t["z"])
            low = dem(xy[:, 0], xy[:, 1])
            if (z - low).max() < 2:
                continue  # a culvert
            # One that is on its own bridge has a girder on either side.
            alone = "own" in t and "path" not in t and bool(np.interp((a + b) / 2, s, t["own"]))
            if "line" in t:  # a viaduct of concrete, as other railways have
                deck = slab(xy, z - DECK, 2.25, "viaduct", RAIL_DEPTH)
                across = over_rails(deck, [o for o in tracks.values() if "line" in o and o is not t], step)
                decks.append({**deck, **({"open": across} if any(across) else {})})
            else:
                decks.append(slab(xy, z - DECK, 2.15, "rail", RAIL_DEPTH, walls=[1, 1] if alone else outer.get(ref, [0, 0])))
            d = unit(np.gradient(xy, axis=0))
            under = z - DECK - RAIL_DEPTH + 0.05
            for i in (0, -1):
                blocks.append(block(*xy[i], d[i], 4.3, 1.2, low.min() - 1, under[i]))
            n = int((b - a) // 22) if b - a < 30 else round((b - a) / (t["pier"][0] if "pier" in t else 18))
            for k in range(1, n):
                i = round(k * (len(at) - 1) / n)
                if z[i] - low[i] > 3:
                    blocks.append(block(*xy[i], d[i], *(t["pier"][1:] if "pier" in t else (3.6, 1.2)), low[i] - 1, under[i]))
    blocks = [b for b in blocks if not in_the_way(b)]
    # Arches rest on a pier at each end, shared where two meet.
    feet = {}
    for t in steel:
        if t["kind"] == "arch":
            d = unit(np.subtract(t["ends"][1], t["ends"][0])[None, :2])[0]
            feet.update({tuple(p): (d, t["half"]) for p in t["ends"]})
    for (x, y, z), (d, half) in feet.items():
        blocks.append(block(x, y, d, 2 * half + 1.5, 3.0, float(dem(np.array([x]), np.array([y]))[0]) - 1, z - DECK - RAIL_DEPTH + 0.05))
    return decks, blocks


def join_ways(ways):
    """A bridge is often mapped as several ways end to end."""
    ways = [dict(w) for w in ways]
    merged = True
    while merged:
        merged = False
        for a in ways:
            for b in ways:
                if a is not b and a["nodes"][-1] == b["nodes"][0] and a["tags"].get("name") == b["tags"].get("name"):
                    a["nodes"], a["geometry"] = a["nodes"] + b["nodes"][1:], a["geometry"] + b["geometry"][1:]
                    ways.remove(b)
                    merged = True
                    break
            if merged:
                break
    return ways


def road_width(t):
    kind = t["highway"]
    if kind in ("footway", "path", "cycleway", "steps"):
        return 3.0, 0
    default = 2 if t.get("oneway") != "yes" or kind.startswith("motorway") else 1
    lanes = int(t["lanes"]) if t.get("lanes", "").isdigit() else default
    return lanes * LANE + (4.0 if kind.startswith("motorway") else 4.6), lanes


def rest_on(xy, at, z, half, ground):
    """Lift a deck just clear of the land it rests on, over its whole width, or the bank would show through the road. It
    rises to such a place as gently as any ramp."""
    n = left(unit(np.gradient(xy, axis=0)))
    high = np.max([ground(*(xy + n * half * u).T) for u in (-0.8, -0.4, 0, 0.4, 0.8)], axis=0) + 0.08
    return clear_of_land(xy, at, np.maximum(z, (high[None] - RAMP * np.abs(at[:, None] - at[None])).max(1)), half, ground)


def clear_of_land(xy, at, z, half, ground, fixed=()):
    """Lift a deck where the land comes through it between its cross-sections, which are up to 6 m apart, or beside its middle: a strip of bare ground lay across
    the road there (#306). By `LIFT` at most: what stands out further is left of a bridge in the survey. Where it ends or meets another one, `fixed` along it, it stays,
    and beside that it rises no steeper than a ramp: land that would need more stays bare, as a notch in the road looks worse."""
    n = left(unit(np.gradient(xy, axis=0)))
    s = np.arange(FREE, at[-1] - FREE + 0.01, 1.5)
    if len(s) < 2:
        return z
    i = np.clip(np.searchsorted(at, s, side="right") - 1, 0, len(at) - 2)
    u = ((s - at[i]) / (at[i + 1] - at[i]))[:, None]
    # Across as it is drawn: straight from cross-section to cross-section
    p = [(xy[i] + n[i] * half * v) * (1 - u) + (xy[i + 1] + n[i + 1] * half * v) * u for v in (-0.95, -0.6, -0.3, 0, 0.3, 0.6, 0.95)]
    land = ground(*np.vstack(p).T).reshape(len(p), -1)
    top = np.interp(s, at, z)
    def most(v):
        return np.minimum(LIFT, RAMP * np.abs(v[:, None] - np.array([0, at[-1], *fixed])).min(1))
    need = np.where(land < top + most(s), land, -np.inf).max(0) + 0.05
    first, z = z, z.copy()
    for _ in range(4):
        short = need - np.interp(s, at, z)
        if short.max() < 0.01:
            break
        more = np.zeros(len(at))
        np.maximum.at(more, i, short)
        np.maximum.at(more, i + 1, short)
        # Its neighbours rise with it, or there would be a bump in the road.
        z = np.minimum(z + (more[None] * np.clip(1 - np.abs(at[:, None] - at[None]) / 25, 0, 1)).max(1), first + most(at))
    return z


def come_down(at, z, line, tracks, lands, low_streets, land):
    """A footbridge whose ramps are part of it on the map comes down to the path that goes on from it, as evenly as the
    streets below let it. `lands` has the height of the ground at each end where such a path begins, or None."""
    met = line.intersection(tracks.buffer(4))
    over = [line.project(Point(c)) for g in getattr(met, "geoms", [met]) for c in g.coords]
    need = [(line.project(p), float(land(*np.array(p.coords[0])[:, None])[0]) + OVER_ROAD + ROAD_DEPTH) for o in low_streets for m in [line.intersection(o)]
            for g in getattr(m, "geoms", [m]) if not g.is_empty for p in [g.centroid]]
    z = z.copy()
    for k, begin, way in ((0, min(over) - 3, -1), (-1, max(over) + 3, 1)):
        long = begin if k == 0 else at[-1] - begin
        if lands[k] is None or long < 10 or z[k] - lands[k] < 0.5:
            continue
        points = [(0.0, float(np.interp(begin, at, z))), (long, lands[k] + 0.05)]
        for v, h in sorted(need, key=lambda n: way * n[0]):
            u = way * (v - begin)
            if 0 < u < long and h > np.interp(u, *zip(*points)):
                points = sorted([*points, (u, h)])
        u, h = np.array(points).T
        if (np.abs(np.diff(h)) / np.diff(u)).max() <= FOOT_RAMP:
            mine = way * (at - begin) > 0
            z[mine] = np.interp(way * (at[mine] - begin), u, h)
    return z


def onward(node, start, out, length, ways, geometry):
    """Where a road goes on from the end of a bridge: points every 5 m, straight on once the map has no more, the
    width of the road there, or None if there is none, and the ways it follows."""
    at, p, width, used, slip = 0.0, [start], None, set(), False
    while at < length:
        if slip:
            # The map takes a slip road to the middle of the road it joins. It ends beside that road.
            path, others = LineString(p), [w for w in ways.get(node, []) if not w["tags"]["highway"].endswith("_link")]
            if others:
                room = max(streets.shape(w["tags"])[1] for w in others) / 2 + width / 2
                p = [np.array(c) for c in substring(path, 0, max(path.length - room, 1)).coords]
                out = unit(p[-1] - np.array(path.interpolate(max(path.length - room - 15, 0)).coords[0]))
        best = None
        for w in ways.get(node, []):
            g = np.array(geometry(w))
            for k in [k for k, n in enumerate(w["nodes"]) if n == node]:
                for rest, nodes, back in ((g[k:], w["nodes"][k:], False), (g[k::-1], w["nodes"][k::-1], True)):
                    if len(rest) > 1 and (w["id"], back) not in used and (w["id"], not back) not in used:
                        fit = float(unit(rest[1] - rest[0]) @ out)
                        if fit > 0.6 and (best is None or fit > best[0]):
                            best = (fit, w, rest, nodes, back)
        if best is None:
            break
        _, w, rest, nodes, back = best
        link = w["tags"]["highway"].endswith("_link")
        if slip and not link:
            out = unit(rest[1] - rest[0])
            break
        used.add((w["id"], back))
        if width is None:
            width, slip = streets.shape(w["tags"])[1], link
        p += list(rest[1:])
        at += float(np.hypot(*np.diff(rest, axis=0).T).sum())
        out, node = unit(rest[-1] - rest[-2]), nodes[-1]
    line = LineString([*p, p[-1] + out * length])
    q = np.array([line.interpolate(v).coords[0] for v in np.arange(0, length, 5.0)])
    # Round the corners of the map a little, and still begin at the bridge.
    return np.vstack([q[:1], gaussian_filter(q, (1, 0), mode="nearest")[1:]]), width, {i for i, _ in used}


def out_of_cutting(path, width, tracks, ground):
    """How far a bridge must go on along `path` to end on the land beside a cutting, which can be wider than the bridge
    on the map is long, and always is where the land is levelled for the tracks: to where its end wall stands clear of the tracks and the land climbs no steeper than a ramp.
    The wall below a street that lies high beside the tracks goes below the bridge too, if that wall is not too far aslant.
    None if there is no such place."""
    at = np.arange(0, LONGER + 9.0)
    p = np.array([path.interpolate(v).coords[0] for v in at])
    n = left(unit(np.gradient(p, axis=0))) * width / 2
    across = np.array([ground(*(p + n * u).T) for u in (-1, -0.5, 0, 0.5, 1)])
    land, step = np.median(across[1:4], axis=0), across.max(0) - across.min(0)
    first = None
    for v in range(LONGER + 1):
        if v and LineString(p[:v + 1]).intersects(tracks):
            break
        if land[v:v + 9].max() - land[v] < 8 * RAMP and (far := LineString([p[v] - n[v], p[v] + n[v]]).distance(tracks)) > 3.8:
            first = v if first is None else first
            if far > ROOM + 0.3 and step[v] < 1:
                return float(v)
            if v > first + width:
                break
    return None if first is None else float(first)


def piers(line, at, z, width, tracks, tree, dem, built, bored, avoid=None):
    """Supports below a road deck, clear of the tracks and of whatever `avoid` tells of. They go down to the land as it is
    `built`, which beside the line can be far below the survey, `dem`, and is lower at one end of a wide one on a slope."""
    out = []
    last, v = 0.0, 0.0
    choice = None
    # Walls go down to the lowest land around a building. Over a tunnel that was down between the tracks (#273): tests/scenery.test.ts looks for it.
    lowest = lambda b: float(np.min(built(*np.array(footprint(b).segmentize(2).exterior.coords).T)))
    while v < at[-1] - 8:
        v += 1.0
        p = np.array(line.interpolate(v).coords[0])
        d = unit(np.array(line.interpolate(min(v + 1, at[-1])).coords[0]) - p)
        _, i = tree.query(p)
        along = unit(tree.data[min(i + 1, len(tree.data) - 1)] - tree.data[max(i - 1, 0)])
        if np.hypot(*along) < 0.5 or abs(turn(d, along)) < 0.45:
            along = left(d)
        top = np.interp(v, at, z) - ROAD_DEPTH + 0.05
        ground = float(dem(*p[:, None])[0])
        low = ground - 1.5
        if len(bored) and (near := np.hypot(*(bored[:, :2] - p).T) < width).any():
            low = max(low, bored[near, 2].max() + CROWN + 0.3)  # it stands on the roof of a tunnel
        b = [*block(*p, left(along), (width - 1) / max(abs(turn(d, along)), 0.45), 1.0, low, top), 1]
        # Partly before the mouth of a tunnel there is no roof to stand on.
        if (top - ground > 2.5 and not tracks.dwithin(footprint(b), 2.7) and not (avoid and avoid(footprint(b)))
                and (low < ground - 1.4 or lowest(b) >= low)):
            choice = (v, b)
        if v - last >= SPAN and choice and choice[0] > last + 6:
            b = choice[1]
            b[5] = round(min(b[5], lowest(b) - 0.5), 2)
            out.append(b)
            last, choice = choice[0], None
    return out


def merge(decks):
    """Where decks run into each other at one height they are one road: no walls inside it, and the lines of the wider one
    only. `open` has a number for each piece of a deck: 1 for no wall on the left, 2 on the right, 4 for no lines."""
    shapes = [outline(d) for d in decks]
    tree = STRtree(shapes)
    size = [np.hypot(*(np.array(d["sections"])[0, :2] - np.array(d["sections"])[0, 2:4])) for d in decks]
    lower = {}
    for i, d in enumerate(decks):
        if d["kind"] == "foot":
            continue
        s = np.array(d["sections"])
        found = np.zeros(len(s) - 1, int)
        for j in tree.query(shapes[i], predicate="intersects"):
            o = decks[j]
            if j == i or o["kind"] == "foot":
                continue
            q = np.array(o["sections"])
            middles = cKDTree((q[:, :2] + q[:, 2:4]) / 2)
            # Its height beside each place: that of the closest cross-section, which are 6 m apart at most
            def inside(u):
                at = s[:-1] * (1 - u) + s[1:] * u
                level = np.abs(q[middles.query((at[:, :2] + at[:, 2:4]) / 2)[1], 4] - at[:, 4]) < 1.6
                return [level & shapely.contains_xy(shapes[j], *(at[:, :2] * (1 - v) + at[:, 2:4] * v).T) for v in (0, 1, 0.5)]
            for u in (0.15, 0.5, 0.85):
                a, b, c = inside(u)
                found |= a * 1 | b * 2
                if (size[j], -j) > (size[i], -i):
                    found |= (a & c | b & c | a & b) * 4
        if found.any():
            d["open"] = found.tolist()
            under = np.zeros(len(s), bool)
            under[:-1] |= found & 4 > 0
            under[1:] |= found & 4 > 0
            lower[i] = under
    for i, under in lower.items():  # a little lower, so that the two do not flicker
        for k in np.flatnonzero(under):
            decks[i]["sections"][k][4] = round(decks[i]["sections"][k][4] - 0.04, 2)


def far_bridges(osm, ways, geometry, tracks, tree, dem, bored, crossing, taken, ground, grounded, lifted, standing):
    """Road bridges near the line that do not cross it. The land is known without them, so a road would dive into each
    creek or street below. Their ends lie on the ground, and between those they run evenly, also where several meet
    in the air, but always clear of the roads below. `crossing` are the bridges over the line: [way, line, at, z].
    `taken` is where no footbridge goes, as there is one already. A bridge that ends above a dip goes on to the land behind
    it, and the street there is `lifted`."""
    points_of = lambda w: w["points"] if "points" in w else geometry(w)
    flat = lambda t: {k: v for k, v in t.items() if k not in ("bridge", "layer", "covered")}
    on_ground = [(w, LineString(geometry(w))) for w in ways if w["type"] == "way" and len(w["geometry"]) > 1
                 and (s := streets.shape(w["tags"])) and s[0] != streets.PATH]
    low = STRtree([line for _, line in on_ground])
    all_ways = {w["id"]: w for w in [*osm, *ways] if w["type"] == "way" and w["tags"].get("bridge", "no") != "no" and "highway" in w["tags"]}
    roads = []
    kinds = {i: s[0] for i, w in all_ways.items() if (s := streets.shape(flat(w["tags"])))}
    # What goes on from a bridge over the line is a bridge of its own, even with the same name.
    known = [set(w["nodes"]) for w, *_ in crossing]
    driven = join_ways([w for i, w in all_ways.items() if kinds.get(i, streets.PATH) != streets.PATH and not any(k.issuperset(w["nodes"]) for k in known)])
    beside = unary_union([taken, *[LineString(geometry(w)) for w in driven]])
    for w in driven + join_ways([w for i, w in all_ways.items() if kinds.get(i) == streets.PATH]):
        line = LineString(geometry(w))
        foot = kinds[w["id"]] == streets.PATH
        if foot and (line.length < 8 or line.distance(beside) < 14 or on_platform(line, standing)):
            continue  # a plank, the pavement of a road bridge, or a platform that passes over a street
        _, width, lanes = streets.shape(flat(w["tags"]))
        if line.length > 4 and width / 2 + 3 < line.distance(tracks) < BRIDGE_REACH:
            nodes = [line.project(Point(p)) for p in geometry(w)]
            layer = w["tags"].get("layer", "1")
            roads.append({"w": w, "line": line, "foot": foot, "width": max(width, 3.0), "lanes": lanes, "along": nodes, "layer": int(layer) if layer.lstrip("-").isdigit() else 1})

    ends_at = Counter(n for r in roads for n in set(r["w"]["nodes"])) + Counter(n for w, *_ in crossing for n in set(w["nodes"]))
    longer = 0
    nodes_of = {w["id"]: w["nodes"] for w, _ in on_ground}
    for r in roads:
        w = r["w"]
        r["onto"] = set()  # points of the streets that a longer end takes the place of
        g = np.array(geometry(w))
        for k, o in ((0, 1), (-1, -2)):
            if r["foot"] or ends_at[w["nodes"][k]] > 1:
                continue
            start = g[k]
            q, _, used = onward(w["nodes"][k], start, unit(start - g[o]), LONGER + 10.0, grounded, geometry)
            long = out_of_cutting(LineString(q), r["width"], tracks, ground)
            if not long or not used:
                continue
            more = np.array(substring(LineString(q), 0, long).coords)
            if LineString(more).distance(tracks) < r["width"] / 2 + 3:
                continue
            bare = substring(LineString(q), 0, long + r["width"] / 4).buffer(r["width"] / 2, cap_style="flat")
            for i in used:
                lifted.setdefault(i, []).append(bare)
                r["onto"].update(nodes_of.get(i, ()))
            new = [("on", w["id"], k, i) for i in range(1, len(more))]
            g = np.vstack([more[:0:-1], g]) if k == 0 else np.vstack([g, more[1:]])
            w["nodes"] = [*new[::-1], *w["nodes"]] if k == 0 else [*w["nodes"], *new]
            longer += 1
        w["points"], r["line"] = g, LineString(g)
        r["along"] = [r["line"].project(Point(p)) for p in g]
    print(f"{longer} ends of bridges beside the line go on to the edge of a dip")

    # Heights that are known: at bridges over the line, and where a road comes down to the ground.
    fixed = {n: float(np.interp(line.project(Point(p)), at, z)) for w, line, at, z in crossing for n, p in zip(w["nodes"], geometry(w))}
    uses = Counter(n for r in roads for n in set(r["w"]["nodes"]))
    free = set()
    for r in roads:
        g = np.array(points_of(r["w"]))
        for k, d in ((0, g[0] - g[1]), (-1, g[-1] - g[-2])):
            n = r["w"]["nodes"][k]
            if n not in fixed and uses[n] == 1:
                fixed[n] = float(max(ground(*(g[k] + unit(d)[None] * np.arange(0, 9, 2.0)[:, None]).T)))
                free.add(n)
    # Everywhere else each point lies evenly between its neighbours.
    ids = {n: i for i, n in enumerate(dict.fromkeys(n for r in roads for n in r["w"]["nodes"]))}
    m, b = np.zeros((len(ids), len(ids))), np.zeros(len(ids))
    for r in roads:
        for n, o, u, v in zip(r["w"]["nodes"], r["w"]["nodes"][1:], r["along"], r["along"][1:]):
            i, j, pull = ids[n], ids[o], 1 / max(v - u, 0.1)
            m[i, i] += pull
            m[j, j] += pull
            m[i, j] -= pull
            m[j, i] -= pull
        for n, p in zip(r["w"]["nodes"], points_of(r["w"])):  # a faint pull to the land, for any that never come down
            m[ids[n], ids[n]] += 1e-7
            b[ids[n]] += 1e-7 * float(dem(*np.array(p)[:, None])[0])
    for n in fixed.keys() & ids.keys():
        m[ids[n]], b[ids[n]] = 0, fixed[n]
        m[ids[n], ids[n]] = 1
    height = dict(zip(ids, np.linalg.solve(m, b))) if ids else {}

    decks, blocks, drawn = [], [], [(line, at, z, int(w["tags"].get("layer", "1")) if w["tags"].get("layer", "1").isdigit() else 1) for w, line, at, z in crossing]
    for r in sorted(roads, key=lambda r: r["layer"]):
        w, line, width = r["w"], r["line"], r["width"]
        xy, at = resample(points_of(w), 6)
        flat_z = np.interp(at, r["along"], [height[n] for n in w["nodes"]])
        need, nodes = np.full(len(at), -np.inf), {*w["nodes"], *r["onto"]}
        below = [(on_ground[i][1], None) for i in low.query(line, predicate="intersects") if not nodes & set(on_ground[i][0]["nodes"])]
        below += [(o, (a, h)) for o, a, h, layer in drawn if layer < r["layer"] and o.intersects(line)]
        for o, top in below:
            met = line.intersection(o)
            for p in getattr(met, "geoms", [met]):
                c = p.centroid
                z = float(ground(*np.array(c.coords[0])[:, None])[0]) if top is None else float(np.interp(o.project(c), *top))
                need = np.maximum(need, z + OVER_ROAD + ROAD_DEPTH - 0.05 * np.maximum(np.abs(at - line.project(c)) - 6, 0))
        # Where it meets the ground or another bridge it keeps the height it has there.
        reach = np.min([np.abs(at - v) if n in fixed or uses[n] > 1 else np.full(len(at), np.inf) for n, v in zip(w["nodes"], r["along"])], axis=0)
        z = np.maximum(flat_z, np.minimum(need, flat_z + RAMP * reach))
        # Clear of the land as it is drawn. To its sides only where the bed of a street made that higher than the survey, which can
        # have a part of the bridge itself as a hump.
        side = left(unit(np.gradient(xy, axis=0))) * width * 0.4
        z = np.maximum(z, ground(*xy.T) + 0.08)
        for p in (xy - side, xy + side):
            drawn_there = ground(*p.T)
            z = np.maximum(z, np.where(drawn_there > dem(*p.T) + 0.3, drawn_there + 0.08, z))
        z = clear_of_land(xy, at, z, width / 2, ground, [v for n, v in zip(w["nodes"], r["along"]) if n in fixed or uses[n] > 1])
        drawn.append((line, at, z, r["layer"]))
        decks.append(slab(xy, z, width / 2, "foot" if r["foot"] else "road", ROAD_DEPTH, lanes=r["lanes"], oneway=w["tags"].get("oneway") == "yes"))
        for k, o in ((0, 1), (-1, -2)):
            if w["nodes"][k] in free:
                out = unit(xy[k] - xy[o])
                wall = block(*(xy[k] - out * 0.5), out, width, 1.0, z[k] - 9, z[k] - ROAD_DEPTH + 0.05)
                if footprint(wall).distance(tracks) > 2.7:
                    blocks.append(wall)
        blocks += piers(line, at, z, width, tracks, tree, dem, ground, bored,
                        lambda f: any(on_ground[j][1].distance(f) < streets.shape(on_ground[j][0]["tags"])[1] / 2 for j in low.query(f.buffer(12))))
    print(f"{len(decks)} bridges beside the line, {sum(r['foot'] for r in roads)} of them for walking, {sum(r['line'].length for r in roads) / 1000:.1f} km")
    return decks, blocks


def join_heights(roads, geometry):
    """Bridges over the line that meet at a point get one height there: the highest that any of them needs. The others
    rise to it evenly from their ends."""
    places = {}
    for r in roads:
        for n, p in zip(r["w"]["nodes"], geometry(r["w"])):
            places.setdefault(n, []).append((r, r["line"].project(Point(p))))
    shared = [v for v in places.values() if len({id(r) for r, _ in v}) > 1]
    for _ in range(20):
        most = 0
        for met in shared:
            top = max(np.interp(v, r["at"], r["z"]) for r, v in met)
            for r, v in met:
                at, short = r["at"], top - np.interp(v, r["at"], r["z"])
                # An end stays where it is, unless they meet right there.
                first, last = v < 0.5, v > at[-1] - 0.5
                r["z"] = r["z"] + short * (np.interp(at, [0, at[-1]], [first, last]) if first or last else np.interp(at, [0, v, at[-1]], [0, 1, 0]))
                most = max(most, short)
        if most < 0.05:
            return
    raise SystemExit("bridges that meet found no height in common")


def on_platform(line, standing):
    """Whether a footway is part of a platform, which the map has as a bridge where it passes over a street."""
    return line.intersection(standing).length > 0.5 * line.length


def road_bridges(osm, geometry, lines, tree, rail_z, dem, ground, clear, overpasses, ways, bored, platforms):
    grounded, on_map = {}, ways
    for w in ways:
        if w["type"] == "way" and (s := streets.shape(w["tags"])) and s[0] != streets.PATH:
            for n in set(w["nodes"]):
                grounded.setdefault(n, []).append(w)

    decks, blocks, taken, drawn, over, lifted = [], [], [], [], [], {}
    tracks, standing = unary_union(lines), unary_union([p.buffer(1.5) for p in platforms])
    shapely.prepare(tracks)
    ways = [e for e in osm if e["type"] == "way" and "highway" in e["tags"] and e["tags"].get("bridge", "no") != "no"]
    foot = {"footway", "path", "cycleway", "steps"}
    roads = join_ways([w for w in ways if w["tags"]["highway"] not in foot])
    every = {w["id"]: w for w in [*ways, *on_map] if w["type"] == "way" and w["tags"].get("bridge", "no") != "no" and w["tags"].get("highway", "steps") not in foot}
    uses = Counter(n for w in join_ways(every.values()) for n in set(w["nodes"]))
    paths = join_ways([w for w in ways if w["tags"]["highway"] in foot])
    for w in roads + paths:
        g = geometry(w)
        line = LineString(g)
        t = w["tags"]
        name = t.get("name", w["id"])
        if not line.intersects(tracks):
            continue
        if t["highway"] in foot and (line.length < 22 or line.intersects(overpasses) or on_platform(line, standing)
                                     or any(line.distance(o) < 14 for o in taken)):
            continue  # stairs, a corridor inside a station, or the pavement of a road bridge
        if t["highway"] == "corridor" and line.intersects(overpasses):
            continue  # a floor of the station that is there already
        width, lanes = road_width(t)
        on = {}  # how it goes on from each end, unless as another bridge
        for k, o in ((0, 1), (-1, -2)):
            if t["highway"] in foot or uses[w["nodes"][k]] > 1:
                continue
            out = unit(g[k] - g[o])
            p, wide, used = onward(w["nodes"][k], g[k], out, LONGER + RAMP_LONG, grounded, geometry)
            on[k] = (LineString(p), wide, used)
            long = out_of_cutting(on[k][0], width, tracks, ground)
            if long is None:  # the road turns to run beside the track, or below it
                on[k] = (LineString([g[k], g[k] + out * (LONGER + RAMP_LONG)]), None, used)
                long = out_of_cutting(on[k][0], width, tracks, ground) or 0.0
            on[k] = (*on[k], long)
        for k, (path, _, used, long) in on.items():
            if long:
                more = np.array(substring(path, 0, long).coords)
                # Streets are painted with round ends, which would show below the deck, so this one begins a little later.
                bare = substring(path, 0, long + width / 4).buffer(width / 2, cap_style="flat")
                for i in used:
                    lifted.setdefault(i, []).append(bare)
                g = np.vstack([more[:0:-1], g]) if k == 0 else np.vstack([g, more[1:]])
                print(f"{name}: {long:.0f} m longer than on the map, to the edge of the cutting")
        line = LineString(g)
        xy, at = resample(g, 3 if t["highway"] in foot else 6)
        near, i = tree.query(np.array(line.intersection(tracks).centroid.coords[0]))
        met = line.intersection(tracks)
        met = [np.array(m.coords[0]) for m in getattr(met, "geoms", [met]) if m.geom_type == "Point"]
        need = max([rail_z[i], *(rail_z[tree.query(m)[1]] for m in met)]) + clear + ROAD_DEPTH
        out = [unit(xy[0] - xy[1]), unit(xy[-1] - xy[-2])]
        # Heights just beyond each end, where the road is back on the ground.
        reach = np.arange(0, 9, 2.0)
        ends = [max(ground(*(xy[k] + out[k][None] * reach[:, None]).T)) for k in (0, -1)]
        tops = [max(e, need) for e in ends]
        z = np.interp(at, [0, at[-1]], tops)
        # A long bridge can run along above the line, whose height changes below it.
        for k, below in enumerate(tree.query_ball_point(xy, width / 2 + 3)):
            short = max([0, *(rail_z[below] + clear + ROAD_DEPTH - z[k])])
            z[k] += short if short > 0.1 else 0
        if t["highway"] not in foot:
            z = rest_on(xy, at, z, width / 2, ground)
        else:
            goes_on = [any(w["nodes"][k] in o["nodes"] for o in on_map if o["type"] == "way" and o["tags"].get("highway") in foot - {"steps"} and o["tags"].get("bridge", "no") == "no") for k in (0, -1)]
            driven = [o for o in on_map if o["type"] == "way" and len(o["geometry"]) > 1 and (streets.shape(o["tags"]) or [streets.PATH])[0] != streets.PATH]
            crossed = [o for o in (LineString(geometry(o)) for o in driven) if o.intersects(line)]
            z = come_down(at, z, line, tracks, [e if on else None for e, on in zip(ends, goes_on)], crossed, ground)
        over.append({"w": w, "line": line, "xy": xy, "at": at, "z": z, "width": width, "lanes": lanes, "out": out, "ends": ends, "rail": rail_z[i], "on": on,
                     "kind": "foot" if t["highway"] in foot else "road"})
        taken.append(line)
    join_heights([r for r in over if r["kind"] == "road"], geometry)
    for r in over:
        w, line, xy, at, z, width, lanes, out, ends, kind, on = (r[k] for k in ("w", "line", "xy", "at", "z", "width", "lanes", "out", "ends", "kind", "on"))
        t, tops = w["tags"], [z[0], z[-1]]
        name = t.get("name", w["id"])
        decks.append(slab(xy, z, width / 2, kind, ROAD_DEPTH, lanes=lanes, oneway=t.get("oneway") == "yes"))
        if kind == "road":
            drawn.append((w, line, at, z))
        for k in (0, -1):
            if kind == "road" and k not in on:
                continue  # it goes on as another bridge, or joins one
            gap, far = tops[k] - ends[k], np.arange(0, RAMP_LONG, 5.0)
            wall = block(*(xy[k] - out[k] * 0.5), out[k], width, 1.0, ends[k] - 9, tops[k] - ROAD_DEPTH + 0.05)
            if footprint(wall).distance(tracks) < 2.7:
                print(f"{name}: no end wall beside the track, as the bridge goes on there")
                continue
            blocks.append(wall)
            if gap > 0.3 and kind == "road":
                # Bring the raised road back down to the ground on a filled ramp.
                path, wide, _, long = on[k]
                p = np.array([path.interpolate(long + v).coords[0] for v in far])
                if LineString(p).distance(tracks) < width / 2 + 5:
                    print(f"{name}: a straight ramp, as the road goes on beside or below the track")
                    p, wide = xy[k] + out[k] * far[:, None], None
                h = tops[k] - RAMP * far
                down = np.nonzero(h <= ground(*p.T) + 0.05)[0]
                n = int(down[0]) + 1 if len(down) else len(far)
                half = np.interp(far[:n], [0, max(far[n - 1], 1)], [width / 2, (wide or width) / 2])[:, None]
                decks.append(slab(p[:n], h[:n], half, "ramp", 9.0, lanes=lanes, oneway=t.get("oneway") == "yes"))
        blocks += piers(line, at, z, width, tracks, tree, dem, ground, bored)
        print(f"road bridge: {name}, {line.length:.0f} m, deck {tops[0] - r['rail']:.1f} m above the rail"
              f"{', raised' if max(np.array(tops) - ends) > 0.3 else ''}")
    more = far_bridges(osm, on_map, geometry, tracks, tree, dem, bored, drawn, unary_union([overpasses, *taken]), ground, grounded, lifted, standing)
    decks += more[0]
    merge(decks)
    return decks, blocks + more[1], lifted


GATE_CLEAR = 4.5  # from the middle of any track to the nearest part of a gate
LONG_ARM = 11.0  # wider openings are closed from both sides


def straighten(found):
    """The two ways of a divided road bend together right beside the tracks, where the map has them meet. They are
    drawn straight there, in the direction that a piece of each has over the rails."""
    def pieces(f):
        g = np.array(f["line"].coords)
        v = f["line"].project(Point(f["middle"]))
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(g, axis=0).T))])
        return [(unit(q - p), p) for p, q, a, b in zip(g, g[1:], s, s[1:]) if a < v + 6 and b > v - 6 and b - a > 1]

    best = {}
    for i, f in enumerate(found):
        for j, o in enumerate(found[:i]):
            apart = f["middle"] - o["middle"]
            if f["oneway"] and o["oneway"] and f["road"] and o["road"] and f["d"] @ o["d"] < -0.8 and np.hypot(*apart) < 40:
                for (d, p), (e, q) in ((x, y) for x in pieces(f) for y in pieces(o)):
                    fit = -float(d @ e)
                    if fit > 0.97:
                        for k, way, on in ((i, d, p), (j, e, q)):
                            if fit > best.get(k, (0,))[0]:
                                best[k] = (fit, way, on)
    for k, (_, d, on) in best.items():
        f = found[k]
        f["middle"] = on + d * ((f["middle"] - on) @ d)
        f["d"], f["path"] = d, f["middle"] + d * f["at"][:, None]


def crossings(osm, geometry, mains, lines, tree, rail_z, ground, ways):
    """Roads and paths that cross the rails on the level. Each is a strip that follows the road, at rail
    height over all the tracks and then down to the ground on each side. Gates are [x, y, angle, length,
    height]: where the post stands, and which way and how far its arm reaches over the road. `tracks` are the
    pieces of track that lie in it."""
    points_at = {e["id"]: e["tags"] for e in osm if e["type"] == "node" and "crossing" in e["tags"].get("railway", "")}
    # How many roads for cars meet at each point of the map
    joins = Counter(n for w in ways if w["tags"]["highway"] not in FOOT for n in set(w.get("nodes", [])))
    tracks, everything = unary_union(mains), unary_union(lines)
    found = []
    for w in osm:
        t = w["tags"]
        if w["type"] != "way" or "highway" not in t or t.get("bridge", "no") != "no" or t.get("tunnel", "no") != "no":
            continue
        line = LineString(geometry(w))
        if not points_at.keys() & set(w["nodes"]) or not line.intersects(tracks):
            continue
        # The crossing nearest the middle of them all, as a winding path can cross in two places.
        met = line.intersection(tracks)
        met = [p for p in getattr(met, "geoms", [met]) if p.geom_type == "Point"]
        if not met:
            continue
        middle = np.array(min(met, key=unary_union(met).centroid.distance).coords[0])
        if any(np.hypot(*(np.array(x.coords[k]) - middle)) < 40 for x in mains for k in (0, -1)):
            continue  # where the modelled tracks begin or end
        foot = t["highway"] in FOOT
        width, lanes = road_width(t)
        if t["highway"] == "service":
            width, lanes = streets.NARROW.get(t.get("service"), 5.5), 0
        # Ways for staff only, as at the ends of platforms, have no gates unless they are mapped.
        barred = any(points_at.get(n, {}).get("crossing:barrier", "no") != "no" for n in w["nodes"])
        gated = not foot and (barred or t["highway"] != "service" or t.get("access") not in ("private", "no"))
        # The road by distance from the middle, straight on where the mapped piece ends, and without sharp corners.
        g = np.array(line.coords)
        g = np.vstack([g[0] + unit(g[0] - g[1]) * 110, g, g[-1] + unit(g[-1] - g[-2]) * 110])
        long = LineString(g)
        at = np.arange(-90, 90.5, 1.0)
        v = long.project(Point(middle))
        # Where it meets no other road it stops, not running on into nothing.
        stops = [110 - v if joins[w["nodes"][0]] < 2 else -np.inf, long.length - 110 - v if joins[w["nodes"][-1]] < 2 else np.inf]
        path = np.array([long.interpolate(np.clip(v + k, 0, long.length)).coords[0] for k in at])
        path = np.column_stack([gaussian_filter(path[:, k], 3, mode="nearest") for k in (0, 1)])
        found.append({"road": not foot, "width": width, "lanes": lanes, "at": at, "path": path, "t": t, "gated": gated, "stops": stops if not foot else [-np.inf, np.inf],
                      "middle": middle, "d": unit(path[93] - path[87]), "oneway": t.get("oneway") == "yes", "line": line})
    straighten(found)
    found.sort(key=lambda f: (-f["road"], -f["width"]))

    # The same road mapped twice is drawn once. The two ways of a divided road share the space between their middles.
    kept = []
    for f in found:
        gap = [abs(turn(f["d"], f["middle"] - o["middle"])) if abs(f["d"] @ o["d"]) > 0.9 and np.hypot(*(f["middle"] - o["middle"])) < 60 else 99.0 for o in kept]
        if any(g < 2.5 and o["road"] == f["road"] for g, o in zip(gap, kept)):
            continue
        kept.append(f)
    for i, f in enumerate(kept):
        for o in kept[:i]:
            if not (f["road"] and o["road"]) or abs(f["d"] @ o["d"]) < 0.9:
                continue
            gap = abs(turn(f["d"], f["middle"] - o["middle"]))
            both = (f["width"] + o["width"]) / 2
            if gap < both and np.hypot(*(f["middle"] - o["middle"])) < 60:
                f["width"], o["width"] = f["width"] * gap / both, o["width"] * gap / both

    out, taken = [], []
    for f in kept:
        at, path, half, t = f["at"], f["path"], f["width"] / 2, f["t"]
        right = -left(unit(np.gradient(path, axis=0)))
        spot = lambda u, side=0.0: np.array([np.interp(u, at, path[:, k] + right[:, k] * side) for k in (0, 1)])
        room = lambda u, s0, s1: everything.distance(LineString([spot(u, s0), spot(u, s1)]))
        # Out from the middle, over every track that follows within a few metres of the one before.
        met = [u for u in np.arange(-45, 45.5, 0.5) if tracks.distance(Point(spot(u))) < 0.5]

        def edge(way):
            last = max([way * u for u in met], default=0.0)
            for u in np.arange(0, 45, 0.5):
                if room(way * u, -half, half) < 0.8:
                    last = max(last, u)
                elif u > max(last, 0) + 9:
                    break
            return way * last
        first, last = edge(-1), edge(1)
        clear = lambda u, way, s0, s1, need: next((u + way * k for k in np.arange(0, 45, 0.5) if room(u + way * k, s0, s1) >= need), None)
        # Level until all of its width is well clear of the rails, which takes longer at a slant.
        a, b = clear(first, -1, -half, half, 3.0), clear(last, 1, -half, half, 3.0)
        if a is None or b is None or b - a > 60:
            print(f"left out: {t.get('name', t['highway'])}, which runs along the rails")
            continue
        strip = LineString([spot(u) for u in np.linspace(a, b, 8)]).buffer(half, cap_style="flat")
        if not f["road"] and any(strip.intersection(x).area > 0.3 * strip.area for x in taken):
            continue  # the pavement of a road
        taken.append(strip)

        # Traffic keeps right, so an arm closes the right half of the road, or all of a one-way road, where cars arrive.
        gates = []
        for way in ([-1] if f["oneway"] else [-1, 1]) if f["gated"] else []:
            near = -way * (half + 0.8)  # to the right of those arriving
            arms = [(near, 0.0)] if not f["oneway"] else \
                [(near, 0.0), (-near, 0.0)] if 2 * half > LONG_ARM else [(near, -near + 0.8 * np.sign(near))]
            u = clear(first if way < 0 else last, way, min(min(x) for x in arms), max(max(x) for x in arms), GATE_CLEAR)
            if u is None:
                print(f"no room for a gate at {t.get('name', t['highway'])}")
                continue
            for post, end in arms:
                p, e = spot(u, post), spot(u, end)
                gates.append((u, p, np.arctan2(*(e - p)[::-1]), np.hypot(*(e - p))))
        low = min([a - 14, *(g[0] - 5 for g in gates)])
        high = max([b + 14, *(g[0] + 5 for g in gates)])
        if not gates:
            low, high = max(low, min(f["stops"][0], a - 4)), min(high, max(f["stops"][1], b + 4))
        along = np.concatenate([np.linspace(low, a, max(int((a - low) / 2), 1), endpoint=False),
                                np.linspace(a, b, max(int((b - a) / 3), 1) + 1),
                                np.linspace(b, high, max(int((high - b) / 2), 1) + 1)[1:]])
        xy = np.array([spot(u) for u in along])
        rail = rail_z[tree.query(xy)[1]] - 0.025
        off = np.clip(np.maximum((a - along) / min(a - low, 14), (along - b) / min(high - b, 14)), 0, 1)
        # Over the highest ground across its width, so that none pokes through.
        land = np.max([ground(*np.array([spot(u, side) for u in along]).T) for side in (-half, -half / 2, 0, half / 2, half)], axis=0) + 0.06
        z = np.where(off > 0, np.maximum(rail * (1 - off) + land * off, land), rail)
        deck = slab(xy, z, half, "road" if f["road"] else "foot", 0.6, lanes=f["lanes"], oneway=f["oneway"])
        # Each track through it, along the tops of the rails, for the panels it is laid in.
        deck["tracks"] = []
        for line in lines:
            inside = line.intersection(strip)
            for piece in getattr(inside, "geoms", [inside]):
                if piece.geom_type == "LineString" and piece.length > 1:
                    p = np.array(piece.simplify(0.02).coords)
                    deck["tracks"].append(np.column_stack([p, rail_z[tree.query(p)[1]]]).round(3).tolist())
        deck["gates"] = [[*np.round([*p, angle, length], 3).tolist(), round(float(np.interp(u, along, z)), 2)] for u, p, angle, length in gates]
        out.append(deck)
        print(f"level crossing: {t.get('name', t['highway'])}, {2 * half:.0f} m wide over {b - a:.0f} m, {len(gates)} gates")
    return out


def tunnels(ref, others, ground, step, hall, room, piece=20):
    """Tunnels around the main tracks: cross-sections every step as left x, y, right x, y at the walls and rail height.
    They come in short pieces. `mouths` has the height of the wall around the opening at each end, or 0 for no opening.
    Tracks far apart have a tunnel each. A hall is one wide room around all of `room`, the tracks and platforms in it:
    its first piece has the middles of the tunnels that open into it, and its last piece a wall at the end."""
    found, spans = [], []
    line = np.arange(len(ref["q"]))
    inside = np.concatenate([[False], ref["tunnel"], [False]]).astype(int)
    for a, b in zip(np.flatnonzero(np.diff(inside) == 1), np.flatnonzero(np.diff(inside) == -1)):
        # The ground changes from the bed of the track to the hill halfway between two points of the track.
        end = b == len(line)  # the line ends in it
        at = np.concatenate([[a - 0.5], np.arange(a, b), [] if end else [b - 0.5]])
        q = np.column_stack([np.interp(at, line, ref["q"][:, k]) for k in (0, 1)])
        z = np.interp(at, line, ref["z"])
        if end:
            # The room goes on for a little, as do the tracks.
            on = np.arange(1, BEYOND / step + 1)
            at, z = np.append(at, at[-1] + on), np.append(z, np.full(len(on), z[-1]))
            q = np.vstack([q, q[-1] + (q[-1] - q[-2]) * on[:, None]])
        n = left(unit(np.gradient(q, axis=0)))
        side = [np.zeros(len(q))]
        for t in others:
            far, near = cKDTree(t["q"]).query(q)
            if far.min() > 60:
                continue  # it ends before this tunnel
            near = t["q"][near]
            side.append(((near - q) * n).sum(1))
        if end:
            side = [np.where(np.arange(len(q)) < len(q) - len(on), v, v[-len(on) - 1]) for v in side]
        first = len(at) - 1 if not hall[a:b].any() else int(np.flatnonzero(hall[a:b])[0]) + 1
        apart = np.ptp([v[first // 2] for v in side]) > APART
        for tube in ([v] for v in side) if apart else [side]:
            lo, hi = np.min(tube, 0) - WALL, np.max(tube, 0) + WALL
            sections = np.column_stack([q + n * hi[:, None], q + n * lo[:, None], z])

            def mouth(k, inward):
                into = unit(q[k + inward] - q[k])
                some = [q[k] + into * d + n[k] * o for d in (1, 3, 5) for o in np.linspace(lo[k] - 2, hi[k] + 2, 7)]
                return round(float(np.clip(ground(*np.array(some).T).max() + 0.8 - z[k], CROWN + 1.5, 16)), 2)
            ends = mouth(0, 1), 0 if end else mouth(-1, -1)
            for i in range(0, first, piece):
                j = min(i + piece, first)
                found.append({"sections": sections[i:j + 1].round(2).tolist(), "at": round(float(at[i] * step), 1),
                              "mouths": [ends[0] if i == 0 else 0, ends[1] if j == len(at) - 1 else 0]})
        if first < len(at) - 1:
            # As wide as what stands in it, and never narrower again at once.
            k = cKDTree(q).query(room)[1]
            off = ((room - q[k]) * n[k]).sum(1)
            lo, hi = np.min(side, 0), np.max(side, 0)
            np.minimum.at(lo, k, off)
            np.maximum.at(hi, k, off)
            lo = gaussian_filter(minimum_filter(lo, 9), 2, mode="nearest") - WALL - 0.5
            hi = gaussian_filter(maximum_filter(hi, 9), 2, mode="nearest") + WALL + 0.5
            sections = np.column_stack([q + n * hi[:, None], q + n * lo[:, None], z])
            for i in range(first, len(at) - 1, piece):
                j = min(i + piece, len(at) - 1)
                found.append({"sections": sections[i:j + 1].round(2).tolist(), "at": round(float(at[i] * step), 1), "mouths": [0, 0],
                              "hall": [r(q[i] + n[i] * v[i]) for v in side] if i == first else [], "shut": int(j == len(at) - 1)})
        spans.append([round(float(at[0] * step), 1), round(float(min(at[-1], len(line) - 1) * step), 1)])
    return found, spans


def hall_roof(found):
    """The outline of a hall, from its pieces."""
    return unary_union([Polygon([a[:2], a[2:4], b[2:4], b[:2]]).buffer(0.01) for t in found if "hall" in t for a, b in zip(t["sections"], t["sections"][1:])])


def low_over(roads, tree, rail_z, room):
    """The parts of road bridges less than this far above the rails, below which no pole fits."""
    out = []
    for road in roads:
        for a, b in zip(road["sections"], road["sections"][1:]):
            middle = (np.array(a[:2]) + a[2:4]) / 2
            if a[4] - road["depth"] - rail_z[tree.query(middle)[1]] < room:
                out.append(Polygon([a[:2], a[2:4], b[2:4], b[:2]]).buffer(0.1))
    return out


def long_bridges(ref, step, limit):
    """Where the track is on a bridge too long for the wires to span, so that their poles must stand on it."""
    on = np.concatenate([[0], ref["bridge"].astype(int), [0]])
    out = np.zeros(len(ref["q"]), bool)
    for a, b in zip(np.flatnonzero(np.diff(on) == 1), np.flatnonzero(np.diff(on) == -1)):
        out[a:b] = (b - a) * step > limit
    return out


def crossbeams(masts, hung, ref, step, limit):
    """Beams below the deck of a long bridge that carry the poles beside it."""
    high = long_bridges(ref, step, limit)
    out, without = [], {s for s, _ in hung}
    for s, x, y, dx, dy, z, right, left, *_ in masts:
        if high[min(int(s / step), len(high) - 1)] and round(s, 1) not in without:
            o = (right + left) / 2
            out.append(block(x - dy * o, y + dx * o, (dx, dy), left - right + 1.2, 1.0, z - DECK - RAIL_DEPTH, z - 1.15))
    return out


def feet(masts, hung, held, ground, painted, limit, ref, step):
    """What masts stand on where the land is further down than their foundation, as beside a raised platform: a pier of concrete down to
    it, or, where that would stand in a street, a bracket out from what is beside it (`held`: platforms and bridges of the line).
    `ground` is the land as it is drawn, as on a steep bank its grid can be half a metre below the exact one."""
    without, high = {s for s, _ in hung}, long_bridges(ref, step, limit)
    at = [(Point(x - dy * o, y + dx * o), np.array([-dy, dx]) * (-1 if o > 0 else 1), (dx, dy), z, s) for s, x, y, dx, dy, z, *poles in masts
          if round(s, 1) not in without and not high[min(int(s / step), len(high) - 1)] for o in poles[:2]]
    # On a slope one side of a foundation is further down than its middle.
    around = np.array([p.coords[0] for p, *_ in at])[:, None] + [[a * SOLE, b * SOLE] for a, b in ((0, 0), (1, 1), (1, -1), (-1, 1), (-1, -1))]
    low = ground(*around.reshape(-1, 2).T).reshape(-1, 5).min(1)
    streets, near = STRtree([p.buffer(w / 2 + 0.3) for w, p in painted]), STRtree(held)
    out = []
    for (p, inward, d, z, s), foot in zip(at, low):
        if z - FOUNDATION - foot < 0.1:
            continue
        x, y = p.coords[0]
        (fx, fy), (tx, ty) = shapely.shortest_line(p, held[near.nearest(p)]).coords
        reach, off = (tx - fx) * inward[0] + (ty - fy) * inward[1], float(np.hypot(tx - fx, ty - fy))
        # A bracket runs straight across the track, to either side.
        if len(streets.query(p.buffer(0.5), "intersects")) and off < 3.5 and abs(reach) >= 0.9 * off:
            # A little into what holds it
            x, y = np.array([x, y]) + inward * np.sign(reach) * (off + 0.3 - 0.55) / 2
            foot_of = block(x, y, d, off + 0.3 + 0.55, 1.1, z - FOUNDATION - 0.25, z - 0.08)
        else:
            foot_of = block(x, y, d, 1.1, 1.1, float(foot) - 0.5, z - 0.08)
        # A station made by hand that stands its own masts takes it away by the place of this one.
        out.append([*foot_of, 0, round(s, 1)])
    return out


def r(a, n=2):
    return np.round(np.asarray(a, float), n).tolist()


def steelwork(wanted, project, ref):
    """Arches and lift spans that the line runs through, from region.json: ends of each span at the height of the rails,
    half its width, and how high it stands above them."""
    out, tree = [], cKDTree(ref["q"])
    for w in wanted:
        a, b = project(*zip(w["from"], w["to"]))
        n = w.get("spans", 1)
        ends = [a + (b - a) * k / n for k in range(n + 1)]
        level = [float(ref["z"][tree.query(p)[1]]) for p in ends]
        for k in range(n):
            out.append({"kind": w["kind"], "ends": [r([*ends[k], level[k]]), r([*ends[k + 1], level[k + 1]])], "half": w["half"], "high": w["high"]})
    return out


def supports(ref, tracks, structures, solid, platforms, lines, step, reach, roads, hall, steel=(), halls=(), limit=200, piers=()):
    """Places for overhead line supports: [s, x, y, dx, dy, z, right pole, left pole, track offsets...].
    Offsets are metres to the left of the player track. Also those without poles: [s, height of what they hang from],
    and tracks that have ended before a support, with the offset of the player track: {s: their names}.
    `piers` are those of bridges high above, which a beam between two poles should not run through.
    Where a track has a height of its own, also how far its poles stand above or below that z: [s, right pole, left pole], and, where there
    is room between it and the others, a second pair of poles around it: [s, z, right pole, left pole, numbers of its tracks...]."""
    hung, ended, tilted, parted = [], {}, [], []
    # Where each track is beside the player track, and whether it is there at all
    trees = {k: cKDTree(t["q"]).query(ref["q"]) for k, t in tracks.items()}
    gone = {k: (i % (len(tracks[k]["q"]) - 1) == 0) & (far > 60) for k, (far, i) in trees.items()}

    def across(i, d):
        """How far each track is to the left of the player track there, m"""
        out = []
        for k, t in tracks.items():
            j = trees[k][1][i]
            rel = t["q"][max(0, j - 25):j + 25] - ref["q"][i]
            out.append(0.0 if gone[k][i] else float(rel[np.abs(rel @ d).argmin()] @ left(d)))
        return out
    def risen(i):
        """How far each track lies above the player track there, if it has a height of its own, m"""
        up = [float(t["z"][trees[k][1][i]] - ref["z"][i]) if "own" in t and t["own"][trees[k][1][i]] else 0.0 for k, t in tracks.items()]
        return [u if abs(u) > TILT else 0.0 for u in up]

    def pairs(offsets, up):
        """Around which tracks there are two poles, by their numbers, and how far from the outer ones each may stand at most on the right and the left"""
        all_of, own = list(range(len(offsets))), [n for n, u in enumerate(up) if u]
        rest = [n for n in all_of if n not in own]
        if not own or not rest:
            return [(all_of, reach, reach)]
        a, b = [(min(offsets[n] for n in some), max(offsets[n] for n in some)) for some in (rest, own)]
        gap = max(a[0] - b[1], b[0] - a[1])
        if gap < SPLIT:
            return [(all_of, reach, reach)]
        right, most = b[1] < a[0], gap - 4.6  # a pole beside the other track still has room
        return [(rest, most if right else reach, reach if right else most), (own, reach if right else most, most if right else reach)]
    low = np.array([[(a + c) / 2, (b + d) / 2, top - road["depth"]] for road in roads for a, b, c, d, top in road["sections"]])
    q, z = ref["q"], ref["z"]
    d = unit(np.gradient(q, axis=0))
    clear, tight, rows_of = STRtree([*solid, *platforms]), STRtree(solid), STRtree(piers)
    all_lines = unary_union(lines)
    shapely.prepare(all_lines)
    room = {}  # for a pole beside the track at each of its points, on each side: how far out, its outline, and whether it is free
    rows, last = [], -1e9
    high = long_bridges(ref, step, limit)
    spans = [LineString([p[:2] for p in t["ends"]]).buffer(t["half"], cap_style="flat") for t in steel if t["kind"] == "lift"]
    arches = [(t, LineString([p[:2] for p in t["ends"]])) for t in steel if t["kind"] == "arch"]
    for s in np.arange(20, (len(q) - 5) * step, SUPPORT):
        best = None
        # Between arches they hang from a beam from one to the other, where both are high enough for it.
        for shift, (t, span) in ((k, a) for k in sorted(np.arange(-8, 9), key=abs) for a in arches):
            i = int(s / step) + int(shift)
            if not 1 <= i < len(q) - 1 or i * step < last + 35:
                continue
            p = Point(q[i])
            u = span.project(p, normalized=True)
            if p.distance(span) < t["half"] and 4 * u * (1 - u) * t["high"] > TRUSS + 1:
                offsets = across(i, d[i])
                best = [i * step, *q[i], *d[i], z[i], min(offsets) - WALL, max(offsets) + WALL, *offsets]
                hung.append([round(i * step, 1), TRUSS - 0.4])
                t.setdefault("beams", []).append(round(float(u), 4))
                break
        if best is not None:
            last = best[0]
            rows.append([round(float(v), 3) for v in best])
            continue
        # Only where there is no other room do poles stand on a platform. Before one goes far out, or its beam through a row
        # of piers, a place a little further along the line is taken.
        for inside, far_out, through, shift in [(where, *how, k) for where in (clear, tight) for how in ((min(POLE, reach), False), (reach, False), (reach, True))
                                                for k in sorted(np.arange(-8, 9), key=abs)]:
            i = int(s / step) + int(shift)
            if not 1 <= i < len(q) - 1 or i * step < last + 35 or (not high[i] and any(t["bridge"][trees[k][1][i]] and not gone[k][i] for k, t in tracks.items())):
                continue
            n = left(d[i])
            offsets, up, second = across(i, d[i]), risen(i), None
            if ref["tunnel"][i]:
                # In a tunnel the arms are fixed to its lining, and in a hall to its ceiling.
                best = [i * step, *q[i], *d[i], z[i], min(offsets) - WALL, max(offsets) + WALL, *offsets]
                hung.append([round(i * step, 1), CROWN - 0.2 if hall[i] else 0])
                break
            poles, around = [], pairs(offsets, up)
            for pair, side, edge, most in [(m, side, pick(offsets[k] for k in some), far) for m, (some, *most) in enumerate(around) for side, pick, far in ((-1, min, most[0]), (1, max, most[1]))]:
                if (i, side, pair) not in room:
                    o = edge + side * np.arange(3.6, most, 0.4)
                    p = shapely.buffer(points(q[i] + n * o[:, None]), 0.5)
                    room[i, side, pair] = o, p, ~shapely.dwithin(all_lines, p, 2.6), {}
                o, p, good, hit = room[i, side, pair]
                if inside not in hit:
                    hit[inside] = np.zeros(len(p), bool)
                    hit[inside][inside.query(p, "intersects")[0]] = True
                free = np.flatnonzero((good & ~hit[inside])[:len(np.arange(3.6, far_out, 0.4))])
                if len(free):
                    poles.append(float(o[free[0]]))
            if len(poles) < 2 * len(around):
                continue
            if len(around) > 1:
                second, poles = [around[1][0], *poles[2:]], poles[:2]
                # Side tracks between them can push both poles there into each other's place.
                if max(second[1] - poles[1], poles[0] - second[2]) < 1:
                    continue
            beams = [LineString([q[i] + n * o for o in two]) for two in ([poles, second[1:]] if second else [poles])]
            if any(b.buffer(3).intersects(structures) or (not through and len(rows_of.query(b.buffer(0.5), "intersects"))) for b in beams):
                continue
            best = [i * step, *q[i], *d[i], z[i], *poles, *offsets]
            at = round(float(i * step), 3)
            if second:
                own, a, b = second
                parted.append([at, *(round(float(v), 3) for v in (z[i] + up[own[0]], a, b)), *own])
            elif any(up):
                # Each pole stands as high as the track beside it.
                tilted.append([at, *(round(up[offsets.index(edge)], 3) for edge in (min(offsets), max(offsets)))])
            break
        i = int(s / step)
        above = next((TRUSS - 0.4 for p in spans if p.contains(Point(q[i]))), None)
        above = above or next((deck - z[i] for p, deck in halls if p.contains(Point(q[i]))), None)
        if best is None and above:
            # Inside a lift span they hang from the top of it, and below a station hall from its floor.
            offsets = across(i, d[i])
            best = [i * step, *q[i], *d[i], z[i], min(offsets) - WALL, max(offsets) + WALL, *offsets]
            hung.append([round(i * step, 1), round(float(above), 2)])
        if best is None and len(low):
            # Below a long road bridge they hang from it.
            i = int(s / step)
            far = np.hypot(*(low[:, :2] - q[i]).T)
            if Point(q[i]).distance(structures) < 10 and far.min() < 30:
                offsets = across(i, d[i])
                best = [i * step, *q[i], *d[i], z[i], min(offsets) - WALL, max(offsets) + WALL, *offsets]
                hung.append([round(i * step, 1), round(float(low[far.argmin(), 2] - z[i]), 2)])
        if best is None:
            print(f"no room for an overhead line support near {s:.0f} m")
            continue
        last = best[0]
        rows.append([round(float(v), 3) for v in best])
        if names := {k for k in tracks if gone[k][round(last / step)]}:
            ended[rows[-1][0]] = names
    return rows, hung, ended, tilted, parted


def poles(masts, tilted, parted):
    """The poles as supports are written, but each pair or pole with the height of the rails that it stands beside."""
    up, more = {s: v for s, *v in tilted}, {m[0]: m for m in parted}
    out = []
    for m in masts:
        out += [[*m[:5], m[5] + u, o] for u, o in zip(up[m[0]], m[6:8])] if m[0] in up else [m[:8]]
        if m[0] in more:
            out.append([*m[:5], *more[m[0]][1:4]])
    return out


def under(ref, structures, step):
    """Stretches of the player track, s from and to, with something overhead."""
    out = []
    parts = getattr(structures, "geoms", [structures])
    line = LineString(ref["q"])
    for p in parts:
        # A little to the left, so all four tracks count.
        cut = p.intersection(line.buffer(14))
        if cut.is_empty:
            continue
        s = [line.project(Point(c)) for g in getattr(cut, "geoms", [cut]) if g.geom_type == "Polygon" for c in g.exterior.coords]
        if s:
            out.append([round(min(s), 1), round(max(s), 1)])
    return sorted(out)


def bare(masts, wired, tracks, ended, until):
    """Tracks without a wire at each support that has any: [s, their numbers in the order of the offsets]. Those are the
    tracks that have ended or have none up to a height on the map, and a path where it follows a track that has its own."""
    out = []
    for m in masts:
        offsets = dict(zip(wired, m[8:]))
        none = ended.get(m[0], set()) | {k for k in tracks if m[2] < until.get(k, -np.inf)}
        none |= {k for k in wired if k not in tracks and any(abs(offsets[k] - offsets[o]) < 0.4 for o in tracks if o not in none)}
        if none:
            out.append([m[0], *(i for i, k in enumerate(wired) if k in none)])
    return out


OPENING, LED = 0.5, 40.0  # a gap in a fence is this much wider than the path on either side, and up to so far from a platform a path leads there, m; estimated


def fences(lines, solid, bridges, painted, ground, platforms=()):
    """Fences along both edges of the railway. Where a street comes closer than that, they stand between it and the track. A path
    that reaches a fence near a platform leads to it, so there is a gap (Bowie State, #322)."""
    edge = unary_union([x.buffer(FENCE) for x in lines])
    ends = unary_union([Point(x.coords[i]).buffer(30) for x in lines for i in (0, -1)])
    rails = unary_union(lines)
    shapely.prepare(rails)
    paved = [p.buffer(w / 2 + VERGE) for k, w, p in painted if k != streets.PATH and p.distance(rails) < FENCE + w]
    tree = STRtree(paved)
    rows = []
    for g in getattr(edge, "geoms", [edge]):
        xy = spaced(np.array(g.exterior.coords), 3, 0.3)
        # Straight out from the nearest track, up to the first street on the way
        out = shapely.shortest_line(rails, points(xy))
        foot = shapely.get_coordinates(out).reshape(-1, 2, 2)[:, 0]
        room = np.full(len(xy), np.inf)
        i, j = tree.query(out, predicate="intersects")
        np.minimum.at(room, i, shapely.distance(points(foot[i]), shapely.intersection(out[i], tree.geometries[j])))
        # The same over a few metres, so that it does not cut the corner of a street.
        room = minimum_filter(np.minimum(room, FENCE), 5, mode="wrap")
        xy = foot + (xy - foot) * (room / FENCE)[:, None]
        free = room >= FENCE_CLOSEST
        rows += [LineString(p) for p in np.split(xy, np.flatnonzero(np.diff(free)) + 1)[0 if free[0] else 1::2] if len(p) > 1]
    line = unary_union(rows)
    near = STRtree(list(platforms))
    gates = [p.buffer(w / 2 + OPENING) for k, w, p in painted if k == streets.PATH and p.intersects(line) and len(near) and near.query(p.intersection(line), predicate="dwithin", distance=LED).size]
    path = line.difference(unary_union([*gates, *[s.buffer(1.5) for s in solid if s.distance(line) < 2],
                                        *[b.buffer(3) for b in bridges], *[p for p in paved if p.intersects(line)],
                                        rails.buffer(FENCE_CLOSEST - 0.1), ends]))
    path = shapely.line_merge(path)
    out = []
    for g in getattr(path, "geoms", [path]):
        if g.length < 12:
            continue
        xy = spaced(np.array(g.coords), 6)
        out.append(np.column_stack([xy, ground(*xy.T)]).round(2).tolist())
    return out


SOLE = 0.45  # half as wide as that foundation, m
FOUNDATION = 1.7  # how far below the rails the foundation of a mast ends, as drawn in src/render/catenary.ts, m
STRIP = 0.7  # width of the warning strip along the edge of a platform, m


def steady(areas):
    """Outlines that begin at a point of their own, in an order of their own, so that a change to one platform moves no other
    in the files: players fetch again what changed in them."""
    return sorted(map(shapely.normalize, areas), key=lambda a: a.exterior.coords[0])


def platform_areas(outlines, lines):
    """Platforms as areas. Some are only drawn as the edge beside the track; those reach away from it, and
    where two edges face each other they are one platform between two tracks."""
    areas, strips = [], []
    for g in outlines:
        if np.array_equal(g[0], g[-1]):
            areas.append(Polygon(g).buffer(0))
            continue
        edge = LineString(g)
        track = min(lines, key=edge.distance)
        if edge.distance(track) > 10:
            continue
        # The side of the edge that is further from the track
        strips.append(max((edge.buffer(w, single_sided=True) for w in (EDGE_WIDTH, -EDGE_WIDTH)), key=lambda x: x.centroid.distance(track)))
    whole = unary_union(strips).buffer(0.3, join_style="mitre").buffer(-0.3, join_style="mitre")
    return steady(areas + [g for g in getattr(whole, "geoms", [whole]) if not g.is_empty])


def beside(areas, lines):
    """Platforms with a track along them for a good part of their length. Those of another railway, such as a subway that
    crosses the hall of a station, may touch tracks or lie across them, but have none beside them."""
    def along(a):
        near, outer = a.buffer(6), np.array(a.minimum_rotated_rectangle.exterior.coords)
        way = max(np.diff(outer[:3], axis=0), key=np.linalg.norm)
        ends = [np.subtract(p.coords[-1], p.coords[0]) for line in lines if line.intersects(near) for p in shapely.get_parts(line.intersection(near))]
        return sum(abs(e @ unit(way)) for e in ends) / np.linalg.norm(way)
    return [a for a in areas if along(a) > 0.5]


def reach_out(areas, lines, far):
    """Join platforms mapped in pieces, and carry those mapped up to this far from a main track on to it."""
    whole = unary_union(areas).buffer(0.8, join_style="mitre").buffer(-0.8, join_style="mitre")
    out = []
    for a in getattr(whole, "geoms", [whole]):
        for line in lines:
            if PLATFORM_GAP + 0.2 < a.distance(line) < far:
                a = a.union(a.buffer(far, cap_style="flat", join_style="mitre").intersection(line.buffer(far))).buffer(0.05).buffer(-0.05)
        # The new edge must not run on past the ends of the old one.
        out.append(max(getattr(a, "geoms", [a]), key=lambda g: g.area))
    return steady(out)


def slices(shape, line, step=12):
    """Cut an area across a track every few metres, so that its surface can follow the track up and down."""
    at = [line.project(Point(c)) for c in shape.exterior.coords]
    cuts = []
    for v in np.arange(min(at), max(at) + step, step):
        p, p2 = (np.array(line.interpolate(min(v, line.length - 1) + k).coords[0]) for k in (0, 1))
        n = left(unit(p2 - p))
        cuts.append((p - n * 60, p + n * 60))
    # The ends reach past the area, whatever its shape.
    along = unit(np.sum(cuts[-1], 0) - np.sum(cuts[0], 0)) * 60
    cuts = [tuple(c - along for c in cuts[0]), *cuts[1:-1], tuple(c + along for c in cuts[-1])]
    for (a, b), (c, d) in zip(cuts, cuts[1:]):
        yield from whole(shape.intersection(Polygon([a, b, d, c]).buffer(0)))


def whole(shape):
    """The parts of an area, cut in two through each hole, so that outlines describe them fully."""
    for g in getattr(shape, "geoms", [shape]):
        if g.geom_type != "Polygon" or g.area <= 0.05:
            continue
        if not g.interiors:
            yield g
            continue
        (x, y), (x0, y0, x1, y1) = Polygon(g.interiors[0]).centroid.coords[0], g.bounds
        for half in (box(x0, y0, x, y1), box(x, y0, x1, y1)) if x1 - x0 > y1 - y0 else (box(x0, y0, x1, y), box(x0, y, x1, y1)):
            yield from whole(g.intersection(half))


def levelled(shape, line, height):
    """An area cut into pieces that follow a track up and down: x, y and height of the rails at each corner."""
    def level(g):
        p = np.array(g.exterior.coords)[:-1]
        return np.column_stack([p, height(p)]).round(2).tolist()
    return [level(g) for one in getattr(shape, "geoms", [shape]) if one.geom_type == "Polygon" and one.area > 0.3 for g in slices(one, line)]


def platform(shape, lines, stations, ref, height, hall=False):
    """Trim a platform to clear the trains, and describe it for the scenery. `height` gives that of the rails beside a point."""
    beside = [x.intersection(shape.buffer(50)) for x in lines if x.distance(shape) < 45]
    shape = shape.difference(unary_union([x.buffer(PLATFORM_GAP) for x in beside])).buffer(0)
    shape = shapely.normalize(max(getattr(shape, "geoms", [shape]), key=lambda g: g.area))
    line = min(lines, key=shape.distance)
    where = np.mean([ref.project(Point(c)) for c in shape.exterior.coords])
    about = {"name": min(stations, key=lambda st: abs(st["s"] - where))["name"]}
    if hall:
        about["axis"] = middle(shape, line, height)
    # Only the edges that face a track are painted: on a narrow platform the back is as close to it.
    edge = facing(shape, beside, 4)
    strip = shape.intersection(edge.simplify(0.15).buffer(STRIP, cap_style="flat", join_style="mitre")) if edge else Polygon()
    return shape, {**about, "top": levelled(shape, line, height), "strip": levelled(strip, line, height) if strip.area > 0.3 else []}


def middle(shape, line, height):
    """Points along the middle of a platform, every 4 m: x, y, width, 1 if the nearest track is on the left, and the height of its rails."""
    s = [line.project(Point(c)) for c in shape.exterior.coords]
    axis = []
    for v in np.arange(min(s) + 2, max(s) - 1, 4):
        p, p2 = (np.array(line.interpolate(v + k).coords[0]) for k in (0, 1))
        n = left(unit(p2 - p))
        cut = LineString([p - n * 40, p + n * 40]).intersection(shape)
        cut = max(getattr(cut, "geoms", [cut]), key=lambda g: g.length, default=None)
        if cut is None or cut.length < 1:
            continue
        c = np.array(cut.interpolate(0.5, normalized=True).coords[0])
        axis.append([*c.round(2).tolist(), round(cut.length, 2), 1 if (p - c) @ n > 0 else -1, round(float(height(c[None])[0]), 2)])
    return axis


def facing(shape, lines, reach):
    """The parts of a platform's outline that have a track along them, or None."""
    ring = np.array(shape.exterior.segmentize(1.0).coords)
    a, b = ring[:-1], ring[1:]
    mid, way = (a + b) / 2, unit(b - a)
    near = [x for x in lines if x.distance(shape) < reach]
    if not near:
        return None
    out = shapely.get_coordinates(shapely.shortest_line(unary_union(near), points(mid))).reshape(-1, 2, 2)[:, 0] - mid
    # The track lies straight out from the edge, and on its outer side.
    outward = np.column_stack([way[:, 1], -way[:, 0]]) * (1 if shape.exterior.is_ccw else -1)
    good = (np.hypot(*out.T) < reach) & ((unit(out) * outward).sum(1) > 0.8)
    return shapely.line_merge(unary_union([LineString([p, q]) for p, q in zip(a[good], b[good])])) if good.any() else None


def clear(band, black=30):
    """Take out haze, which lifts the darkest parts: they become as dark as on a clear day."""
    a = band.astype(np.float32)
    low = np.percentile(gaussian_filter(a, 1.5), 0.5)
    return np.clip((a - low) * (255 - black) / (255 - low) + black, 0, 255) if low > black else a


def canopy(nir, red):
    """Where the trees are: plants reflect infrared, and crowns are rough and darker than grass."""
    n, r = nir.astype(np.float32), red.astype(np.float32)
    green = (n - r) / (n + r + 1)
    rough = np.sqrt(np.maximum(gaussian_filter((n - gaussian_filter(n, 4)) ** 2, 4), 0))
    dark = gaussian_filter(r, 1.5)
    trees = (green > 0.22) & (((rough > 13) & (dark < 95)) | ((rough > 8.5) & (dark < 72)))
    return gaussian_filter(trees.astype(np.float32), 1.2) > 0.5


def trees(blocks, tone, tree, ground, solid):
    """x, y, ground height, tree height, packed photo color. One per crown, thinner far away."""
    index = STRtree(solid)

    def one(b):
        photo = Image.open(CACHE / f"nir_{b[0]}_{b[1]}.jpg").convert("RGB")
        a = np.asarray(photo)
        bands = a[..., 0], a[..., 1]
        mask = canopy(*(map(clear, bands) if CONF.get("haze") else bands))
        depth = distance_transform_edt(np.pad(mask, 1, mode="edge"))[1:-1, 1:-1]
        rng = np.random.default_rng([b[0] + 1000, b[1] + 1000])
        cell = 5
        n = len(depth) // cell
        # The deepest point of each 5 m square, so that small crowns are found too.
        score = np.where(mask, depth.clip(0, 5) + rng.random(depth.shape) * 1.5, 0)
        cells = score.reshape(n, cell, n, cell).swapaxes(1, 2).reshape(n * n, -1)
        k = cells.argmax(1)
        ok = cells.max(1) > 0
        row = np.repeat(np.arange(n), n) * cell + k // cell
        col = np.tile(np.arange(n), n) * cell + k % cell
        x, y = b[0] * 1000 + col + 0.5, (b[1] + 1) * 1000 - row - 0.5
        far, _ = tree.query(np.column_stack([x, y]))
        deep = depth[row, col]
        keep = np.where(deep < 2.5, 0.75, np.where(far < 60, 0.8, np.where(far < 140, 0.5, 0.3)))
        ok &= (far > TREE_CLEAR) & (far < TREE_REACH) & (rng.random(n * n) < keep)
        x, y, row, col, deep, far = (v[ok] for v in (x, y, row, col, deep, far))
        hit = index.query(points(x, y), "dwithin", 1.2)[0]
        free = np.ones(len(x), bool)
        free[hit] = False
        x, y, row, col, deep, far = (v[free] for v in (x, y, row, col, deep, far))
        h = np.clip(4.5 + deep * 1.9, 4.5, 17) * rng.uniform(0.8, 1.25, len(x))
        # Beside the line they are kept short, clear of the wires.
        h = np.minimum(h, 5 + (far - TREE_CLEAR) * 0.9)
        rgb = np.asarray(Image.open(CACHE / f"photo_{b[0]}_{b[1]}.jpg").convert("RGB").resize((1000, 1000), Image.BOX))
        c = tone(gaussian_filter(rgb.astype(np.float32), (2.5, 2.5, 0))[row, col]).astype(int)
        packed = c[:, 0] * 65536 + c[:, 1] * 256 + c[:, 2]
        return np.column_stack([x, y, ground(x, y) if len(x) else x, h, packed])

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(6) as ex:
        return np.vstack(list(ex.map(one, blocks)))


def number(tags, key):
    """A measure on the map, or 0."""
    try:
        return float(tags.get(key, "0").split()[0])
    except (ValueError, IndexError):
        return 0


def raised(tags):
    """Whether a building begins above the ground."""
    return number(tags, "min_height") > 0 or number(tags, "building:min_level") > 0


DOOR = 5.8  # height of a door for trains


def doors(buildings, tracks):
    """Give each building a door wherever a side track passes through its wall: [x, y, foot, angle of the wall, height].
    A track that ends at one has no buffers there."""
    lines = [LineString(t["q"]) for t in tracks]
    index = STRtree(lines)
    for b in buildings:
        if b["kind"] == "roof" or "over" in b:
            continue
        # The map has a point in the wall where the track meets it.
        wall = np.array(Polygon(b["p"]).simplify(0.3).exterior.coords)
        found = []
        for k in index.query(LineString(wall), "dwithin", 0.3):
            for end in range(2 if "stop" in tracks[k] else 0):
                if LineString(wall).distance(Point(lines[k].coords[-end])) < 3:
                    tracks[k]["stop"][end] = 0  # it goes on inside
            for a, c in zip(wall, wall[1:]):
                side = LineString([a, c])
                met = lines[k].intersection(side.buffer(0.3))
                if side.length < 4 or met.is_empty:
                    continue
                at = side.project(met.centroid)
                p, along = np.array(side.interpolate(at).coords[0]), lines[k].project(met.centroid)
                way = unit(np.subtract(*(lines[k].interpolate(v).coords[0] for v in (along + 1, along - 1))))
                rail = float(np.interp(along, np.linspace(0, lines[k].length, len(tracks[k]["z"])), tracks[k]["z"]))
                high = min(DOOR, b["top"] - rail - 0.5)
                # Not where it runs along the wall, nor far above the foot of the building
                if abs(turn(unit(c - a), way)) > 0.7 and high > 4.5 and abs(rail - b["z"] - 1) < 4:
                    found.append([*r(p), round(rail - 0.2, 2), round(float(np.arctan2(*(c - a)[::-1])), 3), round(high, 2)])
        if found:
            b["doors"] = found


def house_roof(p, longest=2.6):
    """Ridge line for a simple house: centre, long direction, length and width, or None for a flat roof."""
    rect = p.minimum_rotated_rectangle
    if rect.geom_type != "Polygon" or p.area / rect.area < 0.72:
        return None
    c = np.array(rect.exterior.coords)
    a, b = c[1] - c[0], c[2] - c[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    length, width = np.hypot(*a), np.hypot(*b)
    if width < 4 or width > 16 or length / width > longest:
        return None  # row houses here mostly have flat roofs
    d = a / length
    return [round(float(v), 3) for v in (*np.array(rect.centroid.coords[0]), *d, length, width)]
