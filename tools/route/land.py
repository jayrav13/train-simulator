"""Where the land beside the track is not as the survey has it: low between the tracks of a station, and cut at the
edge of a street that a bank would otherwise lie over. Coordinates as in build.py."""

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter1d, grey_closing, grey_opening
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
from shapely import LineString, Point, Polygon, STRtree, box, prepare, unary_union
from shapely.affinity import translate

import streets

BELOW = 0.75  # from the rails down to the land that carries them, m
GAP = 20.0  # tracks up to twice this far apart belong together at a station
ALONGSIDE = 60.0  # that far past the platforms the land between them is kept as low
RISE = 0.25  # and from there it may rise like this
GENTLE = 0.8  # the slope beside it, which the grid of the ground can just follow without teeth
SLOPED = 12.0  # and how far that is looked at, m
OUTWARDS = np.arange(3.0, 16.0, 3.0)  # how far out from a place behind a platform the foot of its back is looked for, m
FOREGROUND = 4.5  # before a building a bank runs out over this, m
CONE = 9.0  # at the end of a platform the bank behind it is gone after so far, m
REACH = 30.0  # streets this close to a track keep their own height
FADE = 6.0  # over this distance before that they come to lie on the land as it is
ROOM = 4.6  # from the middle of a track: what the rails and poles stand on
VERGE = 0.5  # of low land beside a street
HUMP = 36.0  # what is narrower than this across a street is not part of it, but what is left of a bridge in the survey
SAMPLE = 2.0
TRENCH = 2.4  # from the middle of a track to the wall between it and a higher one, at most, m
CLOSE = 7.0  # tracks this far apart have a wall between them rather than a bank
CLOSE_OWN = 8.5  # the same beside a main track on a level of its own, whose bank would reach over the ties of the others through the grid of the ground, m
PIECE = 3.0  # a little more than half the way between two points of a track, for the piece of it that is nearest to one of them, m
ROUND = 30.0  # what lies this far around such a track is looked at with that, m
BANK = 14.0  # from the middle of a track to where the land is as the survey has it, m
HALF = 2.3  # a little less than half the way between two points of a track, m
WING = 20.0  # from the middle of a track to where the wall at the end of a bridge ends, m
ABUTMENT = 3.0  # a bridge that ends this much above the land gets a wall there, m
STEP = 0.05  # lower walls are left out, m
ROUGH = 0.12  # the land is cut along the edge of a street where its grid would be off by more than this there, m
WIDE = 250.0  # streets up to this far from a track have a bed of their own, m
DIP = 16.0  # what is narrower than this along a street and lower than it is a ditch or a gap in the survey, m
STEEPEST = 0.15  # no bed is steeper than this along the street
EVEN = 5.0  # unevenness along a bed is smoothed out over about this distance, m
SHOULDER = 4.0  # beside a street up to which the land is as high as the street, where the ground has its finer grid, m
FOOT = 9.0  # and from where it is as the survey has it, m
LEDGE = 12.0  # a street this close above a track, from its edge to the middle of the track, may need a wall, m
NARROW = 9.5  # and so may one this close above another street, from edge to edge, m
DROP = (0.6, 1.0)  # how much higher it has to be for a wall to begin, and to stand in full, m
KERB = 11.0  # a sidewalk this close to the middle of a street belongs to it, m
WALLED = 120.0  # further from a track no walls are made between streets, m
EASED = (2.0, 3.0)  # between two streets kept high side by side no wall can stand: up to this step there is a slope, and from the second on none, m
LOW = (0.15, 0.3)  # and the same right beside a track, where a low wall would stop and begin again otherwise, m
FALL = 0.3  # and for one to begin between two streets that lie side by side: if lower, streets that meet got bumps and torn walls, m
TIPPED = 60.0  # so close to a track, m
SHORTEST = 20.0  # a bridge that is shorter ends at the next one, and its far end stands on the land that the wall would take away, m
SLACK = 0.3  # the outline that the wall stands on is made simpler, so a place below it can lie this far behind, m: as high as the street, it was the tip of a cone
AHEAD = 5.0  # its foot is as low as the land so far on, m
SHEER_END = 2.5  # a street that ends at a bridge so far above the land below that has a wall across its end, m
UNDER = 0.25  # walls stand a little above the land behind them, but below a bridge that goes on from there they end this much lower, m
EDGE = 0.3  # the land stays low this far beyond the edge of a platform, m
APART = 50.0  # outlines are made simpler in squares of this size, each on its own, m
SLOPE = 1.5  # the steepest that land is made to rise or fall beside a track


def yard(platforms, lines, skip):
    """The land between the tracks and under the platforms of stations, and what it may rise to above the rails. Around that it may climb as a slope does:
    where it was as the survey has it from one step to the next, the edge of a cutting stood behind the platform as a row of teeth (#318). Not where `skip` says so: stations made by hand stand on the land as it was."""
    if not platforms:
        return lambda p: np.full(len(p), np.inf)
    whole = unary_union(platforms)
    about = whole.buffer(ALONGSIDE + 40 / RISE)
    between = unary_union([*[line.intersection(about) for line in lines], whole]).buffer(GAP).buffer(-GAP)
    # Every corner of a square of the ground that a platform touches is below it.
    under = unary_union([between, whole.buffer(4)])
    wider = under.buffer(SLOPED, quad_segs=3)
    prepare(wider)
    around = STRtree(platforms)
    pieces = STRtree(shapely.get_parts(under))

    def rise(p):
        out = np.full(len(p), np.inf)
        i = np.flatnonzero(shapely.contains_xy(wider, *p.T))
        if len(i):
            away = around.query_nearest(shapely.points(p[i]), return_distance=True, all_matches=False)[1]
            off = pieces.query_nearest(shapely.points(p[i]), return_distance=True, all_matches=False)[1]
            out[i] = np.where((off > 0) & skip(p[i]), np.inf, RISE * np.maximum(away - ALONGSIDE, 0) + GENTLE * off)
        return out
    return rise


class Behind:
    """Platforms with nothing but land behind them. Their back is a wall down to the ground, so no bank is made there: one came out behind it, which
    the streets below cut into mounds (San Bruno, #318). It ends below the platform, and leans against the back as a cone at either end."""

    def __init__(self, platforms, laid, skip):
        """`laid` are all tracks with points `q`, as one list after the other, and `skip` tells at which places all stays as it is."""
        q = np.vstack([t["q"] for t in laid.values()])
        self.q, self.way = q, np.vstack([np.gradient(t["q"], axis=0) for t in laid.values()])
        self.way /= np.hypot(*self.way.T)[:, None]
        self.front, share = np.full((len(q), 2), np.inf), np.zeros((len(q), 2))
        tree, points, left = cKDTree(q), STRtree(shapely.points(q)), np.column_stack([-self.way[:, 1], self.way[:, 0]])
        for g in platforms:
            i = np.sort(points.query(g, predicate="dwithin", distance=4))
            i = i[~skip(q[i])] if len(i) else i
            for side, sign in enumerate((1, -1)):
                out = left[i] * sign
                met = shapely.intersection(shapely.linestrings(np.stack([q[i], q[i] + out * 16], 1)), g)
                for k, n, m in zip(i, out, met):
                    if m.is_empty:
                        continue
                    far = (shapely.get_coordinates(m) - q[k]) @ n
                    # Not an island, and not one that belongs to a track further on
                    if far.min() < 4 and far.max() < 15 and tree.query(q[k] + n * (far.max() + 3))[0] > far.max() + 2:
                        self.front[k, side], share[k, side] = far.min(), 1
        start, self.share = 0, share.copy()
        for t in laid.values():
            n = len(t["q"])
            for side in (0, 1):
                on = share[start:start + n, side] > 0
                if on.any():
                    off = np.flatnonzero(~on)
                    gone = np.abs(np.arange(n)[:, None] - off).min(1) if len(off) else np.full(n, n)
                    self.share[start:start + n, side] = np.clip((gone * 5.0 - 2.5) / CONE, 0, 1) * on
            start += n
        self.start = np.concatenate([np.full(len(t["q"]), s) for t, s in zip(laid.values(), np.cumsum([0, *(len(t["q"]) for t in laid.values())]))])
        self.end = np.concatenate([np.full(len(t["q"]), s + len(t["q"]) - 1) for t, s in zip(laid.values(), np.cumsum([0, *(len(t["q"]) for t in laid.values())]))])
        self.any = self.share.any(1)

    def __call__(self, p, i):
        """How much of the bank is left out at places whose track is the one at the point `i` of each, from 0 to 1, and the way out from the
        track for each: the survey has the foot of a wall a little further on, as its own line of the wall is often a step beyond the platform."""
        out, further = np.zeros(len(p)), np.zeros((len(p), 2))
        k = np.flatnonzero(self.any[i])
        if len(k):
            i = i[k]
            away = p[k] - self.q[i]
            along, across = (away * self.way[i]).sum(1), away[:, 1] * self.way[i, 0] - away[:, 0] * self.way[i, 1]
            side = (across < 0).astype(int)
            j = np.clip(i + np.sign(along).astype(int), self.start[i], self.end[i])
            w = np.clip(np.abs(along) / 5.0, 0, 1)
            share = self.share[i, side] * (1 - w) + self.share[j, side] * w
            out[k] = share * np.clip((np.abs(across) - self.front[i, side] - 0.7) / 1.5, 0, 1)
            further[k] = np.column_stack([-self.way[i, 1], self.way[i, 0]]) * np.sign(across)[:, None]
        return out, further


class Houses:
    """Buildings beside the line, which its bank may not reach into: the survey has the foot of the bank before them, and the rule for it does not (#318)."""

    def __init__(self, outlines, lines):
        near = unary_union([line.buffer(BANK) for line in lines])
        prepare(near)
        self.tree = STRtree([g for g in outlines if near.intersects(g)])

    def __call__(self, p, d):
        """How much of the bank is left at places this far from a track, from 0 to 1"""
        out = np.ones(len(p))
        k = np.flatnonzero(d < BANK)
        if len(k) and len(self.tree):
            i, off = self.tree.query_nearest(shapely.points(p[k]), max_distance=FOREGROUND, return_distance=True, all_matches=False)
            # None of it is taken from below the track itself.
            out[k[i[0]]] = np.maximum(np.clip((off - 0.5) / (FOREGROUND - 0.5), 0, 1), np.clip((6 - d[k[i[0]]]) / 1.5, 0, 1))
        return out


def eased(shape, *by):
    """A shape grown or shrunk by each of these in turn. Its outlines begin at a fixed corner each and come in a fixed order before every step: `unary_union`
    begins them anywhere, and `buffer` leaves out other corners then, so that a new track moved a few of them all along the line, and many heights (#305)."""
    for v in by:
        shape = shapely.normalize(shape).buffer(v)
    return shapely.normalize(shape)


def part(p, by):
    """A piece of an outline with fewer corners. One that only reaches a little over the border of a square keeps its farthest corner: made straight it would lie
    right on that border, which may be one between two chunks of the ground, and no wall is made there."""
    q = shapely.get_coordinates(LineString(p).simplify(by))
    on = [k for k in (0, 1) if len(q) == 2 and len(p) > 2 and np.abs(q[:, k] - round(q[0, k] / APART) * APART).max() < 1e-6]
    if on:
        far = np.abs(p[:, on[0]] - q[0, on[0]])
        if far.max() > 1e-6:
            return np.vstack([q[:1], p[[far.argmax()]], q[1:]])
    return q


def simpler(shape, by):
    """A shape with fewer corners, which moves its outlines by no more than `by`. What lies within one square of `APART` is made simpler on its own, as the
    outlines of all streets near the line run together: what is added at one end of them changed which corners were kept at the other (#305)."""
    def ring(line):
        p = shapely.get_coordinates(line)
        cell = np.floor(p / APART)
        points, ends = [p[:1]], []
        at = 1
        for k in np.flatnonzero((cell[1:] != cell[:-1]).any(1)):
            a, b = p[k], p[k + 1]
            points.append(p[at:k + 1])
            at = k + 1
            t = {(v * APART - a[n]) / (b[n] - a[n]) for n in (0, 1) for v in range(int(min(cell[k:k + 2, n])) + 1, int(max(cell[k:k + 2, n])) + 1)}
            first = sum(map(len, points))
            points.append(a + (b - a) * np.array(sorted(t))[:, None])
            ends += range(first, first + len(t))
        p = np.vstack([*points, p[at:]])
        if not ends:
            return shapely.get_coordinates(LineString(p).simplify(by))
        p = np.vstack([p[ends[0]:-1], p[:ends[0] + 1]])
        ends = [*(k - ends[0] for k in ends), len(p) - 1]
        return np.vstack([p[:1], *[part(p[a:b + 1], by)[1:] for a, b in zip(ends, ends[1:])]])
    out = []
    for g in shapely.get_parts(shapely.normalize(shape)):
        if g.geom_type == "Polygon" and not g.is_empty:
            shell, *holes = [ring(r) for r in (g.exterior, *g.interiors)]
            out.append(Polygon(shell, [h for h in holes if len(h) > 3]).buffer(0) if len(shell) > 3 else Polygon())
    return shapely.normalize(unary_union(out))


class Nearest:
    """The nearest of some tracks to places. To the track itself and not its points, which are 5 m apart: beside one 5 m away those are up to 0.6 m further
    off, and where the land may rise from there, a low wall went up and down with them, or came out of the ground in pieces (`torn`, #306)."""

    def __init__(self, tracks, shown):
        """`tracks` have points `q` and heights `z`, and `shown` tells which points of all of them count."""
        q, z = (np.concatenate([t[k] for t in tracks]) for k in ("q", "z"))
        way, rise = (np.concatenate([np.gradient(t[k], axis=0) for t in tracks]) for k in ("q", "z"))
        long = np.hypot(*way.T)
        first = np.zeros(len(q), bool)
        first[np.cumsum([0, *(len(t["q"]) for t in tracks)])[:-1]] = True
        # How far the track goes on to each side of a point, as far as that is the nearest one
        self.back, self.ahead = (np.where(end, 0, long / 2 + 0.1)[shown] for end in (first, np.roll(first, -1)))
        self.q, self.z, self.way, self.rise = q[shown], z[shown], (way / long[:, None])[shown], (rise / long)[shown]
        self.tree = cKDTree(self.q)

    def __call__(self, p):
        """How far off it is, and the height of its rails there"""
        # Between two tracks the nearest point can be one of the further track, by turns every few metres.
        i = self.tree.query(p, k=range(1, min(6, len(self.q)) + 1))[1]
        away = p[:, None] - self.q[i]
        along = (away * self.way[i]).sum(2)
        on = np.clip(along, -self.back[i], self.ahead[i])
        d = np.hypot((away[:, :, ::-1] * self.way[i] * [1, -1]).sum(2), along - on)
        best = np.arange(len(p)), d.argmin(1)
        return d[best], (self.z[i] + self.rise[i] * on)[best]


class Beside:
    """Tracks close beside or below higher ones, such as on the ramp to a tunnel or under a flyover. The land follows the nearest
    track, so it would lie over them: they get a trench as wide as themselves, or clear ground below a bridge."""

    def __init__(self, laid, z, bridge, inside):
        q = np.vstack([t["q"] for t in laid.values()])
        own = np.concatenate([np.full(len(t["q"]), k) for k, t in enumerate(laid.values())])
        self.apart, under = np.full(len(q), np.inf), np.zeros(len(q), bool)
        alone = np.concatenate([t["own"] if "own" in t else np.zeros(len(t["q"]), bool) for t in laid.values()])
        # How far tracks are from each other is asked by their lines rather than their points, which are 5 m apart, or the walls would be
        # in pieces wherever tracks are 6 to 7 m from each other (#212, #306). Beside one of those on a level of its own they may be a little further.
        i, j = cKDTree(q).query_pairs(max(CLOSE_OWN, np.hypot(CLOSE, PIECE)), output_type="ndarray").T
        self.anew = cKDTree(q[alone]).query(q)[0] < ROUND if alone.any() else alone
        self.q, self.way = q, np.vstack([np.gradient(t["q"], axis=0) for t in laid.values()])
        self.way /= np.hypot(*self.way.T)[:, None]
        apart = self.off(q[j], i)
        near = (apart <= CLOSE) | (self.anew[i] & (np.hypot(*(q[i] - q[j]).T) <= CLOSE_OWN))
        i, j, apart = i[near], j[near], apart[near]
        i, j = np.where(z[i] < z[j], i, j), np.where(z[i] < z[j], j, i)
        # Almost that far apart there is room for a slope: a low wall there came and went with every few centimetres (#306).
        step = np.where(self.anew[i], 0.5, np.interp(apart, [CLOSE - 1.5, CLOSE], [0.5, 1]))
        good = (z[j] - z[i] > step) & (own[i] != own[j]) & ~inside[i] & ~inside[j] & ~bridge[i]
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
        whole = simpler(eased(unary_union(pieces), 0.2, -0.2), 0.05)
        self.parts = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4]
        self.area = unary_union(self.parts).buffer(0.02)
        prepare(self.area)

    def off(self, p, m):
        """How far places are from the piece of track around a point of it each: past its end, and where the next points are in a trench, that is all there is of it."""
        away, way = p - self.q[m], self.way[m]
        return np.hypot((away[:, ::-1] * way * [1, -1]).sum(1), np.maximum(np.abs((away * way).sum(1)) - PIECE, 0))

    def nearest(self, p, d, i):
        """The track that the land at a place belongs to: the higher one, except on the open side of a lower one."""
        k = np.flatnonzero(self.low[i])
        if len(k):
            j = self.others.query(p[k])[1]
            far, here, close = self.off(p[k], self.rest[j]), self.off(p[k], i[k]), np.where(self.anew[i[k]], CLOSE_OWN, CLOSE)
            # Only from a track that is itself close. Where the gap opens it is shared halfway again, step by step, or the bank would end at once.
            share = np.clip((close - far - here) / 2, 0, 1)
            on = (far < self.apart[i[k]] + 1) & (far - here < share * close)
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

    def __init__(self, laid, bridge, dem, skip, even):
        """`even` is the land as the grid of the ground takes it: where what is left low ends it goes by that, or walls would stand where the two differ (#318)."""
        self.dem, self.even, self.parts = dem, even, []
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
        left = simpler(eased(whole.difference(unary_union(high)), -0.2, 0.2), 0.05)
        self.parts = [p for p in shapely.get_parts(left) if p.geom_type == "Polygon" and p.area > 4]
        self.ends, self.lines = np.array(ends), np.array(lines)
        self.near = cKDTree(self.ends[:, :2])

    def floor(self, p):
        """The survey has the foot of a sheer end a little further on than its top, so near the wall the land is as high as it is there."""
        i = self.near.query(p)[1]
        off, away = shapely.distance(self.lines[i], shapely.points(p)), p - self.ends[i, :2]
        r = np.clip(4 - 0.8 * off, 0, 3)
        z = np.minimum(self.dem(*p.T), self.dem(*(p + self.ends[i, 2:] * r[:, None]).T))
        # At the wall itself the survey as it is: smoothed, its foot rises out of the street below.
        edge = np.maximum(np.clip((off - 4) / 2.5, 0, 1), np.clip((np.abs(away[:, 0] * self.ends[i, 3] - away[:, 1] * self.ends[i, 2]) - WING + 3.5) / 2.5, 0, 1))
        k = np.flatnonzero(edge)
        if len(k):
            z[k] += (self.even(*p[k].T) - z[k]) * edge[k]
        return z


def unit(v):
    return v / np.hypot(*v)


def solid(g):
    """A shape without what is left of it as lines and points, where it only touches another: overlays cannot take both at once."""
    return g if g.geom_type == "Polygon" else unary_union([p for p in shapely.get_parts(g) if p.geom_type in ("Polygon", "MultiPolygon")])


class Beds:
    """The land below streets, level from edge to edge. The survey has each bank and cutting beside them, but the grid of the
    ground is too coarse for those, and would take the edge of the street up and down with it. So the land is as high as the
    middle of the street up to a little beyond its edge, and from there it runs evenly to where the survey has it."""

    def __init__(self, ways, geometry, lines, dem, nearest, fine, skip):
        """`nearest` is as for `Streets`, `fine` tells which places have the finer grid, whose squares are half as wide, and `skip`
        how much of this is left out at places, from 0 to 1."""
        self.nearest, self.fine, self.skip, self.below = nearest, fine, skip, dem.below
        self.keepers, self.keeps, self.tips = None, np.zeros(0, int), {}
        near = unary_union([line.buffer(WIDE, quad_segs=2) for line in lines])
        prepare(near)
        own = [(w, g, s) for w in ways if w["type"] == "way" and len(w["geometry"]) > 1 and (s := streets.shape(w["tags"])) and s[0] != streets.PATH
               for g in [geometry(w)] if near.intersects(LineString(g))]
        self.pieces = None
        if not own:
            return
        # A point for every node of the map, which streets share where they meet, and some between.
        at, of, runs, a, b, long = {}, [], [], [], [], []
        for w, g, s in own:
            run = []
            for k, n in enumerate(w["nodes"]):
                if k:
                    far = np.hypot(*(g[k] - g[k - 1]))
                    m = max(int(np.ceil(far / SAMPLE)), 1)
                    more = list(range(len(of), len(of) + m - 1))
                    of += [g[k - 1] + (g[k] - g[k - 1]) * v / m for v in range(1, m)]
                    last = run[-1]
                else:
                    more, far, m = [], 0, 1
                if n not in at:
                    at[n] = len(of)
                    of.append(g[k])
                if k:
                    path = [last, *more, at[n]]
                    a += path[:-1]
                    b += path[1:]
                    long += [max(far / m, 0.05)] * m
                run += [*more, at[n]]
            runs.append(np.array(run))
        self.at, a, b, long = np.array(of), np.array(a), np.array(b), np.array(long)
        z, seen = np.zeros(len(of)), np.zeros(len(of))
        ends = {}
        for k, (w, *_) in enumerate(own):
            for end in (0, -1):
                ends.setdefault(w["nodes"][end], []).append((k, end))
        for k, (w, g, s) in enumerate(own):
            before, after = (self.beyond(own, runs, ends, k, end) for end in (0, -1))
            run = np.concatenate([before[::-1], runs[k], after])
            q = self.at[run]
            along = np.gradient(q, axis=0)
            side = np.column_stack([-along[:, 1], along[:, 0]]) / np.maximum(np.hypot(*along.T), 1e-6)[:, None] * s[1] * 0.3
            h = np.median([dem(*(q + side * v).T) for v in (-1, 0, 1)], axis=0)
            wide = lambda size: max(min(int(size / SAMPLE), len(h) // 2), 1)
            h = grey_opening(h, wide(HUMP), mode="nearest")
            h = grey_closing(h, wide(DIP), mode="nearest")
            mine = slice(len(before), len(before) + len(runs[k]))
            np.add.at(z, runs[k], h[mine])
            np.add.at(seen, runs[k], 1)
        z /= np.maximum(seen, 1)
        # A street that begins right beside the track is not higher there than the land below the rails, unless so much that a wall stands between.
        d, rail = self.nearest(self.at)
        wide = np.zeros(len(of))
        for (_, _, s), run in zip(own, runs):
            wide[run] = np.maximum(wide[run], s[1] / 2)
        over = np.maximum(z - (rail - dem.below(*self.at.T) + SLOPE * np.maximum(d - wide - ROOM, 0)), 0)
        first, full = steps(d - wide - ROOM)
        z -= over * (1 - np.clip((over - first) / (full - first), 0, 1))
        # Even along each street, and the same wherever streets meet.
        n = len(z)
        pull = EVEN ** 2 / long
        m = coo_matrix((np.concatenate([-pull, -pull, pull, pull]), (np.concatenate([a, b, a, b]), np.concatenate([b, a, a, b]))), (n, n))
        part = np.zeros(n)
        np.add.at(part, a, long / 2)
        np.add.at(part, b, long / 2)
        z = splu((m + diags(part)).tocsc()).solve(part * z)
        high, low = z.copy(), z.copy()
        for _ in range(60):
            np.maximum.at(high, a, high[b] - STEEPEST * long)
            np.maximum.at(high, b, high[a] - STEEPEST * long)
            np.minimum.at(low, a, low[b] + STEEPEST * long)
            np.minimum.at(low, b, low[a] + STEEPEST * long)
        self.z = (high + low) / 2
        pieces, half, where, self.of, self.about, self.shared, self.tips = [], [], [], [], [], {}, {}
        # Which way bridges lead on from the nodes at their ends
        carried = {w["nodes"][end]: unit(g[other] - g[end]) for w in ways if w["type"] == "way" and len(w["geometry"]) > 1 and w["tags"].get("bridge", "no") != "no" and w["tags"].get("highway") in streets.CLASS
                   for g in [geometry(w)] if LineString(g).length > SHORTEST for end, other in ((0, 1), (-1, -2))}
        for w, g, _ in own:
            for k, n in enumerate(w["nodes"]):
                # Another street goes on there too, or passes.
                if n in carried and any(unit(g[o] - g[k]) @ carried[n] > 0.3 for o in (k - 1, k + 1) if 0 <= o < len(g) and np.hypot(*(g[o] - g[k])) > 0.1):
                    del carried[n]
        for k, ((w, g, s), run) in enumerate(zip(own, runs)):
            # Where it goes on as a bridge and nothing else does: for its pieces near there, the place, the way out on to that bridge, and its height
            last = (len(run) - 2) // 15
            for end, near in ((0, (0,)), (-1, (last, last - 1) if last and len(run) - 1 - 15 * last < 12 else (last,))):
                if (n := w["nodes"][end]) in carried:
                    for m in near:
                        self.tips.setdefault(len(pieces) + m, []).append((g[end], carried[n], float(self.z[run[end]])))
            for i in range(0, len(run) - 1, 15):
                some = run[i:i + 16]
                pieces.append(LineString(self.at[some]))
                half.append(s[1] / 2)
                where.append(some)
                self.of.append(k)
                self.about.append(set(run[max(i - 10, 0):i + 26].tolist()))
        self.pieces, self.half = np.array(pieces), np.array(half)
        # Distances along all of them, one after the other in one list
        self.jump = np.cumsum([0, *(shapely.length(self.pieces) + 1)])[:-1]
        self.chain = np.concatenate([j + np.concatenate([[0], np.cumsum(np.hypot(*np.diff(self.at[w], axis=0).T))]) for j, w in zip(self.jump, where)])
        self.heights = np.concatenate([self.z[w] for w in where])
        self.tree = STRtree(shapely.buffer(self.pieces, self.half + 2 * FOOT, quad_segs=3))

    def beyond(self, own, runs, ends, k, end):
        """Points along the street that goes on most nearly straight from one end of a way, if there is one."""
        out, used, n = [], {k}, own[k][0]["nodes"][end]
        run = runs[k] if end else runs[k][::-1]
        way = self.at[run[-1]] - self.at[run[max(len(run) - 4, 0)]]
        while len(out) < HUMP / SAMPLE:
            best = None
            for j, e in ends.get(n, []):
                if j in used:
                    continue
                other = runs[j][::-1] if e else runs[j]
                ahead = self.at[other[min(3, len(other) - 1)]] - self.at[other[0]]
                fit = way @ ahead / max(np.hypot(*way) * np.hypot(*ahead), 1e-6)
                if fit > 0.7 and (best is None or fit > best[0]):
                    best = fit, j, e, other
            if best is None:
                break
            _, j, e, other = best
            used.add(j)
            out += other[1:].tolist()
            n = own[j][0]["nodes"][0 if e else -1]
            way = self.at[other[-1]] - self.at[other[max(len(other) - 4, 0)]]
        return np.array(out[:int(HUMP / SAMPLE)], int)

    def joint(self, i, j):
        """Where two pieces of street meet, and how far around that no wall stands between them, or None."""
        pair = (min(i, j), max(i, j))
        if pair not in self.shared:
            both = sorted(self.about[i] & self.about[j]) if self.of[i] != self.of[j] else []
            self.shared[pair] = (self.at[both], self.half[i] + self.half[j] + 3) if both else None
        return self.shared[pair]

    def abrupt(self, natural, tracks, taken):
        """The last metres of streets that go on as a bridge, where the land below that is much lower. The bed of the street would run out below the bridge
        as a cone of land behind its piers (#318): it ends there instead, with a wall across. Not where
        much of that is `taken` by a track, which would be left without a wall."""
        out, self.natural = [], natural
        for i in list(self.tips):
            kept = []
            for a, way, z in self.tips[i]:
                side = np.array([-way[1], way[0]]) * self.half[i]
                ahead = np.array([a + way * v + side * w for v in (3.0, 5.0) for w in (-0.7, 0, 0.7)])
                if not tracks.dwithin(Point(a), TIPPED) or not self.fine(a[None])[0] or self.skip(a[None])[0] or z - np.median(natural(*ahead.T)) < SHEER_END:
                    continue
                # The paint of the street ends a little further on than its line. The end wall of the bridge stands there.
                a = a + way * 0.6
                more = side * (1 + VERGE / self.half[i])
                last = Polygon([a + more, a - more, a - way * 6 - more, a - way * 6 + more])
                if last.intersection(taken).area > 0.3 * last.area:
                    continue
                kept.append((a, way))
                out.append((i, last))
            self.tips[i] = kept
        self.tips = {i: some for i, some in self.tips.items() if some}
        return out

    def foot(self, p, z):
        """Right before such a wall the land is as low as a few metres further on: the survey has a slope there, of which the grid made a cone."""
        for k, tips in self.tips.items():
            for a, way in tips:
                away = p - a
                ahead, across = away @ way, np.abs(away @ np.array([-way[1], way[0]]))
                m = np.flatnonzero((ahead > -SLACK) & (ahead < AHEAD * 2) & (across < self.half[k] + 4))
                if len(m):
                    q = p[m] + way * np.minimum(AHEAD - ahead[m] / 2, AHEAD)[:, None]
                    low = np.minimum(z[m], self.natural(*q.T))
                    z = z.copy()
                    z[m] += (low - z[m]) * np.clip((self.half[k] + 4 - across[m]) / 3, 0, 1)
        return z

    def past(self, p, i, j, beyond):
        """Distances from streets, more where a place lies past the end of one at such a wall. Beside that the slope of its bank still runs round as a cone."""
        for k, tips in self.tips.items():
            m = np.flatnonzero(j == k)
            for a, way in tips if len(m) else ():
                away = p[i[m]] - a
                ahead, across = away @ way, np.abs(away @ np.array([-way[1], way[0]]))
                beyond[m] += np.where(ahead > -SLACK, np.clip(1 - (across - self.half[k] - VERGE) / 3, 0, 1) * 4 * FOOT, 0)
        return beyond

    def ledges(self, lines, crossed, natural=None):
        """Streets that lie right beside something much lower, a track or another street, with no room for a bank between them:
        their outlines there, for the land to be cut along, and a wall to stand. Which street keeps which land high is remembered for
        its height: seen from a place alone it could as well be one that only ends above it, as at a bridge. The highest one near took the
        end of a bridge over that street for it, which made humps of 2 to 6 m (#253)."""
        if self.pieces is None:
            return []
        out = []
        tracks = unary_union(lines)
        prepare(tracks)
        levels = [np.interp(j + np.arange(0, l + 4, 4.0).clip(max=l), self.chain, self.heights) for j, l in zip(self.jump, shapely.length(self.pieces))]
        along = [shapely.line_interpolate_point(g, np.arange(0, g.length + 4, 4.0).clip(max=g.length)) for g in self.pieces]
        close = np.flatnonzero(shapely.dwithin(tracks, self.pieces, self.half + LEDGE))
        found, kept = [], {}
        for i in close.tolist():
            d, rail = self.nearest(shapely.get_coordinates(along[i]))
            # Also without a wall, where a steep bank begins right at the edge.
            gap = d - self.half[i] - ROOM
            if ((levels[i] - rail + BELOW - SLOPE * np.maximum(gap - 3, 0) > steps(gap)[0]) & (gap < LEDGE - ROOM)).any():
                found.append(self.pieces[i].buffer(self.half[i] + VERGE, cap_style="flat"))
                kept[i] = [found[-1]]
        if found:
            beside = unary_union([line.buffer(LEDGE + 2) for line in lines])
            keep = unary_union([line.buffer(ROOM) for line in lines] + [c.buffer(BANK) for c in crossed])
            out.append(eased(unary_union(found), 1, -1).intersection(beside).difference(keep))
        outlines = shapely.buffer(self.pieces, self.half, cap_style="flat")
        seen = shapely.dwithin(tracks, self.pieces, WALLED)
        for i in np.flatnonzero(seen & shapely.dwithin(tracks, self.pieces, REACH)):
            # Below the line the land is cut for both of them already.
            d, rail = self.nearest(shapely.get_coordinates(along[i]))
            seen[i] = not ((levels[i] < rail - BELOW - 0.4) & (d < REACH - FADE)).any()
        mine, lower = {}, {}
        for i, j in STRtree(self.pieces).query(shapely.buffer(self.pieces, self.half + NARROW), predicate="intersects").T.tolist():
            gap = self.half[i] + self.half[j] + NARROW
            # The next piece of a street that climbs is lower too, but no other street.
            if i == j or not seen[i] or (self.of[i] == self.of[j] and abs(i - j) < 3) or self.pieces[i].distance(self.pieces[j]) > gap:
                continue
            v = shapely.line_locate_point(self.pieces[j], along[i])
            far = shapely.distance(self.pieces[j], along[i])
            if ((far < gap) & (levels[i] - np.interp(self.jump[j] + v, self.chain, self.heights) > fall(far - gap + NARROW)[0])).any():
                own = [outlines[k] for k in range(max(j - 1, 0), min(j + 2, len(outlines))) if self.of[k] == self.of[j]]
                if met := self.joint(i, j):
                    own += shapely.buffer(shapely.points(met[0]), met[1]).tolist()
                elif self.of[i] != self.of[j]:
                    lower.setdefault(i, []).append(outlines[j])
                mine.setdefault(i, []).append(self.pieces[i].buffer(self.half[i] + VERGE, cap_style="flat")
                                              .intersection(self.pieces[j].buffer(self.half[j] + NARROW + 1)).difference(unary_union(own)))
        # No part of the upper street may lie on any of the lower ones, nor a step stand beside a level crossing.
        level = np.array([c.buffer(BANK) for c in crossed])
        near = STRtree(level)
        for i, some in mine.items():
            own = unary_union(some)
            kept.setdefault(i, []).append(own)
            out.append(own.difference(unary_union([*lower.get(i, []), *level[np.sort(near.query(own))]])))
        taken = unary_union([line.buffer(ROOM) for line in lines] + [c.buffer(BANK) for c in crossed])
        for i, tip in self.abrupt(natural, tracks, taken) if natural else ():
            kept.setdefault(i, []).append(tip)
            out.append(tip.difference(taken))
        if kept:
            self.keeps = np.array(list(kept))
            self.keepers = STRtree([unary_union(some).difference(unary_union(lower.get(i, []))) for i, some in kept.items()])
        return out

    def wall(self, p, i, j, apart, gap, free, both=False):
        """How much of a wall stands at places between two streets that lie so far apart in height, and this far from edge to edge, from 0 to 1.
        There is none around where the two meet, and none for a low step where `both` are kept high. `free` is how far walls are made at all."""
        first, full = fall(gap)
        out = np.clip((apart - first) / (full - first), 0, 1) * np.clip((NARROW - gap) / 3, 0, 1) * free
        sloped = out * np.where(both, np.clip((apart - EASED[0]) / (EASED[1] - EASED[0]), 0, 1), 1)
        met_at = np.zeros(len(out), bool)
        there = np.flatnonzero(out > 0)
        pairs, which = np.unique(np.column_stack([i, j])[there], axis=0, return_inverse=True)
        for n, pair in enumerate(pairs.tolist()):
            if met := self.joint(*pair):
                k = there[which.ravel() == n]
                out[k] *= np.clip((np.sqrt(((p[k][:, None] - met[0]) ** 2).sum(2)).min(1) - met[1]) / 6, 0, 1)
                met_at[k] = True
        return np.where(met_at, out, sloped)

    def keeping(self, points, i, j):
        """Which of the streets `j` keep the land high at the place `i` of each."""
        if self.keepers is None:
            return np.ones(len(i), bool)
        at, which = self.keepers.query_nearest(points)
        return np.isin(i * len(self.pieces) + j, at * len(self.pieces) + self.keeps[which])

    def keeps_itself(self, points, j):
        """Whether the street `j` beside each place is kept high there too."""
        own = np.full(len(self.pieces), -1)
        own[self.keeps] = np.arange(len(self.keeps))
        k = np.flatnonzero(own[j] >= 0)
        out = np.zeros(len(j), bool)
        beside = self.pieces[j[k]]
        out[k] = shapely.intersects(self.keepers.geometries[own[j[k]]], shapely.line_interpolate_point(beside, shapely.line_locate_point(beside, points[k])))
        return out

    def __call__(self, p, z, upper=False):
        """The land at places where it is `z` without streets. Where a street lies close above another one or a track, there are two
        answers: on the `upper` side of the wall between them, and below it."""
        if self.pieces is None or not len(p):
            return z
        points = shapely.points(p)
        i, j = self.tree.query(points, predicate="intersects")
        scale = np.where(self.fine(p), 1.0, 2.0)[i]
        beyond = np.maximum(shapely.distance(self.pieces[j], points[i]) - self.half[j], 0)
        if not upper:
            z, beyond = self.foot(p, z), self.past(p, i, j, beyond)
        good = beyond / scale < FOOT
        if not good.any():
            return z
        i, j, beyond, off = i[good], j[good], beyond[good], (beyond / scale)[good]
        level = np.interp(shapely.line_locate_point(self.pieces[j], points[i]) + self.jump[j], self.chain, self.heights)
        weight = (off + 0.3) ** -2.0 * (1 - off / FOOT)
        # Of two close to each other only the one on this side of the wall counts.
        ends = []
        for sign in (1, -1):
            # A nearer one goes before one that is hardly higher, or lower. Above a wall, only those count that keep the land there high.
            other = ~self.keeping(points, i, j) if upper and sign > 0 else np.zeros(len(i), bool)
            order = np.lexsort((0.15 * beyond - sign * level, other, i))
            order = order[np.concatenate([[True], np.diff(i[order]) > 0])]
            top, far, which = np.zeros(len(p)), np.zeros(len(p)), np.full(len(p), -1)
            top[i[order]], far[i[order]], which[i[order]] = level[order], beyond[order], j[order]
            ends.append((top, far, which))
        (top, a, high), (low, b, deep) = ends
        apart = top - low
        # Only where the land is cut too
        away, rails = self.nearest(p)
        free = self.fine(p) * np.clip((WALLED - away) / 10, 0, 1)
        # In powers, as the weight of the nearer one is a hundred times that of the other.
        if upper:
            part = self.wall(p[i], high[i], j, np.abs(level - top[i]), beyond + a[i], free[i], self.keeps_itself(points[i], j))
        else:
            part = self.wall(p, high, deep, apart, a + b, free)[i] * np.clip(2 * (level - low[i]) / np.maximum(apart[i], 0.01), 0, 1)
        weight = weight * 1e-4 ** part + 1e-9
        total, own, least = np.zeros(len(p)), np.zeros(len(p)), np.full(len(p), np.inf)
        np.add.at(total, i, weight)
        np.add.at(own, i, weight * level)
        np.minimum.at(least, i, off)
        on = np.flatnonzero(total > 0)
        own = own[on] / total[on]
        share = np.clip((FOOT - least[on]) / (FOOT - SHOULDER), 0, 1) * (1 - self.skip(p[on]))
        d, rail = away[on], rails[on]
        if not upper:
            # Where the line lies higher `Streets` cuts the land.
            share *= 1 - beneath(d, rail - own)
        new = z[on] + share * (own - z[on])
        room = SLOPE * np.maximum(d - ROOM, 0)
        below = self.below(*p[on].T)
        most = np.maximum(z[on], rail - below + room)
        if upper:
            # Not for a low step where there is room for a bank.
            first, full = steps(d - ROOM)
            most += np.clip((new - most - first) / (full - first), 0, 1) * 100
        out = z.copy()
        out[on] = np.clip(new, np.minimum(z[on], rail - below - room), most)
        return out


def between(some, others, least, same=False):
    """The walls between pieces of ground that lie side by side, in whole centimetres, where one is higher than the other by more than
    `least`: x, y, foot and top at both ends, the lower land on the left, and whether a street kept high is one of the two.
    Each piece is its side and its corners, anticlockwise. With the `same` list twice each pair counts once."""
    def edges(list_of):
        a = np.vstack([q for _, q in list_of])
        b = np.vstack([np.roll(q, -1, 0) for _, q in list_of])
        which = np.repeat(np.arange(len(list_of)), [len(q) for _, q in list_of])
        return a.astype(float), b.astype(float), which, np.array([side for side, _ in list_of])[which]
    a, b, own, side = edges(some)
    c, d, other, side_2 = edges(others)
    along, long = b[:, :2] - a[:, :2], np.maximum(np.hypot(*(b - a)[:, :2].T), 1e-9)
    along_2, long_2 = d[:, :2] - c[:, :2], np.maximum(np.hypot(*(d - c)[:, :2].T), 1e-9)
    ahead = along / long[:, None]
    # Where each corner of the others is along each edge, and how far off it
    place = lambda p: ((p[None, :, :2] - a[:, None, :2]) * ahead[:, None]).sum(2)
    off = lambda p: np.abs((p[None, :, 0] - a[:, None, 0]) * ahead[:, None, 1] - (p[None, :, 1] - a[:, None, 1]) * ahead[:, None, 0])
    u, v = place(d), place(c)  # they run the other way round
    first, last = np.maximum(u, 0), np.minimum(v, long[:, None])
    good = (last - first > 0.9) & ((ahead @ along_2.T) < -0.8 * long_2)
    if same:
        good &= own[:, None] < other[None]
    i, j = np.nonzero(good)
    out = []
    w = np.column_stack([off(d)[i, j], off(c)[i, j]])
    for i, j, (wu, wv) in zip(i, j, w):
        t = np.array([first[i, j], last[i, j]])
        share = (t - u[i, j]) / max(v[i, j] - u[i, j], 1e-9)
        # Corners are on whole centimetres, so that two edges that are one can be that far apart.
        if np.max(wu + (wv - wu) * share) > 1.5:
            continue
        p = a[i, :2] + ahead[i] * t[:, None]
        mine, theirs = a[i, 2] + (b[i, 2] - a[i, 2]) * t / long[i], d[j, 2] + (c[j, 2] - d[j, 2]) * share
        if np.abs(mine - theirs).max() > least:
            out += [(half, bool(max(side[i], side_2[j]) > 0)) for half in uncrossed(np.column_stack([p, mine, theirs]))]
    return out


def uncrossed(wall):
    """A wall as x, y, foot and top at both ends, turned round where the land is higher on the side that was taken for the lower one,
    and in two where it is so at one end only."""
    high = wall[:, 3] - wall[:, 2]
    turned = lambda w: w[::-1][:, [0, 1, 3, 2]]
    if high.min() >= -0.01:
        return [wall]
    if high.max() <= 0.01:
        return [turned(wall)]
    middle = wall[0] + (wall[1] - wall[0]) * high[0] / (high[0] - high[1])
    halves = [np.array([wall[0], middle]), np.array([middle, wall[1]])]
    return [half if at >= 0 else turned(half) for half, at in zip(halves, high)]


def steps(gap):
    """How much higher a street has to be than the land below a track this far beside it for a wall to begin, and to stand
    in full: side by side they have no room for even a low bank."""
    wide = np.clip((gap - 3) / 4, 0, 1)
    return tuple(a + (b - a) * wide for a, b in zip(LOW, DROP))


def fall(gap):
    """The same between two streets this far from edge to edge: where a bank between them would be too steep."""
    first = FALL + 0.5 * np.maximum(gap - 2, 0)
    return first, first * 1.3 + 0.1


def beneath(d, above):
    """How much a street at this distance from a track, whose rails are so far above it, keeps its height by a cut in the land. For a
    small step a graded slope is enough, where there is room for one."""
    wide = np.clip((d - ROOM - 1) / 4, 0, 1)
    return np.clip((above - BELOW - 0.1 - 0.3 * wide) / (0.2 + 0.4 * wide), 0, 1) * np.clip((REACH - d) / FADE, 0, 1)


class Streets:
    """Streets beside and below a raised line. They stay as high as they are in their middle, and where the bank of the
    line would cover them the land is cut along their edge, for a wall to stand there."""

    def __init__(self, ways, geometry, lines, spans, dem, nearest, trenches, ends, skip, beds, natural, platforms):
        """`spans` are the middle of the bridges of the line, `nearest` gives for places the distance to a track in the open,
        and the height of its rails. `trenches` are the tracks beside higher ones, whose walls are made here too,
        as are those at the `ends` of bridges. `skip` tells which places lie at a station made by hand. `beds` are the land
        below the streets, which is cut too where one lies close above a track or another street, and `natural` the land without them.
        None of them raises the land at `platforms`: where one would, it is cut along the edge of the platform, and a wall stands at its back."""
        self.beds, self.natural, self.high, self.skip = beds, natural, [], skip
        self.nearest, self.trenches, self.ends = nearest, trenches, ends
        # Streets are measured from where they come into this, every 2 m: where its outline moved a little, one was 3 m lower all at once (#305).
        near = shapely.normalize(unary_union([line.buffer(REACH) for line in lines]))
        wider = eased(near, HUMP)
        for g in (near, wider):
            prepare(g)
        areas, places, heights, walks = [], [], [], []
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
                walks.append(np.full(len(heights[-1]), s[0] == streets.PATH))
            areas.append(line.intersection(near).buffer(s[1] / 2 + VERGE, cap_style="round" if s[0] == streets.ROAD else "flat"))
        self.platforms = unary_union([g.buffer(EDGE) for g in platforms])
        self.clear = unary_union([self.platforms, *[line.buffer(ROOM) for line in lines]])
        self.stand, self.stands = shapely.MultiPolygon(), []
        self.parts, self.walled = np.array([*trenches.parts, *self.abut([])]), []
        self.middle = None
        self.carried = unary_union([s.buffer(ROOM + 1.5, cap_style="flat") for s in spans])
        self.tree = STRtree(self.parts)
        self.ledges(lines, ways, geometry)
        self.stands = self.spared(platforms)
        if not areas:
            self.parts = np.array([*self.parts, *self.stands])
            self.tree = STRtree(self.parts)
            return
        # Two streets that meet have a point in common. What is found there must not depend on how many others there are: it is
        # the mean of both, as with the lower one streets became steeper beside Palo Alto station.
        places, level, walks = np.vstack(places), np.concatenate(heights), np.concatenate(walks)
        order = np.lexsort((walks, level, *np.round(places, 3).T))
        new = np.concatenate([[True], (np.diff(np.round(places, 3)[order], axis=0) != 0).any(1)])
        group = np.cumsum(new) - 1
        level[order[new]] = np.bincount(group, level[order]) / np.bincount(group)
        order = order[new]
        self.middle, self.level, walks = cKDTree(places[order]), level[order], walks[order]
        # A sidewalk is often on a ledge above the street where that goes below the line, with no room here for a bank between them.
        # It lies as low as the street, or the edge of the street would climb to it.
        if walks.any() and not walks.all():
            d, i = cKDTree(self.middle.data[~walks]).query(self.middle.data[walks])
            self.level[walks] = np.where(d < KERB, np.minimum(self.level[walks], self.level[~walks][i]), self.level[walks])
        keep = unary_union([line.buffer(ROOM) for line in lines]).difference(self.carried)
        # Strips between a street and its sidewalk go with them. One is left beside a platform, or the two would be one cut without a wall between.
        whole = simpler(eased(unary_union(areas), 1.5, -1.5).intersection(near).difference(unary_union([keep, *trenches.parts, *[g.buffer(EDGE) for g in self.stands]])), 0.15)
        whole = eased(whole.difference(unary_union(self.high)), -0.05, 0.05)
        own = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4]
        self.parts = np.array([*trenches.parts, *own, *self.stands, *self.abut([*own, *self.stands])])
        self.tree = STRtree(self.parts)

    def ledges(self, lines, ways, geometry):
        tracks = unary_union(lines)
        prepare(tracks)
        crossed = [c for w in ways if w["type"] == "way" and len(w["geometry"]) > 1 and streets.shape(w["tags"])
                   for g in [LineString(geometry(w))] if tracks.intersects(g) for m in [g.intersection(tracks)] for c in getattr(m, "geoms", [m])]
        found = [g for g in self.beds.ledges(lines, crossed, self.natural) if not g.is_empty]
        if found:
            # Nor does one kept high between two streets reach on to a track or a platform.
            whole = simpler(eased(unary_union(found).difference(unary_union([self.clear, *self.parts])), -0.2, 0.2), 0.1)
            self.high = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 4]
        self.ledge = STRtree(self.high)

    def spared(self, platforms):
        """The parts of platforms that the bed of a street, or the slope from it, would reach over."""
        if self.beds.pieces is None or not platforms:
            return []
        found = []
        for g in platforms:
            if not len(self.beds.tree.query(g, predicate="intersects")):
                continue
            edge = shapely.get_coordinates(shapely.segmentize(g.buffer(EDGE).exterior, SAMPLE))
            a, b = edge.min(0), edge.max(0)
            p = np.stack(np.meshgrid(*(np.arange(u, v, SAMPLE) for u, v in zip(a, b))), -1).reshape(-1, 2)
            p = np.vstack([edge, p[shapely.contains_xy(g, *p.T)]])
            z = self.natural(*p.T)
            over = self.beds(p, z) - z > STEP
            if over.any():
                found.append(unary_union(shapely.buffer(shapely.points(p[over]), 5).tolist()).intersection(g.buffer(EDGE)))
        whole = simpler(eased(unary_union(found).difference(unary_union(self.trenches.parts)), -0.05, 0.05), 0.05)
        out = [p for p in shapely.get_parts(whole) if p.geom_type == "Polygon" and p.area > 1]
        self.stand = unary_union(out).buffer(0.02)
        prepare(self.stand)
        return out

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

    def dug(self, p, bank):
        """The floor of a trench, or of the land at the end of a bridge, and elsewhere the bank; and where that end is."""
        bank = self.trenches.trench(p, bank)
        at_end = shapely.contains_xy(self.open, *p.T)
        if at_end.any():
            bank = bank.copy()
            bank[at_end] = np.minimum(bank[at_end], self.ends.floor(p[at_end]))
        return bank, at_end

    def low(self, p, bank):
        """Height of a street, or of the floor of a trench, at places where the bank is this high."""
        bank, at_end = self.dug(p, bank)
        on = shapely.contains_xy(self.stand, *p.T)
        if on.any():
            bank = bank.copy()
            bank[on] = np.minimum(bank[on], self.natural(*p[on].T))
        if self.middle is None:
            return bank
        d, rail = self.nearest(p)
        own = self.level[self.middle.query(p)[1]]
        part = beneath(d, rail - own)
        # With a bed below the street, the bank there is already as much lower as it should be where the cut begins and ends.
        part = np.where(self.skip(p), part, np.minimum(4 * part, 1))
        deep = np.where(at_end | on | shapely.contains_xy(self.trenches.area, *p.T), 0, np.maximum(part * (bank - own), 0))
        # Not for every unevenness beside a street.
        return bank - deep * np.clip((deep - 0.05) / 0.1, 0, 1)

    def __call__(self, p, bank):
        i = np.flatnonzero(self.nearest(p)[0] < REACH)
        i = i[self.inside(p[i])]
        out = bank.copy()
        out[i] = self.low(p[i], bank[i])
        if self.high:
            i = np.unique(self.ledge.query(shapely.points(p), predicate="within")[0])
            out[i] = self.above(p[i])
        return out

    def above(self, p):
        """Height of a street right above a track or another street."""
        return self.dug(p, self.beds(p, self.natural(*p.T), True))[0]

    def bare(self, lines):
        """Streets are painted in their full width, but not on top of a wall beside them."""
        out = []
        # Streets are painted with round ends. At a wall across the end of one the rest of that would lie on the land below.
        for k, tips in self.beds.tips.items():
            for a, way in tips:
                # Round at its ends too, so it is wider than the street.
                reach = min(self.beds.half[k] / 2, 2.5)
                side = np.array([-way[1], way[0]]) * self.beds.half[k]
                out.append((streets.BARE, 2 * reach, LineString([a + way * (reach + 0.3) - side, a + way * (reach + 0.3) + side])))
        # The picture of the streets is blurred by a metre, which the wall hides. A street above the line is often wider than the land for it there, and
        # the rest of it lay at the foot of the wall with its kerb (#318).
        for kind, reach in ((0, ROOM - 0.6), (1, ROOM + 0.3)):
            some = [p for k, p in self.walled if k == kind]
            if some:
                at = np.unique((np.vstack(some) / 3).round() * 3, axis=0)  # in the same order each time
                near = unary_union(shapely.points(at).tolist()).buffer(ROOM + (4 if kind == 0 else 0.5), quad_segs=2)
                out += [(streets.BARE, 2 * reach, p) for line in lines for p in streets.parts(line.intersection(near).difference(self.carried))]
        return out

    def cuts(self, chunk, size, cell, bank, decks):
        """Squares of the ground that the edge of a street runs through, each in pieces: [column, row, then x, y and height
        of each corner], and the walls: [column, row, x, y, foot and top at one end, and at the other], with the
        street on the left. In centimetres, x and y from the corner of the square. `decks` are the bridges above the land.
        Also where those edges are, which is for `walled`: this runs in several processes, so it changes nothing here."""
        pieces, walls, walled = [], [], []
        x0, y0 = chunk[0] * size, chunk[1] * size
        here = box(x0, y0, x0 + size, y0 + size)
        mine = self.parts[np.sort(self.tree.query(here, predicate="intersects"))] if len(self.parts) else np.array([])
        high = np.array(self.high)[np.sort(self.ledge.query(here, predicate="intersects"))] if self.high else np.array([])
        both = np.concatenate([mine, high])
        if not len(both):
            return pieces, walls, walled
        n = round(size / cell)
        outlines, corners = {}, {}
        edge = shapely.segmentize(shapely.boundary(both), cell / 4)
        at = np.unique(np.floor((shapely.get_coordinates(edge) - [x0, y0]) / cell).astype(int), axis=0)
        # The edge may only clip a corner of a square.
        at = np.unique((at[:, None] + [[a, b] for a in (-1, 0, 1) for b in (-1, 0, 1)]).reshape(-1, 2), axis=0)
        at = at[((at >= 0) & (at < n)).all(1)]
        squares = shapely.box(x0 + at[:, 0] * cell, y0 + at[:, 1] * cell, x0 + (at[:, 0] + 1) * cell, y0 + (at[:, 1] + 1) * cell)
        which, _ = STRtree(shapely.boundary(both)).query(squares, predicate="intersects")
        # A square that is wholly on one side may still share a corner with the edge, and the grid has one height for a corner.
        middle = shapely.centroid(squares)
        within, on_high = (np.tile(shapely.contains_xy(unary_union(some), shapely.get_x(middle), shapely.get_y(middle)), 4) for some in (mine, high))
        near = np.concatenate([[x0, y0] + (at + step) * cell for step in ([0, 0], [1, 0], [0, 1], [1, 1])])
        flat = bank(*near.T)
        own_level = flat.copy()
        on_high &= ~within
        own_level[within] = self.low(near[within], flat[within])
        own_level[on_high] = self.above(near[on_high])
        grid = self(near, flat)
        tilted = (np.abs(grid - own_level) > STEP).reshape(4, -1).any(0)
        grid = grid.reshape(4, -1).T
        # Heights are asked for all squares at once: one question for thousands of places takes hardly longer than one for two.
        todo = np.union1d(which, np.flatnonzero(tilted)).astype(int)
        parts_in = []
        for some in (mine, high):
            inside = [[] for _ in todo]
            for k, m in sorted(zip(*STRtree(some).query(squares[todo], predicate="intersects").tolist())) if len(some) else ():
                inside[k].append(some[m])
            parts_in.append(inside)
        cut = []
        for k, *some in zip(todo, *parts_in):
            shapes, ends_of = [unary_union(own) for own in some], []
            for own in shapes:
                line = [g for g in ([] if own.is_empty else shapely.get_parts(own.boundary.intersection(squares[k]))) if g.geom_type == "LineString"]
                ends = np.vstack([np.hstack([c[:-1], c[1:]]) for c in map(shapely.get_coordinates, line)]) if line else np.zeros((0, 4))
                ends_of.append(ends[np.hypot(*(ends[:, 2:] - ends[:, :2]).T) > 0.005])
            cut.append((k, shapes, ends_of))
        # Of the edges of each kind: how high the land is above and below the wall there
        levels = []
        for kind in (0, 1):
            places = [ends_of[kind].reshape(-1, 2) for *_, ends_of in cut]
            p = np.vstack([np.zeros((0, 2)), *places])
            land = bank(*p.T)
            other = self.above(p) if kind else self.low(p, land)
            at_end = np.cumsum([0, *map(len, places)])
            levels.append([(u[a:b], v[a:b]) for u, v in [(other, land) if kind else (land, other)] for a, b in zip(at_end, at_end[1:])])

        def drawn(p, corner, grid):
            """Height of the two triangles that the browser makes of a square, which share the corners that are not on the diagonal from the first."""
            (u, v), (a, b, c, d) = ((p - corner) / cell).T, grid
            return np.where(u + v <= 1, a + (b - a) * u + (c - a) * v, d + (c - d) * (1 - u) + (b - d) * (1 - v))

        shaped = []
        for (k, (sunk, raised), ends_of), *tops in zip(cut, *levels):
            corner = np.array([x0 + at[k, 0] * cell, y0 + at[k, 1] * cell])
            if not tilted[k] and not any((top - foot).max(initial=0) >= STEP or np.abs(drawn(ends.reshape(-1, 2), corner, grid[k]) - foot).max(initial=0) > ROUGH
                                         for ends, (top, foot) in zip(ends_of, tops)):
                continue
            # On the grid of whole centimetres first, as rounding later could make an outline cross itself.
            whole = box(0, 0, cell, cell)
            inner, upper = (solid(shapely.set_precision(translate(solid(some.intersection(squares[k])), *-corner), 0.01).intersection(whole)) for some in (sunk, raised))
            upper = solid(upper.difference(inner))
            outer = shapely.set_precision(solid(whole.difference(inner)).difference(upper), 0.01)
            rings = []
            for shape, side in ((inner, -1), (upper, 1), (outer, 0)):
                # In a fixed order and each from a fixed corner, or a change far away gives the file other bytes (#305).
                for g in shapely.get_parts(shapely.normalize(shape)):
                    if g.geom_type != "Polygon" or g.area < 1e-9:
                        continue
                    for h in shapely.get_parts(shapely.constrained_delaunay_triangles(g)) if len(g.interiors) else [g]:
                        rings.append((side, shapely.get_coordinates(shapely.orient_polygons(h))[:-1] + corner))
            shaped.append((k, corner, rings))
            walled += [(kind, ends.reshape(-1, 2)) for kind, ends in enumerate(ends_of) if len(ends)]
        if not shaped:
            return pieces, walls, walled
        # The corners of all pieces, and those of the squares themselves
        p = np.vstack([q for *_, rings in shaped for _, q in rings])
        sides = np.concatenate([np.full(len(q), side) for *_, rings in shaped for side, q in rings])
        z, up, down = np.zeros(len(p)), sides > 0, sides < 0
        z[~up] = bank(*p[~up].T)
        z[down] = self.low(p[down], z[down])
        z[up] = self.above(p[up])
        four = [(0, 0), (cell, 0), (0, cell), (cell, cell)]
        at_corners = np.vstack([corner[None] + [x, y] for _, corner, _ in shaped for x, y in four])
        levels_at = self(at_corners, bank(*at_corners.T)).reshape(-1, 4)
        start = 0
        for (k, corner, rings), level_at in zip(shaped, levels_at):
            i, j = at[k].tolist()
            mine_first = len(pieces)
            drawn_here = []
            for side, q in rings:
                own_z = z[start:start + len(q)]
                start += len(q)
                pieces.append([i, j, *np.column_stack([np.round((q - corner) * 100), np.round(own_z * 100)]).astype(int).ravel().tolist()])
                drawn_here.append((side, np.array(pieces[-1][2:]).reshape(-1, 3)))
            # An edge that runs less than a centimetre from a corner of the square may have lost it: that keeps the height it has in
            # the grid, for its last centimetre only, or the whole square would be a ramp.
            for (x, y), level in zip(four, level_at):
                level = round(float(level) * 100)
                own_z = [(piece, m) for piece in pieces[mine_first:] for m in range(2, len(piece), 3) if piece[m] == round(x * 100) and piece[m + 1] == round(y * 100)]
                if own_z and min(abs(piece[m + 2] - level) for piece, m in own_z) > 1:
                    fan = [[x, y], [abs(x - 0.01), y], [x, abs(y - 0.01)]]
                    pieces.append([i, j, *(n for q in (fan if round(x) == round(y) else fan[::-1]) for n in (round(q[0] * 100), round(q[1] * 100), level))])
            # Walls stand between what was drawn, with the height of the land on either side all along: it can bend where no wall ends.
            shift = np.array([i, j, 0]) * round(cell * 100)
            outlines[i, j] = [(side, q + shift) for side, q in drawn_here]
            corners[i, j] = np.round(grid[k] * 100)
        long = round(cell * 100)
        for (i, j), own in outlines.items():
            # Each pair once: inside a square, and across its borders to the east and north, or wherever no cut square is
            found = between(own, own, STEP * 100, True)
            for a, b, (u, v) in ((1, 0, (1, 3)), (0, 1, (2, 3)), (-1, 0, (0, 2)), (0, -1, (0, 1))):
                if (i + a, j + b) in outlines:
                    found += between(own, outlines[i + a, j + b], STEP * 100) if a + b > 0 else []
                elif 0 <= i + a < n and 0 <= j + b < n:
                    # The two triangles of a whole square, of which only the edge between them and this one matters
                    at_corner = [np.array([(i + c % 2) * long, (j + c // 2) * long, corners[i, j][c]]) for c in (u, v)]
                    beyond = (at_corner[0] + at_corner[1]) / 2 + np.array([a, b, 0]) * long
                    flat = np.array([*at_corner, beyond])
                    (ax, ay), (bx, by) = flat[1, :2] - flat[0, :2], flat[2, :2] - flat[0, :2]
                    if ax * by - ay * bx < 0:
                        flat = flat[::-1]
                    found += between(own, [(0, flat)], ROUGH * 100)
            for wall, high in found:
                if high:
                    below = shapely.contains_xy(decks, *(wall[:, :2] / 100 + [x0, y0]).T) & (wall[:, 3] > wall[:, 2])
                    wall[:, 3] = np.where(below, np.maximum(wall[:, 3] - UNDER * 100, wall[:, 2]), wall[:, 3])
                if (wall[:, 3] - wall[:, 2]).max() > STEP * 100:
                    walls.append([i, j, *np.round(wall - [i * long, j * long, 0, 0]).astype(int).ravel().tolist()])
        return pieces, walls, walled
