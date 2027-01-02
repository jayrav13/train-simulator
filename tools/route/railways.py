"""Other railways close beside the line, such as BART at Millbrae: what `railways` in region.json names, from the map.

Their tracks become side tracks with a gauge of their own, so that the land, platforms, bridges and whatever keeps clear of a
track need no rules for them. Heights come from the survey where the tracks lie on the ground. On viaducts, which it leaves out,
they are estimated: as high as it takes to clear what the map has them cross, and no lower between two such places. Below
ground nothing is drawn but the first metres behind each mouth, under a roof of concrete."""

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely import LineString, Point, unary_union

import scenery
from land import BELOW
from scenery import DECK, OVER_ROAD, RAIL_DEPTH, left, unit

REACH = 380.0  # from the line, m: further out there is no land to stand on, and nobody can make them out
OPENING = 60.0  # a shorter one between two tunnels is left out, m
INSIDE = 15.0  # of a track is drawn behind the mouth of a tunnel, m
SLOPE = 0.035  # down into a tunnel, and up to a viaduct where nothing says how far that may take; estimated
ROOF = 5.2  # from the rails to the top of a tunnel's roof; estimated
OVER_RAILS = {"third rail": 4.5, "wires": 6.6}  # from rails to the underside of a viaduct over them, by how trains there get their current, m
COVERED = 170.0  # from the mouth of a tunnel, where a building on the map is its roof, m
WIDE = 2.7  # from the middle of a track to a wall beside it, m
WALL = 1.0  # how high that is above the rails, m; estimated
TOGETHER = 9.0  # tracks up to about this far apart have one pair of walls around them, m
PIER = (27.0, 1.9, 1.5)  # from one pier of a viaduct to the next, and how wide and thick they are, m; estimated
THIRD = 1.5  # from the middle of a track to its third rail, m, as in src/render/track.ts
SHORT = 15.0  # no piece of third rail is shorter, m


def chosen(conf, elements):
    """The ways of one railway on the map."""
    return [e for e in elements if e["type"] == "way" and len(e.get("nodes", [])) > 1 and e["tags"].get("railway") == conf["kind"]
            and ("gauge" not in e["tags"] or e["tags"]["gauge"] == str(round(conf["gauge"] * 1000)))]


def runs(mask):
    """From where to where a mask is set, the end not included."""
    return np.flatnonzero(np.diff(np.concatenate([[0], np.asarray(mask, int), [0]]))).reshape(-1, 2)


def between(mask, k, n):
    """A mask widened by `k` places to either side."""
    return np.convolve(np.asarray(mask, int), np.ones(2 * k + 1, int), "same")[:n] > 0


def tracks(conf, ways, found, curves, step, near, dem, ours, roads, built_over):
    """The tracks of one railway, and the mouths of its tunnels as [point, direction in, height of the rails]. `found` and `curves` are
    its tracks as build.py lays them out, `near` tells how far places are from the line, `ours` are tracks that are there already
    and `roads` the streets on the ground. The survey is not believed below `built_over`, where its heights are of a building."""
    meets = {}
    for w in ways:
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            meets.setdefault(a, set()).add(b)
            meets.setdefault(b, set()).add(a)
    laid = [lay(pts, both, curve, step) for (_, pts, both), curve in zip(found, curves)]
    stretches, entries = [], []
    for k, (q, _, deep) in enumerate(laid):
        for a, b in runs(~deep & (near(q) < REACH)):
            dark = [bool(a > 0 and deep[a - 1]), bool(b < len(q) and deep[b])]
            if all(dark) and (b - a) * step < OPENING:
                print(f"{conf['name']}: an opening of {(b - a) * step:.0f} m between two tunnels is left out")
                continue
            if b - a < 3 and not any(dark):
                print(f"{conf['name']}: {(b - a) * step:.0f} m of track near {q[a].round(1)} are left out, as too short")
                continue
            for end, i, way in ((0, a, -1), (1, b - 1, 1)):
                if dark[end]:
                    entries.append([q[i], unit(q[i + way] - q[i]), (len(stretches), end)])
            stretches.append((k, a, b, dark))
    # Side by side they have one roof, which begins where the last of them goes in: the others are drawn as far as that one.
    further = {m[2]: last - float((m[0] - here) @ way) for g, here, way, last in groups(entries) for m in g}
    out, mouths = [], []
    for n, (k, a, b, dark) in enumerate(stretches):
        (nodes, *_), (q, bridge, _) = found[k], laid[k]
        more = [int(np.ceil(round((INSIDE + further[n, end]) / step, 3))) if dark[end] else 0 for end in (0, 1)]
        # Where a track on the map ends before that, as at a switch behind the mouth, it goes straight on in the dark.
        lack = [max(more[0] - a, 0), max(b + more[1] - len(q), 0)]
        q = np.vstack([q[0] + (q[0] - q[1]) * np.arange(lack[0], 0, -1)[:, None], q, q[-1] + (q[-1] - q[-2]) * np.arange(1, lack[1] + 1)[:, None]])
        bridge = np.pad(bridge, lack)
        a, b = a + lack[0] - more[0], b + lack[0] + more[1]
        under = np.ones(b - a, bool)
        under[more[0]:b - a - more[1]] = False
        whole = [a == 0 and not lack[0], b == len(q) and not lack[1]]
        last = [(node, end) for node, end in zip((nodes[0], nodes[-1]), whole)]
        out.append({"q": q[a:b], "bridge": bridge[a:b] & ~under, "under": under, "ends": [node if end else None for node, end in last],
                    "nodes": set(nodes[1:-1]), "stop": [int(end and len(meets[node]) == 1) for node, end in last],
                    "gauge": conf["gauge"], "line": conf["name"], "pier": PIER})
        mouths += [[n, i, way] for end, i, way in ((0, more[0], -1), (1, b - a - more[1] - 1, 1)) if dark[end]]
    for t in out:
        on_ground(t, dem, step, built_over)
    fill(out, dem, step, built_over)
    below = climb(out, conf, step, dem, ours, roads)
    for _ in range(4):
        for t in out:
            join(t, out, step)
    for t in out:
        if np.isnan(t["z"]).any():
            raise SystemExit(f"ROUTE INVALID\nnothing says how high a track of {conf['name']} is near {t['q'][np.isnan(t['z'])][0].round(1)}")
    for t, v, least, what in below:
        # The ends of a viaduct may lie on a bank that the streets there go through: what the survey says of those is not exact.
        if (room := float(np.interp(v, np.arange(len(t["z"])), t["z"])) - least) < -0.5:
            print(f"{conf['name']}: a viaduct is {-room:.1f} m too low over {what} near {t['q'][int(v)].round(1)}")
    for t in out:
        t["tunnel"] = np.zeros(len(t["q"]), bool)
        # Walls between them go by the lines of the tracks, or they come out of the ground in pieces where one begins to climb.
        t["own"] = np.ones(len(t["q"]), bool)
        t["spans"] = [(float(a * step), float((b - 1) * step)) for a, b in runs(t["bridge"]) if b - a > 1]
    return out, [[out[i]["q"][k], unit(out[i]["q"][k + way] - out[i]["q"][k]), float(out[i]["z"][k])] for i, k, way in mouths]


def lay(pts, both, curve, step):
    """The points of a track every `step` metres, and which of them are on a bridge and in a tunnel."""
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(curve, axis=0).T))])
    at = np.linspace(0, s[-1], max(int(round(s[-1] / step)), 2) + 1)
    q = np.column_stack([np.interp(at, s, curve[:, k]) for k in (0, 1)])
    middle, half = (pts[:-1] + pts[1:]) / 2, np.hypot(*np.diff(pts, axis=0).T) / 2
    edge = [int(np.argmin(np.hypot(*(middle - p).T) - half)) for p in q]
    return q, *(np.array([both[e][k] for e in edge]) for k in (0, 1))


def on_ground(t, dem, step, built_over):
    """Heights from the survey, and down into tunnels. Next to a bridge or a roof it has part of that, and below a building too."""
    n, at = len(t["q"]), np.arange(len(t["q"]))
    t["known"] = ~between(t["bridge"] | t["under"] | shapely.contains_xy(built_over, *t["q"].T), 2, n)
    if not t["known"].any():
        t["z"] = np.full(n, np.nan)  # until `fill`
        return
    z = np.interp(at, at[t["known"]], dem(*t["q"][t["known"]].T) + BELOW)
    for a, b in runs(~t["bridge"]):
        z[a:b] = gaussian_filter1d(z[a:b], 3, mode="nearest")
    t["z"] = z
    descend(t, step)


def descend(t, step):
    """Down into tunnels from their mouths"""
    at = np.arange(len(t["q"]))
    for a, b in runs(t["under"]):
        mouth = b if a == 0 else a - 1
        t["z"][a:b] = t["z"][mouth] - SLOPE * step * np.abs(at[a:b] - mouth)


def fill(out, dem, step, built_over):
    """Heights of tracks that the survey knows nowhere: from those they join, or at last from the survey after all. One that is a bridge from end
    to end, and joins nothing of known height, is left to `climb`."""
    for _ in range(len(out)):
        for t in out:
            if not np.isnan(t["z"]).any():
                continue
            ends = [host_height(t, k, out, step) for k in (0, 1)]
            have = [(0 if k == 0 else len(t["q"]) - 1, z) for k, z in enumerate(ends) if z is not None and not np.isnan(z)]
            if have:
                t["z"] = np.interp(np.arange(len(t["q"])), *zip(*have))
                descend(t, step)
    for t in out:
        if np.isnan(t["z"]).any():
            at = np.flatnonzero(~t["bridge"] & ~t["under"] & ~shapely.contains_xy(built_over, *t["q"].T))
            if len(at):
                t["z"] = np.interp(np.arange(len(t["q"])), at, dem(*t["q"][at].T) + BELOW)
                descend(t, step)


def climb(out, conf, step, dem, ours, roads):
    """Heights on bridges. Those that hang together are as high as the highest place that one of them has to clear. Returns what they cross,
    as the track, the place on it, how high its rails must be there, and what it is."""
    parts = [(t, a, b, LineString(t["q"][a:b])) for t in out for a, b in runs(t["bridge"]) if b - a > 1]
    flat = [(LineString(t["q"][a:b]), t["z"][a:b], conf["current"]) for t in out if not np.isnan(t["z"]).any() for a, b in runs(~t["bridge"]) if b - a > 1]
    flat += [(LineString(t["q"]), t["z"], "wires") for t in ours]
    group = list(range(len(parts)))
    for i, (*_, one) in enumerate(parts):
        for j, (*_, two) in enumerate(parts[:i]):
            if group[i] != group[j] and one.distance(two) < 1:
                group = [group[j] if g == group[i] else g for g in group]
    need, met, below = {}, [[] for _ in parts], []
    for i, (t, a, _, line) in enumerate(parts):
        for low, z, how in flat:
            for p in shapely.get_coordinates(line.intersection(low)):
                v = low.project(Point(p))
                up = float(np.interp(v / low.length * (len(z) - 1), np.arange(len(z)), z)) + OVER_RAILS[how] + DECK + RAIL_DEPTH
                # Where one begins on the ground beside another it is not over it.
                on = line.project(Point(p))
                if min(on, line.length - on) > 30:
                    need[group[i]] = max(need.get(group[i], -np.inf), up)
                    met[i].append(on / step)
                    below.append((t, a + on / step, up, "a track"))
        # Viaducts that cross or meet each other are at one height there.
        for *_, two in parts[:i] + parts[i + 1:]:
            for p in shapely.get_coordinates(line.intersection(two)):
                on = line.project(Point(p))
                if min(on, line.length - on) > 30:
                    met[i].append(on / step)
        for road in roads:
            for p in shapely.get_coordinates(line.intersection(road)):
                up, on = float(dem(*p[:, None])[0]) + OVER_ROAD + DECK + RAIL_DEPTH, line.project(Point(p))
                need[group[i]] = max(need.get(group[i], -np.inf), up)
                below.append((t, a + on / step, up, "a street"))
                # One close to an end goes through the bank there, and no ramp is as short as that.
                if min(on, line.length - on) > 30:
                    met[i].append(on / step)
    for i, (t, a, b, _) in enumerate(parts):
        at, top = np.arange(b - a), need.get(group[i])
        ends = [t["z"][a - 1] if a > 0 else None, t["z"][b] if b < len(t["q"]) else None]
        if top is None:
            have = [z for z in ends if z is not None and not np.isnan(z)]
            if not have and not np.isnan(t["z"][a:b]).any():
                continue
            if not have:
                raise SystemExit(f"ROUTE INVALID\nnothing says how high a bridge of {conf['name']} is near {t['q'][a].round(1)}")
            t["z"][a:b] = np.linspace(have[0], have[-1], b - a)
            continue
        z = np.full(b - a, top)
        for end, away in ((ends[0], at + 1), (ends[1], (b - a) - at)):
            if end is None or np.isnan(end):
                continue
            # As gently as the way to the first thing it crosses allows
            cross = [v if away is not None and away[0] == 1 else b - a - v for v in met[i]]
            long = (min(cross) - 4) * step if cross else (top - end) / SLOPE
            z = np.minimum(z, np.maximum(end, end + (top - end) * away * step / max(long, step)))
        t["z"][a:b] = z
        # Without a bend where it leaves the ground
        t["z"] = gaussian_filter1d(t["z"], 2, mode="nearest")
        print(f"{conf['name']}: a viaduct of {(b - a) * step:.0f} m, up to {t['z'][a:b].max():.1f} m, at most {np.abs(np.diff(t['z'][max(a - 1, 0):b + 1])).max() / step:.1%} steep")
    return below


def host_height(t, k, out, step):
    """How high the track is that one joins at its first end or, if `k` is 1, at its last. Of two that end there the later one joins the other."""
    node, here, mine = t["ends"][k], t["q"][-k], next(i for i, o in enumerate(out) if o is t)
    if node is None:
        return None
    for i, o in enumerate(out):
        if i != mine and (node in o["nodes"] or node in o["ends"] and i < mine) and np.hypot(*(o["q"] - here).T).min() < step:
            line = LineString(o["q"])
            return float(np.interp(line.project(Point(here)) / line.length * (len(o["z"]) - 1), np.arange(len(o["z"])), o["z"]))


def join(t, out, step, over=80.0):
    """Brings a track to the height of those it joins at its ends."""
    gap = [0.0 if (z := host_height(t, k, out, step)) is None else z - float(t["z"][-k]) for k in (0, 1)]
    s = np.arange(len(t["q"])) * step
    long = min(over, s[-1])
    fade = lambda v: (u := np.clip(1 - v / long, 0, 1)) * u * (3 - 2 * u)
    t["z"] = t["z"] + gap[0] * fade(s) + gap[1] * fade(s[-1] - s)


def third_rails(t, others, platforms, step):
    """Where a track has a third rail, as [from, to, 1 for the left or -1 for the right], m along it: away from platforms, otherwise
    on the outer side, and with gaps where another track comes too close, as at a switch."""
    q, ahead = t["q"], unit(np.gradient(t["q"], axis=0))
    if len(q) * step < 2 * SHORT:
        return []
    beside = cKDTree(np.vstack([o["q"] for o in others])) if others else None
    far, i = beside.query(q) if others else (np.full(len(q), np.inf), None)
    out = np.ones(len(q))
    if others:
        out = np.where(((beside.data[i] - q) * left(ahead)).sum(1) > 0, -1, 1)
    side = np.full(len(q), 1 if out[far < TOGETHER].sum() > 0 else -1)
    for p in platforms:
        by = shapely.dwithin(p, shapely.points(q), 4)
        if by.any():
            to = (shapely.get_coordinates(shapely.shortest_line(shapely.points(q), p)).reshape(-1, 2, 2)[:, 1] - q)
            side = np.where(by, np.where((to * left(ahead)).sum(1) > 0, -1, 1), side)
    free = np.ones(len(q), bool)
    if others:
        free = beside.query(q + left(ahead) * (side * THIRD)[:, None])[0] > 2.6
    pieces = []
    for s in (1, -1):
        pieces += [[round(float(a * step), 1), round(float((b - 1) * step), 1), s] for a, b in runs(free & (side == s)) if (b - 1 - a) * step >= SHORT]
    return sorted(pieces)


def groups(mouths):
    """Mouths of tunnels side by side, each given by its place and the way in: those that belong together, the middle between them,
    their way in, and how far in from that middle the last of them begins."""
    found = []
    for m in mouths:
        home = next((g for g in found if any(np.hypot(*(m[0] - o[0])) < 40 and m[1] @ o[1] > 0.8 for o in g)), None)
        (home.append(m) if home else found.append([m]))
    for g in found:
        way, here = unit(np.mean([m[1] for m in g], axis=0)), np.mean([m[0] for m in g], axis=0)
        yield g, here, way, max(float((m[0] - here) @ way) for m in g)


def side_by_side(mouths):
    """The mouths of tunnels that have one roof between them: where the last of them goes in, the way in, how far the roof reaches to the
    left and the right of that, and the height of the lowest rails."""
    for g, here, way, last in groups(mouths):
        reach = [(m[0] - here) @ left(way) for m in g]
        yield here + way * last, way, max(reach) + WIDE, min(reach) - WIDE, min(m[2] for m in g)


def taken(mouths):
    """Where the roofs will be, as the map can have them as buildings."""
    return [LineString([p, p + way * COVERED]).buffer(a, single_sided=True).union(LineString([p, p + way * COVERED]).buffer(b, single_sided=True)) for p, way, a, b, _ in side_by_side(mouths)]


def roofs(mouths, ground):
    """The concrete roof over each tunnel from its mouth to where it is below the land: sections of left x, y, right x, y and top, and the
    foot of its walls. Tunnels side by side share one."""
    out = []
    for first, way, a, b, rail in side_by_side(mouths):
        across, sections = left(way), []
        for v in np.arange(0, 250, 5.0):
            p = first + way * v
            edges = np.array([p + across * a, p + across * b])
            beside = np.vstack([[p + across * (a + 3), p + across * (b - 3)], *[[p + across * o] for o in np.arange(b, a, 2.5)]])
            top, land = rail - SLOPE * v + ROOF, ground(*beside.T)
            # It ends before it dips into the land: where that is uneven, the edge between the two was ragged (#318).
            if v >= INSIDE and top < land.max() + 0.05:
                break
            sections.append([*edges.ravel().round(2).tolist(), round(float(top), 2), round(float(min(land.min(), top) - 1.5), 2)])
        out.append(sections)
        print(f"roof of a tunnel: {len(sections) * 5 - 5} m, {sections[0][4] - rail:.1f} m above the rails at its mouth, {a - b:.0f} m wide")
    return out


def walls(tracks, keep_out, ground, rail_at):
    """Low walls around tracks that lie together, as lines of x, y, foot and top. `keep_out` is where none can stand."""
    lines = [LineString(t["q"][a:b]) for t in tracks for a, b in runs(~t["bridge"] & ~t["under"]) if b - a > 1]
    if not lines:
        return []
    room = unary_union([line.buffer(WIDE, cap_style="square") for line in lines]).buffer(TOGETHER / 2 - WIDE, join_style="mitre").buffer(WIDE - TOGETHER / 2, join_style="mitre")
    # Not across the tracks, where they go on below a roof or on a bridge
    free = unary_union([*keep_out, *[line.buffer(WIDE - 0.1, cap_style="flat") for line in lines],
                        *[LineString(t["q"]).buffer(WIDE - 0.1, cap_style="flat") for t in tracks]])
    edges = unary_union([g.exterior for g in getattr(room, "geoms", [room])]).difference(free)
    out = []
    # All of them can be a single line.
    edges = shapely.line_merge(edges) if edges.geom_type == "MultiLineString" else edges
    for g in getattr(edges, "geoms", [edges]):
        if g.length < 3:
            continue
        p = shapely.get_coordinates(g.simplify(0.1).segmentize(8))
        d = left(unit(np.gradient(p, axis=0)))
        top = rail_at(p) + WALL
        foot = np.min([ground(*(p + d * o).T) for o in (-0.5, 0, 0.5)], axis=0) - 0.4
        out.append(np.column_stack([p, np.minimum(foot, top - 0.2), top]).round(2).tolist())
    return out
