"""Things that stand beside, over and under the line: bridges, overhead line supports,
fences, trees and platform details. Coordinates as in build.py; heights are absolute."""

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from shapely import LineString, Point, Polygon, STRtree, box, points, unary_union
from shapely.affinity import rotate, translate

from config import CACHE

ROAD_DEPTH = 1.1  # road deck thickness
RAIL_DEPTH = 1.3
DECK = 0.85  # rail bridge deck below the rail top
SPAN = 24.0  # longest road span wanted between supports
RAMP = 0.07  # steepest approach added where a deck had to be raised
LANE = 3.5
SUPPORT = 80.0  # overhead line support spacing
TREE_REACH = 350.0
TREE_CLEAR = 13.5  # no trunks closer to a track than this
FENCE = 12.3  # from the nearest track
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


def rail_bridges(tracks, dem, step, directions):
    decks, blocks = [], []
    # Girders stand outside the outermost tracks.
    outer = {directions["north"]: [0, 1], directions["south"]: [1, 0]}
    for ref, t in tracks.items():
        s = np.arange(len(t["q"])) * step
        for a, b in t["spans"]:
            a, b = max(a, 0), min(b, s[-1])
            if b - a < 5:
                continue
            at = np.linspace(a, b, int(np.ceil((b - a) / step)) + 1)
            xy = np.column_stack([np.interp(at, s, t["q"][:, k]) for k in (0, 1)])
            z = np.interp(at, s, t["z"])
            low = dem(xy[:, 0], xy[:, 1])
            if (z - low).max() < 2:
                continue  # a culvert
            decks.append(slab(xy, z - DECK, 2.15, "rail", RAIL_DEPTH, walls=outer.get(ref, [0, 0])))
            d = unit(np.gradient(xy, axis=0))
            under = z - DECK - RAIL_DEPTH + 0.05
            for i in (0, -1):
                blocks.append(block(*xy[i], d[i], 4.3, 1.2, low.min() - 1, under[i]))
            n = int((b - a) // 22) if b - a < 30 else round((b - a) / 18)
            for k in range(1, n):
                i = round(k * (len(at) - 1) / n)
                if z[i] - low[i] > 3:
                    blocks.append(block(*xy[i], d[i], 3.6, 1.2, low[i] - 1, under[i]))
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


def road_bridges(osm, geometry, lines, tree, rail_z, dem, clear, overpasses):
    decks, blocks, taken = [], [], []
    tracks = unary_union(lines)
    ways = [e for e in osm if e["type"] == "way" and "highway" in e["tags"] and e["tags"].get("bridge", "no") != "no"]
    foot = {"footway", "path", "cycleway", "steps"}
    roads = join_ways([w for w in ways if w["tags"]["highway"] not in foot])
    paths = join_ways([w for w in ways if w["tags"]["highway"] in foot])
    for w in roads + paths:
        g = geometry(w)
        line = LineString(g)
        t = w["tags"]
        name = t.get("name", w["id"])
        if not line.intersects(tracks):
            continue
        if t["highway"] in foot and (line.length < 22 or line.intersects(overpasses)
                                     or any(line.distance(o) < 14 for o in taken)):
            continue  # stairs, a corridor inside a station, or the pavement of a road bridge
        width, lanes = road_width(t)
        xy, at = resample(g, 6)
        near, i = tree.query(np.array(line.intersection(tracks).centroid.coords[0]))
        met = line.intersection(tracks)
        met = [np.array(m.coords[0]) for m in getattr(met, "geoms", [met]) if m.geom_type == "Point"]
        need = max([rail_z[i], *(rail_z[tree.query(m)[1]] for m in met)]) + clear + ROAD_DEPTH
        out = [unit(xy[0] - xy[1]), unit(xy[-1] - xy[-2])]
        # Bare-earth heights just beyond each end, where the road is back on the ground.
        reach = np.arange(0, 9, 2.0)
        ends = [max(dem(*(xy[k] + out[k][None] * reach[:, None]).T)) for k in (0, -1)]
        tops = [max(e, need) for e in ends]
        z = np.interp(at, [0, at[-1]], tops)
        kind = "foot" if t["highway"] in foot else "road"
        decks.append(slab(xy, z, width / 2, kind, ROAD_DEPTH, lanes=lanes, oneway=t.get("oneway") == "yes"))
        taken.append(line)
        for k in (0, -1):
            gap, far = tops[k] - ends[k], np.arange(0, 130, 5.0)
            wall = block(*(xy[k] - out[k] * 0.5), out[k], width, 1.0, ends[k] - 9, tops[k] - ROAD_DEPTH + 0.05)
            if footprint(wall).distance(tracks) < 2.7:
                print(f"{name}: no end wall beside the track, as the bridge goes on there")
                continue
            blocks.append(wall)
            if gap > 0.3 and kind == "road":
                # Bring the raised road back down to the ground on a filled ramp.
                p = xy[k] + out[k] * far[:, None]
                h = tops[k] - RAMP * far
                on = np.nonzero(h <= dem(*p.T) + 0.05)[0]
                n = int(on[0]) + 1 if len(on) else len(far)
                decks.append(slab(p[:n], h[:n], width / 2, "ramp", 9.0, lanes=lanes, oneway=t.get("oneway") == "yes"))
        last, v = 0.0, 0.0
        choice = None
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
            b = block(*p, left(along), (width - 1) / max(abs(turn(d, along)), 0.45), 1.0, ground - 1.5, top)
            if top - ground > 2.5 and footprint(b).distance(tracks) > 2.7:
                choice = (v, b)
            if v - last >= SPAN and choice and choice[0] > last + 6:
                blocks.append(choice[1])
                last, choice = choice[0], None
        print(f"road bridge: {name}, {line.length:.0f} m, deck {tops[0] - rail_z[i]:.1f} m above the rail"
              f"{', raised' if max(np.array(tops) - ends) > 0.3 else ''}")
    return decks, blocks


def crossings(osm, geometry, mains, lines, tree, rail_z, ground):
    """Roads and paths that cross the rails on the level: a strip at rail height over all the
    tracks, then down to the ground on each side."""
    points_at = {e["id"] for e in osm if e["type"] == "node" and "crossing" in e["tags"].get("railway", "")}
    tracks, everything = unary_union(mains), unary_union(lines)
    found = []
    for w in osm:
        t = w["tags"]
        if w["type"] != "way" or "highway" not in t or t.get("bridge", "no") != "no" or t.get("tunnel", "no") != "no":
            continue
        line = LineString(geometry(w))
        if not points_at & set(w["nodes"]) or not line.intersects(tracks):
            continue
        middle = np.array(line.intersection(tracks).centroid.coords[0])
        if any(np.hypot(*(np.array(x.coords[k]) - middle)) < 40 for x in mains for k in (0, -1)):
            continue  # where the modelled tracks begin or end
        v = line.project(Point(middle))
        d = unit(np.array(line.interpolate(v + 2).coords[0]) - np.array(line.interpolate(max(v - 2, 0)).coords[0]))
        foot = t["highway"] in {"footway", "path", "cycleway", "steps", "pedestrian"}
        width, lanes = road_width(t)
        found.append((not foot, width, lanes, middle, d, t))
    found.sort(key=lambda f: (-f[0], -f[1]))
    out, taken = [], []
    for road, width, lanes, middle, d, t in found:
        # As far as rails go on, sideways along the road.
        cut = everything.intersection(LineString([middle - d * 45, middle + d * 45]))
        o = sorted((np.array(p.coords[0]) - middle) @ d for p in getattr(cut, "geoms", [cut]) if p.geom_type == "Point")
        if not o:
            continue
        # Level until well clear of the rails, which takes longer where the road crosses them at a slant.
        clear = lambda v, way: next((v + way * k for k in np.arange(3.2, 20, 0.4) if everything.distance(Point(middle + d * (v + way * k))) > 3), v + way * 3.2)
        a, b = clear(o[0], -1), clear(o[-1], 1)
        strip = LineString([middle + d * a, middle + d * b]).buffer(width / 2, cap_style="flat")
        if any(strip.intersection(x).area > 0.3 * strip.area for x in taken):
            continue  # the same road, mapped in pieces, or its pavement
        taken.append(strip)
        at = np.concatenate([np.arange(a - 14, a, 2.0), np.linspace(a, b, max(int((b - a) / 3), 1) + 1), np.arange(b + 2, b + 15, 2.0)])
        xy = middle + d * at[:, None]
        rail = rail_z[tree.query(xy)[1]] - 0.025
        off = np.clip(np.maximum(a - at, at - b) / 14, 0, 1)
        z = rail * (1 - off) + (ground(*xy.T) + 0.04) * off
        z = np.maximum(z, np.where(off > 0, ground(*xy.T) + 0.04, z))
        out.append(slab(xy, z, width / 2, "road" if road else "foot", 0.6, lanes=lanes, oneway=t.get("oneway") == "yes",
                        gates=[round(float(np.abs(at - v).argmin())) for v in (a, b)] if road else []))
        print(f"level crossing: {t.get('name', t['highway'])}, {width:.0f} m wide over {b - a:.0f} m")
    return out


def supports(ref, tracks, structures, solid, lines, step, reach):
    """Places for overhead line supports: [s, x, y, dx, dy, z, right pole, left pole, track offsets...].
    Offsets are metres to the left of the player track."""
    q, z = ref["q"], ref["z"]
    d = unit(np.gradient(q, axis=0))
    inside = STRtree(solid)
    all_lines = unary_union(lines)
    rows, last = [], -1e9
    for s in np.arange(20, (len(q) - 5) * step, SUPPORT):
        best = None
        for shift in sorted(np.arange(-8, 9), key=abs):
            i = int(s / step) + int(shift)
            if not 1 <= i < len(q) - 1 or i * step < last + 35 or any(t["bridge"][min(i, len(t["bridge"]) - 1)] for t in tracks.values()):
                continue
            n = left(d[i])
            offsets = []
            for t in tracks.values():
                rel = t["q"][max(0, i - 25):i + 25] - q[i]
                k = np.abs(rel @ d[i]).argmin()
                offsets.append(float(rel[k] @ n))
            poles = []
            for side, edge in ((-1, min(offsets)), (1, max(offsets))):
                for out in np.arange(3.6, reach, 0.4):
                    o = edge + side * out
                    p = Point(q[i] + n * o).buffer(0.5)
                    if p.distance(all_lines) > 2.6 and not len(inside.query(p, "intersects")):
                        poles.append(o)
                        break
            if len(poles) < 2:
                continue
            span = LineString([q[i] + n * o for o in poles]).buffer(3)
            if span.intersects(structures):
                continue
            best = [i * step, *q[i], *d[i], z[i], *poles, *offsets]
            break
        if best is None:
            print(f"no room for an overhead line support near {s:.0f} m")
            continue
        last = best[0]
        rows.append([round(float(v), 3) for v in best])
    return rows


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


def fences(lines, solid, bridges, ground):
    edge = unary_union([x.buffer(FENCE) for x in lines]).simplify(0.3)
    ends = unary_union([Point(x.coords[i]).buffer(30) for x in lines for i in (0, -1)])
    path = edge.exterior.difference(unary_union([*[s.buffer(1.5) for s in solid if s.distance(edge.exterior) < 2],
                                                 *[b.buffer(3) for b in bridges], ends]))
    out = []
    for g in getattr(path, "geoms", [path]):
        if g.length < 12:
            continue
        xy, _ = resample(np.array(g.coords), 6)
        out.append(np.column_stack([xy, ground(*xy.T)]).round(2).tolist())
    return out


WIDEST = 10.5  # platform with a canopy, m


def platform(shape, lines, stations, ref):
    """Trim a platform to clear the trains, and describe it for the scenery."""
    shape = shape.difference(unary_union([x.buffer(PLATFORM_GAP) for x in lines])).buffer(0)
    shape = max(getattr(shape, "geoms", [shape]), key=lambda g: g.area)
    strip = shape.difference(shape.buffer(-0.7)).intersection(unary_union([x.buffer(4) for x in lines]))
    # Follow the platform along its nearest track, measuring its width.
    line = min(lines, key=shape.distance)
    s = [line.project(Point(c)) for c in shape.exterior.coords]
    axis = []
    for v in np.arange(min(s) + 2, max(s) - 1, 4):
        p, p2 = (np.array(line.interpolate(v + k).coords[0]) for k in (0, 1))
        n = left(unit(p2 - p))
        cut = LineString([p - n * 40, p + n * 40]).intersection(shape)
        cut = max(getattr(cut, "geoms", [cut]), key=lambda g: g.length, default=None)
        if cut is None or cut.length < 1:
            continue
        c, wide = np.array(cut.interpolate(0.5, normalized=True).coords[0]), cut.length
        if wide > WIDEST:
            # Furnish only the strip beside the track of a platform as wide as a square.
            edge = min((np.array(e) for e in (cut.coords[0], cut.coords[-1])), key=lambda e: np.hypot(*(e - p)))
            c, wide = edge + unit(c - edge) * WIDEST / 2, WIDEST
        # Positive when the nearest track is on the left of the direction of travel along the axis.
        axis.append([*c.round(2).tolist(), round(wide, 2), 1 if (p - c) @ n > 0 else -1])
    where = np.mean([ref.project(Point(c)) for c in shape.exterior.coords])
    name = min(stations, key=lambda st: abs(st["s"] - where))["name"]
    parts = [g for g in getattr(strip, "geoms", [strip]) if g.geom_type == "Polygon" and g.area > 0.5]
    # The strip can be a ring; cut it so that outlines describe it fully.
    simple = []
    for g in parts:
        if not g.interiors:
            simple.append(g)
            continue
        x0, y0, x1, y1 = g.bounds
        for half in (box(x0, y0, (x0 + x1) / 2, y1), box((x0 + x1) / 2, y0, x1, y1)):
            cut = g.intersection(half)
            simple += [c for c in getattr(cut, "geoms", [cut]) if c.geom_type == "Polygon"]
    return shape, {"name": name, "axis": axis,
                   "strip": [np.array(g.exterior.coords)[:-1].round(2).tolist() for g in simple if g.area > 0.3]}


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
        mask = canopy(a[..., 0], a[..., 1])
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


def house_roof(p):
    """Ridge line for a simple house: centre, long direction, length and width, or None for a flat roof."""
    rect = p.minimum_rotated_rectangle
    if rect.geom_type != "Polygon" or p.area / rect.area < 0.72:
        return None
    c = np.array(rect.exterior.coords)
    a, b = c[1] - c[0], c[2] - c[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    length, width = np.hypot(*a), np.hypot(*b)
    if width < 4 or width > 16 or length / width > 2.6:
        return None  # row houses here mostly have flat roofs
    d = a / length
    return [round(float(v), 3) for v in (*np.array(rect.centroid.coords[0]), *d, length, width)]
