"""Save your own Claude Code conversations about this project in `history`: raw logs, and a readable version.

Everyone has only their own, from this computer. They can hold personal details and this repo is public,
so the folder is git-ignored, and nothing is saved if it is not."""

import base64
import collections
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
HERE = REPO / "history"
CLAUDE = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")
SOURCE = CLAUDE / "projects" / re.sub(r"[^A-Za-z0-9]", "-", str(REPO))
RAW, READ = HERE / "raw", HERE / "readable"

if subprocess.run(["git", "check-ignore", "-q", "history/raw"], cwd=REPO).returncode:
    raise SystemExit("history is not git-ignored, so nothing was saved")
if not SOURCE.is_dir():
    raise SystemExit("No Claude Code conversations about this folder on this computer")
for p in SOURCE.rglob("*"):
    to = RAW / p.relative_to(SOURCE)
    # Logs only grow, so those that have not changed are left alone.
    if p.is_file() and not (to.exists() and to.stat().st_size == p.stat().st_size and to.stat().st_mtime >= p.stat().st_mtime):
        to.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, to)
(HERE / "plans").mkdir(exist_ok=True)
ids = [p.stem for p in SOURCE.glob("*.jsonl")]
for p in (CLAUDE / "plans").glob("*.md"):
    if any(i in p.name for i in ids):
        shutil.copy2(p, HERE / "plans" / p.name)
prompts = []
typed = CLAUDE / "history.jsonl"
for l in open(typed) if typed.exists() else []:
    try: d = json.loads(l)
    except ValueError: continue
    if d.get("project") == str(REPO): prompts.append(l)
(HERE / "prompts.jsonl").write_text("".join(prompts))
shutil.rmtree(READ, ignore_errors=True); (READ / "images").mkdir(parents=True)
counts = collections.Counter()
def convert(src, dst, images):
    out, day, seen = [f"# {src.stem}\n"], None, set()
    for l in open(src):
        try: d = json.loads(l)
        except ValueError: continue
        if d.get("uuid") in seen: continue
        seen.add(d.get("uuid"))
        m = d.get("message") or {}
        role, c, t = m.get("role"), m.get("content"), d.get("timestamp", "")
        if role not in ("user", "assistant") or not c: continue
        parts = []
        for x in [{"type": "text", "text": c}] if isinstance(c, str) else c:
            k = x.get("type")
            if k == "text" and x["text"].strip(): parts.append(x["text"].strip())
            elif k == "tool_use":
                i = x["input"]; what = i.get("description") or i.get("file_path") or i.get("query") or i.get("skill") or ""
                parts.append(f"> `{x['name']}` {str(what)[:200]}"); counts["tool calls"] += 1
            elif k == "image" and images and x.get("source", {}).get("data"):
                counts["images"] += 1; n = f"{counts['images']:03}.{x['source']['media_type'].split('/')[-1]}"
                (READ / "images" / n).write_bytes(base64.b64decode(x["source"]["data"])); parts.append(f"![](images/{n})")
        if not parts: continue
        if t[:10] != day: day = t[:10]; out.append(f"\n# {day}\n")
        who = "Claude" if role == "assistant" else "System or tool" if d.get("isMeta") or parts[0].startswith(("<system-reminder", "<task-notification", "[SYSTEM", "Another Claude")) else "User"
        if images: counts[who] += 1
        text = "\n\n".join(parts)
        out.append(text + "\n" if all(p.startswith("> `") for p in parts) else f"**{who}** · {t[11:16]} UTC\n\n{text}\n")
    dst.write_text("\n".join(out))
for p in sorted(SOURCE.glob("*.jsonl")): convert(p, READ / f"{p.stem}.md", True)
subs = [p for p in SOURCE.glob("*/**/*.jsonl")]
if subs: (READ / "agents").mkdir()
for p in subs: convert(p, READ / "agents" / f"{p.stem}.md", False)
print(dict(counts), len(subs), "agent logs", len(prompts), "typed prompts")
