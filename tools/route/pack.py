"""Compact files for the browser. `src/render/world-file.ts` reads them; both must agree.

They are laid out to compress well in transit: whole numbers that are differences from their
neighbours, with all the low bytes before all the high ones.
"""

import json

import numpy as np

HEIGHT = 0.01  # one step of a stored height, m
FAR_HEIGHT = 0.1  # one step of a stored height of the far land, m
TREE = 0.1  # one step of a stored tree height, m
# What is known at each point of a track, with the steps in a metre or a unit, and how often differences are taken
TRACK = [("x", 1000, 3), ("y", 1000, 3), ("z", 1000, 2), ("grade", 10**6, 3), ("curvature", 10**7, 3)]


def planes(a):
    """Whole numbers of 16 bits, low bytes first and then high bytes."""
    return np.ascontiguousarray(a.astype("<u2")).view(np.uint8).reshape(-1, 2).T.tobytes()


def fold(a):
    """Small numbers of either sign to small positive ones: 0, -1, 1, -2, 2 to 0, 1, 2, 3, 4."""
    out = (a << 1) ^ (a >> 63)
    if out.max(initial=0) > 65535:
        raise SystemExit("ROUTE INVALID\nheights change too fast to store")
    return out


def grid(z, step=HEIGHT):
    """Heights, row by row: the first one in steps, and every other one as its difference from what
    the points before it and below it suggest."""
    g = np.round(np.asarray(z, float) / step).astype(np.int64)
    first = int(g[0, 0])
    d = g - first
    d[:, 1:] -= d[:, :-1].copy()
    d[1:] -= d[:-1].copy()
    return first, planes(fold(d))


def read_ground(data, sizes):
    """The heights of the chunks in the file of a square, in metres, as `grid` stored them. `sizes` says how many points a side each has."""
    head = 4 + int(np.frombuffer(data, "<u4", 1)[0])
    out = {}
    for i, j, first in json.loads(data[4:head])["ground"]:
        n = sizes[i, j]
        v = np.frombuffer(data, np.uint8, 2 * n * n, head).reshape(2, -1).T.copy().view("<u2")[:, 0].astype(np.int64)
        out[i, j] = (((v >> 1) ^ -(v & 1)).reshape(n, n).cumsum(0).cumsum(1) + first) * HEIGHT
        head += 2 * n * n
    return out


def trees(plants, x0, y0):
    """Rows of x, y, ground height, tree height and color. Trunks stand on half metres."""
    x, y, z, h, c = plants.T
    low = int(np.floor(z.min() / HEIGHT)) if len(z) else 0
    c = c.astype(np.int64)
    small = [np.round(h / TREE), c >> 16, (c >> 8) & 255, c & 255]
    return low, b"".join([
        planes(np.floor(x - x0).astype(np.int64)), planes(np.floor(y - y0).astype(np.int64)),
        planes(np.round(z / HEIGHT).astype(np.int64) - low), *[s.astype(np.uint8).tobytes() for s in small]])


def bundle(about, parts):
    """A length, a JSON description of that length, and then the data."""
    head = json.dumps(about, separators=(",", ":")).encode()
    return np.uint32(len(head)).astype("<u4").tobytes() + head + b"".join(parts)


def route(about, tracks):
    """`route.bin`: what is known about a line, and the points of its tracks. `tracks` has lists of tracks by name, such
    as `paths`. Each number comes back exactly as it was rounded."""
    parts, index = [], {}
    for kind, each in tracks.items():
        index[kind] = {name: len(t["x"]) for name, t in each.items()}
        for t in each.values():
            for field, steps, times in TRACK:
                d = np.round(np.asarray(t[field]) * steps).astype(np.int64)
                for _ in range(times):
                    d = np.diff(d, prepend=0)
                # 32 bits leave room for the first ones, which are no differences. The bytes that stay empty cost nothing in transit.
                if np.abs(d).max() >= 2**30:
                    raise SystemExit("ROUTE INVALID\na track is too far away to store")
                parts.append(((d << 1) ^ (d >> 63)).astype("<u4").view(np.uint8).reshape(-1, 4).T.tobytes())
    return bundle({**about, **index}, parts)


def line(about):
    """`line.json`: what stands along a line. Long lists in it are in whole millimetres, or thousandths, and each number but the first two is how much more or
    less it goes on by than the one before: a third of the size in transit. `supports` are in columns for that. All come back exactly as they were rounded."""
    def packed(v):
        whole = np.round(np.asarray(v, float) * 1000).astype(np.int64)
        if not np.array_equal(whole / 1000, v):
            raise SystemExit("ROUTE INVALID\nline.json has room for three decimals only")
        return np.diff(np.diff(whole, prepend=0), prepend=0).tolist()
    return json.dumps({**about, "sides": [{k: packed(v) if k in ("x", "y", "z") else v for k, v in t.items()} for t in about["sides"]],
                       "supports": [packed(v) for v in zip(*about["supports"], strict=True)], "steps": 1000}, separators=(",", ":"))


def read_line(text):
    """What `line` wrote"""
    about = json.loads(text)
    if not (steps := about.pop("steps", 0)):
        return about  # of a build before #311
    plain = lambda v: (np.cumsum(np.cumsum(np.array(v, np.int64))) / steps).tolist()
    about["sides"] = [{k: plain(v) if k in ("x", "y", "z") else v for k, v in t.items()} for t in about["sides"]]
    about["supports"] = [list(m) for m in zip(*map(plain, about["supports"]))]
    return about


def read_route(data):
    """What `route` wrote"""
    head = 4 + int(np.frombuffer(data, "<u4", 1)[0])
    about = json.loads(data[4:head])
    for kind in ("tracks", "paths"):
        for name, n in about.get(kind, {}).items():
            about[kind][name] = {}
            for field, steps, times in TRACK:
                v = np.frombuffer(data, np.uint8, 4 * n, head).reshape(4, n).T.copy().view("<u4")[:, 0].astype(np.int64)
                d = (v >> 1) ^ -(v & 1)
                for _ in range(times):
                    d = d.cumsum()
                about[kind][name][field] = (d / steps).tolist()
                head += 4 * n
    return about
