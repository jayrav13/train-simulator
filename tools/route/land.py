"""Where the land beside the track is not as the survey has it: low between the tracks of a station, and cut at the
edge of a street that a bank would otherwise lie over. Coordinates as in build.py."""

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d, grey_opening
from scipy.spatial import cKDTree
from shapely import LineString, Polygon, STRtree, box, prepare, unary_union
from shapely.affinity import translate

import streets

BELOW = 0.75  # from the rails down to the land that carries them, m
GAP = 20.0  # tracks up to twice this far apart belong together at a station
ALONGSIDE = 60.0  # that far past the platforms the land between them is kept as low
RISE = 0.25  # and from there it may rise like this
REACH = 30.0  # streets this close to a track keep their own height
FADE = 6.0  # over this distance before that they come to lie on the land as it is
ROOM = 4.6  # from the middle of a track: what the rails and poles stand on
VERGE = 0.5  # of low land beside a street
HUMP = 36.0  # what is narrower than this across a street is not part of it, but what is left of a bridge in the survey
SAMPLE = 2.0
TRENCH = 2.4  # from the middle of a track to the wall between it and a higher one, at most, m
CLOSE = 7.0  # tracks this far apart have a wall between them rather than a bank
BANK = 14.0  # from the middle of a track to where the land is as the survey has it, m
HALF = 2.3  # a little less than half the way between two points of a track, m
WING = 20.0  # from the middle of a track to where the wall at the end of a bridge ends, m
ABUTMENT = 3.0  # a bridge that ends this much above the land gets a wall there, m
STEP = 0.05  # lower walls are left out, m


def yard(platforms, lines):
    """The land between the tracks and under the platforms of stations, and what it may rise to above the rails."""
    if not platforms:
        return lambda p: np.full(len(p), np.inf)
    whole = unary_union(platforms)
    about = whole.buffer(ALONGSIDE + 40 / RISE)
    between = unary_union([*[line.intersection(about) for line in lines], whole]).buffer(GAP).buffer(-GAP)
    # Every corner of a square of the ground that a platform touches is below it.
    under = unary_union([between, whole.buffer(4)])
    prepare(under)
    around = STRtree(platforms)

    def rise(p):
        out = np.full(len(p), np.inf)
        i = np.flatnonzero(shapely.contains_xy(under, *p.T))
        if len(i):
            away = around.query_nearest(shapely.points(p[i]), return_distance=True, all_matches=False)[1]
            out[i] = RISE * np.maximum(away - ALONGSIDE, 0)
        return out
    return rise


class Beside:
    """Tracks close beside or below higher ones, such as on the ramp to a tunnel or under a flyover. The land follows the nearest
    track, so it would lie over them: they get a trench as wide as themselves, or clear ground below a bridge."""

    def __init__(self, laid, z, bridge, inside):
        q = np.vstack([t["q"] for t in laid.values()])
        own = np.concatenate([np.full(len(t["q"]), k) for k, t in enumerate(laid.values())])
        self.apart, under = np.full(len(q), np.inf), np.zeros(len(q), bool)
        i, j = cKDTree(q).query_pairs(CLOSE, output_type="ndarray").T
        i, j = np.where(z[i] < z[j], i, j), np.where(z[i] < z[j], j, i)
        good = (z[j] - z[i] > 0.5) & (own[i] != own[j]) & ~inside[i] & ~inside[j] & ~bridge[i]
        i, j = i[good], j[good]
        high = ~bridge[j]
        np.minimum.at(self.apart, i[high], np.hypot(*(q[i] - q[j])[high].T))
        under[i[~high & (z[j] - z[i] > 2)]] = True
        self.low = np.isfinite(self.apart)
        self.z, self.rest = z, np.flatnonzero(~self.low)
        self.others, self.under = cKDTree(q[self.rest]), np.flatnonzero(under)
        self.middle = cKDTree(q[self.low]) if self.low.any() else None
        self.passing = cKDTree(q[under]) if under.any() else None
        self.level = z[self.low] - BELOW
        pieces, start = [], 0
        for t in laid.values():
            for k in range(len(t["q"]) - 1):
                if self.low[start + k] or self.low[start + k + 1]:
                    wide = min(TRENCH, self.apart[start + k:start + k + 2].min() / 2)
                    pieces.append(LineString(t["q"][k:k + 2]).buffer(wide, cap_style="flat"))
            start += len(t["q"])
        # The outer side of a bend would have notches.
        whole = unary_union(pieces).buffer(0.2).buffer(-0.2).simplify(0.05)
        self.parts = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4]
        self.area = unary_union(self.parts).buffer(0.02)
        prepare(self.area)

    def nearest(self, p, d, i):
        """The track that the land at a place belongs to: the higher one, except on the open side of a lower one."""
        k = np.flatnonzero(self.low[i])
        if len(k):
            far, j = self.others.query(p[k])
            # Only from a track that is itself close. Where the gap opens it is shared halfway again, step by step, or the bank would end at once.
            share = np.clip((CLOSE - far - d[k]) / 2, 0, 1)
            on = (far < self.apart[i[k]] + 1) & (far - d[k] < share * CLOSE)
            d[k[on]], i[k[on]] = far[on], self.rest[j[on]]
        return d, i

    def below(self, p):
        """How high the land may be under bridges that carry one track over another."""
        out = np.full(len(p), np.inf)
        if self.passing:
            d, i = self.passing.query(p, distance_upper_bound=12)
            near = np.isfinite(d)
            out[near] = self.z[self.under[i[near]]] - BELOW + 1.5 * np.maximum(d[near] - 4.5, 0)
        return out

    def trench(self, p, z):
        """Heights at places, with those in a trench on its floor."""
        i = np.flatnonzero(shapely.contains_xy(self.area, *p.T))
        out = z.copy()
        if len(i):
            d, k = self.middle.query(p[i], 4)
            # Where trenches meet, the lower track decides beside both.
            level = np.where((d < 2.8) | (np.arange(4) == 0), self.level[np.minimum(k, len(self.level) - 1)], np.inf)
            out[i] = np.minimum(z[i], level.min(1))
        return out


class Abutments:
    """The land at the ends of bridges, where the bank would otherwise end within one square of the ground: what is left low,
    so that a wall stands around it. The bank ends where the survey has it end, or halfway between two points of the track."""

    def __init__(self, laid, bridge, dem, skip):
        self.dem, self.parts = dem, []
        q = np.vstack([t["q"] for t in laid.values()])
        low, high, lines, ends, start = [], [], [], [], 0
        for t in laid.values():
            n = len(t["q"])
            on, shut = bridge[start:start + n], t.get("tunnel", np.zeros(n, bool))
            for k in np.flatnonzero(np.diff(on.astype(int))):
                last, first = (k, k + 1) if on[k + 1] else (k + 1, k)  # on land, and on the bridge
                if shut[last] or shut[first] or skip[start + last]:
                    continue
                here, way = t["q"][last], unit(t["q"][first] - t["q"][last])
                v = np.arange(HALF, 34, 0.5)
                drop = t["z"][last] - np.nan_to_num(dem(*(here + way * v[:, None]).T), nan=1e9)
                fall = np.flatnonzero(drop > BELOW + 1)
                if not len(fall) or v[fall[0]] > 24 or drop[fall[0]:fall[0] + 10].max() < ABUTMENT:
                    continue
                at = max(v[fall[0]] - 0.75, HALF)
                out = np.array([-way[1], way[0]]) * WING
                a, b = here + way * at, here + way * (at + 7)
                low.append(Polygon([a + out, b + out, b - out, a - out]))
                lines.append(LineString([a + out, a - out]))
                ends.append([*a, *way])
                high.append(LineString([here, a]).buffer(HALF, cap_style="flat"))
            start += n
        if not low:
            return
        whole = unary_union(low)
        # Each track that is still on land beside it keeps its bank, up to halfway to the bridge.
        crossed, start = cKDTree(q[bridge]), 0
        for t in laid.values():
            n = len(t["q"])
            near = np.flatnonzero(~bridge[start:start + n])
            near = near[shapely.dwithin(whole, shapely.points(t["q"][near]), BANK)]
            start += n
            for k, d in zip(near, crossed.query(t["q"][near])[0] if len(near) else ()):
                along = unit(t["q"][min(k + 1, n - 1)] - t["q"][max(k - 1, 0)]) * HALF
                high.append(LineString([t["q"][k] - along, t["q"][k] + along]).buffer(np.clip(d / 2, HALF, BANK), cap_style="flat"))
        left = whole.difference(unary_union(high)).buffer(-0.2).buffer(0.2).simplify(0.05)
        self.parts = [p for p in shapely.get_parts(left) if p.geom_type == "Polygon" and p.area > 4]
        self.ends, self.lines = np.array(ends), np.array(lines)
        self.near = cKDTree(self.ends[:, :2])

    def floor(self, p):
        """The survey has the foot of a sheer end a little further on than its top, so near the wall the land is as high as it is there."""
        i = self.near.query(p)[1]
        r = np.clip(4 - 0.8 * shapely.distance(self.lines[i], shapely.points(p)), 0, 3)
        return np.minimum(self.dem(*p.T), self.dem(*(p + self.ends[i, 2:] * r[:, None]).T))


def unit(v):
    return v / np.hypot(*v)


class Streets:
    """Streets beside and below a raised line. They stay as high as they are in their middle, and where the bank of the
    line would cover them the land is cut along their edge, for a wall to stand there."""

    def __init__(self, ways, geometry, lines, spans, dem, nearest, trenches, ends, skip):
        """`spans` are the middle of the bridges of the line, `nearest` gives for places the distance to a track in the open,
        and the height of its rails. `trenches` are the tracks beside higher ones, whose walls are made here too,
        as are those at the `ends` of bridges. `skip` tells which places lie at a station made by hand."""
        self.nearest, self.trenches, self.ends = nearest, trenches, ends
        near = unary_union([line.buffer(REACH) for line in lines])
        wider = near.buffer(HUMP)
        for g in (near, wider):
            prepare(g)
        areas, places, heights = [], [], []
        for w in ways:
            if w["type"] != "way" or len(w["geometry"]) < 2 or not (s := streets.shape(w["tags"])):
                continue
            # A path may climb the bank, but not a sidewalk.
            if s[0] == streets.PATH and w["tags"].get("footway") not in ("sidewalk", "crossing"):
                continue
            line = LineString(geometry(w))
            if not line.intersects(near):
                continue
            for p in streets.parts(line.intersection(wider)):
                at = shapely.get_coordinates(shapely.line_interpolate_point(p, np.linspace(0, p.length, int(p.length / SAMPLE) + 2)))
                more = 0
                if p.length < HUMP + 4 and not skip(at).any():
                    # All of a short one would be as low as its lower end, such as the edge of a cutting that a bridge begins at.
                    more, on = int(HUMP / SAMPLE), np.arange(1, HUMP / SAMPLE + 1)[:, None] * SAMPLE
                    at = np.vstack([at[0] + unit(at[0] - at[1]) * on[::-1], at, at[-1] + unit(at[-1] - at[-2]) * on])
                z = dem(*at.T)
                own = slice(more, len(at) - more)
                z = grey_opening(np.where(np.isnan(z), np.nanmean(z[own]), z), int(HUMP / SAMPLE), mode="nearest")
                places.append(at[own])
                heights.append(gaussian_filter1d(z, 2, mode="nearest")[own])
            areas.append(line.intersection(near).buffer(s[1] / 2 + VERGE, cap_style="round" if s[0] == streets.ROAD else "flat"))
        self.parts, self.walled = np.array([*trenches.parts, *self.abut([])]), []
        self.middle = None
        self.carried = unary_union([s.buffer(ROOM + 1.5, cap_style="flat") for s in spans])
        self.tree = STRtree(self.parts)
        if not areas:
            return
        self.middle, self.level = cKDTree(np.vstack(places)), np.concatenate(heights)
        keep = unary_union([line.buffer(ROOM) for line in lines]).difference(self.carried)
        # Strips between a street and its sidewalk go with them.
        whole = unary_union(areas).buffer(1.5).buffer(-1.5).intersection(near).difference(unary_union([keep, *trenches.parts])).simplify(0.15)
        own = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4]
        self.parts = np.array([*trenches.parts, *own, *self.abut(own)])
        self.tree = STRtree(self.parts)

    def abut(self, streets):
        """What is left low at the ends of bridges, beside the streets and trenches there."""
        left = unary_union(self.ends.parts).difference(unary_union([*self.trenches.parts, *streets]))
        parts = [p for p in shapely.get_parts(left) if p.geom_type == "Polygon" and p.area > 1]
        self.open = unary_union(parts).buffer(0.02)
        prepare(self.open)
        return parts

    def inside(self, p):
        out = np.zeros(len(p), bool)
        if len(self.parts):
            out[self.tree.query(shapely.points(p), predicate="within")[0]] = True
        return out

    def low(self, p, bank):
        """Height of a street, or of the floor of a trench, at places where the bank is this high."""
        bank = self.trenches.trench(p, bank)
        at_end = shapely.contains_xy(self.open, *p.T)
        if at_end.any():
            bank = bank.copy()
            bank[at_end] = np.minimum(bank[at_end], self.ends.floor(p[at_end]))
        if self.middle is None:
            return bank
        d, rail = self.nearest(p)
        own = self.level[self.middle.query(p)[1]]
        part = np.clip(rail - own - 0.5, 0, 1) * np.clip((REACH - d) / FADE, 0, 1)
        deep = np.where(at_end | shapely.contains_xy(self.trenches.area, *p.T), 0, np.maximum(part * (bank - own), 0))
        # Not for every unevenness beside a street.
        return bank - deep * np.clip((deep - 0.3) / 0.3, 0, 1)

    def __call__(self, p, bank):
        if not len(self.parts):
            return bank
        i = np.flatnonzero(self.nearest(p)[0] < REACH)
        i = i[self.inside(p[i])]
        out = bank.copy()
        out[i] = self.low(p[i], bank[i])
        return out

    def bare(self, lines):
        """Streets are painted in their full width, but not on top of a wall beside them."""
        if not self.walled:
            return []
        at = np.unique(np.vstack(self.walled).round(2), axis=0)  # in the same order each time
        near = unary_union(shapely.points(at[::4]).tolist()).buffer(ROOM + 4, quad_segs=2)
        # The picture of the streets is blurred by a metre, which the wall hides.
        return [(streets.BARE, 2 * (ROOM - 1), p) for line in lines for p in streets.parts(line.intersection(near).difference(self.carried))]

    def cuts(self, chunk, size, cell, bank):
        """Squares of the ground that the edge of a street runs through, each in pieces: [column, row, then x, y and height
        of each corner], and the walls: [column, row, x, y, foot and top at one end, and at the other], with the
        street on the left. In centimetres, x and y from the corner of the square."""
        pieces, walls = [], []
        x0, y0 = chunk[0] * size, chunk[1] * size
        mine = self.parts[self.tree.query(box(x0, y0, x0 + size, y0 + size), predicate="intersects")] if len(self.parts) else []
        if not len(mine):
            return pieces, walls
        n = round(size / cell)
        edge = shapely.segmentize(shapely.boundary(mine), cell / 4)
        at = np.unique(np.floor((shapely.get_coordinates(edge) - [x0, y0]) / cell).astype(int), axis=0)
        # The edge may only clip a corner of a square.
        at = np.unique((at[:, None] + [[a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]).reshape(-1, 2), axis=0)
        at = at[((at >= 0) & (at < n)).all(1)]
        squares = shapely.box(x0 + at[:, 0] * cell, y0 + at[:, 1] * cell, x0 + (at[:, 0] + 1) * cell, y0 + (at[:, 1] + 1) * cell)
        which, _ = STRtree(shapely.boundary(mine)).query(squares, predicate="intersects")
        # A square that is wholly on one side may still share a corner with the edge, and the grid has one height for a corner.
        middle = shapely.centroid(squares)
        within = shapely.contains_xy(unary_union(mine), shapely.get_x(middle), shapely.get_y(middle))
        near = np.concatenate([[x0, y0] + (at + step) * cell for step in ([0, 0], [1, 0], [0, 1], [1, 1])])
        flat = bank(*near.T)
        own_level = np.where(np.tile(within, 4), self.low(near, flat), flat)
        tilted = (np.abs(self(near, flat) - own_level) > STEP).reshape(4, -1).any(0)
        for k in np.union1d(which, np.flatnonzero(tilted)).astype(int):
            i, j = at[k].tolist()
            corner = np.array([x0 + i * cell, y0 + j * cell])
            own = unary_union(mine[shapely.intersects(mine, squares[k])])
            line = [g for g in shapely.get_parts(own.boundary.intersection(squares[k])) if g.geom_type == "LineString"]
            ends = np.vstack([np.hstack([c[:-1], c[1:]]) for c in map(shapely.get_coordinates, line)]) if line else np.zeros((0, 4))
            ends = ends[np.hypot(*(ends[:, 2:] - ends[:, :2]).T) > 0.005]
            if not len(ends) and not tilted[k]:
                continue
            top = bank(*ends.reshape(-1, 2).T)
            foot = self.low(ends.reshape(-1, 2), top)
            if (top - foot).max(initial=0) < STEP and not tilted[k]:
                continue
            cm = lambda p: np.round((p - corner) * 100)
            # On the grid of whole centimetres first, as rounding later could make an outline cross itself.
            whole = box(0, 0, cell, cell)
            inner = shapely.set_precision(translate(own.intersection(squares[k]), *-corner), 0.01).intersection(whole)
            outer = shapely.set_precision(whole.difference(inner), 0.01)
            mine_first = len(pieces)
            for shape, street in ((inner, True), (outer, False)):
                for g in shapely.get_parts(shape):
                    if g.geom_type != "Polygon" or g.area < 1e-9:
                        continue
                    for h in shapely.get_parts(shapely.constrained_delaunay_triangles(g)) if len(g.interiors) else [g]:
                        p = shapely.get_coordinates(shapely.orient_polygons(h))[:-1] + corner
                        z = bank(*p.T)
                        if street:
                            z = self.low(p, z)
                        pieces.append([i, j, *np.column_stack([cm(p), np.round(z * 100)]).astype(int).ravel().tolist()])
            # An edge that runs less than a centimetre from a corner of the square may have lost it: that keeps the height it has in
            # the grid, for its last centimetre only, or the whole square would be a ramp.
            for x, y in ((0, 0), (cell, 0), (0, cell), (cell, cell)):
                at_corner = corner[None] + [x, y]
                level = round(float(self(at_corner, bank(*at_corner.T))[0]) * 100)
                own_z = [(piece, m) for piece in pieces[mine_first:] for m in range(2, len(piece), 3) if piece[m] == round(x * 100) and piece[m + 1] == round(y * 100)]
                if own_z and min(abs(piece[m + 2] - level) for piece, m in own_z) > 1:
                    fan = [[x, y], [abs(x - 0.01), y], [x, abs(y - 0.01)]]
                    pieces.append([i, j, *(n for q in (fan if round(x) == round(y) else fan[::-1]) for n in (round(q[0] * 100), round(q[1] * 100), level))])
            if not len(ends):
                continue
            along = ends[:, 2:] - ends[:, :2]
            left = np.column_stack([-along[:, 1], along[:, 0]]) / np.hypot(*along.T)[:, None]
            turned = ~shapely.contains_xy(own, *((ends[:, :2] + ends[:, 2:]) / 2 + left * 0.01).T)
            self.walled.append(ends.reshape(-1, 2))
            sides = np.hstack([ends.reshape(-1, 2), foot[:, None], top[:, None]]).reshape(-1, 2, 4)
            sides[turned] = sides[turned][:, ::-1]
            for s in sides:
                if (s[:, 3] - s[:, 2]).max() > STEP:
                    walls.append([i, j, *np.column_stack([cm(s[:, :2]), np.round(s[:, 2:] * 100)]).astype(int).ravel().tolist()])
        return pieces, walls
