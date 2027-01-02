"""Looks inside the build at one place and tries a changed rule there in seconds, without writing a map:
`npm run route:probe -- <region> <place> [--reach 60] [--across "x,y x,y"] [--set land.SLOPE=2] [--against HEAD] [--out picture.png] [--watch]`.
A place is as for a trial. It draws the heights of the land by the rules of `--against` (the last commit, if left out), by those of the
files as they are now, and the difference, and says along a line what each step of the build makes of the land.

`--across` is that line; without it, it runs from the nearest track through the place. `--set` changes a constant of a module for this run
only, as if it stood in the file. `--watch` keeps everything up to the land in memory and looks again whenever a file of tools/route is saved,
which saves the seconds before that. If something changed that is used before the land too, it begins again from the start. It ends by itself
after 20 minutes without a change.

It runs the build's own lines (`main` in build.py, taken apart where `stage` is called), but only with the streets, platforms and tracks within
`AROUND` of the place, and only what the land and its walls need. It says how far its land by the old rules is from the last full build. What a
rule does elsewhere, and everything that stands on the land, is for a trial (trial.py)."""

import ast
import contextlib
import importlib
import importlib.machinery
import importlib.util
import io
import os
import pickle
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[2]
WORK = HERE / ".cache" / "probe"
AROUND = 300.0  # beyond the edge of the picture, for what reaches into it, m
STEP = 0.5  # from one point of the picture to the next, m
SIDE = 560  # pixels of each picture
FIRST = "buildings"  # everything up to this stage is done once
AGAIN = ("beds of streets", "where the land is cut beside streets", "heights of the land", "platforms", "bridges", "cuts and walls of the land")
RULES = ("streets", "land", "stations", "scenery", "railways", "build")  # modules that are read anew, each after those it uses
PATIENCE = 20 * 60  # s
TILES = 2500.0  # the 1 m survey is kept in memory up to this far from the place, m. Streets that reach into the small area can be as long.
TOOLS = [HERE / "tools" / "route"]  # where the rules are, which for those of another commit is elsewhere
SET = {}  # what --set says: for each module its constants, each with the text of its value


def owned(line):
    """The names that a line at the first level of a module gives something to"""
    if isinstance(line, (ast.FunctionDef, ast.ClassDef)):
        return [line.name]
    return [n.id for t in getattr(line, "targets", []) for n in ast.walk(t) if isinstance(n, ast.Name)]


def changed(tree, sets):
    """The source of a module with other values for some constants. So what is made from them when the module is loaded has the new ones too."""
    left = dict(sets)
    for line in tree.body:
        for target in getattr(line, "targets", []):
            several = isinstance(target, ast.Tuple) and isinstance(line.value, ast.Tuple)
            for k, name in enumerate(target.elts if several else [target]):
                if isinstance(name, ast.Name) and name.id in left:
                    value = ast.copy_location(ast.parse(left.pop(name.id).strip(), mode="eval").body, line)
                    if several:
                        line.value.elts[k] = value
                    else:
                        line.value = value
    if left:
        raise SystemExit(f"--set: there is no constant {', '.join(left)} in that module")
    return ast.fix_missing_locations(tree)


def source(module):
    return changed(ast.parse((TOOLS[0] / f"{module}.py").read_text()), SET.get(module, {}))


class Set(importlib.machinery.SourceFileLoader):
    """Loads a module with what --set says. It is asked for each module, also when one is loaded again."""
    def get_code(self, name):
        return compile(source(name), self.path, "exec")

    @staticmethod
    def find_spec(name, *_):
        if name in SET:
            path = str(TOOLS[0] / f"{name}.py")
            return importlib.util.spec_from_file_location(name, path, loader=Set(name, path))


def early(trees):
    """All that the build uses before the stages that are done again, by module and name: what changes there is not seen by doing those again.
    `trees` are the sources of RULES."""
    top = {m: {n: line for line in tree.body for n in owned(line)} for m, tree in trees.items()}
    known = {m: {} for m in trees}  # names that stand for another module, or for something in it
    for m, tree in trees.items():
        for line in tree.body:
            if isinstance(line, ast.Import):
                known[m].update({a.asname or a.name: (a.name, None) for a in line.names})
            elif isinstance(line, ast.ImportFrom):
                known[m].update({a.asname or a.name: (line.module, a.name) for a in line.names})
    found, functions = parts(trees["build"])
    names = list(found)
    # `levels` is made again, and a function only counts if something uses it there.
    lines = [line for n in names[:names.index(FIRST) + 1] for line in found[n] if not isinstance(line, ast.FunctionDef) and "levels" not in owned(line)]
    out, left = {}, [("build", line, True) for line in lines]
    for n, (_, line, _) in enumerate(left):
        out["main", n] = ast.dump(line)
    while left:
        m, node, inside = left.pop()
        for n in ast.walk(node):
            if isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id in known[m]:
                where = known[m][n.value.id][0], n.attr, False
            elif isinstance(n, ast.Name) and inside and n.id in functions:
                where = "build", n.id, True
            elif isinstance(n, ast.Name):
                where = *(known[m][n.id] if n.id in known[m] else (m, n.id)), False
            else:
                continue
            own = functions if where[2] else top.get(where[0], {})
            if where not in out and where[1] in own:
                out[where] = ast.dump(own[where[1]])
                left.append((where[0], own[where[1]], where[2]))
    return out


def parts(tree):
    """The lines of `main` by the stage that they end with, and the functions in it by name"""
    main = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "main")
    found, own = {}, []
    for line in main.body:
        # A stage can also end inside an `if`, which is not ours to take apart.
        if isinstance(line, ast.Expr) and isinstance(call := line.value, ast.Call) and getattr(call.func, "id", "") == "stage":
            found[call.args[0].value], own = own, []
        else:
            own.append(line)
    return found, {n.name: n for n in main.body if isinstance(n, ast.FunctionDef)}


def asked():
    """What the command line says"""
    args, options = sys.argv[1:], {"reach": "60", "against": "HEAD", "set": []}
    rest = []
    while args:
        a = args.pop(0)
        if a == "--watch":
            options["watch"] = True
        elif a.startswith("--") and a[2:] in ("reach", "across", "set", "against", "out", "into", "tools") and args:
            if a == "--set":
                options["set"].append(args.pop(0))
            else:
                options[a[2:]] = args.pop(0)
        elif a.startswith("--"):
            raise SystemExit(f"{a}: not known, or nothing after it")
        else:
            rest.append(a)
    if len(rest) != 2:
        raise SystemExit(__doc__)
    return *rest, options


class Probe:
    def __init__(self, region, place, options):
        for text in options["set"]:
            name, _, value = text.partition("=")
            module, _, constant = name.strip().partition(".")
            if module not in RULES or not constant or not value.strip():
                raise SystemExit(f"--set {text}: say one of {', '.join(RULES)}, a dot, a constant that it has, = and the value")
            SET.setdefault(module, {})[constant] = value
        sys.meta_path.insert(0, Set)
        sys.argv = ["probe.py", region, "--near", place]
        import build
        import fetch
        import trial

        def missing(url, *_):
            raise SystemExit(f"Something is not in .cache/route/{region}, and a probe downloads nothing: {url[:80]}")
        fetch.get = missing
        trial.Trial.begin = lambda _: None  # no folder for files
        begun = trial.Trial.__init__

        def anyway(own, places, at, keys, cells, *rest):  # a trial refuses another grid than that of the last full build, and here nothing is put beside that
            old = sys.modules["pack"].read_route((trial.OUT / "route.bin").read_bytes())["terrain"]
            begun(own, places, at, keys, old["cells"] if old["keys"] == [list(k) for k in keys] else cells, *rest)
        trial.Trial.__init__ = anyway
        self.options, self.ns = options, dict(vars(build))
        self.ns["stage"] = lambda _: None
        found, _ = parts(source("build"))
        if missed := [n for n in (FIRST, *AGAIN) if n not in found]:
            raise SystemExit(f"build.py has no stage called {', '.join(missed)}: change FIRST and AGAIN in probe.py with it")
        for name in found:
            self.run(found[name])
            if name == FIRST:
                break
        self.at = self.ns["only"].at[0]
        # Most of the memory, and only needed along the whole line for what is done by now
        dem, far = self.ns["dem"], self.at + [self.ns["OX"], self.ns["OY"]]
        dem.fine = {t: a for t, a in dem.fine.items() if all(abs(t[i] * 1000 + 500 - far[i]) < TILES + 500 for i in (0, 1))}

    def run(self, lines):
        exec(compile(ast.Module(lines, []), "build.py", "exec"), self.ns)

    def small(self):
        """Leaves out what is too far away to matter, as most of the time goes into streets along the whole line."""
        import numpy as np
        from shapely import LineString, box
        ns, reach = self.ns, float(self.options["reach"])
        here = box(*(self.at - reach - AROUND), *(self.at + reach + AROUND))
        ns["ways"] = ns["all_ways"] = [w for w in ns["ways"] if w["type"] == "way" and len(w["geometry"]) > 1 and here.intersects(LineString(ns["geometry"](w)))]
        ns["slabs"] = [g for g in ns["slabs"] if here.intersects(g)]
        for name in ("lines", "main_lines"):
            ns[name] = [p for line in ns[name] for p in ns["streets"].parts(line.intersection(here))]
        low, high = (np.floor((self.at + v) / ns["CHUNK"]).astype(int) for v in (-reach - 5, reach + 5))
        ns["laid_out"] = ns["cut_up"] = [k for k in ns["keys"] if all(low[i] <= k[i] <= high[i] for i in (0, 1))]

    def look(self, fresh=False):
        """The land around the place, by the rules as they are in the files now"""
        import numpy as np
        import shapely
        from shapely import LineString, Point, Polygon
        began, ns = time.time(), self.ns
        if fresh:
            for name in RULES[:-1]:
                importlib.reload(sys.modules[name])
            # build.py itself line by line, without what asks the system for something: that ends a copy of a process on a Mac.
            self.run([line for line in source("build").body if not isinstance(line, ast.If) and "to_utm" not in ast.unparse(line).split("(")[0]])
            ns["stage"] = lambda _: None
        found, functions = parts(source("build"))
        everything = [line for own in found.values() for line in own]
        # Made before the stages that are done again, but a part of the land
        self.run([line for line in everything if isinstance(line, ast.Assign) and getattr(line.targets[0], "id", "") == "levels"])
        self.run([functions[n] for n in ("in_tunnel", "bank", "beside_track", "ground", "is_fine", "chunk")])
        self.small()
        for name in AGAIN:
            self.run(found[name])
        if "drawn" not in functions:  # in builds of before #300: as it is drawn is no rule, so that of today will do
            functions = parts(ast.parse((HERE / "tools/route/build.py").read_text()))[1]
            ns["cells_cut"] = {(*k, *piece[:2]) for k, (pieces, _) in ns["parted"].items() for piece in pieces}
        self.run([functions["drawn"]])

        reach, at = float(self.options["reach"]), self.at
        steps = np.arange(-reach, reach + STEP / 2, STEP)
        gx, gy = np.meshgrid(at[0] + steps, at[1] + steps)
        land = ns["drawn"](gx.ravel(), gy.ravel()).reshape(gx.shape)
        d, i = ns["open_tree"].query(at)
        track = ns["open_tree"].data[i]
        if "across" in self.options:
            a, b = (np.array([float(v) for v in p.split(",")]) for p in self.options["across"].split())
        else:
            away = (at - track) / d if d > 1 else np.array([1.0, 0.0])
            a, b = track, at + away * 20
        long = np.hypot(*(b - a))
        v = np.linspace(0, long, int(np.clip(long / 2, 4, 30)) + 1)
        p = a + (b - a) / long * v[:, None]
        decks = [(Polygon(ns["scenery"].outline(k)), k) for k in ns["road_decks"] + ns["rail_decks"]]

        def deck(q):
            on = [float(s[np.hypot(*((s[:, :2] + s[:, 2:4]) / 2 - q).T).argmin(), 4]) for shape, k in decks if shape.contains(Point(q)) for s in [np.array(k["sections"])]]
            return max(on, default=np.nan)
        rows = {"survey": ns["dem"](*p.T), "with the tracks": ns["beside_track"](*p.T), "with the streets": ns["bank"](*p.T), "above a wall": np.where([any(shapely.contains_xy(g, *q) for g in ns["low_streets"].high) for q in p], ns["low_streets"].above(p), np.nan),
                "in the end": ns["ground"](*p.T), "as drawn": ns["drawn"](*p.T), "bridge": np.array([deck(q) for q in p])}
        window = shapely.box(*(at - reach), *(at + reach))
        near = []
        for w in ns["ways"]:
            line = LineString(ns["geometry"](w))
            if "highway" in w["tags"] and (far := line.distance(Point(at))) < 40:
                shape = ns["streets"].shape(w["tags"])
                spot = np.array(line.interpolate(line.project(Point(at))).coords[0])
                near.append((round(far, 1), w["id"], {k: t for k, t in w["tags"].items() if k in ("highway", "name", "bridge", "layer", "tunnel", "lanes", "footway")}, shape[1] if shape else None,
                             round(float(ns["bank"](*spot[:, None])[0]), 2)))
        pieces = {
            "track": [g for g in ns["lines"] if g.intersects(window)],
            "street": [LineString(ns["geometry"](w)).buffer(s[1] / 2, cap_style="flat") for w in ns["ways"] if "highway" in w["tags"] and (s := ns["streets"].shape(w["tags"])) and s[0] != ns["streets"].PATH],
            "bridge": [g for g, _ in decks], "low": [*ns["low_streets"].parts], "high": [*ns["low_streets"].high], "platform": ns["slabs"],
            "wall": [LineString([(k[0] * ns["CHUNK"] + w[0] * cell + w[n] / 100, k[1] * ns["CHUNK"] + w[1] * cell + w[n + 1] / 100) for n in (2, 6)])
                     for k in ns["cut_up"] for cell in [ns["FINE_CELL"] if k in ns["fine"] else ns["CELL"]] for w in ns["parted"][k][1]]}
        return {"at": at, "track": (track, float(d), float(ns["all_z"][~ns["inside"]][i])), "land": land, "ends": (a, b), "v": v, "rows": rows, "streets": sorted(near, key=lambda n: n[:2])[:10],
                "pieces": {k: [g for g in own if g.intersects(window)] for k, own in pieces.items()}, "built": self.built() if "into" in self.options else None, "took": time.time() - began}

    def built(self):
        """How far the heights of the chunks are from those of the last full build, m"""
        import numpy as np
        ns, pack, most = self.ns, sys.modules["pack"], 0.0
        from config import OUT
        if not hasattr(pack, "read_ground"):  # of a commit before there was a probe
            return None
        for k in ns["laid_out"]:
            n = round(ns["CHUNK"] / (ns["FINE_CELL"] if k in ns["fine"] else ns["CELL"])) + 1
            sizes = {c: round(ns["CHUNK"] / (ns["FINE_CELL"] if c in ns["fine"] else ns["CELL"])) + 1 for c in ns["keys"]}
            old = pack.read_ground((OUT / "world" / f"{k[0] // 2}_{k[1] // 2}.bin").read_bytes(), sizes)[k]
            reach = float(self.options["reach"])
            x, y = (k[i] * ns["CHUNK"] + np.arange(n) * ns["CHUNK"] / (n - 1) for i in (0, 1))
            seen = np.ix_(np.abs(y - self.at[1]) <= reach, np.abs(x - self.at[0]) <= reach)
            most = max(most, np.abs(old - ns["heights"][k])[seen].max(initial=0))
        return float(most)


def draw(before, now, file, reach, against):
    """Both, and how much higher (red) or lower (blue) the land is now"""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    import shapely
    low, high = (f([np.nanpercentile(w["land"], q) for w in (before, now)]) for f, q in ((min, 1), (max, 99)))
    change = now["land"] - before["land"]
    most = max(float(np.nanmax(np.abs(change))), 0.1)

    def heights(land):
        t = np.clip((land - low) / max(high - low, 0.5), 0, 1)[..., None]
        ramp = np.array([[60, 110, 120], [120, 160, 110], [225, 210, 140], [200, 140, 90], [245, 240, 235]], float)
        i = np.minimum((t * 4).astype(int), 3)
        color = ramp[i[..., 0]] + (ramp[i[..., 0] + 1] - ramp[i[..., 0]]) * (t * 4 - i)
        dy, dx = np.gradient(land, STEP)
        color *= np.clip(0.85 + 0.35 * (dx - dy) / np.sqrt(1 + dx * dx + dy * dy), 0.4, 1.2)[..., None]
        # A line for each half metre
        level = np.floor(land / 0.5)
        line = np.zeros(land.shape, bool)
        line[:, 1:] |= level[:, 1:] != level[:, :-1]
        line[1:] |= level[1:] != level[:-1]
        color[line] *= 0.8
        return color

    def differ(d):
        t = np.clip(d / most, -1, 1)[..., None]
        return 245 - np.where(t > 0, t * [20, 190, 190], -t * [190, 130, 10])
    wide = Image.new("RGB", (SIDE * 3 + 20, SIDE + 46), "white")
    pen, font = ImageDraw.Draw(wide), ImageFont.load_default(size=14)
    titles = (f"before ({against}): {low:.1f} to {high:.1f} m, a line for each 0.5 m", "now", f"now minus before: at most {most if np.abs(change).max() > 0.005 else 0:.2f} m; red is higher")
    colors = {"street": ("#ffffff", 1), "platform": ("#8000a0", 2), "bridge": ("#404040", 1), "low": ("#1050ff", 1), "high": ("#ff8000", 2), "track": ("#000000", 2), "wall": ("#c00000", 3)}
    for n, (title, pixels, own) in enumerate(zip(titles, (heights(before["land"]), heights(now["land"]), differ(change)), (before, now, now))):
        # Rows of the picture run from north to south.
        panel = Image.fromarray(np.clip(np.nan_to_num(pixels), 0, 255).astype(np.uint8)[::-1]).resize((SIDE, SIDE), Image.BILINEAR)
        ink = ImageDraw.Draw(panel)
        spot = lambda p: [tuple(q) for q in ((np.asarray(p) - own["at"]) * [1, -1] / reach / 2 + 0.5) * SIDE]
        for kind, (color, width) in colors.items():
            for g in own["pieces"][kind]:
                for part in shapely.get_parts(shapely.boundary(g) if g.geom_type.endswith("Polygon") else g):
                    ink.line(spot(shapely.get_coordinates(part)[:, :2]), fill=color, width=width)
        ink.line(spot(own["ends"]), fill="#ff00ff", width=1)
        [(x, y)] = spot([own["at"]])
        ink.ellipse((x - 4, y - 4, x + 4, y + 4), outline="#ff00ff", width=2)
        wide.paste(panel, (n * (SIDE + 10), 24))
        pen.text((n * (SIDE + 10) + 2, 4), title, fill="black", font=font)
    x = 2
    for name, color in (*((k, c) for k, (c, _) in colors.items()), (f"{2 * reach:.0f} m wide, the line of the table", "#ff00ff")):
        text = {"low": "cut low", "high": "kept high"}.get(name, name)
        pen.rectangle((x, SIDE + 30, x + 10, SIDE + 40), fill=color, outline="black")
        pen.text((x + 14, SIDE + 26), text, fill="black", font=font)
        x += 34 + pen.textlength(text, font=font)
    file.parent.mkdir(parents=True, exist_ok=True)
    wide.save(file)


def tell(before, now, against, sets):
    import numpy as np
    at, (track, far, rail) = now["at"], now["track"]
    print(f"{at[0]:.1f}, {at[1]:.1f}: the nearest track in the open is {far:.1f} m away at {track[0]:.1f}, {track[1]:.1f}, its rails at {rail:.2f} m")
    for far, name, tags, width, level in now["streets"]:
        print(f"  {far:5.1f} m  way {name}, {f'{width:.1f} m wide' if width else 'not on the ground'}, land {level} m: {' '.join(f'{k}={v}' for k, v in tags.items())}")
    a, b = now["ends"]
    print(f"\nFrom {a[0]:.1f}, {a[1]:.1f} to {b[0]:.1f}, {b[1]:.1f}, heights in m")
    line = lambda name, v: print(f"{name:>24} " + " ".join("     ." if np.isnan(x) else f"{x:6.2f}" for x in v))
    line("distance", now["v"])
    for name, v in now["rows"].items():
        old = before["rows"][name]
        changed = old.shape != v.shape or not np.allclose(old, v, atol=0.005, equal_nan=True)
        if changed:
            line(f"{name}, before", old)
        line(f"{name}{', now' if changed else ''}", v)
    change = np.abs(now["land"] - before["land"])
    print(f"\nThe land {'is the same by both rules' if change.max() < 0.005 else f'differs in {(change > 0.05).sum() * STEP ** 2:.0f} m2 by more than 5 cm, at most {change.max():.2f} m'}.", end=" ")
    if before["built"] is not None:
        print(f"By the rules of {against} it is at most {before['built']:.2f} m off the last full build{'' if before['built'] < 0.1 else ': that was made by other rules, or something further away matters here'}.", end=" ")
    print(f"{'With ' + ', '.join(sets) + '. ' if sets else ''}{now['took']:.1f} s for the land.", flush=True)


def old_rules(against):
    """A folder with tools and regions as they were, which finds the cache and the last build where ours are"""
    git = lambda *args: subprocess.run(["git", "-C", str(HERE), *args], check=True, capture_output=True).stdout
    commit = git("rev-parse", "--short=12", f"{against}^{{commit}}").decode().strip()
    folder = WORK / commit
    if not (folder / "ready").exists():
        folder.mkdir(parents=True, exist_ok=True)
        subprocess.run(["tar", "-xf", "-", "-C", str(folder)], input=git("archive", commit, "tools/route", "data"), check=True)
        for name in (".cache", "public"):
            (folder / name).unlink(missing_ok=True)
            (folder / name).symlink_to(HERE / name)
        (folder / "ready").touch()
    return folder


def main():
    given = sys.argv[1:]
    region, place, options = asked()
    if "into" in options:  # the helper for the old rules
        sys.path.insert(0, options["tools"])
        TOOLS[0] = Path(options["tools"])
        with contextlib.redirect_stdout(io.StringIO()):
            found = Probe(region, place, {**options, "set": []}).look()
        Path(options["into"]).write_bytes(pickle.dumps(found))
        return
    began = time.time()
    folder = old_rules(options["against"])
    answer = WORK / f"before-{os.getpid()}.pickle"
    same = [region, place, "--reach", options["reach"], *(["--across", options["across"]] if "across" in options else [])]
    helper = subprocess.Popen([sys.executable, __file__, *same, "--into", str(answer), "--tools", str(folder / "tools" / "route")])
    out = Path(options.get("out", WORK / f"{region}.png")).resolve()
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            probe = Probe(region, place, options)
        if helper.wait():
            raise SystemExit(f"The rules of {options['against']} could not be looked at")
        before = pickle.loads(answer.read_bytes())
    finally:
        helper.kill()
        helper.wait()
        answer.unlink(missing_ok=True)

    def once(fresh):
        with contextlib.redirect_stdout(io.StringIO()):
            now = probe.look(fresh)
        tell(before, now, options["against"], options["set"])
        draw(before, now, out, float(options["reach"]), options["against"])
        print(f"Drawn: {out}", flush=True)
    if "watch" not in options:
        once(False)
        print(f"{time.time() - began:.0f} s in all")
        return
    files = [Path(sys.modules[name].__file__) for name in RULES]
    stamp = lambda: [f.stat().st_mtime_ns for f in files]
    seen, last, fresh = stamp(), time.time(), False
    first = early({m: source(m) for m in RULES})
    while True:
        # In a copy of this process, so that a rule that fails or changes something spoils nothing.
        if not (child := os.fork()):
            code = 1
            try:
                once(fresh)
                code = 0
            except BaseException as e:
                print(f"FAILED: {type(e).__name__}: {e}")
            sys.stdout.flush()
            os._exit(code)
        if (code := os.waitstatus_to_exitcode(os.waitpid(child, 0)[1])) < 0:
            print(f"FAILED: the copy of this process was ended by signal {-code}")
        print(f"--- waits for a change in {', '.join(f.name for f in files)}. Process {os.getpid()}", flush=True)
        while (now := stamp()) == seen:
            if time.time() - last > PATIENCE:
                print("Nothing changed for 20 minutes: the end")
                return
            time.sleep(0.3)
        seen, last, fresh = now, time.time(), True
        try:
            again = early({m: source(m) for m in RULES}) != first
        except SyntaxError:  # said when it is looked at
            again = False
        if again:
            print("What changed is used before the land too: beginning again", flush=True)
            os.execv(sys.executable, [sys.executable, __file__, *given])


if __name__ == "__main__":
    main()
