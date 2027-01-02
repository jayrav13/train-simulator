"""Streets, driveways and paths beside the line, for the ground to be painted with, and the markings
on them. Coordinates as in build.py."""

import numpy as np
import shapely
from shapely import LineString, Point, STRtree, box, get_num_coordinates, intersects, points, polygons, prepare, unary_union

LANE = 3.4
ROAD, SERVICE, PATH, BARE = 0, 1, 2, 3  # with kerbs, without, for walking, and where nothing is painted
# Without a lane count: lanes, and space beside the lanes, m. Parked cars stand in the wide ones.
CLASS = {"motorway": (3, 5), "trunk": (2, 3), "primary": (2, 2.5), "secondary": (2, 2.5), "tertiary": (2, 3.5),
         "unclassified": (2, 3), "residential": (2, 3.4), "living_street": (2, 0), "road": (2, 1),
         "motorway_link": (1, 3), "trunk_link": (1, 3), "primary_link": (1, 2.5), "secondary_link": (1, 2.5), "tertiary_link": (1, 2.5)}
NARROW = {"driveway": 3.2, "parking_aisle": 6.0, "alley": 4.5, "drive-through": 3.5}
WALK = {"footway": 1.8, "path": 1.8, "cycleway": 3.0, "pedestrian": 4.0, "track": 3.0}
MARKED = {"motorway", "trunk", "primary", "secondary", "tertiary", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
MEDIAN = 4.0  # the halves of a divided road are paved together where no more than this lies between them, m
SHORTEST = 8.0  # of a marked stretch
BAY = 2.7  # width of a parking bay, m
DEEP = 5.5  # and its depth
BANK = 0.14  # no car park is steeper than this, as a part of its length or width
DITCH = 0.22  # and nowhere in it is the land steeper than this, or a car hangs over the edge of a ditch
FROM_LANE = NARROW["parking_aisle"] / 2 + DEEP / 2  # middle of the lane to the middle of a bay
PARKING = {"residential", "unclassified", "tertiary", "living_street"}  # streets with cars along them
CLIMB, TILT = 0.5, 0.7  # a path is not painted where the land is steeper than this along it and across it
FROM_KERB = 1.2  # to the middle of a parked car, m
ROW = 10  # bays kept together at most, so that each row lies in one square, more or less


def shape(t):
    """Kind, width and lanes of a way, or None if it is not on the ground."""
    h = t["highway"]
    if t.get("bridge", "no") != "no" or t.get("tunnel", "no") != "no" or t.get("indoor", "no") != "no" \
            or t.get("area") == "yes" or t.get("layer", "0") > "0" or t.get("covered") == "yes":
        return None
    if h in WALK:
        return PATH, WALK[h], 0
    if h == "service":
        return SERVICE, NARROW.get(t.get("service"), 5.5), 0
    if h not in CLASS:
        return None
    lanes, beside = CLASS[h]
    # An ordinary street in Trenton is mapped with 25 lanes, so larger numbers are not believed.
    lanes = int(t["lanes"]) if t.get("lanes", "") in tuple("12345678") else 1 if t.get("oneway") == "yes" and lanes == 2 else lanes
    return ROAD, max(lanes, 1) * LANE + beside, max(lanes, 1)


def parts(g):
    return [p for p in getattr(g, "geoms", [g]) if p.geom_type == "LineString" and p.length > 0.5]


def streets(ways, geometry, rails, decks, platforms, crossings, lifted, all_ways, ground):
    """Ways to paint as [kind, width, line], markings as [lanes, one way, edge lines, line], and
    crosswalks as [line], all on the ground. `lifted` has the outlines of bridges that are longer than on the map, by the
    way that they carry there, which is then not on the ground. `all_ways` are those of the whole region, when `ways` are only those
    near a place: medians come in an order that depends on all of them. `ground` gives the heights of the land as it is drawn."""
    known = []
    for w in ways:
        if w["type"] == "way" and (s := shape(w["tags"])) and len(w["geometry"]) > 1:
            known.append((w, LineString(geometry(w)), *s))
    # Trains and platforms keep their own ground, except where the street passes below a rail bridge.
    keep = unary_union([line.buffer(5.5) for line in rails]).difference(unary_union(decks).buffer(6))
    keep = unary_union([keep, *platforms])
    pavements = unary_union([p.buffer(4) for some in lifted.values() for p in some])
    lifted = {i: unary_union(some) for i, some in lifted.items()}

    arms = {}
    for i, (w, line, kind, width, _) in enumerate(known):
        if kind != ROAD:
            continue
        for k, n in enumerate(w["nodes"]):
            arms.setdefault(n, []).extend([i] * (1 if k in (0, len(w["nodes"]) - 1) else 2))
    painted, marks, walks = [], [], []
    roads = [line.buffer(width / 2, cap_style="flat") for _, line, kind, width, _ in known if kind == ROAD]
    index = [i for i, k in enumerate(known) if k[2] == ROAD]
    tree = STRtree(roads)
    stripes = []
    for w, line, kind, width, _ in known:
        t = w["tags"]
        if kind == PATH and t.get("footway") == "crossing":
            if t.get("crossing") == "unmarked" or t.get("crossing:markings") == "no":
                continue
            under = unary_union([roads[i] for i in tree.query(line, predicate="intersects")])
            for p in parts(line.intersection(under).difference(keep)):
                if p.length > 4:
                    walks.append(p)
                    stripes.append(p.buffer(2.6, cap_style="flat"))
            continue
        line = line.difference(pavements) if kind == PATH else line.difference(lifted.get(w["id"], Point()))
        painted += [(kind, width, p) for p in parts(line.difference(keep))]
    long = sum(p.length for k, _, p in painted if k == PATH)
    painted = [(k, w, q) for k, w, p in painted for q in (walkable(p, w, ground) if k == PATH else [p])]
    print(f"{long - sum(p.length for k, _, p in painted if k == PATH):.0f} m of {long / 1000:.0f} km of paths left out on sheer banks and along walls")
    between = medians(all_ways, geometry)
    for line, width, both in between:
        for i in both:
            line = line.difference(lifted.get(i, Point()))
        painted += [(ROAD, width, p) for p in parts(line.difference(keep)) if p.length > SHORTEST]
    print(f"{len(between)} medians of divided roads paved, {sum(line.length for line, *_ in between) / 1000:.1f} km")
    stripes = STRtree(stripes)
    own = unary_union([c.buffer(1) for c in crossings])
    own = STRtree(list(getattr(own, "geoms", [own])))
    for i, (w, line, kind, width, lanes) in enumerate(known):
        t = w["tags"]
        if kind != ROAD or not (t["highway"] in MARKED or (t["highway"] == "unclassified" and "lanes" in t)):
            continue
        # No lines across a junction with another street.
        gaps = [*own.geometries[np.sort(own.query(line))], lifted.get(w["id"], Point())]
        for n, g in zip(w["nodes"], line.coords):
            if len(arms[n]) > 2:
                gaps.append(Point(g).buffer(max([known[j][3] / 2 for j in arms[n] if j != i], default=0) + 3.5))
        # Nor where it runs over another, as at a fork.
        middle = unary_union([roads[j] for j in tree.query(line, predicate="intersects") if index[j] != i])
        gaps.append(middle.buffer(width * 0.3))
        gaps += [stripes.geometries[j] for j in stripes.query(line, predicate="intersects")]
        fast = t["highway"].startswith(("motorway", "trunk"))
        marks += [(lanes, int(t.get("oneway") == "yes" or t["highway"] == "motorway"), int(fast), p)
                  for p in parts(line.difference(unary_union(gaps)).difference(keep)) if p.length > SHORTEST]
    return painted, marks, walks


def walkable(line, width, ground):
    """The parts of a path without those where it would run straight down a bank or lie half on a wall: nobody walks there, and its kerb would go up and down
    with the grid of the ground (South San Francisco, #318). The map has it a step further from the edge than the land does."""
    at = np.linspace(0, line.length, int(line.length) + 2)
    p = shapely.get_coordinates(shapely.line_interpolate_point(line, at))
    along = np.gradient(p, axis=0)
    side = np.column_stack([-along[:, 1], along[:, 0]]) / np.maximum(np.hypot(*along.T), 1e-6)[:, None] * (width / 2 + 0.2)
    z = ground(*np.vstack([p - side, p, p + side]).T).reshape(3, -1)
    steep = (np.abs(np.gradient(z[1], at)) > CLIMB) | (np.abs(np.diff(z, axis=0)).max(0) > TILT * (width / 2 + 0.2))
    if not steep.any():
        return [line]
    bad = unary_union(points(p[steep]).tolist()).buffer(1.5)
    return [q for q in parts(line.difference(bad)) if q.length > 4]


def medians(ways, geometry):
    """Between the halves of a divided road, mapped as two one-way ones, a strip of changing width would be left bare. A
    narrow one is paved: lines halfway between the two, each with its width and the ways it lies between."""
    halves = [(w, LineString(geometry(w)), s[1]) for w in ways if w["type"] == "way" and w["tags"].get("oneway") == "yes" and w["tags"].get("name") and len(w["geometry"]) > 1
              and not w["tags"]["highway"].endswith("_link") and (s := shape(w["tags"])) and s[0] == ROAD]
    tree, out = STRtree([line for _, line, _ in halves]), []
    for i, (w, line, width) in enumerate(halves):
        at = np.arange(0, line.length, 4.0)
        p = np.array([line.interpolate(v).coords[0] for v in at])
        for j in tree.query(line.buffer(width + MEDIAN + 6), predicate="intersects"):
            o, other, wide = halves[j]
            if j <= i or o["tags"]["name"] != w["tags"]["name"] or len(at) < 3:
                continue
            v = shapely.line_locate_point(other, shapely.points(p))
            q = shapely.get_coordinates(shapely.line_interpolate_point(other, v))
            ahead = shapely.get_coordinates(shapely.line_interpolate_point(other, np.minimum(v + 2, other.length))) - shapely.get_coordinates(shapely.line_interpolate_point(other, np.maximum(v - 2, 0)))
            gap = np.hypot(*(p - q).T) - (width + wide) / 2
            good = (gap > 0) & (gap < MEDIAN) & (v > 0) & (v < other.length) & ((ahead * np.gradient(p, axis=0)).sum(1) < 0)
            for a, b in np.flatnonzero(np.diff(np.concatenate([[0], good, [0]]))).reshape(-1, 2):
                if b - a > 2:
                    out.append((LineString((p[a:b] + q[a:b]) / 2).simplify(0.1), float(gap[a:b].max()) + 1.5, (w["id"], o["id"])))
    return out


def ground(painted):
    """Where nothing can grow."""
    return [p.buffer(w / 2 + 0.5) for k, w, p in painted if k != PATH]


def bays(ways, geometry, near, solid, trees, ground):
    """Rows of parking bays along the driving lanes of car parks, which are what the map has of most of them. Each is
    a line through the middle of its bays, with the lane on its left. `near` is where they are wanted, `solid` what
    they keep clear of, and a tree stands on an island between bays. None are on a bank: `ground` gives heights."""
    # The few shapes that follow the whole line are slow to compare one by one, so they are prepared for it.
    whole = [g for g in solid if get_num_coordinates(g) > 500]
    for g in [near, *whole]:
        prepare(g)
    lanes, others = [], [g for g in solid if get_num_coordinates(g) <= 500]
    for w in ways:
        if w["type"] != "way" or not (s := shape(w["tags"])) or len(w["geometry"]) < 2:
            continue
        line = LineString(geometry(w))
        if not line.intersects(near):
            continue
        others.append(line.buffer(s[1] / 2 - 0.1, cap_style="flat"))
        if w["tags"].get("service") == "parking_aisle":
            lanes.append(line.simplify(0.5))
    found = []  # row, number in it, middle, direction along the row
    for line in lanes:
        p = np.array(line.coords)
        for a, b in zip(p, p[1:]):
            long = np.hypot(*(b - a))
            n = int(long // BAY)
            if n < 2:
                continue
            for along, start in (((b - a) / long, a), ((a - b) / long, b)):
                # The lane is on the left, so the bays are on its right.
                right = np.array([along[1], -along[0]])
                first = start + along * (long - n * BAY) / 2 + right * FROM_LANE
                row = len(found) and found[-1][0] + 1
                found += [(row, k, *(first + along * BAY * (k + 0.5)), *along) for k in range(n)]
    if not found:
        return []
    f = np.array(found)
    middle, along = f[:, 2:4], f[:, 4:6]
    right = np.column_stack([along[:, 1], -along[:, 0]])
    corners = np.stack([middle + along * u * (BAY / 2 - 0.1) + right * v * (DEEP / 2 - 0.1) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1)
    outlines = polygons(corners)
    good = intersects(near, outlines)
    for g in whole:
        good &= ~intersects(g, outlines)
    good[np.unique(STRtree(others).query(outlines, predicate="intersects")[0])] = False
    if len(trees):
        good[np.unique(STRtree(points(trees)).query(outlines, predicate="dwithin", distance=0.5)[0])] = False
    at = np.flatnonzero(good)
    if len(at):
        # Along and across each bay, and a little past its ends, as the land is drawn in triangles that begin a slope early
        u, v = np.array([-1, 0, 1]) * (BAY / 2 - 0.1), np.linspace(-1, 1, 7) * (DEEP / 2 + 0.7)
        p = middle[at, None, None] + along[at, None, None] * u[:, None, None] + right[at, None, None] * v[:, None]
        z = ground(*p.reshape(-1, 2).T).reshape(-1, len(u), len(v))
        # From one end of a car to the other, from one side to the other, and the edge of a ditch or bank below a part of it
        long, wide = np.abs(z[:, :, -1] - z[:, :, 0]).max(1) / np.ptp(v), np.abs(z[:, -1] - z[:, 0]).max(1) / np.ptp(u)
        edge = np.maximum(np.abs(np.diff(z, axis=2)).max((1, 2)) / (v[1] - v[0]), np.abs(np.diff(z, axis=1)).max((1, 2)) / (u[1] - u[0]))
        steep = (np.maximum(long, wide) > BANK) | (edge > DITCH)
        print(f"{steep.sum()} of {len(at)} parking bays left out on banks")
        good[at[steep]] = False
    # Where lanes run close together, their bays would lie over each other: the first keeps its place.
    clash = {}
    for i, j in STRtree(outlines).query(outlines, predicate="intersects").T:
        if i > j and good[i] and good[j]:
            clash.setdefault(i, []).append(j)
    for i in sorted(clash):
        good[i] = not any(good[j] for j in clash[i])
    rows = []
    for i in np.flatnonzero(good):
        if rows and f[i, 0] == f[rows[-1][-1], 0] and i == rows[-1][-1] + 1 and len(rows[-1]) < ROW:
            rows[-1].append(i)
        else:
            rows.append([i])
    return [LineString([middle[r[0]] - along[r[0]] * BAY / 2, middle[r[-1]] + along[r[-1]] * BAY / 2]) for r in rows if len(r) > 1]


def kerbs(ways, geometry, near, solid, walks):
    """Where cars stand along ordinary streets: lines through the middle of the cars, in the direction they face. The map
    seldom says where parking is allowed, so it is taken to be, unless it says no."""
    known = [(w, LineString(geometry(w)), *s) for w in ways
             if w["type"] == "way" and (s := shape(w["tags"])) and s[0] != PATH and len(w["geometry"]) > 1]
    # A street keeps its corners clear, a driveway only its own width.
    clear = [line.buffer(width / 2 + (6 if kind == ROAD else 1), cap_style="flat") for _, line, kind, width, _ in known]
    clear += [g.buffer(0.5) for g in solid] + [p.buffer(7, cap_style="flat") for p in walks]
    tree, found = STRtree(clear), []
    for i, (w, line, kind, width, lanes) in enumerate(known):
        t = w["tags"]
        if kind != ROAD or t["highway"] not in PARKING or lanes > 2 or not line.intersects(near):
            continue
        both = t.get("oneway") != "yes" or lanes > 1
        for side in ("right", "left") if both else ("right",):
            if t.get(f"parking:{side}", t.get("parking:both")) == "no":
                continue
            p = line.simplify(0.3).offset_curve((width / 2 - FROM_KERB) * (1 if side == "left" else -1))
            if side == "left" and t.get("oneway") != "yes":
                p = p.reverse()
            if p.is_empty or not p.intersects(near):
                continue
            taken = [clear[j] for j in tree.query(p, predicate="intersects") if j != i]
            found += [q for q in parts(p.intersection(near).difference(unary_union(taken))) if q.length > 7]
    return found


def by_square(painted, marks, walks, rows, kerbs, size, wanted):
    """The part of each that a square needs. Painted ways reach a little past its edge, so that the paint
    joins up. In whole decimetres from the south-west corner of the square."""
    out = {k: {"streets": [], "marks": [], "walks": [], "rows": [], "kerbs": []} for k in wanted}

    def share(kind, line, about, margin):
        a = np.floor((np.array(line.bounds) + [-margin, -margin, margin, margin]) / size).astype(int)
        for kx in range(a[0], a[2] + 1):
            for ky in range(a[1], a[3] + 1):
                if (kx, ky) not in out:
                    continue
                corner = np.array([kx, ky]) * size
                area = box(*(corner - margin), *(corner + size + margin))
                for p in parts(line.intersection(area)):
                    xy = np.round((np.array(p.simplify(0.1).coords) - corner) * 10).astype(int)
                    out[kx, ky][kind].append([*about, *xy.ravel().tolist()])

    for k, w, p in painted:
        share("streets", p, [k, round(w * 10)], w / 2 + 4)
    for n, one, edge, p in marks:
        share("marks", p, [n, one, edge], 0)
    for p in walks:
        share("walks", p, [], 0)
    for p in kerbs:
        share("kerbs", p, [], 0)
    for p in rows:
        k = tuple(np.floor(np.array(p.interpolate(0.5, normalized=True).coords[0]) / size).astype(int).tolist())
        if k in out:
            out[k]["rows"].append(np.round((np.array(p.coords) - np.array(k) * size) * 10).astype(int).ravel().tolist())
    return out
