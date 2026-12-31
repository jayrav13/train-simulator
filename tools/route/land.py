"""Where the land beside the track is not as the survey has it: low between the tracks of a station, and cut at the
edge of a street that a bank would otherwise lie over. Coordinates as in build.py."""

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d, grey_opening
from scipy.spatial import cKDTree
from shapely import LineString, STRtree, box, prepare, unary_union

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


class Streets:
    """Streets beside and below a raised line. They stay as high as they are in their middle, and where the bank of the
    line would cover them the land is cut along their edge, for a wall to stand there."""

    def __init__(self, ways, geometry, lines, spans, dem, nearest):
        """`spans` are the middle of the bridges of the line, `nearest` gives for places the distance to a track in the open,
        and the height of its rails."""
        self.nearest = nearest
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
                z = grey_opening(dem(*at.T), int(HUMP / SAMPLE), mode="nearest")
                places.append(at)
                heights.append(gaussian_filter1d(z, 2, mode="nearest"))
            areas.append(line.intersection(near).buffer(s[1] / 2 + VERGE, cap_style="round" if s[0] == streets.ROAD else "flat"))
        self.parts, self.walled = np.array([]), []
        self.carried = unary_union([s.buffer(ROOM + 1.5, cap_style="flat") for s in spans])
        if not areas:
            return
        self.middle, self.level = cKDTree(np.vstack(places)), np.concatenate(heights)
        keep = unary_union([line.buffer(ROOM) for line in lines]).difference(self.carried)
        # Strips between a street and its sidewalk go with them.
        whole = unary_union(areas).buffer(1.5).buffer(-1.5).intersection(near).difference(keep).simplify(0.15)
        self.parts = np.array([p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4])
        self.tree = STRtree(self.parts)

    def inside(self, p):
        out = np.zeros(len(p), bool)
        if len(self.parts):
            out[self.tree.query(shapely.points(p), predicate="within")[0]] = True
        return out

    def low(self, p, bank):
        """Height of a street at places where the bank is this high."""
        d, rail = self.nearest(p)
        own = self.level[self.middle.query(p)[1]]
        part = np.clip(rail - own - 0.5, 0, 1) * np.clip((REACH - d) / FADE, 0, 1)
        deep = np.maximum(part * (bank - own), 0)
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
        near = unary_union(shapely.points(np.vstack(self.walled)[::4]).tolist()).buffer(ROOM + 4, quad_segs=2)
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
        which, part = STRtree(shapely.boundary(mine)).query(squares, predicate="intersects")
        for k in np.unique(which):
            i, j = at[k].tolist()
            corner = np.array([x0 + i * cell, y0 + j * cell])
            own = unary_union(mine[part[which == k]])
            line = [g for g in shapely.get_parts(own.boundary.intersection(squares[k])) if g.geom_type == "LineString"]
            ends = np.vstack([np.hstack([c[:-1], c[1:]]) for c in map(shapely.get_coordinates, line)]) if line else np.zeros((0, 4))
            ends = ends[np.hypot(*(ends[:, 2:] - ends[:, :2]).T) > 0.005]
            if not len(ends):
                continue
            top = bank(*ends.reshape(-1, 2).T)
            foot = self.low(ends.reshape(-1, 2), top)
            if (top - foot).max() < STEP:
                continue
            cm = lambda p: np.round((p - corner) * 100)
            for shape, street in ((own.intersection(squares[k]), True), (squares[k].difference(own), False)):
                for g in shapely.get_parts(shape):
                    if g.geom_type != "Polygon" or g.area < 1e-9:
                        continue
                    for h in shapely.get_parts(shapely.constrained_delaunay_triangles(g)) if len(g.interiors) else [g]:
                        p = shapely.get_coordinates(shapely.orient_polygons(h))[:-1]
                        z = bank(*p.T)
                        if street:
                            z = self.low(p, z)
                        pieces.append([i, j, *np.column_stack([cm(p), np.round(z * 100)]).astype(int).ravel().tolist()])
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
