"""What is so far from the line that no camera can make it out: the far photo and the far land are stored coarser there.

Nothing further than 12 km ahead of a camera is drawn (`DRAWN` in src/render/cameras.ts), and none goes further than
600 m from the train (`DISTANCE` there). Beyond 12.6 km from the line something can therefore only
show towards the sides of a wide window: up to 16 km away in one of 16:9, 19 in one of 21:9 and 24 in one of 32:9. The
haze of a clear day leaves 11, 7 and 3 % of its contrast there. `tests/far.test.ts` notices if the two numbers change.
"""

import io

import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree

# The photo fades to a softer one between two distances from the line, km. A soft one takes hardly any bytes, and keeps
# the colour of the land there, so that no edge can show. How soft is a standard deviation, m
SOFTER = [(12.6, 15, 8), (15, 18, 20), (18, 22, 80), (22, 26, 400)]
# The land is drawn in triangles of this many cells a side beyond this distance from the line, m
ROUGH = 18_000
CELLS = 8
# The line may move this far before the far files are made for its new place, m
MOVED = 100


def away(points, x0, y0, cell, shape):
    """Distance from the line of each point of a grid whose rows run from south to north, m"""
    free = np.ones(shape, bool)
    i, j = np.round((np.asarray(points) - [x0, y0]) / cell).astype(int).T
    free[j, i] = False
    return distance_transform_edt(free) * cell


def steady(points, kept):
    """The line that the far files are made for: that of the last build, unless the line has moved since by more than a little.
    Otherwise each small correction of a track would change the bytes of the whole photo, which every player then fetches again."""
    points = np.asarray(points, float)
    if kept.exists():
        old = np.load(kept)
        if max(cKDTree(old).query(points)[0].max(), cKDTree(points).query(old)[0].max()) <= MOVED:
            return old
    np.save(kept, points)
    return points


def webp(im, quality):
    out = io.BytesIO()
    im.save(out, "webp", quality=quality, method=5)
    return out.getvalue()


def photo(im, points, x0, y0, x1, y1, quality):
    """The photo of the whole area as a file, ever softer far from the line, and near it as good as the whole would be at
    this quality: where much of a picture is soft, WebP itself saves more on the rest."""
    size = (x1 - x0) / im.width
    every = 8  # pixels between the points at which the distance is worked out
    far = away(points, x0, y0, size * every, (im.height // every + 2, im.width // every + 2))

    def soft(by):
        # From a smaller copy where that makes no difference, as it takes long otherwise.
        n = max(int(by / size / 4), 1)
        small = im if n == 1 else im.resize((im.width // n, im.height // n), Image.Resampling.BOX)
        out = small.filter(ImageFilter.GaussianBlur(by / size / n))
        return out if n == 1 else out.resize(im.size, Image.Resampling.BICUBIC)

    if far.max() <= SOFTER[0][0] * 1000:
        return webp(im, quality)  # all of it is near
    out = im
    for a, b, by in SOFTER:
        share = np.clip((far / 1000 - a) / (b - a), 0, 1)
        if not share.any():
            break  # the land ends before this
        mask = Image.fromarray(np.round(share * 255).astype(np.uint8)[::-1]).resize([n * every for n in far.shape[::-1]], Image.Resampling.BILINEAR)
        # Rows of a picture run from north to south, and its height need not be a multiple.
        out = Image.composite(soft(by), out, mask.crop((0, mask.height - im.height, im.width, mask.height)))
    near = np.asarray(Image.fromarray(far[::-1] <= SOFTER[0][0] * 1000).resize(mask.size, Image.Resampling.NEAREST))[-im.height:, :im.width]
    wanted = np.asarray(im)[near].astype(np.int16)

    def error(data):
        return np.mean(np.square(np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))[near] - wanted, dtype=np.int32))
    most = error(webp(im, quality))
    low, high = quality, quality + 16
    while high - low > 1:
        half = (low + high) // 2
        low, high = (low, half) if error(webp(out, half)) <= most else (half, high)
    return webp(out, high)


def heights(z, step, points, x0, y0, cell):
    """Heights in whole steps, and far from the line those of large flat triangles, whose slopes are whole steps too:
    `pack.grid` stores nothing but zeros inside them."""
    fine = np.round(np.asarray(z, float) / step).astype(np.int64)
    far = away(points, x0, y0, cell, fine.shape) > ROUGH
    n = CELLS
    ny, nx = [(s - 1) // n for s in fine.shape]
    # Only triangles that lie beyond as a whole, all their points included
    whole = np.ones((ny, nx), bool)
    for a in range(n + 1):
        for b in range(n + 1):
            whole &= far[a:a + ny * n:n, b:b + nx * n:n]
    corner = np.round(fine[::n, ::n] / n).astype(np.int64)
    out = fine.copy()
    v, u = np.indices((n + 1, n + 1))
    for j, i in np.argwhere(whole):
        sw, se, nw, ne = corner[j, i], corner[j, i + 1], corner[j + 1, i], corner[j + 1, i + 1]
        out[j * n:(j + 1) * n + 1, i * n:(i + 1) * n + 1] = sw * n + np.where(u >= v, (se - sw) * u + (ne - se) * v, (nw - sw) * v + (ne - nw) * u)
    # Where they meet the fine land, its heights hold.
    for j, i in np.argwhere(~whole):
        s = np.s_[j * n:(j + 1) * n + 1, i * n:(i + 1) * n + 1]
        out[s] = fine[s]
    return out * step
