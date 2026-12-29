"""Build public/route from cached raw data (downloading whatever is missing).

Coordinates are UTM 18N metres relative to Trenton station: x east, y north, z up (NAVD88).
UTM distances here are about 0.04% short of true ground distance, which is ignored.
"""

import json
import shutil
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import tifffile
from PIL import Image
from pyproj import Transformer
from scipy.interpolate import make_smoothing_spline, splev, splprep
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from shapely import LineString, Point, Polygon, make_valid, unary_union

import fetch
import scenery
from config import (CACHE, COARSE_BOUNDS, COARSE_RES, CRS, HAMILTON, OUT, PRINCETON_JN, ROOT,
                    TRENTON)

STEP = 5.0  # track sample spacing
MAX_GRADE = 0.025
MIN_RADIUS = 250.0
MAX_SHIFT = 1.5  # furthest the smoothed track may move from the OSM line
CHUNK, CELL, FAR_CELL = 500, 5, 50  # terrain chunk size, near and far grid spacing
FINE_CELL = 2.5  # grid spacing in chunks the line passes through
FINE_REACH = 60.0  # chunks this close to a track are fine
OVERPASS = 6.6  # underside of structures over the track, above the rail
NEAR = 400.0  # near terrain extends this far from the track
# Levels of the aerial photos (red, green, blue) that become black and white
HAZE, BRIGHT = (18, 27, 32), (240, 239, 230)

to_utm = Transformer.from_crs("EPSG:4326", CRS)
OX, OY = to_utm.transform(*TRENTON)


def project(lat, lon):
    x, y = to_utm.transform(lat, lon)
    return np.column_stack([np.asarray(x) - OX, np.asarray(y) - OY])


def geometry(way):
    return project([p["lat"] for p in way["geometry"]], [p["lon"] for p in way["geometry"]])


def chainage(p):
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))])


def stitch(ways):
    """Join ways sharing end nodes into one polyline running south to north."""
    left = list(ways)
    nodes, pts, tags = [], None, []

    def oriented(w, first):
        g = geometry(w)
        return (w["nodes"], g) if w["nodes"][0] == first else (w["nodes"][::-1], g[::-1])

    ends = {}
    for w in left:
        for n in (w["nodes"][0], w["nodes"][-1]):
            ends[n] = ends.get(n, 0) + 1
    loose = [n for n, c in ends.items() if c == 1]
    if len(loose) != 2:
        raise SystemExit(f"track is not one continuous line: {len(loose)} loose ends")
    lat = {n: p["lat"] for w in left for n, p in zip(w["nodes"], w["geometry"])}
    at = min(loose, key=lat.get)
    while left:
        w = next((w for w in left if at in (w["nodes"][0], w["nodes"][-1])), None)
        if w is None:
            raise SystemExit("gap in track")
        left.remove(w)
        n, g = oriented(w, at)
        start = 0 if pts is None else len(pts) - 1
        pts = g if pts is None else np.vstack([pts, g[1:]])
        nodes += n if not nodes else n[1:]
        tags.append((start, len(pts) - 1, w["tags"]))
        at = n[-1]
    return pts, tags


def nearest_s(p, points):
    """Chainage and distance of the closest point on polyline p."""
    s, a, d = chainage(p), p[:-1], np.diff(p, axis=0)
    out = []
    for q in np.atleast_2d(points):
        t = np.clip(((q - a) * d).sum(1) / (d * d).sum(1), 0, 1)
        dist = np.hypot(*(a + d * t[:, None] - q).T)
        i = dist.argmin()
        out.append((s[i] + t[i] * (s[i + 1] - s[i]), dist[i]))
    return np.array(out)


def smooth_plan(p):
    """Curvature-continuous track sampled every STEP metres, with signed curvature."""
    s = chainage(p)
    grid = np.arange(0, s[-1], 10.0)
    dense = np.column_stack([np.interp(grid, s, p[:, k]) for k in (0, 1)])
    tck, u = splprep(dense.T, u=grid, s=len(grid) * 0.15**2, k=5)
    fine = np.arange(0, grid[-1], 0.5)
    q = np.column_stack(splev(fine, tck))
    arc = chainage(q)
    t = np.interp(np.arange(0, arc[-1], STEP), arc, fine)
    q = np.column_stack(splev(t, tck))
    (dx, dy), (ex, ey) = splev(t, tck, 1), splev(t, tck, 2)
    return q, (dx * ey - dy * ex) / np.hypot(dx, dy) ** 3


def read_grid(name):
    a = tifffile.imread(CACHE / name).astype(float)
    a[(a < -100) | (a > 1000)] = np.nan
    return a


class Dem:
    """1 m tiles where available, 10 m grid elsewhere. Input is local metres."""

    def __init__(self, tiles):
        self.fine = {t: read_grid(f"dem_{t[0]}_{t[1]}.tif") for t in tiles}
        self.coarse = read_grid("dem_coarse.tif")

    @staticmethod
    def pick(a, x, y, x0, y1, res):
        return map_coordinates(a, [(y1 - y) / res - 0.5, (x - x0) / res - 0.5], order=1, mode="nearest")

    def __call__(self, x, y):
        x, y = np.asarray(x, float) + OX, np.asarray(y, float) + OY
        z = self.pick(self.coarse, x, y, COARSE_BOUNDS[0], COARSE_BOUNDS[3], COARSE_RES)
        tx, ty = np.floor(x / 1000).astype(int), np.floor(y / 1000).astype(int)
        for (i, j), a in self.fine.items():
            m = (tx == i) & (ty == j)
            if m.any():
                f = self.pick(a, x[m], y[m], i * 1000, (j + 1) * 1000, 1)
                z[m] = np.where(np.isnan(f), z[m], f)
        return z


def profile(q, bridge, dem):
    """Rail height: bare-earth DEM, bridged across spans where it drops away, then smoothed."""
    s = np.arange(len(q)) * STEP
    z = dem(q[:, 0], q[:, 1])
    ok = ~bridge & ~np.isnan(z)
    z = np.interp(s, s[ok], z[ok])
    spline = make_smoothing_spline(s, z, lam=3e6)
    return spline(s), spline.derivative()(s), z


def signals(osm, rails, ref, north, q, conf):
    """Signals facing a train that follows q along a track: real ones from OSM, gaps filled by rule."""
    found = {}
    track = [w for w in rails if w["tags"].get("railway:track_ref") == ref]
    for e in osm:
        if e["type"] != "node" or e["tags"].get("railway") != "signal":
            continue
        way = next((w for w in track if e["id"] in w["nodes"]), None)
        if way is None:
            continue
        with_way = e["tags"].get("railway:signal:direction") == "forward"
        way_north = way["geometry"][-1]["lat"] > way["geometry"][0]["lat"]
        s, d = nearest_s(q, project([e["lat"]], [e["lon"]]))[0]
        if (with_way == way_north) == north and d < 5 and 10 < s < len(q) * STEP - 100:
            name = e["tags"].get("ref")
            found[round(float(s), 1)] = {"name": name or "", "kind": "home" if name else "block", "source": "osm"}
    end = (len(q) - 1) * STEP - conf["endSignalMargin"]
    real = [0, *sorted(found), end]
    for a, b in zip(real, real[1:]):
        n = max(round((b - a) / conf["blockLength"]), 1)
        for k in range(1, n):
            found[round(a + (b - a) * k / n, 1)] = {"name": "", "kind": "block", "source": "rule"}
    found[end] = {"name": "End of route", "kind": "end", "source": "rule"}
    return [{"s": s, **found[s]} for s in sorted(found)]


def direction(name, track, north, stops, stop_xy, mileposts, platforms, osm, rails, ref, conf):
    """What a train running one way along a track needs, with s measured the way it runs."""
    flip = 1 if north else -1
    q = track["q"][::flip]
    length = (len(q) - 1) * STEP
    limits = track["limits"]
    if not north:
        ends = [v["s"] for v in limits[1:]] + [length]
        limits = [{"s": round(length - e, 1), "mph": v["mph"]} for v, e in zip(limits, ends)][::-1]
    sites = signals(osm, rails, ref, north, q, conf)
    stations = []
    for stop, (s, _) in list(zip(stops, nearest_s(q, stop_xy)))[::flip]:
        spans = []
        for pl in platforms:
            near = nearest_s(q, np.array(pl["p"]))
            if near[:, 1].min() < 4 and abs(near[:, 0].mean() - s) < 300:
                spans.append((near[:, 0].min(), near[:, 0].max()))
        if len(spans) != 1:
            raise SystemExit(f"{stop}, {name}: expected one platform beside track {ref}, found {len(spans)}")
        # Trains stop with the nose 20 m short of the far platform end, and of any signal near it.
        a, b = spans[0]
        mark = min([b, *(v["s"] for v in sites if (a + b) / 2 < v["s"] < b + 20)]) - 20
        stations.append({"name": stop, "s": round(float(s), 1), "platform": r([a, b], 1), "mark": round(float(mark), 1)})
    print(f"{name}: track {ref}, limits {limits}")
    print("  stations", stations)
    print("  signals", [(v["s"], v["name"] or v["kind"], v["source"]) for v in sites])
    miles = [{"mile": m["mile"], "s": round(float(nearest_s(q, m["at"])[0, 0]), 1)} for m in mileposts][::flip]
    return {"track": ref, "reversed": not north, "speedLimits": limits, "stations": stations, "mileposts": miles, "signals": sites}


def mph(tag):
    return int(tag.split()[0]) if tag and tag.endswith("mph") else None


def join_spans(spans):
    """Merge stretches that touch."""
    out = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1] + 1:
            out[-1] = (out[-1][0], max(b, out[-1][1]))
        else:
            out.append((a, b))
    return out


def use(tags, area):
    """Broad kind of building, which decides how its walls look."""
    t = tags["building"]
    if t in ("garage", "garages", "shed", "carport", "roof", "greenhouse", "storage_tank"):
        return "shed"
    if t in ("industrial", "warehouse") or area > 2500:
        return "industrial"
    if t in ("house", "residential", "detached", "semidetached_house", "terrace", "static_caravan") or (t == "yes" and area < 260):
        return "house"
    return "commercial"


def height(tags, area):
    """Few buildings are tagged with a height, so guess from use and footprint."""
    try:
        if "height" in tags:
            return float(tags["height"].split()[0])
        if "building:levels" in tags:
            return float(tags["building:levels"]) * 3.3 + 1
    except ValueError:
        pass
    if tags["building"] in ("garage", "garages", "shed", "carport"):
        return 3.0
    return 9.0 if area > 2000 else 7.0 if area > 60 else 3.5


def polygons(shape):
    """Simple outlines of a shape's polygon parts, ignoring slivers."""
    parts = getattr(shape, "geoms", [shape])
    return [np.array(p.exterior.coords) for p in parts if p.geom_type == "Polygon" and p.area > 2]


def r(a, n=3):
    return np.round(np.asarray(a, float), n).tolist()


def tone(a):
    """Take the blue haze out of the aerial photos and lift them a little."""
    a = np.asarray(a, np.float32)
    black, white = np.array(HAZE, np.float32), np.array(BRIGHT, np.float32)
    return 255 * np.clip((a - black) / (white - black), 0, 1) ** 0.9


def photos(tmp, keys, fine, rails):
    """One picture per terrain chunk, sharper beside the line. Trains, road bridges and wires in
    the photo would lie flat across the rails, so the track bed is painted over with gravel."""
    tree = cKDTree(rails)
    out = tmp / "photo"
    out.mkdir()

    def block(b):
        whole = Image.open(CACHE / f"photo_{b[0]}_{b[1]}.jpg")
        size = whole.width // 2
        for k in keys:
            if (k[0] // 2, k[1] // 2) != b:
                continue
            i, j = k[0] % 2, 1 - k[1] % 2
            a = tone(whole.crop((i * size, j * size, (i + 1) * size, (j + 1) * size)))
            px = CHUNK / size
            pad = 48
            middle = [(k[0] + 0.5) * CHUNK, (k[1] + 0.5) * CHUNK]
            p = rails[tree.query_ball_point(middle, CHUNK * 0.75)]
            col = ((p[:, 0] - k[0] * CHUNK) / px).astype(int) + pad
            row = (((k[1] + 1) * CHUNK - p[:, 1]) / px).astype(int) + pad
            ok = (col >= 0) & (row >= 0) & (col < size + 2 * pad) & (row < size + 2 * pad)
            if ok.any():
                free = np.ones((size + 2 * pad,) * 2, bool)
                free[row[ok], col[ok]] = False
                d = distance_transform_edt(free)[pad:-pad, pad:-pad] * px
                w = np.clip((7 - d) / 2.5, 0, 1)[..., None] * 0.92
                noise = np.random.default_rng([k[0] + 1000, k[1] + 1000]).normal(size=(size, size))
                grain = (noise * 9 + gaussian_filter(noise, 6) * 90)[..., None]
                a = a * (1 - w) + (np.array([122, 116, 108]) + grain) * w
            im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
            if k not in fine:
                im = im.resize((size // 2,) * 2, Image.LANCZOS)
            im.save(out / f"{k[0]}_{k[1]}.jpg", quality=82)

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(block, sorted({(k[0] // 2, k[1] // 2) for k in keys})))
    far = Image.fromarray(tone(Image.open(CACHE / "photo_far.jpg")).astype(np.uint8))
    far.save(tmp / "photo" / "far.jpg", quality=82)


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as ex:
        list(ex.map(lambda f: print(f()), [fetch.fetch_osm, fetch.fetch_coarse]))
    conf = json.loads((ROOT / "data/nec-trenton-pj/overrides.json").read_text())
    osm = json.loads((CACHE / "osm.json").read_text())["elements"]
    rails = [e for e in osm if e["type"] == "way" and e["tags"].get("railway") == "rail"]
    stops = {"Trenton": TRENTON, "Hamilton": HAMILTON, "Princeton Junction": PRINCETON_JN}
    stop_xy = np.vstack([project([a], [b]) for a, b in stops.values()])

    tracks, errors = {}, []
    for ref in "1234":
        raw, tags = stitch([w for w in rails if w["tags"].get("railway:track_ref") == ref])
        rs = chainage(raw)
        at = nearest_s(raw, stop_xy)[:, 0]
        lo, hi = at[0] - conf["marginBefore"], at[-1] + conf["marginAfter"]
        ends = np.column_stack([np.interp([lo, hi], rs, raw[:, k]) for k in (0, 1)])
        clip = np.vstack([ends[:1], raw[(rs > lo) & (rs < hi)], ends[1:]])
        q, curv = smooth_plan(clip)
        s = np.arange(len(q)) * STEP
        shift = nearest_s(clip, q[::4])[:, 1].max()

        bridge = np.zeros(len(q), bool)
        limits, last, spans = [], None, []
        for a, b, t in tags:
            sa, sb = (max(v - lo, 0) for v in (rs[a], rs[b]))
            if t.get("bridge", "no") != "no":
                bridge |= (s > sa - 15) & (s < sb + 15)
                spans.append((sa, sb))
            limit = mph(t.get("maxspeed")) or last
            if sb > 0 and sa < s[-1] and limit and limit != last:
                limits.append({"s": round(float(sa), 1), "mph": limit})
            last = limit
        limits[0]["s"] = 0
        tracks[ref] = {"q": q, "curv": curv, "bridge": bridge, "limits": limits, "spans": join_spans(spans)}
        radius = 1 / np.abs(curv).max()
        print(f"track {ref}: {s[-1]:.0f} m, min radius {radius:.0f} m, max shift {shift:.2f} m, limits {limits}")
        if radius < MIN_RADIUS:
            errors.append(f"track {ref}: radius {radius:.0f} m")
        if shift > MAX_SHIFT:
            errors.append(f"track {ref}: smoothing moved it {shift:.2f} m")

    every = np.vstack([t["q"] for t in tracks.values()])
    tree = cKDTree(every)
    pad = np.array([[dx, dy] for dx in (-100, 0, 100) for dy in (-100, 0, 100)])
    km = np.floor((every[::10, None] + pad + [OX, OY]) / 1000).astype(int).reshape(-1, 2)
    tiles = sorted(set(map(tuple, km.tolist())))
    print(f"{len(tiles)} fine DEM tiles")
    fetch.fetch_fine(tiles)
    dem = Dem(tiles)

    # The four tracks share one formation, so they share the profile of the northbound one.
    ref = tracks[conf["directions"]["north"]]
    zref, gref, zraw = profile(ref["q"], ref["bridge"], dem)
    ref_tree = cKDTree(ref["q"])
    for t in tracks.values():
        i = ref_tree.query(t["q"])[1]
        t["z"], t["grade"] = zref[i], gref[i]
    print(f"max grade {np.abs(gref).max():.2%}, profile vs DEM: median {np.median(np.abs(zref - zraw)):.2f} m, "
          f"max {np.abs(zref - zraw).max():.2f} m, z {zref.min():.1f} to {zref.max():.1f}")
    if np.abs(gref).max() > MAX_GRADE:
        errors.append(f"grade {np.abs(gref).max():.2%}")

    q = ref["q"]
    stations = [{"name": n, "s": round(float(v[0]), 1)} for n, v in zip(stops, nearest_s(q, stop_xy))]
    miles = {}
    for e in osm:
        if e["type"] == "node" and e["tags"].get("railway") == "milestone":
            v, d = nearest_s(q, project([e["lat"]], [e["lon"]]))[0]
            if d < 25 and 0 < v < len(q) * STEP - 10:
                miles.setdefault(int(e["tags"]["railway:position"][3:]), []).append(v)
    mileposts = sorted(({"mile": m, "s": round(float(np.mean(v)), 1)} for m, v in miles.items()), key=lambda m: m["s"])
    print("stations", stations)
    gaps = np.diff([m["s"] for m in mileposts])
    print("milepost spacing", gaps.round())
    # Single markers can be misplaced (MP 54 is about 250 m off), but the total must agree.
    if abs(gaps.mean() / 1609.34 - 1) > 0.005 or np.abs(gaps - 1609.34).max() > 300:
        errors.append("track length disagrees with the mileposts")
    if errors:
        raise SystemExit("ROUTE INVALID\n" + "\n".join(errors))

    tmp = OUT.with_name(OUT.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)

    all_z = np.concatenate([t["z"] for t in tracks.values()])
    all_bridge = np.concatenate([t["bridge"] for t in tracks.values()])

    def ground(x, y):
        """DEM, levelled to just under the rails beside the track. At bridges it is only
        lowered, so roads and rivers keep their depth but abutments never cover the rails."""
        z = dem(x, y)
        d, i = tree.query(np.column_stack([x, y]))
        w = np.clip((14 - d) / 8, 0, 1)
        level = all_z[i] - 0.75
        level = np.where(all_bridge[i], np.minimum(z, level), level)
        return z * (1 - w) + level * w

    # Near terrain: 500 m chunks of float32 heights, concatenated in key order.
    around = np.array([[a, b] for a in (-NEAR, 0, NEAR) for b in (-NEAR, 0, NEAR)])
    keys = sorted(set(map(tuple, np.floor((every[::10, None] + around) / CHUNK).astype(int).reshape(-1, 2).tolist())))

    reach = np.array([[a, b] for a in (-FINE_REACH, 0, FINE_REACH) for b in (-FINE_REACH, 0, FINE_REACH)])
    fine = set(map(tuple, np.floor((every[:, None] + reach) / CHUNK).astype(int).reshape(-1, 2).tolist()))
    fetch.fetch_photos(sorted({(k[0] // 2, k[1] // 2) for k in keys}), (OX, OY))

    def chunk(k):
        cell = FINE_CELL if k in fine else CELL
        n = round(CHUNK / cell) + 1
        gx, gy = np.meshgrid(k[0] * CHUNK + np.arange(n) * cell, k[1] * CHUNK + np.arange(n) * cell)
        z = ground(gx.ravel(), gy.ravel()).reshape(n, n)
        if k in fine:
            # Where a coarser chunk adjoins, match its straight edges so no gaps show.
            for (dx, dy), edge in {(-1, 0): z[:, 0], (1, 0): z[:, -1], (0, -1): z[0], (0, 1): z[-1]}.items():
                if (k[0] + dx, k[1] + dy) not in fine:
                    edge[1::2] = (edge[:-1:2] + edge[2::2]) / 2
        return z.astype("<f4")

    with ThreadPoolExecutor() as ex:
        (tmp / "terrain.bin").write_bytes(b"".join(c.tobytes() for c in ex.map(chunk, keys)))

    dense = np.vstack([
        np.column_stack([np.interp(np.arange(0, len(t["q"]) - 1, 0.04), np.arange(len(t["q"])), t["q"][:, i]) for i in (0, 1)])
        [~np.repeat(t["bridge"][:-1], 25)] for t in tracks.values()])
    photos(tmp, keys, fine, dense)

    fx0, fy0 = np.ceil((np.array(COARSE_BOUNDS[:2]) + 50 - [OX, OY]) / FAR_CELL) * FAR_CELL
    fx1, fy1 = np.floor((np.array(COARSE_BOUNDS[2:]) - 50 - [OX, OY]) / FAR_CELL) * FAR_CELL
    xs, ys = np.arange(fx0, fx1 + 1, FAR_CELL), np.arange(fy0, fy1 + 1, FAR_CELL)
    gx, gy = np.meshgrid(xs, ys)
    far = dem(gx.ravel(), gy.ravel()).astype("<f4")
    (tmp / "far.bin").write_bytes(far.tobytes())

    buildings, slabs, overpasses = [], [], []
    lines = [LineString(t["q"]) for t in tracks.values()]
    clearance = unary_union([line.buffer(2.2) for line in lines])
    # Tracks plus platforms: structures crossing the line are open underneath here.
    corridor = unary_union([line.buffer(11) for line in lines])
    for e in osm:
        if e["type"] != "way" or "geometry" not in e:
            continue
        t = e["tags"]
        if not ("building" in t or t.get("railway") == "platform"):
            continue
        g = geometry(e)
        d, i = tree.query(g)
        if t.get("railway") == "platform":
            if d.min() < 10:
                slabs.append((g, round(float(all_z[i[d.argmin()]]), 2)))
            continue
        if d.min() > 1000 or len(g) < 4:
            continue
        area = abs(np.dot(g[:-1, 0], g[1:, 1]) - np.dot(g[1:, 0], g[:-1, 1])) / 2
        ground_z = round(float(np.nanmin(dem(g[:, 0], g[:, 1]))), 1)
        shape = make_valid(Polygon(g)) if d.min() < 100 else None
        kind = use(t, area)
        if shape is None or not shape.intersects(clearance):
            b = {"p": r(g[:-1], 1), "z": ground_z - 1, "top": round(ground_z + height(t, area), 1), "kind": kind}
            if kind == "house" and (ridge := scenery.house_roof(Polygon(g))):
                b["ridge"] = ridge
            buildings.append(b)
            continue
        if t.get("layer", "0") < "1":
            print(f"skipped building {e['id']}: on the track, not marked as an overpass")
            continue
        # A station concourse over the line: open below across the tracks, solid beside them.
        deck = float(all_z[i[d.argmin()]]) + OVERPASS
        top = round(max(deck + 4, ground_z + height(t, area)), 1)
        overpasses.append(shape)
        for p in polygons(shape.intersection(corridor)):
            buildings.append({"p": r(p[:-1], 1), "z": round(deck, 1), "top": top, "kind": "commercial"})
        for p in polygons(shape.difference(corridor)):
            buildings.append({"p": r(p[:-1], 1), "z": ground_z - 1, "top": top, "kind": "commercial"})
        print(f"overpass: {t.get('name', e['id'])}")

    platforms, shapes = [], []
    for g, z in slabs:
        shape, more = scenery.platform(Polygon(g).buffer(0), lines, stations, lines[int(conf["directions"]["north"]) - 1])
        shapes.append(shape)
        platforms.append({"p": r(np.array(shape.exterior.coords)[:-1], 2), "z": z, **more})

    over = unary_union(overpasses)
    rail_decks, rail_blocks = scenery.rail_bridges(tracks, dem, STEP)
    road_decks, road_blocks = scenery.road_bridges(osm, geometry, lines, tree, all_z, dem, OVERPASS, over)
    decks = [scenery.outline(d) for d in road_decks]
    footprints = [Polygon(b["p"]).buffer(0) for b in buildings]
    near_line = [p for p in footprints if p.intersects(corridor.buffer(30))]
    piers = [scenery.footprint(b) for b in road_blocks]
    structures = unary_union([over, *decks])
    masts = scenery.supports(ref, tracks, structures, [*near_line, *shapes, *piers], lines, STEP)
    fences = scenery.fences(lines, [*near_line, *shapes, *decks], [scenery.outline(d) for d in rail_decks], ground)
    plants = scenery.trees(sorted({(k[0] // 2, k[1] // 2) for k in keys}), tone, tree, ground, [*footprints, *decks, *shapes])

    # Nothing may stand on or hang into the space the trains need.
    solid = [("building", Polygon(b["p"]).buffer(0), b["z"]) for b in buildings]
    solid += [("bridge support", p, b[5]) for p, b in zip(piers, road_blocks)]
    solid += [("road deck", p, min(s[4] for s in d["sections"]) - d["depth"]) for p, d in zip(decks, road_decks)]
    for m in masts:
        x, y, dx, dy = m[1:5]
        solid += [("mast", Point(x - dy * o, y + dx * o).buffer(0.4), m[5]) for o in m[6:8]]
    solid += [("fence", LineString([p[:2] for p in f]), f[0][2]) for f in fences]
    for name, shape, z in solid:
        if not shape.intersects(clearance):
            continue
        near = tree.query(np.array(shape.intersection(clearance).representative_point().coords[0]))
        if z < all_z[near[1]] + OVERPASS - 0.1:
            raise SystemExit(f"ROUTE INVALID\na {name} blocks the track near {shape.centroid.coords[0]}")
    for shape in shapes:
        if shape.intersects(unary_union([line.buffer(scenery.PLATFORM_GAP - 0.02) for line in lines])):
            raise SystemExit(f"ROUTE INVALID\na platform blocks the track near {shape.centroid.coords[0]}")
    if len(plants) and tree.query(plants[:, :2])[0].min() < scenery.TREE_CLEAR - 0.01:
        raise SystemExit("ROUTE INVALID\na tree stands too close to the track")

    # Trees are stored chunk by chunk, so that they can be drawn chunk by chunk.
    home = np.floor(plants[:, :2] / CHUNK).astype(int)
    order = np.lexsort((home[:, 1], home[:, 0]))
    plants, home = plants[order], home[order]
    (tmp / "trees.bin").write_bytes(plants.astype("<f4").tobytes())
    spots, counts = np.unique(home, axis=0, return_counts=True)
    print(f"{len(plants)} trees, {len(masts)} overhead line supports, {len(fences)} fences, "
          f"longest wire span {np.diff([m[0] for m in masts]).max():.0f} m")

    points = [{"mile": m["mile"], "at": [np.interp(m["s"], np.arange(len(q)) * STEP, q[:, i]) for i in (0, 1)]} for m in mileposts]
    directions = {k: direction(k, tracks[v], k == "north", stops, stop_xy, points, platforms, osm, rails, v, conf)
                  for k, v in conf["directions"].items()}
    (tmp / "scenery.json").write_text(json.dumps({
        "buildings": buildings, "platforms": platforms,
        "decks": rail_decks + road_decks, "blocks": rail_blocks + road_blocks,
        "supports": masts, "under": scenery.under(ref, structures, STEP), "fences": fences,
        "trees": [[*k, n] for k, n in zip(spots.tolist(), counts.tolist())],
    }, separators=(",", ":")))

    (tmp / "route.json").write_text(json.dumps({
        "name": conf["name"],
        "attribution": "Track, stations and buildings © OpenStreetMap contributors (ODbL). Elevation: USGS 3DEP. Aerial photos: USDA NAIP.",
        "step": STEP,
        "files": {n: (tmp / n).stat().st_size for n in ("scenery.json", "terrain.bin", "far.bin", "trees.bin", "photo/far.jpg")},
        "directions": directions,
        "tracks": {k: {"x": r(t["q"][:, 0]), "y": r(t["q"][:, 1]), "z": r(t["z"]), "grade": r(t["grade"], 6),
                       "curvature": r(t["curv"], 7)} for k, t in tracks.items()},
        "terrain": {"chunk": CHUNK, "keys": keys,
                    "cells": [FINE_CELL if k in fine else CELL for k in keys],
                    "photo": {"x0": COARSE_BOUNDS[0] - OX, "y0": COARSE_BOUNDS[1] - OY,
                              "x1": COARSE_BOUNDS[2] - OX, "y1": COARSE_BOUNDS[3] - OY},
                    "far": {"x0": float(fx0), "y0": float(fy0), "cell": FAR_CELL, "nx": len(xs), "ny": len(ys)}},
    }, separators=(",", ":")))
    shutil.rmtree(OUT, ignore_errors=True)
    tmp.rename(OUT)
    print(f"{len(keys)} terrain chunks, {len(buildings)} buildings, {len(platforms)} platforms")
    for f in sorted(p for p in OUT.rglob("*") if p.suffix != ".jpg" and p.is_file()):
        print(f"  {f.name} {f.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
