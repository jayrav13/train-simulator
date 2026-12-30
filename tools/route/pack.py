"""Compact files for the browser. `src/render/world-file.ts` reads them; both must agree.

They are laid out to compress well in transit: whole numbers that are differences from their
neighbours, with all the low bytes before all the high ones.
"""

import json

import numpy as np

HEIGHT = 0.01  # one step of a stored height, m
TREE = 0.1  # one step of a stored tree height, m


def planes(a):
    """Whole numbers of 16 bits, low bytes first and then high bytes."""
    return np.ascontiguousarray(a.astype("<u2")).view(np.uint8).reshape(-1, 2).T.tobytes()


def fold(a):
    """Small numbers of either sign to small positive ones: 0, -1, 1, -2, 2 to 0, 1, 2, 3, 4."""
    out = (a << 1) ^ (a >> 63)
    if out.max(initial=0) > 65535:
        raise SystemExit("ROUTE INVALID\nheights change too fast to store")
    return out


def grid(z):
    """Heights, row by row: the first one in steps, and every other one as its difference from what
    the points before it and below it suggest."""
    g = np.round(np.asarray(z, float) / HEIGHT).astype(np.int64)
    first = int(g[0, 0])
    d = g - first
    d[:, 1:] -= d[:, :-1].copy()
    d[1:] -= d[:-1].copy()
    return first, planes(fold(d))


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
