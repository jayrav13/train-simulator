"""A build of only the squares around some places, to try an idea in well under a minute:
`npm run route -- <region> --near <place> [--near <place>]`. A place is the name or id of a station, "0.5 mi before Palo Alto north"
(or south) as `npm run roads` writes it, latitude and longitude, or x, y in metres of the region.

The squares come out with the same bytes as in a full build, as the whole line is still laid out and only streets, bridges and
buildings far from the places are left out. They go into .cache/trial/<region>, beside the files of the last full build for all other
squares, and never into public/route. What a trial leaves out: photos (also the gravel below moved tracks), the far land, the map
beside the train (map.json), and whatever a change does further away than `AROUND`. So a full build stays the last step.

After work on this file, build a changed rule both ways and compare. That no change gives the same bytes proves little: a trial once kept every old
wire support, and that looked perfect (#276)."""

import hashlib
import json
import math
import re
import shutil
import sys
import unicodedata

import numpy as np

import pack
from config import CACHE, CONF, IDS, OUT, REGION, ROOT

AROUND = 500.0  # every square this close to a place is built, m
MARGIN = 2500.0  # streets, bridges and buildings up to this far from those squares may have to do with what is in them, m
FITTED = 600.0  # and stations this far are furnished, m
DONE = ROOT / ".cache" / "trial" / REGION
MARK = "trial.json"  # in the folder of a trial, so that nobody takes it for a build
MILE = 1609.344


def wanted():
    """The places named on the command line."""
    args = sys.argv[2:]
    places = [b for a, b in zip(args, args[1:]) if a == "--near"]
    if len(args) != 2 * len(places):
        raise SystemExit(f"Say npm run route -- {REGION} --near <place>, as often as there are places")
    return places


def begin():
    """Stops at once where a trial cannot work, before anything is downloaded."""
    if not (OUT / "route.bin").exists():
        raise SystemExit(f"A trial takes all but a few squares from the last full build, and there is none of {REGION}: npm run route:download, or npm run route -- {REGION}")
    if not any(CACHE.glob("nir_*.jpg")):
        raise SystemExit(f"A trial plants trees from the photos in .cache/route/{REGION}, and there are none: copy that folder from a checkout that has built, or run npm run route -- {REGION}")


def version():
    """What the last full build is, as `version` in tools/publish/routes.mjs says it. try.mjs compares a trial with no other."""
    files = sorted(f.relative_to(ROOT).as_posix() for f in OUT.rglob("*") if f.is_file() and not f.name.startswith("."))
    return hashlib.sha256("".join(f"{f} {hashlib.sha256((ROOT / f).read_bytes()).hexdigest()}\n" for f in files).encode()).hexdigest()[:16]


def plain(name):
    return "".join(c for c in unicodedata.normalize("NFD", name.lower()) if c.isalnum())


def find(place, stations, q, step, project):
    """Where a place is, x and y. `stations` have a name and a chainage along `q`."""
    if m := re.fullmatch(r"\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*", place):
        a, b = float(m[1]), float(m[2])
        south, west, north, east = CONF["bbox"]
        return project([a], [b])[0] if south <= a <= north and west <= b <= east else np.array([a, b])
    way = re.fullmatch(r"(?:(north|south)\s+)?([\d.]+) mi before (.+?)(?:[\s,]+(north|south))?(?:,? (?:left|right))?", place.strip())
    name = way[3] if way else place
    known = [t for t in stations if plain(name) in (plain(t["name"]), plain(IDS[t["name"]]))] or [t for t in stations if plain(name) in plain(t["name"])]
    if len(known) != 1:
        raise SystemExit(f"{name!r} is {'more than one station' if known else 'no station'} here: " + ", ".join(t["name"] for t in known or stations))
    s = known[0]["s"]
    if way:
        s += float(way[2]) * MILE * (1 if "south" in (way[1], way[4]) else -1)
    return np.array([np.interp(s, np.arange(len(q)) * step, q[:, k]) for k in (0, 1)])


class Trial:
    def __init__(self, places, at, keys, cells, square, to_degrees):
        """`at` is where the places are, `keys` the chunks of the region and `cells` how fine each is. `to_degrees` gives latitude and longitude."""
        self.places, self.at, self.square = places, np.array(at), square
        self.old = pack.read_route((OUT / "route.bin").read_bytes())
        if self.old["terrain"]["keys"] != [list(k) for k in keys] or self.old["terrain"]["cells"] != cells:
            raise SystemExit("The line has moved so far that other land belongs to it than in the last full build: only a full build can show that")
        corner = np.array(sorted({(a // 2, b // 2) for a, b in keys}))
        off = np.maximum(np.maximum(corner[None] * square - self.at[:, None], self.at[:, None] - (corner[None] + 1) * square), 0)
        self.squares = {tuple(k) for k in corner[(np.hypot(*off.transpose(2, 0, 1)) < AROUND).any(0)].tolist()}
        if not self.squares:
            raise SystemExit("There is no land of this region around that place")
        # One box in latitude and longitude for each square with its margin
        self.boxes = []
        for k in sorted(self.squares):
            a, b = np.array(k) * square - MARGIN, (np.array(k) + 1) * square + MARGIN
            lat, lon = to_degrees([a[0], a[0], b[0], b[0]], [a[1], b[1], a[1], b[1]])
            self.boxes.append((min(lat), min(lon), max(lat), max(lon)))
        print(f"trial around {', '.join(places)}: squares {sorted(self.squares)}")

    def near(self, south, west, north, east):
        return any(south < d and north > b and west < e and east > c for b, c, d, e in self.boxes)

    def keep(self, elements):
        """What of the map may matter. Tracks, platforms and points stay: the whole line is laid out as in a full build."""
        return [e for e in elements if e["type"] == "node" or "railway" in e["tags"] or self.near(*(e["bounds"][k] for k in ("minlat", "minlon", "maxlat", "maxlon")))]

    def outlines(self, found):
        """The same for the outlines of buildings from elsewhere, which are in longitude and latitude."""
        def near(f):
            lon, lat = zip(*f["geometry"]["rings"][0])
            return self.near(min(lat), min(lon), max(lat), max(lon))
        return [f for f in found if near(f)]

    def chunks(self, keys, ring=0):
        """Those in the squares that are built, and so many around them."""
        own = lambda k: (k[0] // 2, k[1] // 2) in self.squares
        return [k for k in keys if any(own((k[0] + a, k[1] + b)) for a in range(-ring, ring + 1) for b in range(-ring, ring + 1))]

    def within(self, p, far):
        """Which places are at most this far from the squares that are built, so with 0 those in them."""
        k = np.array(sorted(self.squares)) * self.square
        off = np.maximum(np.maximum(k[None] - p[:, None], p[:, None] - k[None] - self.square), 0)
        return (np.hypot(*off.transpose(2, 0, 1)) <= far).any(1)

    def photographed(self, blocks):
        """Stops if a photo is missing that trees are found in. Fetched again it may be another than that of the last full build."""
        missing = [f for k in blocks for f in (f"nir_{k[0]}_{k[1]}.jpg", f"photo_{k[0]}_{k[1]}.jpg") if not (CACHE / f).exists()]
        if missing:
            raise SystemExit(f".cache/route/{REGION} lacks {', '.join(missing)}: copy it from a checkout that has built, or run npm run route -- {REGION}")

    def begin(self):
        """A folder with all that the last full build has."""
        tmp = DONE.with_name(DONE.name + ".tmp")
        shutil.rmtree(tmp, ignore_errors=True)
        shutil.copytree(OUT, tmp)
        return tmp

    def line(self, new, q, step):
        """`line.json`, new near the places. Elsewhere it is that of the last build, as what stands there was left out here."""
        old = pack.read_line((OUT / "line.json").read_text())
        p = np.column_stack([np.asarray(q)[:, 0], np.asarray(q)[:, 1]])
        here = self.within(p, 0)
        mine = lambda s: bool(here[min(max(int(round(s / step)), 0), len(here) - 1)])
        out = dict(new)
        for name, at in (("supports", lambda m: m[0]), ("hung", lambda m: m[0]), ("tilted", lambda m: m[0]), ("apart", lambda m: m[0]), ("bare", lambda m: m[0]), ("under", lambda m: (m[0] + m[1]) / 2)):
            # Two of them are only there where a track has a height of its own.
            if name in old or name in new:
                out[name] = sorted([m for m in old.get(name, []) if not mine(at(m))] + [m for m in new.get(name, []) if mine(at(m))], key=lambda m: m[:2])
        print(f"of the line, in those squares: {sum(mine(m[0]) for m in new['supports'])} supports of wires, {sum(map(mine, (m[0] for m in old['supports'])))} in the last full build")
        # Only whether a track runs into a building depends on what else is there.
        known = {json.dumps([t["x"], t["y"], t["z"]]): t for t in old["sides"]}
        ends = [self.within(np.column_stack([t["x"], t["y"]])[[0, -1]], 0).any() for t in new["sides"]]
        def ended(t):
            o = known.get(json.dumps([t["x"], t["y"], t["z"]]), t)
            stop = {"stop": o["stop"]} if "stop" in o else {}
            return {**{k: t[k] for k in "xyz"}, **stop, **{k: v for k, v in t.items() if k not in ("x", "y", "z", "stop")}}
        out["sides"] = [t if near else ended(t) for t, near in zip(new["sides"], ends)]
        return out

    def index(self, new):
        """The list of squares and their sizes, with those that were built"""
        sizes = {tuple(k): n for *k, n in new}
        return [[*k, sizes.get(tuple(k), n)] for *k, n in self.old["world"]["squares"]]

    def end(self, tmp, moved):
        (tmp / MARK).write_text(json.dumps({"from": version(), "places": self.places, "at": self.at.round(1).tolist(), "squares": sorted(self.squares)}) + "\n")
        shutil.rmtree(DONE, ignore_errors=True)
        DONE.parent.mkdir(parents=True, exist_ok=True)
        tmp.rename(DONE)
        changed = [f.relative_to(DONE).as_posix() for f in sorted(DONE.rglob("*")) if f.is_file() and f.name != MARK and (not (o := OUT / f.relative_to(DONE)).exists() or o.read_bytes() != f.read_bytes())]
        print(f"{len(self.squares)} squares built anew, in .cache/trial/{REGION}; files that differ from the last full build: {', '.join(changed) or 'none'}")
        print("Left out: photos, the far land, map.json, and what the change does elsewhere on the line. Look at it with npm run route:try -- "
              f"{REGION}, or in the game with TRIAL={REGION} npx vite")
        if moved:
            print("The line itself is not where it was: the gravel in the photos is, and so are all other squares")
