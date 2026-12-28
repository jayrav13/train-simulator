"""Download raw route data into .cache/route. Files already cached are skipped."""

import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from config import BBOX_LL, CACHE, COARSE_BOUNDS, COARSE_RES, DEM_URL, OVERPASS_URL

QUERY = """[out:json][timeout:90];
way["railway"="rail"]["name"="Northeast Corridor"]({b})->.t;
(.t; node(w.t)["railway"]; way["railway"="platform"]({b});
 way(around.t:400)["building"]; way(around.t:80)["highway"]["bridge"];);
out body geom;"""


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
        "bbox": f"{x0},{y0},{x1},{y1}", "bboxSR": 26918, "imageSR": 26918,
        "size": f"{round((x1 - x0) / res)},{round((y1 - y0) / res)}",
        "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    })
    return save(name, f"{DEM_URL}?{q}", magic=(b"II*\0", b"MM\0*", b"II+\0"))


def fetch_osm() -> str:
    b = ",".join(map(str, BBOX_LL))
    return save("osm.json", OVERPASS_URL,
                urllib.parse.urlencode({"data": QUERY.format(b=b)}).encode(), (b"{",))


def fetch_coarse() -> str:
    return dem("dem_coarse.tif", COARSE_BOUNDS, COARSE_RES)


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
