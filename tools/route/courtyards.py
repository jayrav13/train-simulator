"""Buildings that the map draws as a relation: outlines in any number of ways, and the courtyards inside them.

`pieces` needs nothing but Python, so that its test runs everywhere. `apart` works on shapes in metres."""

ROOM = 0.5  # left free beside a street that passes through, m
SMALL = 20  # what is left of a building beside others and streets is none below this, m2


def rings(ways):
    """Closed outlines from ways in any order, each drawn in either direction. Ways that do not close are left out."""
    ways, closed = [list(w) for w in ways if len(w) > 1], []
    while ways:
        ring = ways.pop(0)
        while ring[0] != ring[-1]:
            k = next((k for k, w in enumerate(ways) if ring[-1] in (w[0], w[-1])), None)
            if k is None:
                break
            more = ways.pop(k)
            ring += more[1:] if more[0] == ring[-1] else more[-2::-1]
        if ring[0] == ring[-1] and len(ring) > 3:
            closed.append(ring)
    return closed


def inside(p, ring):
    """Whether a point lies in a closed outline."""
    x, y = p
    odd = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            odd = not odd
    return odd


def within(ring, other):
    """Whether one outline lies in another that it does not cross. Corners may be shared, so the most of them decide."""
    middles = [((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) for a, b in zip(ring, ring[1:])]
    return 2 * sum(inside(p, other) for p in middles) > len(middles)


def pieces(relation, buildings):
    """The parts of a relation as (outline, courtyards), each a list of (latitude, longitude), and the courtyards of outlines that are
    there already, by the id of their way. `buildings` are the ids of ways that are buildings themselves."""
    if relation["tags"].get("type") != "multipolygon":
        return [], {}  # a `site` or a `building` only names what belongs together: its parts are buildings of their own
    drawn, known = {"outer": [], "inner": []}, {}
    for m in relation["members"]:
        role = m["role"] or "outer"
        if m["type"] != "way" or "geometry" not in m or role not in drawn:
            continue
        line = [(p["lat"], p["lon"]) for p in m["geometry"]]
        if role == "outer" and m["ref"] in buildings:
            known[m["ref"]] = line
        else:
            drawn[role].append(line)
    outer, inner = rings(drawn["outer"]), rings(drawn["inner"])
    courts = lambda o: [i for i in inner if within(i, o)]
    return [(o, courts(o)) for o in outer], {k: courts(o) for k, line in known.items() for o in rings([line]) if courts(o)}


def apart(shape, others, roads):
    """What of a building is not there yet, as polygons. `others` are the buildings near it, `roads` the (line, width) of streets
    on the ground. Nothing if most of it is there already, drawn by somebody a second time."""
    import shapely
    from shapely.ops import linemerge, unary_union
    # A street that only leads in, as to a garage below, ends behind the wall. One that comes out again needs a gap.
    through = []
    for width in {w for _, w in roads}:
        inner = unary_union([line for line, w in roads if w == width]).intersection(shape)
        merged = linemerge(inner) if inner.geom_type == "MultiLineString" else inner
        through += [(part, width) for part in getattr(merged, "geoms", [merged]) if part.length > 3 and all(shape.boundary.distance(end) < 0.1 for end in part.boundary.geoms)]
    there = unary_union([o for o in others if o.intersection(shape).area > 1])
    if there.intersection(shape).area > 0.5 * shape.area:
        return []
    gone = unary_union([there, *(line.buffer(width / 2 + ROOM, cap_style="square") for line, width in through)])
    left = shape
    if gone.intersection(shape).area > 0:
        left = shape.difference(gone)
        # Slivers stay beside outlines that were not drawn along the same wall. Walls as thin elsewhere are the map's own.
        thin = left.difference(left.buffer(-0.3, join_style="mitre").buffer(0.3, join_style="mitre")).intersection(gone.buffer(1))
        left = left.difference(unary_union([p for p in getattr(thin, "geoms", [thin]) if p.area > 0.01]))
    parts = getattr(left, "geoms", [left])
    return [shapely.make_valid(p) for p in parts if p.geom_type == "Polygon" and p.area > SMALL]
