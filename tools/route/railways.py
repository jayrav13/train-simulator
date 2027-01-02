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
    out, mouths = [], []
    for (nodes, pts, both), curve in zip(found, curves):
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(curve, axis=0).T))])
        at = np.linspace(0, s[-1], max(int(round(s[-1] / step)), 2) + 1)
        q = np.column_stack([np.interp(at, s, curve[:, k]) for k in (0, 1)])
        middle, half = (pts[:-1] + pts[1:]) / 2, np.hypot(*np.diff(pts, axis=0).T) / 2
        edge = [int(np.argmin(np.hypot(*(middle - p).T) - half)) for p in q]
        bridge, deep = (np.array([both[e][k] for e in edge]) for k in (0, 1))
        inside = int(round(INSIDE / step))
        for a, b in runs(~deep & (near(q) < REACH)):
            dark = [a > 0 and deep[a - 1], b < len(q) and deep[b]]
            if all(dark) and (b - a) * step < OPENING:
                print(f"{conf['name']}: an opening of {(b - a) * step:.0f} m between two tunnels is left out")
                continue
            a, b = a - inside * dark[0], b + inside * dark[1]
            if a < 0 or b > len(q) or b - a < 3:
                continue
            under = np.zeros(b - a, bool)
            under[:inside * dark[0]] = True
            under[b - a - inside * dark[1]:] = True
            out.append({"q": q[a:b], "bridge": bridge[a:b] & ~under, "under": under, "ends": [nodes[0] if a == 0 else None, nodes[-1] if b == len(q) else None],
                        "nodes": set(nodes[1:-1]), "stop": [int(w and len(meets[n]) == 1) for n, w in ((nodes[0], a == 0), (nodes[-1], b == len(q)))],
                        "gauge": conf["gauge"], "line": conf["name"], "pier": PIER})
            for k, way in ((inside, -1), (b - a - inside - 1, 1)):
                if dark[way > 0]:
                    mouths.append([len(out) - 1, k, way])
    for t in out:
        on_ground(t, dem, step, built_over)
    climb(out, conf, step, dem, ours, roads)
    for _ in range(4):
        for t in out:
            join(t, out, step)
    for t in out:
        t["tunnel"] = np.zeros(len(t["q"]), bool)
        # Walls between them go by the lines of the tracks, or they come out of the ground in pieces where one begins to climb.
        t["own"] = np.ones(len(t["q"]), bool)
        t["spans"] = [(float(a * step), float((b - 1) * step)) for a, b in runs(t["bridge"]) if b - a > 1]
    return out, [[out[i]["q"][k], unit(out[i]["q"][k + way] - out[i]["q"][k]), float(out[i]["z"][k])] for i, k, way in mouths]


def on_ground(t, dem, step, built_over):
    """Heights from the survey, and down into tunnels. Next to a bridge or a roof it has part of that, and below a building too."""
    n, at = len(t["q"]), np.arange(len(t["q"]))
    t["known"] = ~between(t["bridge"] | t["under"] | shapely.contains_xy(built_over, *t["q"].T), 2, n)
    if not t["known"].any():
        t["z"] = np.full(n, np.nan)
        return
    z = np.interp(at, at[t["known"]], dem(*t["q"][t["known"]].T) + BELOW)
    for a, b in runs(~t["bridge"]):
        z[a:b] = gaussian_filter1d(z[a:b], 3, mode="nearest")
    for a, b in runs(t["under"]):
        mouth = b if a == 0 else a - 1
        z[a:b] = z[mouth] - SLOPE * step * np.abs(at[a:b] - mouth)
    t["z"] = z


def climb(out, conf, step, dem, ours, roads):
    """Heights on bridges. Those that hang together are as high as the highest place that one of them has to clear."""
    parts = [(t, a, b, LineString(t["q"][a:b])) for t in out for a, b in runs(t["bridge"]) if b - a > 1]
    flat = [(LineString(t["q"][a:b]), t["z"][a:b], conf["current"]) for t in out if not np.isnan(t["z"]).any() for a, b in runs(~t["bridge"]) if b - a > 1]
    flat += [(LineString(t["q"]), t["z"], "wires") for t in ours]
    group = list(range(len(parts)))
    for i, (*_, one) in enumerate(parts):
        for j, (*_, two) in enumerate(parts[:i]):
            if group[i] != group[j] and one.distance(two) < 1:
                group = [group[j] if g == group[i] else g for g in group]
    need, met = {}, [[] for _ in parts]
    for i, (_, _, _, line) in enumerate(parts):
        for low, z, how in flat:
            for p in shapely.get_coordinates(line.intersection(low)):
                v = low.project(Point(p))
                up = float(np.interp(v / low.length * (len(z) - 1), np.arange(len(z)), z)) + OVER_RAILS[how] + DECK + RAIL_DEPTH
                # Where one begins on the ground beside another it is not over it.
                if min(line.project(Point(p)), line.length - line.project(Point(p))) > 30:
                    need[group[i]] = max(need.get(group[i], -np.inf), up)
                    met[i].append(line.project(Point(p)) / step)
        for road in roads:
            for p in shapely.get_coordinates(line.intersection(road)):
                need[group[i]] = max(need.get(group[i], -np.inf), float(dem(*p[:, None])[0]) + OVER_ROAD + DECK + RAIL_DEPTH)
    for i, (t, a, b, _) in enumerate(parts):
        at, top = np.arange(b - a), need.get(group[i])
        ends = [t["z"][a - 1] if a > 0 else None, t["z"][b] if b < len(t["q"]) else None]
        if top is None:
            have = [z for z in ends if z is not None and not np.isnan(z)]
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


def join(t, out, step, over=80.0):
    """Brings a track to the height of those it joins at its ends."""
    gap = [0.0, 0.0]
    for k, n in enumerate(t["ends"]):
        here = t["q"][-k]
        host = next((o for o in out if o is not t and n is not None and (n in o["nodes"] or n in o["ends"] and out.index(o) < out.index(t))
                     and np.hypot(*(o["q"] - here).T).min() < step), None)
        if host is not None:
            line = LineString(host["q"])
            gap[k] = float(np.interp(line.project(Point(here)) / line.length * (len(host["z"]) - 1), np.arange(len(host["z"])), host["z"]) - t["z"][-k])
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


def side_by_side(mouths):
    """The mouths of tunnels that have one roof between them: where the last of them goes in, the way in, how far the roof reaches to the
    left and the right of that, and the height of the lowest rails."""
    groups = []
    for m in mouths:
        home = next((g for g in groups if any(np.hypot(*(m[0] - o[0])) < 40 and m[1] @ o[1] > 0.8 for o in g)), None)
        (home.append(m) if home else groups.append([m]))
    for g in groups:
        way = unit(np.mean([m[1] for m in g], axis=0))
        across, here = left(way), np.mean([m[0] for m in g], axis=0)
        reach = [(m[0] - here) @ across for m in g]
        yield here + way * max(float((m[0] - here) @ way) for m in g), way, max(reach) + WIDE, min(reach) - WIDE, min(m[2] for m in g)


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
            beside = np.array([p + across * (a + 3), p + across * (b - 3)])
            top, land = rail - SLOPE * v + ROOF, ground(*beside.T)
            sections.append([*edges.ravel().round(2).tolist(), round(float(top), 2), round(float(min(land.min(), top) - 1.5), 2)])
            if v >= INSIDE and top < land.max() + 0.05:
                break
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
    for g in getattr(shapely.line_merge(edges) if edges.geom_type == "MultiLineString" else edges, "geoms", [edges]):
        if g.length < 3:
            continue
        p = shapely.get_coordinates(g.simplify(0.1).segmentize(8))
        d = left(unit(np.gradient(p, axis=0)))
        top = rail_at(p) + WALL
        foot = np.min([ground(*(p + d * o).T) for o in (-0.5, 0, 0.5)], axis=0) - 0.4
        out.append(np.column_stack([p, np.minimum(foot, top - 0.2), top]).round(2).tolist())
    return out
