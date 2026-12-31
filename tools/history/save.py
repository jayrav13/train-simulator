"""Save your own Claude Code conversations about this project in `history`: raw logs, and a readable version.

Everyone has only their own, from this computer. They can hold personal details and this repo is public,
so the folder is git-ignored, and nothing is saved if it is not. No copy in `raw` is ever deleted or cut
short: a file that changed in any other way than by growing is first kept under a dated name. `readable`
and the prompts are made from what was saved, so they keep what Claude Code has since cleaned up.

`save.py --warn` saves nothing: it says a line if saving is switched on here and has stopped working."""

import base64
import collections
import fcntl
import hashlib
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SCRIPT = Path(__file__).resolve()


def git(*args, cwd=SCRIPT.parent):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True,
                          encoding="utf-8", errors="surrogateescape").stdout.strip()


# The main checkout, where `history` lives, also when this runs in a worktree.
REPO = (SCRIPT.parent / git("rev-parse", "--git-common-dir")).resolve().parent
HERE = REPO / "history"
CLAUDE = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
RAW, READ = HERE / "raw", HERE / "readable"
LOG, SUCCESS = HERE / "saves.log", HERE / "last-success"
DATED = re.compile(r"\.until-\d{8}-\d{6}(-\d+)?(?=\.[^.]*$|$)")  # the name an older copy is kept under


def ignored():
    return not subprocess.run(["git", "check-ignore", "-q", "history/raw"], cwd=REPO).returncode


def folder(path):
    """The name Claude Code files a folder's sessions under."""
    return re.sub(r"[^A-Za-z0-9]", "-", str(path))


def worktrees():
    """Where Claude Code makes worktrees of this repo, and every checkout git lists now, the main one too."""
    listed = git("worktree", "list", "--porcelain", cwd=REPO).splitlines()
    return REPO / ".claude" / "worktrees", {Path(l[9:]) for l in listed if l.startswith("worktree ")}


def checkouts():
    """This repo's folders among Claude Code's: (where the sessions are, where they are saved)."""
    main = folder(REPO)
    # Claude Code's worktrees may be gone by now, so go by where they are made. Others only while listed.
    under, listed = worktrees()
    made, listed = folder(under) + "-", {folder(p) for p in listed}
    projects = CLAUDE / "projects"
    for d in sorted(projects.iterdir()) if projects.is_dir() else []:
        if d.is_dir() and (d.name == main or d.name.startswith(made) or d.name in listed):
            yield d, RAW if d.name == main else RAW / "worktrees" / d.name


def starts_with(new, old):
    with open(new, "rb") as a, open(old, "rb") as b:
        while chunk := b.read(1 << 20):
            if a.read(len(chunk)) != chunk:
                return False
    return True


def keep(path):
    """A free dated name for a copy that is about to be replaced."""
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for n in itertools.count(1):
        to = path.with_name(f"{path.stem}.until-{stamp}{f'-{n}' if n > 1 else ''}{path.suffix}")
        if not to.exists():
            return to


def flush(path):
    """Have it on the disk itself, not only on its way there."""
    with open(path, "rb") as f:
        try:
            fcntl.fcntl(f, fcntl.F_FULLFSYNC)  # macOS, where fsync stops at the drive's memory
        except (AttributeError, OSError):
            os.fsync(f.fileno())


def temporary(path):
    """A new empty file beside `path`, under a name that nothing else has."""
    handle, name = tempfile.mkstemp(prefix=".saving-", dir=path.parent)
    os.close(handle)
    return Path(name)


def save(src, dst):
    was = src.stat()
    if dst.is_file() and (dst.stat().st_size, dst.stat().st_mtime_ns) == (was.st_size, was.st_mtime_ns):
        return
    # A file that became a folder, or the reverse: what was saved is set aside.
    for p in dst.parents:
        if p == HERE:
            break
        if p.is_file():
            p.rename(keep(p))
    if dst.is_dir():
        dst.rename(keep(dst))
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = temporary(dst)
    try:
        shutil.copy(src, tmp)
        # The time from before the copy, so that anything written during it is seen next time.
        os.utime(tmp, ns=(was.st_atime_ns, was.st_mtime_ns))
        if dst.exists():
            flush(tmp)  # before it takes the place of what is saved
            if not starts_with(tmp, dst):
                dst.rename(keep(dst))
        tmp.replace(dst)
    finally:
        tmp.unlink(missing_ok=True)


def write(path, text):
    tmp = temporary(path)
    try:
        tmp.write_text(text, encoding="utf-8", errors="surrogateescape")
        flush(tmp)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def copy_all():
    """Copy what is new into `raw`, plans and prompts. Returns what could not be copied."""
    failed = []

    def attempt(src, dst):
        try:
            save(src, dst)
        except FileNotFoundError:
            pass  # cleaned up while we were looking
        except OSError as e:
            failed.append(f"{src.name}: {e.strerror}")

    found = list(checkouts())
    if not found and not RAW.is_dir():
        raise SystemExit("No Claude Code conversations about this folder on this computer")
    for source, to in found:
        for p in source.rglob("*"):
            if p.is_file():
                attempt(p, to / p.relative_to(source))
    ids = {p.stem for p in [*RAW.glob("*.jsonl"), *RAW.glob("worktrees/*/*.jsonl")]}
    (HERE / "plans").mkdir(parents=True, exist_ok=True)
    for p in (CLAUDE / "plans").glob("*.md"):
        if any(i in p.name for i in ids):
            attempt(p, HERE / "plans" / p.name)
    return failed


def save_prompts():
    """Add the prompts typed here to those saved before, as Claude Code forgets old ones."""
    to, typed = HERE / "prompts.jsonl", CLAUDE / "history.jsonl"
    # surrogateescape gives back the very bytes that were read, whatever they are.
    lines = to.read_text(encoding="utf-8", errors="surrogateescape").split("\n") if to.exists() else []
    saved = dict.fromkeys(l for l in lines if l)
    under, listed = worktrees()
    for l in open(typed, encoding="utf-8", errors="surrogateescape") if typed.exists() else []:
        try:
            project = Path(json.loads(l)["project"])
        except (ValueError, KeyError, TypeError):
            continue
        if project in listed or under in project.parents:
            saved[l.rstrip("\n")] = None

    def when(l):
        try:
            return float(json.loads(l)["timestamp"])
        except (ValueError, KeyError, TypeError):
            return 0

    write(to, "".join(l + "\n" for l in sorted(saved, key=when)))
    return len(saved)


def record(line, images, stem, seen, counts):
    """One line of a log as (time, who, parts), or None if there is nothing to show."""
    d = json.loads(line)
    key = d.get("uuid") or line
    if key in seen:
        return None
    seen.add(key)
    m = d.get("message") or {}
    role, c, t = m.get("role"), m.get("content"), str(d.get("timestamp", ""))
    if role not in ("user", "assistant") or not c:
        return None
    parts = []
    for x in [{"type": "text", "text": c}] if isinstance(c, str) else c:
        k = x.get("type")
        if k == "text" and x["text"].strip():
            parts.append(x["text"].strip())
        elif k == "tool_use":
            i = x["input"]
            what = i.get("description") or i.get("file_path") or i.get("query") or i.get("skill") or ""
            parts.append(f"> `{x['name']}` {str(what)[:200]}")
            counts["tool calls"] += 1
        elif k == "image" and images and x.get("source", {}).get("data"):
            data = base64.b64decode(x["source"]["data"])
            counts["images"] += 1
            name = f"{stem}-{counts['images']:03}.{x['source']['media_type'].split('/')[-1]}"
            (images / name).write_bytes(data)
            parts.append(f"![](images/{name})")
    if not parts:
        return None
    if role == "assistant":
        who = "Claude"
    else:
        tool = d.get("isMeta") or parts[0].startswith(("<system-reminder", "<task-notification", "[SYSTEM", "Another Claude"))
        who = "System or tool" if tool else "User"
    return t, who, parts


def convert(copies, dst, images):
    """Write one conversation from all its copies, showing each record once."""
    found, seen, counts = [], set(), collections.Counter()
    for src in copies:
        with open(src, encoding="utf-8", errors="replace") as lines:
            for line in lines:
                try:
                    if r := record(line, images, dst.stem, seen, counts):
                        found.append(r)
                except Exception:  # whatever shape it is, the rest is still worth reading
                    counts["skipped records"] += 1
    if len(copies) > 1:
        found.sort(key=lambda r: r[0])
    out, day = [f"# {dst.stem}\n"], None
    for t, who, parts in found:
        if t[:10] != day:
            day = t[:10]
            out.append(f"\n# {day}\n")
        if images:
            counts[who] += 1
        text = "\n\n".join(parts)
        out.append(text + "\n" if all(p.startswith("> `") for p in parts) else f"**{who}** · {t[11:16]} UTC\n\n{text}\n")
    dst.write_text("\n".join(out), encoding="utf-8", errors="replace")
    return counts


def link(src, dst):
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def carry_over(name, images, new):
    """Take an unchanged conversation from the old `readable`. False if any of it has gone missing."""
    done = []
    try:
        for f in [name, *(f"images/{i}" for i in images)]:
            link(READ / f, new / f)
            done.append(new / f)
        return True
    except OSError:
        for f in done:  # linked to the old ones, so writing into them would change those
            f.unlink()
        return False


def build_readable():
    """Make `readable` from `raw`, beside the old one, then swap. Unchanged conversations are carried over."""
    groups = collections.defaultdict(list)
    for p in filter(Path.is_file, RAW.rglob("*.jsonl")):
        parts = p.relative_to(RAW).parts
        if parts[0] == "worktrees":
            parts = parts[2:]
        groups[tuple(DATED.sub("", part) for part in parts)].append(p)
    new, old = HERE / "readable.new", HERE / "readable.old"
    for d in (new, old):
        shutil.rmtree(d, ignore_errors=True)
    (new / "images").mkdir(parents=True)
    try:
        cache = json.loads((READ / ".built.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cache = {}
    version = hashlib.sha1(SCRIPT.read_bytes()).hexdigest()
    built, total, agents = {}, collections.Counter(), 0
    for key, copies in sorted(groups.items()):
        main = len(key) == 1
        name = Path(key[-1]).stem + ".md"
        if not main:
            agents += 1
            name = f"agents/{name}"
            if name in built:
                name = "agents/" + "-".join(key).removesuffix(".jsonl") + ".md"
        # Newest first, so that where copies disagree the newest wins.
        copies.sort(key=lambda p: (not DATED.search(p.name), p.stat().st_mtime_ns), reverse=True)
        made_of = [version, [[str(p.relative_to(RAW)), p.stat().st_size, p.stat().st_mtime_ns] for p in copies]]
        (new / name).parent.mkdir(exist_ok=True)
        was = cache.get(name)
        if was and was["of"] == made_of and carry_over(name, was["images"], new):
            counts, images = was["counts"], was["images"]
        else:
            counts = convert(copies, new / name, new / "images" if main else None)
            images = [p.name for p in (new / "images").glob(f"{Path(name).stem}-*")] if main else []
        built[name] = {"of": made_of, "counts": counts, "images": images}
        total.update(counts)
    (new / ".built.json").write_text(json.dumps(built), encoding="utf-8")
    if READ.exists():
        READ.rename(old)
    new.rename(READ)
    shutil.rmtree(old, ignore_errors=True)
    return dict(total), agents


def note(line):
    """Add to the log, keeping the last 200 lines."""
    try:
        lines = LOG.read_text(encoding="utf-8", errors="replace").splitlines() if LOG.exists() else []
        write(LOG, "\n".join([*lines[-199:], f"{time.strftime('%Y-%m-%d %H:%M:%S')} {line}"]) + "\n")
    except (OSError, UnicodeError) as e:
        print(f"Could not write {LOG.name}: {e}", file=sys.stderr)  # the hook keeps this in last-run.log


def mark_failed():
    """Date the last success to 1970, which `--warn` reads as failed. It needs no room on the disk."""
    try:
        os.utime(SUCCESS, (0, 0))
    except OSError:
        pass  # never succeeded: then `--warn` goes by last-run.log


def save_all():
    HERE.mkdir(exist_ok=True)
    with open(HERE / ".running", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Another run is saving")
            return
        began = time.time()
        failed = copy_all()
        prompts = save_prompts()
        counts, agents = build_readable()
        if failed:
            raise SystemExit(f"could not copy {len(failed)} files, the first: {failed[0]}")
        summary = f"{counts} {agents} agent logs {prompts} typed prompts"
        note(f"saved: {summary}")
        SUCCESS.touch()
        os.utime(SUCCESS, (began, began))  # what was there when it began is what is surely saved
        print(summary)


def run():
    if not ignored():
        raise SystemExit("history is not git-ignored, so nothing was saved")
    try:
        save_all()
    except BaseException as e:
        mark_failed()
        note(f"failed: {type(e).__name__}: {e}".replace("\n", " ")[:500])
        raise


def commits():
    """When commits were made here, which run the hook. Those that arrive by pull or merge do not."""
    args = ["log", "-g", "--date=unix", "--format=%gd%x09%gs"]
    # Each checkout's own HEAD too, for commits that are on no branch.
    logs = [git(*args, "--branches", cwd=REPO)]
    logs += [git(*args, "HEAD", cwd=p) for p in worktrees()[1] if p.is_dir()]
    for line in "\n".join(logs).splitlines():
        when, what = line.split("\t", 1)
        if what.startswith(("commit", "cherry-pick", "revert")) and "fast-forward" not in what:
            yield int(re.search(r"@\{(\d+)", when).group(1))


def warning():
    """What is wrong with saving, for those who switched it on in this clone."""
    if os.environ.get("CI"):
        return None
    try:
        if Path(git("config", "core.hooksPath", cwd=REPO)).name != ".githooks":
            return None
    except subprocess.CalledProcessError:
        return None  # not switched on
    if not ignored():
        return "`history` is not git-ignored, so your conversations are not being saved."
    if HERE.is_dir() and not os.access(HERE, os.W_OK):
        return "`history` cannot be written to, so your conversations are not being saved."
    failed = "Saving your conversations failed last time: see history/saves.log and last-run.log, or run `npm run history`."
    lines = LOG.read_text(encoding="utf-8", errors="replace").splitlines() if LOG.exists() else []
    if lines and lines[-1][20:].startswith("failed") or SUCCESS.exists() and not SUCCESS.stat().st_mtime:
        return failed
    last = HERE / "last-run.log"
    if not SUCCESS.exists():
        if not last.exists():
            return None
        # The hook has run, and nothing ever succeeded. Under way, it holds only the date; a run from
        # before there was `last-success` ends in its counts.
        said = last.read_text(encoding="utf-8", errors="replace").splitlines()
        fine = said and all("typed prompts" in l or l == "Another run is saving" for l in said[1:])
        return None if fine else failed
    newest = max(commits(), default=0)
    # A day behind, not minutes: a run may be under way, or have found another one running.
    if newest - SUCCESS.stat().st_mtime > 86400 and time.time() - newest > 600:
        return "Your conversations have not been saved for over a day of commits: run `npm run history`."
    return None


if __name__ == "__main__":
    if "--warn" in sys.argv:
        try:
            if said := warning():
                print(f"Warning: {said}")
        except Exception:
            pass  # a warning must never fail the checks
    else:
        run()
