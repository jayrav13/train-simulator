"""Download raw route data into .cache/route. Files already cached are skipped."""

import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import tifffile
from PIL import Image
from scipy.ndimage import binary_dilation, label

from config import BBOX_LL, CACHE, COARSE_BOUNDS, COARSE_RES, CONF, CRS, DEM_URL, OVERPASS_URL, PHOTO_URL, STRUCTURES_URL

QUERY = """[out:json][timeout:90];
way["railway"="rail"]{line}({b})->.t;
(.t; node(w.t)["railway"]; way["railway"="platform"]({b});
 way(around.t:400)["building"]; way(around.t:80)["highway"]["bridge"];{more});
out body geom;"""


# For lines with side tracks and road crossings. The other region has neither, and keeps its cached download.
MORE = """ way(around.t:60)["railway"="rail"]; node(w.t)["railway"~"crossing"]->.x; way(bn.x)["highway"];"""
# The ways of the line, by name. Where some have other names, as at a terminal, `names` in region.json is a pattern for all.
LINE = f'["name"~"{CONF["names"]}"]' if "names" in CONF else f'["name"="{CONF["line"]}"]'
SR = CRS.split(":")[1]


def get(url: str, data: bytes | None = None) -> bytes:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "route-pipeline/0.1"})
    for wait in (2, 5, 15, 30, None):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return r.read()
        except (urllib.error.URLError, TimeoutError) as e:
            # The public servers are often briefly overloaded; anything else is a real error.
            code = getattr(e, "code", None)
            if wait is None or (code is not None and code != 429 and code < 500):
                raise
            time.sleep(wait)
    raise AssertionError("unreachable")


def save(name: str, url: str, data: bytes | None = None, magic: tuple[bytes, ...] = ()) -> str:
    path = CACHE / name
    if path.exists():
        return f"cached {name}"
    body = get(url, data)
    if magic and not body.startswith(magic):
        raise RuntimeError(f"{name}: unexpected response {body[:200]!r}")
    tmp = path.with_suffix(".part")
    tmp.write_bytes(body)
    tmp.rename(path)
    return f"fetched {name} {len(body) / 1e6:.1f} MB"


def dem(name: str, bounds: tuple[float, float, float, float], res: float) -> str:
    x0, y0, x1, y1 = bounds
    q = urllib.parse.urlencode({
        "bbox": f"{x0},{y0},{x1},{y1}", "bboxSR": SR, "imageSR": SR,
        "size": f"{round((x1 - x0) / res)},{round((y1 - y0) / res)}",
        "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    })
    return save(name, f"{DEM_URL}?{q}", magic=(b"II*\0", b"MM\0*", b"II+\0"))


def photo(name: str, bounds: tuple[float, float, float, float], size: tuple[int, int], bands: str = "0,1,2") -> str:
    """USDA NAIP aerial photo. The server allows up to 4000 pixels a side. Band 3 is infrared."""
    q = urllib.parse.urlencode({
        "bbox": ",".join(map(str, bounds)), "bboxSR": SR, "imageSR": SR, "size": "%d,%d" % size, "bandIds": bands,
        "format": "jpg", "compressionQuality": 90, "interpolation": "RSP_BilinearInterpolation", "f": "image",
    })
    return save(name, f"{PHOTO_URL}?{q}", magic=(b"\xff\xd8\xff",))


def sharp(name: str, bounds: tuple[float, float, float, float], side: int) -> str:
    """A large square photo in four quarters, as the server often runs out of time over a whole one."""
    if (CACHE / name).exists():
        return f"cached {name}"
    x0, y0, x1, y1 = bounds
    half, w, h = side // 2, (x1 - x0) / 2, (y1 - y0) / 2
    whole, parts = Image.new("RGB", (side, side)), []
    for i in (0, 1):
        for j in (0, 1):
            part = f"{name[:-4]}.{i}{j}.jpg"
            photo(part, (x0 + i * w, y1 - (j + 1) * h, x0 + (i + 1) * w, y1 - j * h), (half, half))
            whole.paste(Image.open(CACHE / part), (i * half, j * half))
            parts.append(CACHE / part)
    tmp = (CACHE / name).with_suffix(".part")
    whole.save(tmp, "JPEG", quality=92)
    tmp.rename(CACHE / name)
    for part in parts:
        part.unlink()
    return f"joined {name}"


def fetch_far() -> str:
    """One coarse photo of the whole area, in pieces, as the server leaves most of a single large one black."""
    name, res, piece = "photo_far.jpg", CONF["photoRes"], 800
    if (CACHE / name).exists():
        return f"cached {name}"
    x0, y0, x1, y1 = COARSE_BOUNDS
    whole = Image.new("RGB", (round((x1 - x0) / res), round((y1 - y0) / res)))

    def one(at: tuple[int, int]) -> None:
        i, j = at
        w, h = min(piece, whole.width - i), min(piece, whole.height - j)
        part = f"photo_far_{x0 + i * res:.0f}_{y1 - j * res:.0f}.jpg"
        print(photo(part, (x0 + i * res, y1 - (j + h) * res, x0 + (i + w) * res, y1 - j * res), (w, h)), flush=True)
        whole.paste(Image.open(CACHE / part), (i, j))
    with ThreadPoolExecutor(4) as ex:
        list(ex.map(one, [(i, j) for j in range(0, whole.height, piece) for i in range(0, whole.width, piece)]))
    # Some open water was never photographed. It gets the color of the water around it.
    a = np.array(whole)
    areas, n = label(a.max(2) < 12)
    for k in range(1, n + 1):
        gap = areas == k
        if gap.sum() > 2000:
            gap = binary_dilation(gap, iterations=4)
            a[gap] = np.median(a[binary_dilation(gap, iterations=20) & ~gap], axis=0)
    black = (a.max(2) < 12).mean()
    if black > 0.05:
        raise RuntimeError(f"{name}: {black:.0%} is black")
    Image.fromarray(a).save(CACHE / name, quality=92)
    return f"joined {name}"


def fetch_photos(blocks: list[tuple[int, int]], origin: tuple[float, float]) -> None:
    """1 km blocks at 0.25 m, named by their south-west corner in km from the local origin,
    the same in infrared, red and green at 1 m, and one coarse picture of the whole area."""
    def one(b: tuple[int, int]) -> str:
        x, y = origin[0] + b[0] * 1000, origin[1] + b[1] * 1000
        area = (x, y, x + 1000, y + 1000)
        return "\n".join([sharp(f"photo_{b[0]}_{b[1]}.jpg", area, 4000),
                          photo(f"nir_{b[0]}_{b[1]}.jpg", area, (1000, 1000), "3,0,1")])
    with ThreadPoolExecutor(6) as ex:
        far = ex.submit(fetch_far)
        for line in ex.map(one, blocks):
            print(line)
        print(far.result())


def fetch_osm() -> str:
    b = ",".join(map(str, BBOX_LL))
    return save("osm.json", OVERPASS_URL,
                urllib.parse.urlencode({"data": QUERY.format(b=b, line=LINE, more=MORE if CONF.get("sides") else "")}).encode(), (b"{",))


def fetch_streets() -> str:
    """Streets and paths beside the line."""
    q = f"""[out:json][timeout:120];
way["railway"="rail"]{LINE}({",".join(map(str, BBOX_LL))})->.t;way(around.t:300)["highway"];out body geom;"""
    return save("streets.json", OVERPASS_URL, urllib.parse.urlencode({"data": q}).encode(), (b"{",))


def fetch_tanks() -> str:
    """Storage tanks, silos and gasometers, which the elevation data has as mounds."""
    q = f"""[out:json][timeout:120];
way["railway"="rail"]{LINE}({",".join(map(str, BBOX_LL))})->.t;way(around.t:600)["man_made"~"^(storage_tank|silo|gasometer)$"];out body geom;"""
    return save("tanks.json", OVERPASS_URL, urllib.parse.urlencode({"data": q}).encode(), (b"{",))


def fetch_courtyards() -> str:
    """Buildings drawn as a relation, as the map does with those around a courtyard: the outlines are ways of their own, without `building`."""
    q = f"""[out:json][timeout:120];
way["railway"="rail"]{LINE}({",".join(map(str, BBOX_LL))})->.t;rel(around.t:400)["building"];out body geom;"""
    return save("courtyards.json", OVERPASS_URL, urllib.parse.urlencode({"data": q}).encode(), (b"{",))


def fetch_railways() -> str:
    """Tracks of other railways close beside the line: subways, light rail and trams. Only asked for where region.json has `railways`."""
    q = f"""[out:json][timeout:120];
way["railway"="rail"]{LINE}({",".join(map(str, BBOX_LL))})->.t;way(around.t:400)["railway"~"^(subway|light_rail|tram)$"];out body geom;"""
    return save("railways.json", OVERPASS_URL, urllib.parse.urlencode({"data": q}).encode(), (b"{",))


def fetch_structures(path: list[tuple[float, float]]) -> str:
    """Outlines of buildings within 400 m of a stretch of the line, given in latitude and longitude, from USA Structures.
    The service is updated, so our copy is what makes a build repeatable."""
    name = "structures.json"
    if (CACHE / name).exists():
        return f"cached {name}"
    found: list[dict] = []
    while True:
        body = json.loads(get(STRUCTURES_URL, urllib.parse.urlencode({
            "where": "1=1", "geometry": json.dumps({"paths": [[[b, a] for a, b in path]], "spatialReference": {"wkid": 4326}}),
            "geometryType": "esriGeometryPolyline", "inSR": 4326, "outSR": 4326, "distance": 400, "units": "esriSRUnit_Meter",
            "spatialRel": "esriSpatialRelIntersects", "outFields": "BUILD_ID,HEIGHT,OCC_CLS,SOURCE,IMAGE_DATE", "geometryPrecision": 6,
            "orderByFields": "BUILD_ID", "resultOffset": len(found), "resultRecordCount": 2000, "f": "json"}).encode()))
        if "features" not in body:
            raise RuntimeError(f"{name}: unexpected response {str(body)[:200]}")
        if not body["features"]:
            # Half a list must not be kept as if it were whole, nor the same page be asked for again and again.
            raise RuntimeError(f"{name}: an empty answer after {len(found)} outlines")
        found += body["features"]
        print(f"{len(found)} outlines", flush=True)
        if not body.get("exceededTransferLimit"):
            break
    tmp = (CACHE / name).with_suffix(".part")
    tmp.write_text(json.dumps(found, separators=(",", ":")))
    tmp.rename(CACHE / name)
    return f"fetched {name} {(CACHE / name).stat().st_size / 1e6:.1f} MB"


def fetch_coarse() -> str:
    """The whole area at 10 m, in pieces, as the server takes minutes over a single large one."""
    name, piece = "dem_coarse.tif", 1200
    if (CACHE / name).exists():
        return f"cached {name}"
    x0, y0, x1, y1 = COARSE_BOUNDS
    size = piece * COARSE_RES
    xs, ys = np.arange(x0, x1, size), np.arange(y1, y0, -size)

    def one(at: tuple[float, float]) -> np.ndarray:
        x, y = at
        part = f"dem_coarse_{x:.0f}_{y:.0f}.tif"
        print(dem(part, (x, max(y - size, y0), min(x + size, x1), y), COARSE_RES), flush=True)
        return tifffile.imread(CACHE / part)
    with ThreadPoolExecutor(2) as ex:
        parts = list(ex.map(one, [(x, y) for y in ys for x in xs]))
    whole = np.vstack([np.hstack(parts[i:i + len(xs)]) for i in range(0, len(parts), len(xs))])
    tifffile.imwrite(CACHE / name, whole)
    return f"joined {name} from {len(parts)} pieces"


def fetch_fine(tiles: list[tuple[int, int]]) -> None:
    """1 km tiles at 1 m, named by their south-west corner in km."""
    def one(t: tuple[int, int]) -> str:
        x, y = t[0] * 1000, t[1] * 1000
        return dem(f"dem_{t[0]}_{t[1]}.tif", (x, y, x + 1000, y + 1000), 1)
    with ThreadPoolExecutor(4) as ex:
        for line in ex.map(one, tiles):
            print(line)


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(2) as ex:
        for f in [ex.submit(fetch_osm), ex.submit(fetch_coarse)]:
            print(f.result(), file=sys.stderr)
