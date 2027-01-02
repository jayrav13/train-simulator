"""What stands on and beside the platforms of stations: roofs, shelters, stairs, ramps, railings, lamps and
benches. Roofs, shelters and ways come from the map, and the rest is placed by rule around them. Coordinates as in build.py;
heights are absolute. Everything belongs to its platform, so that a station made by hand takes the place of it all."""

import numpy as np
import shapely
from shapely import LineString, Point, Polygon, STRtree, box, unary_union
from shapely.affinity import rotate, translate

from shapely.ops import substring

from scenery import PLATFORM_GAP, facing, left, levelled, number, raised, unit

ROOF_CLEAR = 2.25  # from the middle of a track to the edge of a roof over a platform, m
UNDER_ROOF = 3.4  # from a platform to the underside of a roof whose height the map does not give, m
ROOF_SPAN = (3.0, 4.6)  # and the least and most of one that it does
ROOF_THICK = 0.3
PIECE = 22.0  # longest straight piece of a roof along a curved platform, m
POST = 7.5  # about how far apart the posts of a roof are, m
SHELTER = 60.0  # a building on a platform is a shelter up to this area, m2
SHELTER_HIGH = 2.6
SLIM = 4  # what stands on a platform and is this many times as long as it is wide is a roof
HEADROOM = 2.1  # below a roof, over stairs that lead up through it, m
ON_GROUND = 1.8  # a shelter beside a platform has its floor at this height, unless the land is further down than this, m
GOING, RISER = 0.29, 0.17  # of a step, m
RAMP = 1 / 12  # slope
WELL = 0.85  # how much of the room between a platform and the land below it a stairwell is open, before it gets dark
BEHIND = 1.5  # no railing stands this close behind the top of a stair, m
DROP = 0.55  # a railing stands where it is at least this far down, m
RAIL_CLEAR = 2.2  # from the middle of a track to a railing, a stair or a shelter, m
LAMPS = 24.0
SHIFTS = (0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 3, -3)  # how far along a platform a shelter may move to where there is room, m
BENCHES = 30.0
PAST = 0.5  # a roof by rule ends this far behind a platform with a track on one side only, m
PASSAGE = (3.4, 1.9)  # how much of a platform beside a train buildings leave open: one that stands partly on it, and one that stands on it, m


def rectangle(x, y, angle, along, across):
    return translate(rotate(box(-along / 2, -across / 2, along / 2, across / 2), angle, origin=(0, 0), use_radians=True), x, y)


def turned(shape):
    """The smallest rectangle around a shape: middle, angle of its long side, length and width."""
    c = np.array(shape.minimum_rotated_rectangle.exterior.coords)
    a, b = c[1] - c[0], c[2] - c[1]
    if np.hypot(*a) < np.hypot(*b):
        a, b = b, a
    return *c[:4].mean(0), float(np.arctan2(a[1], a[0])), float(np.hypot(*a)), float(np.hypot(*b))


def station(tags):
    """Whether a building is that of a station."""
    return tags["building"] in ("train_station", "transportation") or "station" in (tags.get("public_transport"), tags.get("railway"))


def part(tags, shape, standing):
    """What a building on a platform really is: its `roof`, a `shelter`, the platform itself (`none`), or None for a building."""
    area = max(shape.area, 0.1)
    on = shape.intersection(standing).area / area
    levels = number(tags, "building:levels")
    if on > 0.4 and tags.get("indoor", "no") != "no":
        return "none"  # a room in a hall above
    if on > 0.4 and (tags["building"] == "roof" or raised(tags)):
        return "shelter" if tags.get("amenity") == "shelter" and area < 30 else "roof"
    if levels < 2 and area < SHELTER and ((tags.get("amenity") == "shelter" and shape.distance(standing) < 3) or (on > 0.3 and area < 30)):
        return "shelter"
    if on > 0.6:
        *_, length, width = turned(shape)
        if 0 < number(tags, "height") < 2.5:
            return "none"
        # The building of a station keeps its walls, also on a platform. One that is this long and slim is a roof with a wrong name.
        if levels < 2 and (length > SLIM * width or area > SHELTER and not station(tags)):
            return "roof"
    return None


def beside_trains(shape, standing, lines):
    """What is left of a building that the map has lying over a part of a platform, if the way along the trains is kept open, or None if
    nothing changes. Platforms drawn as a line on the map are made as wide as most, and run into such buildings."""
    over = shape.intersection(standing)
    if over.area < 0.5:
        return None
    # A waiting room on an island has less room around it than a building behind a platform.
    way = PASSAGE[over.area > 0.6 * shape.area]
    near = [x for x in lines if x.distance(shape) < 12]
    if not near:
        return None
    left = shape.difference(over.intersection(unary_union(near).buffer(PLATFORM_GAP + way))).buffer(-0.3, join_style="mitre").buffer(0.3, join_style="mitre").simplify(0.1)
    left = max(getattr(left, "geoms", [left]), key=lambda g: g.area)
    return left if left.geom_type == "Polygon" and 12 < left.area < shape.area - 0.5 else None


class Platform:
    """One platform with its own frame along the nearest track: `v` metres along, and `o` to the left of it."""

    def __init__(self, shape, name, lines, rail, high):
        self.shape, self.name, self.lines, self.rail, self.high = shape, name, lines, rail, high
        self.line = min(lines, key=shape.distance)
        at = shapely.line_locate_point(self.line, shapely.points(np.array(shape.exterior.coords)))
        self.start, self.end = float(at.min()), float(at.max())
        self.rails = unary_union([x for x in lines if x.distance(shape) < 60])
        self.taken = []  # outlines of what stands there
        self.walls = []  # those of buildings and poles on it or close by
        self.out = {}

    def level(self, p):
        """Top of the platform at places."""
        return self.rail(np.atleast_2d(p)) + self.high

    def frame(self, v):
        p, q = (np.array(self.line.interpolate(w).coords[0]) for w in (min(v, self.line.length - 0.5), min(v, self.line.length - 0.5) + 0.5))
        d = unit(q - p)
        return p, d, left(d)

    def across(self, v):
        """The platform at one place: its two edges to the left of the track, and whether there is a track beside each."""
        p, d, n = self.frame(v)
        cut = LineString([p - n * 40, p + n * 40]).intersection(self.shape)
        cut = max(getattr(cut, "geoms", [cut]), key=lambda g: g.length, default=None)
        if cut is None or cut.length < 1:
            return None
        a, b = sorted(float((np.array(c) - p) @ n) for c in (cut.coords[0], cut.coords[-1]))
        beside = [self.rails.distance(Point(p + n * o)) < 3.5 for o in (a, b)]
        return p, d, n, a, b, *beside

    def middle(self, v):
        """Where to stand something slim: the middle of an island, or the back of a platform with a track on one side only."""
        c = self.across(v)
        if c is None:
            return None
        p, d, n, a, b, low, high = c
        if b - a > 11:  # only the strip beside the track of a wide one
            a, b = (a, a + 9) if low else (b - 9, b)
        o = (a + b) / 2 if low == high else b - 0.5 if low else a + 0.5
        return p + n * o, d, b - a

    def free(self, shape, gap=0.3):
        # Poles are slimmer than their outlines, which leave room around them.
        return all(shape.distance(t) >= gap for t in self.taken) \
            and all(shape.distance(w) >= min(gap, 0.1) or w.area < 1 and shape.distance(w.centroid) > 0.35 for w in self.walls)

    def add(self, kind, thing):
        self.out.setdefault(kind, []).append(thing)


def r(a, n=2):
    return np.round(np.asarray(a, float), n).tolist()


def straight(shape, p):
    """A roof as straight pieces: cross-sections with the edges to the left and right, where one piece ends and the next begins."""
    x, y, angle, length, width = turned(shape)
    if shape.area > 0.8 * length * width:
        d = np.array([np.cos(angle), np.sin(angle)])
        ends = [np.array([x, y]) + d * k * length / 2 for k in (-1, 1)]
        return [(e + left(d) * width / 2, e - left(d) * width / 2) for e in ends]
    at = shapely.line_locate_point(p.line, shapely.points(np.array(shape.exterior.coords)))
    a, b = float(at.min()), float(at.max())
    if b - a < 1.5 * width:
        return None
    rows = []
    for v in np.linspace(a + 1, b - 1, max(int((b - a) / 3), 4)):
        q, d, n = p.frame(v)
        cut = LineString([q - n * 40, q + n * 40]).intersection(shape)
        cut = max(getattr(cut, "geoms", [cut]), key=lambda g: g.length, default=None)
        if cut is not None and cut.length > 1:
            o = [float((np.array(c) - q) @ n) for c in (cut.coords[0], cut.coords[-1])]
            rows.append((v, min(o), max(o)))
    if len(rows) < 4:
        return None
    # Where a stair or a shelter makes the outline wider or narrower for a few metres the roof runs on as it is.
    v, low, high = np.array(rows).T
    wide, middle = np.median(high - low), np.polyval(np.polyfit(v - v.mean(), (low + high) / 2, 1 if b - a < 120 else 3), v - v.mean())
    out = []
    for w in np.linspace(a, b, max(int(np.ceil((b - a) / PIECE)), 1) + 1):
        q, d, n = p.frame(w)
        o = float(np.interp(w, v, middle))
        out.append((q + n * (o + wide / 2), q + n * (o - wide / 2)))
    return out


def along_track(p, a, b, widest):
    """A roof by rule, over a part of a platform, at an even distance from the track."""
    rows = [(v, *c[3:]) for v in np.arange(a, b + 1, 4.0) if (c := p.across(v))]
    if len(rows) < 3:
        return None
    low, high = (float(np.median([q[k] for q in rows])) for k in (1, 2))
    # Over an island it is in the middle, otherwise it reaches back a little past the edge away from the track.
    sides = np.mean([[q[3], q[4]] for q in rows], axis=0) > 0.5
    if sides[0] != sides[1]:
        low, high = (low, high + PAST) if sides[0] else (low - PAST, high)
    wide = min(high - low - (1.1 if sides[0] == sides[1] else 0.55), widest)
    o = (low + high) / 2 if sides[0] == sides[1] else high - wide / 2 if sides[0] else low + wide / 2
    out = []
    for v in np.linspace(a, b, max(int(np.ceil((b - a) / PIECE)), 1) + 1):
        q, _, n = p.frame(v)
        out.append((q + n * (o + wide / 2), q + n * (o - wide / 2)))
    return out


def trimmed(p, sections):
    """Keep the edges of a roof back from the tracks. Nothing if too little of it is left."""
    out = []
    for a, b in sections:
        a, b = np.array(a, float), np.array(b, float)
        middle, half = (a + b) / 2, (a - b) / 2
        shift = np.zeros(2)
        for sign in (1, -1):
            edge = middle + shift + sign * half
            short = ROOF_CLEAR - p.rails.distance(Point(edge))
            if short > 0:
                shift -= sign * unit(half) * short / 2
                half = half - unit(half) * short / 2
        out.append((middle + shift + half, middle + shift - half))
    flat = Polygon([a for a, _ in out] + [b for _, b in out][::-1]).buffer(0)
    # Between two sections a track can bend closer.
    close = ROOF_CLEAR - 0.35 - p.rails.distance(flat)
    if close > 0:
        out = [(a - unit(a - b) * close, b + unit(a - b) * close) for a, b in out]
    return out if min(np.hypot(*(a - b)) for a, b in out) > 1.2 else None


def short_of_buildings(p, sections, back):
    """A roof by rule that reaches back past its platform, ended where a building stands close behind that. What stands further in cuts it (`parted`)."""
    if not back:
        return sections
    flat = Polygon([a for a, _ in sections] + [b for _, b in sections][::-1]).buffer(0)
    edge = LineString([s[0 if back > 0 else 1] for s in sections])
    deep = [max(edge.distance(q) for q in map(Point, shapely.get_coordinates(inside))) for w in p.walls if w.area > 4 and (inside := flat.intersection(w)).area > 0]
    by = max([v for v in deep if v < PAST + 0.3], default=0)
    if not by:
        return sections
    return [(a - unit(a - b) * (by + 0.1), b) if back > 0 else (a, b + unit(a - b) * (by + 0.1)) for a, b in sections]


def parted(p, sections, up, least):
    """A roof in pieces, with nothing where stairs that lead up from the platform pass through it or come too close below, or where
    a building stands."""
    middles = np.array([(a + b) / 2 for a, b in sections])
    line, flat = LineString(middles), Polygon([a for a, _ in sections] + [b for _, b in sections][::-1]).buffer(0)
    taken = []
    for f in p.out.get("flights", []):
        if not f.get("open"):
            continue
        q = np.array(f["p"])
        way = LineString(q[:, :2])
        at = np.linspace(0, way.length, max(int(way.length / 0.25), 1) + 1)
        z = np.interp(at, shapely.line_locate_point(way, shapely.points(q[:, :2])), q[:, 2])
        here = np.array([way.interpolate(v).coords[0] for v in at])
        under = p.level(here) + up
        hit = (z > under - HEADROOM) & (z < under + ROOF_THICK + 1.5) & (shapely.distance(flat, shapely.points(here)) < f["w"] / 2 + 0.2)
        if hit.any():
            v = shapely.line_locate_point(line, shapely.points(here[hit]))
            taken.append((v.min() - f["w"] / 2 - 0.3, v.max() + f["w"] / 2 + 0.3) if np.ptp(v) < 1 else (v.min() - 0.4, v.max() + 0.4))
    for w in p.walls:
        if w.area > 4 and (inside := flat.intersection(w)).area > 0.3:
            v = shapely.line_locate_point(line, shapely.points(np.vstack([shapely.get_coordinates(g) for g in getattr(inside, "geoms", [inside])])))
            taken.append((v.min() - 0.3, v.max() + 0.3))
    if not taken:
        return [sections]
    at = shapely.line_locate_point(line, shapely.points(middles))
    free = LineString([(0, 0), (line.length, 0)]).difference(unary_union([box(a, -1, b, 1) for a, b in taken]))
    out = []
    for g in getattr(free, "geoms", [free]):
        if g.length < least:
            if g.length > 0.5:
                print(f"{p.name}: no room for {g.length:.1f} m of a roof beside a building or a stair")
            continue
        a, b = (c[0] for c in (g.coords[0], g.coords[-1]))
        rows = np.array([np.concatenate(s) for s in sections])
        out.append([(row[:2], row[2:]) for v in [a, *at[(at > a + 0.5) & (at < b - 0.5)], b] for row in [np.array([np.interp(v, at, rows[:, k]) for k in range(4)])]])
    return out


def roof(p, sections, tags, back=0, least=3):
    """Put a roof on posts on a platform: [left x, y, right x, y, underside] for each section, its form, and its posts. `back` is 1 if it
    belongs to a platform whose edge without a track is on its left, and -1 on its right: single posts then stand nearer to that. Pieces
    shorter than `least` are left out."""
    sections = trimmed(p, sections) if sections else None
    if not sections:
        return False
    tall = number(tags, "height")
    up = min(max(tall - ROOF_THICK, ROOF_SPAN[0]), ROOF_SPAN[1]) if tall else UNDER_ROOF
    return sum(roof_piece(p, s, tags, up, back) for s in parted(p, sections, up, least)) > 0


def roof_piece(p, sections, tags, up, back=0):
    z = [float(p.level((a + b) / 2)[0]) + up for a, b in sections]
    width = float(np.mean([np.hypot(*(a - b)) for a, b in sections]))
    form = {"gabled": 1, "butterfly": 2, "skillion": 3}.get(tags.get("roof:shape") or p.fittings.get("form"), 0)
    rows = (0.2 * back,) if width < 6 else (-0.3, 0.3)
    posts = []
    for (a, b), (c, d), z0, z1 in zip(sections, sections[1:], z, z[1:]):
        length = np.hypot(*((c + d) / 2 - (a + b) / 2))
        n = max(round(length / POST), 1)
        for k in range(n):
            t = (k + 0.5) / n
            for o in rows:
                e, f = a + (c - a) * t, b + (d - b) * t
                at = (e + f) / 2 + (e - f) * o
                if p.shape.buffer(0.3).contains(Point(at)) and p.free(Point(at), 0.35):
                    posts.append([*r(at), round(float(np.arctan2(*(c - a)[::-1])), 3), round(float(p.level(at)[0]), 2), round(z0 + (z1 - z0) * t, 2)])
    if not posts:
        return False
    p.add("roofs", {"s": [[*r(a), *r(b), round(h, 2)] for (a, b), h in zip(sections, z)], "form": form, "rows": len(rows), "posts": posts})
    p.cover = [*getattr(p, "cover", []), (Polygon([a for a, _ in sections] + [b for _, b in sections][::-1]).buffer(0), up)]
    p.taken += [Point(q[:2]).buffer(0.2) for q in posts]
    return True


def under(p, shape):
    """How high above a platform the lowest roof over a place is."""
    return min([up for cover, up in getattr(p, "cover", []) if cover.intersects(shape)], default=np.inf)


def shelter(p, x, y, angle, length, depth):
    """A shelter with its open side to the nearest track, as far back as it has to be: [x, y, angle, length, depth, floor, height,
    and the foot of its base where it reaches past the platform]."""
    length, depth = max(length, 2.4), min(max(depth, 1.3), 4.5)
    here = np.array([x, y])
    v = p.line.project(Point(here))
    q, d, n = p.frame(v)
    # Along the track, and with its back to the middle of the platform or its far edge
    if abs(d @ [np.cos(angle), np.sin(angle)]) < 0.7:
        length, depth = max(depth, 2.4), min(length, 4.5)
    side = 1 if (here - q) @ n > 0 else -1
    angle = float(np.arctan2(*(d * side)[::-1]))  # the track is on its right
    for along, back in sorted(((a, b) for a in SHIFTS for b in np.arange(0, 1.6, 0.1)), key=lambda v: abs(v[0]) + v[1]):
        at = here + n * side * back + d * along
        shape = rectangle(*at, angle, length, depth)
        if p.rails.distance(shape) > RAIL_CLEAR + 0.3 and p.free(shape, 0.2):
            break
    else:
        return False
    foot = ground_below(p, shape)
    floor = float(p.level(at)[0])
    if (off := p.shape.distance(shape)) > 0.02:
        if floor - foot > ON_GROUND:
            floor = foot  # at the street below
        else:
            # It is part of the platform, so it stands against its edge.
            edge = shapely.shortest_line(shape, p.shape)
            to = np.subtract(edge.coords[1], edge.coords[0])
            closer = translate(shape, *(to * (1 + 0.02 / off)))
            if p.rails.distance(closer) > RAIL_CLEAR + 0.3 and p.free(closer, 0.2):
                at, shape = at + to, closer
                foot = ground_below(p, shape)
    high = min(SHELTER_HIGH + (0.3 if depth > 2.5 else 0), under(p, shape) - 0.25)
    # Where it reaches past the platform it stands on a base of its own.
    base = [round(foot - 0.3, 2)] if floor - foot > 0.05 and p.shape.buffer(0.1).intersection(shape).area < 0.98 * shape.area else []
    p.add("shelters", [*r(at), round(angle, 3), *r([length, depth, floor, high]), *base])
    p.taken.append(shape)
    return True


def ground_below(p, shape):
    """The lowest land below a shape."""
    return float(np.min(p.ground(*np.array(shape.exterior.coords)[:4].T)))


def opening(path, width):
    """What a way off a platform needs open at its edge: the way, and some of the platform behind its top."""
    q = np.array(path, float)[:, :2]
    return unary_union([LineString([q[0] - unit(q[1] - q[0]) * BEHIND, *q]).buffer(width / 2, cap_style="flat"), Point(q[0]).buffer(width / 2)])


def flight(p, path, top, foot, width, ground, ramp=False, open_below=False):
    """Steps or a ramp down a path: points from its top to its foot, never below the ground."""
    line = LineString(path)
    at = np.linspace(0, line.length, max(int(np.ceil(line.length / 1.5)), 1) + 1)
    q = np.array([line.interpolate(v).coords[0] for v in at])
    z = top + (foot - top) * at / line.length
    if not open_below:
        z[1:-1] = np.maximum(z[1:-1], ground(*q[1:-1].T) + 0.06) if len(z) > 2 else z[1:-1]
        z = np.minimum(np.maximum.accumulate(z[::-1])[::-1], top)
    shape = line.buffer(width / 2, cap_style="flat")
    p.add("flights", {"p": r(np.column_stack([q, z])), "w": round(width, 2), **({"ramp": 1} if ramp else {}), **({"open": 1} if open_below else {})})
    p.taken.append(shape)
    return shape


def well(p, path, width, land):
    """Steps down through a platform: the hole in it, and as far as there is room above the land."""
    line = LineString(path)
    for wide in np.arange(width, 1.15, -0.2):
        # To the middle of the platform, if it is mapped at its edge
        for shift in (0, 0.3, -0.3, 0.6, -0.6, 1.0, -1.0):
            moved = line.offset_curve(shift) if shift else line
            hole = moved.buffer(wide / 2, cap_style="flat", join_style="mitre")
            if hole.geom_type == "Polygon" and p.shape.buffer(-0.45).contains(hole) and p.rails.distance(hole) > RAIL_CLEAR + 0.3 and p.free(hole, 0.3):
                q = np.array(moved.coords)
                deep = WELL * (p.high + land)
                top = float(p.level(q[0])[0])
                p.add("wells", {"p": r(np.column_stack([q, np.full(len(q), top)])), "w": round(float(wide), 2), "deep": round(deep, 2)})
                p.taken.append(hole)
                p.holes = [*getattr(p, "holes", []), hole]
                return True
    return False


def ways_on(p, ways, geometry, decks, halls, ground, land, solid, others):
    """Steps, ramps and paths of the map that end on a platform."""
    steps = [w for w in ways if w["tags"]["highway"] == "steps" and "conveying" not in w["tags"]]
    paths = [w for w in ways if w["tags"]["highway"] in ("footway", "path", "pedestrian", "cycleway")]
    low = {n for w in ways if w["tags"].get("tunnel", "no") != "no" or w["tags"].get("layer", "0").startswith("-") for n in w["nodes"]}
    high = {n for w in ways if w["tags"].get("bridge", "no") != "no" or w["tags"].get("layer", "0")[:1] in "123456789" for n in w["nodes"]}
    # The corridors of a hall above the line, or of a way below it
    for w in ways:
        if w["tags"]["highway"] == "corridor" and (storey := number(w["tags"], "level") or number(w["tags"], "layer")):
            (high if storey > 0 else low).update(w["nodes"])
    p.gaps, made = [], [0, 0, 0]

    def deck_at(q):
        """Height of a footbridge or the floor of a hall over the line at a place"""
        near = [(Point(q).distance(shape), z) for shape, z in decks]
        far, z = min(near, default=(np.inf, None), key=lambda v: v[0])
        if far < 2.5:
            return z(q)
        return next((z for shape, z in halls if shape.distance(Point(q)) < 2), None)

    for w in steps:
        g, nodes = geometry(w), w["nodes"]
        line = LineString(g)
        if line.length < 0.8 or line.distance(p.shape) > 1:
            continue
        ends = [p.shape.distance(Point(g[k])) for k in (0, -1)]
        if min(ends) > 1:
            continue
        way = {"up": 1, "down": -1}.get(w["tags"].get("incline"), 0)
        flip = ends[1] < ends[0] - 0.3
        if abs(ends[0] - ends[1]) <= 0.3:  # both on the platform: it begins where the way is not below or above it
            far = [n in low or n in high for n in (nodes[0], nodes[-1])]
            flip = far[0] and not far[1]
            if far[0] == far[1] and way:
                # They lead down from the platform, unless there is a hall or a bridge at their top.
                flip = not deck_at(g[-1]) if way > 0 else bool(deck_at(g[0])) and not deck_at(g[-1])
        if flip:
            g, nodes, way = g[::-1], nodes[::-1], -way
        plat, far = float(p.level(g[0])[0]), g[-1]
        deck, land_z = deck_at(far), float(ground(*far[:, None])[0])
        down = way < 0 if way else not (deck is not None and nodes[-1] in high) and (nodes[-1] in low or land_z < plat)
        wide = number(w["tags"], "width") or 2.0
        inside = line.intersection(p.shape).length / line.length
        rails_off = p.rails.distance(line)
        if not down:
            if deck is None or deck - plat < 2 or rails_off < RAIL_CLEAR:
                continue
            need = (deck - plat) / RISER * GOING
            if line.length < 0.8 * need:
                continue
            wide = min(wide, 2 * (rails_off - RAIL_CLEAR) if rails_off < 4 else 4, 3)
            if wide < 1.2:
                continue
            # The top of it is the far end.
            flight(p, g[::-1], deck, plat, wide, ground, open_below=True)
            made[0] += 1
        elif inside > 0.5:
            made[1] += well(p, g, wide, land)
        else:
            drop = plat - land_z
            out = line if not flip else LineString(g)
            out = out.difference(p.shape.buffer(-0.05))
            out = max(getattr(out, "geoms", [out]), key=lambda q: q.length)
            q = np.array(out.coords)
            if np.hypot(*(q[-1] - g[0])) < np.hypot(*(q[0] - g[0])):
                q = q[::-1]
            if drop < 0.25 or out.length < 0.6 * drop / RISER * GOING or p.rails.distance(out) < RAIL_CLEAR + wide / 2 or any(out.crosses(o) for o in others):
                continue
            # Where the map has it longer than such a height needs, the rest is path.
            q = np.array(substring(LineString(q), 0, min(out.length, 1.15 * drop / RISER * GOING)).coords)
            # A little to one side, or narrower, where a pole stands in the way, and not through a building
            wide = min(wide, 3)
            way = next(((c, v) for v in (wide, 1.3) for o in (0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2) for c in [LineString(q).offset_curve(o) if o else LineString(q)]
                        if all(c.distance(s) >= v / 2 for s in solid)), None)
            if way is None:
                print(f"{p.name}: no room for stairs {w['id']}")
                continue
            q, wide = np.array(way[0].coords), way[1]
            land_z = float(ground(*q[-1][:, None])[0])
            flight(p, q, float(p.level(q[0])[0]), land_z, wide, ground)
            p.gaps.append(opening(q, wide))
            made[0] += 1
    edge = p.shape.exterior
    for w in paths:
        t = w["tags"]
        if t.get("tunnel", "no") != "no" or t.get("bridge", "no") != "no" or t.get("indoor", "no") != "no":
            continue
        g = geometry(w)
        line = LineString(g)
        if line.length < 2 or line.distance(edge) > 0.8:
            continue
        outside = line.difference(p.shape.buffer(0.05))
        for q in getattr(outside, "geoms", [outside]):
            if q.length < 1.5:
                continue
            c = np.array(q.coords)
            for c in ([c] if edge.distance(Point(c[0])) < 0.9 else []) + ([c[::-1]] if edge.distance(Point(c[-1])) < 0.9 else []):
                here = Point(c[0])
                plat = float(p.level(c[0])[0])
                away = LineString(c)
                drop = plat - float(ground(*np.array(away.interpolate(min(2.0, away.length)).coords[0])[:, None])[0])
                if drop < 0.15:
                    p.gaps.append(here.buffer(1.3))  # level with the platform
                    continue
                if drop > 3.5 or any(s.distance(here) < 3.5 for s in p.gaps) or p.rails.distance(here) < RAIL_CLEAR + 0.9:
                    continue
                ramp = drop < 0.8 or "ramp" in t or "incline" in t
                long = min(drop / RAMP if ramp else drop / RISER * GOING, away.length)
                if ramp and drop / long > 0.16:
                    ramp, long = False, min(drop / RISER * GOING, away.length)
                d = unit(np.array(away.interpolate(min(3.0, away.length)).coords[0]) - c[0])
                run = substring(away, 0, long) if ramp else LineString([c[0], c[0] + d * long])
                foot = np.array(run.coords[-1])
                drop = plat - float(ground(*foot[:, None])[0])
                shape = run.buffer(0.9, cap_style="flat")
                # It runs straight out from the edge, and not along it, and there is room for it.
                if drop < 0.15 or drop / run.length > 0.8 or p.shape.buffer(-0.3).intersects(run) or p.shape.intersection(shape).area > 0.35 * shape.area \
                        or p.rails.distance(shape) < RAIL_CLEAR or not p.free(shape, 0.1) or any(shape.intersects(o) for o in [*others, *solid]):
                    continue
                made[2] += 1
                flight(p, np.array(run.coords), plat, plat - drop, 1.8, ground, ramp=ramp)
                p.gaps.append(opening(run.coords, 1.8))
    return made


def shelter_room(s):
    """Where no railing may stand: inside a shelter, and before the open front of one that stands at the edge on a base of its own."""
    shape = rectangle(*s[:5]).buffer(0.2)
    return unary_union([shape, translate(shape, np.sin(s[2]) * 0.8, -np.cos(s[2]) * 0.8)]) if len(s) > 7 else shape


def railings(p, lines, ground, others, solid):
    """Along the edges without a track, where it is some way down: [x, y, foot] for each stretch."""
    faced = facing(p.shape, lines, 6)
    inner = p.shape.buffer(-0.12)
    inner = max(getattr(inner, "geoms", [inner]), key=lambda g: g.area)
    ring = np.array(inner.exterior.segmentize(1.0).coords)
    middle = (ring[:-1] + ring[1:]) / 2
    way = unit(ring[1:] - ring[:-1])
    outward = np.column_stack([way[:, 1], -way[:, 0]]) * (1 if inner.exterior.is_ccw else -1)
    here = shapely.points(middle)
    good = p.level(middle) - ground(*(middle + outward * 0.9).T) > DROP
    good &= shapely.distance(p.rails, here) > RAIL_CLEAR
    if faced is not None:
        good &= shapely.distance(faced, here) > 0.35
    for s in [*others, *solid]:
        if s.distance(p.shape) < 1:
            good &= shapely.distance(s, here) > 0.5
    kept = shapely.line_merge(unary_union([LineString([a, b]) for a, b in zip(ring[:-1][good], ring[1:][good])]))
    # Ways off the platform stay open, and a shelter at the edge has walls of its own.
    kept = kept.difference(unary_union([*p.gaps, *map(shelter_room, p.out.get("shelters", []))]))
    for g in getattr(kept, "geoms", [kept]):
        if g.is_empty or g.length < 0.8:
            continue
        g = g.simplify(0.04)
        at = sorted({0.0, *np.arange(6, g.length - 2, 6.0).tolist(), g.length, *(g.project(Point(c)) for c in g.coords)})
        q = np.array([g.interpolate(v).coords[0] for v in at])
        p.add("rails", r(np.column_stack([q, p.level(q)])))


def furniture(p):
    """Lamps where there is no roof, benches, bins beside some of them, and one place with a ticket machine and a case for notices."""
    def put(kind, v, size, keep=0.5, off=0.0):
        c = p.middle(v)
        if c is None:
            return None
        at, d, wide = c
        *_, low, high = p.across(v)
        side = 0 if low == high else 1 if low else -1  # the edge with the track is on the right of `d`, or on its left
        at = at + d * off - left(d) * side * max(size[1] / 2 - 0.25, 0)
        shape = rectangle(*at, float(np.arctan2(*d[::-1])), *size)
        if not p.shape.contains(shape) or p.rails.distance(shape) < RAIL_CLEAR + 0.4 or not p.free(shape, keep) or (kind == "lamps" and np.isfinite(under(p, shape))) \
                or wide < {"lamps": 0, "machines": 3.2}.get(kind, 2.6):
            return None
        # What has a front or an arm turns it to the track.
        angle = float(np.arctan2(*(d * (side or 1))[::-1]))
        p.add(kind, [*r(at), round(angle, 3), round(float(p.level(at)[0]), 2), *([0 if side == 0 else 1] if kind == "lamps" else [])])
        p.taken.append(shape)
        return at, d

    long = p.end - p.start
    if long > 60:
        next((v for k in np.arange(0, 0.3, 0.03) for v in (p.start + long * (0.4 + k), p.start + long * (0.4 - k)) if put("machines", v, (3.0, 0.7))), None)
    for kind, step, first, size in (("lamps", LAMPS, 9.0, (0.3, 0.3)), ("benches", BENCHES, 17.0, (1.9, 0.6))):
        for n, v in enumerate(np.arange(p.start + first, p.end - 4, step)):
            found = next((v + shift for shift in (0, 2, -2, 4, -4) if put(kind, v + shift, size)), None)
            if found is not None and kind == "benches" and n % 2 == 0:
                any(put("bins", found, (0.5, 0.5), 0.15, off) for off in (1.5, -1.5))


def furnish(platforms, found, ways, geometry, tags_of, known, side_of, decks, halls, ground, land, solid, widest):
    """Everything on all platforms. `found` is what the map has on them: [kind, tags, shape]. `known` is what sources say
    that the map lacks: for each station `canopies`, lists of [from, to] as shares of a platform, `shelters`, how many a platform has, both also
    for the trains of one direction only, and `fittings`, the form and colours of its roofs and posts. Adds to the description of each."""
    if not platforms:  # in a trial away from every station
        return
    shapes = [p.shape for p, _ in platforms]
    index = STRtree(shapes)
    mine = {i: [] for i in range(len(shapes))}
    for kind, tags, shape in found:
        i = int(index.nearest(shape))
        if shapes[i].distance(shape) < 3:
            mine[i].append((kind, tags, shape))
    solids = STRtree(solid)
    for i, (p, about) in enumerate(platforms):
        if about is None:
            continue  # only in the way of others
        side = side_of(p.shape)
        def source(what):
            """What a source says about this platform"""
            all_of = known.get(what, {}).get(p.name)
            return all_of.get(side) if isinstance(all_of, dict) else all_of
        p.fittings = known.get("fittings", {}).get(p.name, {})
        if paint := [p.fittings[k] for k in ("roof", "steel") if k in p.fittings]:
            about["paint"] = [int(c[1:], 16) for c in paint]
        p.ground, near = ground, p.shape.buffer(30)
        others = [s for k, s in enumerate(shapes) if k != i and s.distance(p.shape) < 30]
        walls = p.walls = [solid[k] for k in solids.query(near)]
        made = ways_on(p, [w for w in ways if p.shape.distance(LineString(geometry(w))) < 1], geometry, decks, halls, ground, land, walls, others)
        def placed(what, put):
            """How many of the map's roofs or shelters found a place. Those that did not are named."""
            done = [(t, put(s, t)) for kind, t, s in mine[i] if kind == what]
            for t, ok in done:
                if not ok:
                    print(f"{p.name}: no room for {what} {t.get('id')}")
            return sum(ok for _, ok in done)
        roofs = placed("roof", lambda s, t: roof(p, straight(s, p), t))
        tags = tags_of(p.shape)
        rule = source("canopies") or ([[0.02, 0.98]] if tags.get("covered") == "yes" else [])
        long = p.end - p.start
        for a, b in rule if not roofs else []:
            c = p.across(p.start + long * (a + b) / 2)
            back = 0 if c is None or c[5] == c[6] else 1 if c[5] else -1
            row = along_track(p, p.start + long * a, p.start + long * b, widest)
            roofs += roof(p, row and short_of_buildings(p, row, back), {}, back, 8)
        sheltered = placed("shelter", lambda s, _: shelter(p, *turned(s)))
        # Where a source or the map says that there are some, but not where.
        wanted = source("shelters") or (not roofs and tags.get("shelter") == "yes")
        for k in range(sheltered, int(wanted)):
            middle = p.start + long * (k + 1) / (int(wanted) + 1)
            for v in middle + np.array([0, 1, -1, 2, -2, 3, -3]) * long / 40:
                if (c := p.middle(v)) and c[2] > 2.6:
                    edges = p.across(v)
                    back = 0.45 if edges[5] != edges[6] else 0
                    q, _, n = p.frame(v)
                    inward = -np.sign((c[0] - q) @ n) * n * back
                    if shelter(p, *(c[0] + inward), float(np.arctan2(*c[1][::-1])), 5.5, 1.5 if c[2] > 3 else 1.3):
                        sheltered += 1
                        break
            else:
                print(f"{p.name}: no room for a shelter that is known to be there")
        furniture(p)
        railings(p, p.lines, ground, others, walls)
        if holes := getattr(p, "holes", []):
            about["top"] = levelled(p.shape.difference(unary_union(holes)), p.line, p.rail)
        about.update(p.out)
        print(f"{p.name}: {roofs} roofs, {sheltered} shelters, {made[0]} stairs, {made[1]} stairwells, {made[2]} ways on, "
              f"{sum(LineString([q[:2] for q in g]).length for g in p.out.get('rails', [])):.0f} m of railings")


def beside(p):
    """Outlines of the stairs, ramps and shelters that reach past a platform."""
    shapes = [LineString([q[:2] for q in f["p"]]).buffer(f["w"] / 2, cap_style="flat") for f in p.out.get("flights", []) if not f.get("open")]
    shapes += [rectangle(*s[:5]) for s in p.out.get("shelters", [])]
    return [s for s in shapes if not p.shape.contains(s)]


def blocked(p):
    """What stands too close to a track, if anything."""
    close = []
    for kind, things in p.out.items():
        for t in things:
            shape = {
                "roofs": lambda: Polygon([s[:2] for s in t["s"]] + [s[2:4] for s in t["s"]][::-1]),
                "shelters": lambda: rectangle(*t[:3], *t[3:5]),
                "flights": lambda: LineString([q[:2] for q in t["p"]]).buffer(t["w"] / 2, cap_style="flat"),
                "wells": lambda: LineString([q[:2] for q in t["p"]]).buffer(t["w"] / 2, cap_style="flat"),
                "rails": lambda: LineString([q[:2] for q in t]),
                "lamps": lambda: Point(t[:2]).buffer(0.1),
                "bins": lambda: Point(t[:2]).buffer(0.3),
                "machines": lambda: rectangle(*t[:3], 3.0, 0.7),
                "benches": lambda: rectangle(*t[:3], 1.8, 0.5),
            }[kind]()
            if p.rails.distance(shape) < PLATFORM_GAP + 0.1:
                close.append(f"{kind} of {p.name} near {r(shape.centroid.coords[0], 1)}")
    return close
