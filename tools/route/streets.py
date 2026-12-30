"""Streets, driveways and paths beside the line, for the ground to be painted with, and the markings
on them. Coordinates as in build.py."""

import numpy as np
from shapely import LineString, Point, STRtree, box, unary_union

LANE = 3.4
ROAD, SERVICE, PATH = 0, 1, 2  # with kerbs, without, and for walking
# Without a lane count: lanes, and space beside the lanes, m. Parked cars stand in the wide ones.
CLASS = {"motorway": (3, 5), "trunk": (2, 3), "primary": (2, 2.5), "secondary": (2, 2.5), "tertiary": (2, 3.5),
         "unclassified": (2, 3), "residential": (2, 3.4), "living_street": (2, 0), "road": (2, 1),
         "motorway_link": (1, 3), "trunk_link": (1, 3), "primary_link": (1, 2.5), "secondary_link": (1, 2.5), "tertiary_link": (1, 2.5)}
NARROW = {"driveway": 3.2, "parking_aisle": 6.0, "alley": 4.5, "drive-through": 3.5}
WALK = {"footway": 1.8, "path": 1.8, "cycleway": 3.0, "pedestrian": 4.0, "track": 3.0}
MARKED = {"motorway", "trunk", "primary", "secondary", "tertiary", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"}
SHORTEST = 8.0  # of a marked stretch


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


def streets(ways, geometry, rails, decks, platforms, crossings):
    """Ways to paint as [kind, width, line], markings as [lanes, one way, edge lines, line], and
    crosswalks as [line], all on the ground."""
    known = []
    for w in ways:
        if w["type"] == "way" and (s := shape(w["tags"])) and len(w["geometry"]) > 1:
            known.append((w, LineString(geometry(w)), *s))
    # Trains and platforms keep their own ground, except where the street passes below a rail bridge.
    keep = unary_union([line.buffer(5.5) for line in rails]).difference(unary_union(decks).buffer(6))
    keep = unary_union([keep, *platforms])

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
        painted += [(kind, width, p) for p in parts(line.difference(keep))]
    stripes = STRtree(stripes)
    own = unary_union([c.buffer(1) for c in crossings])
    for i, (w, line, kind, width, lanes) in enumerate(known):
        t = w["tags"]
        if kind != ROAD or not (t["highway"] in MARKED or (t["highway"] == "unclassified" and "lanes" in t)):
            continue
        # No lines across a junction with another street.
        gaps = [own]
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


def ground(painted):
    """Where nothing can grow."""
    return [p.buffer(w / 2 + 0.5) for k, w, p in painted if k != PATH]


def by_square(painted, marks, walks, size, wanted):
    """The part of each that a square needs. Painted ways reach a little past its edge, so that the paint
    joins up. In whole decimetres from the south-west corner of the square."""
    out = {k: {"streets": [], "marks": [], "walks": []} for k in wanted}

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
    return out
