"""How the build spreads its work over the processor, and the log of how long each stage took."""

import gc
import os
import resource
import threading
import time
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context

from config import REGION

# All processors, or this region's share of them where several are built side by side (`shares`)
WORKERS = int(os.environ.get("ROUTE_WORKERS", 0)) or os.cpu_count() or 1
_work = None
_began = _last = time.time()


def stage(name):
    """A line in the log at the end of each stage: how long it took. Look here first when a build has become slow."""
    global _last
    now = time.time()
    print(f"[{now - _began:6.1f} s] {now - _last:6.1f} s  {REGION}: {name}", flush=True)
    _last = now


def memory():
    """The most that this process and the largest of its helpers held, GB. What helpers share with it is counted in both."""
    size = 1e9 if os.uname().sysname == "Darwin" else 1e6
    return " and ".join(f"{resource.getrusage(who).ru_maxrss / size:.1f}" for who in (resource.RUSAGE_SELF, resource.RUSAGE_CHILDREN))


def _mind(parent):
    """Ends a helper whose build was stopped alone: it would wait for work for good, and keep its memory."""
    def look():
        while os.getppid() == parent:
            time.sleep(1)
        os._exit(1)
    threading.Thread(target=look, daemon=True).start()


def _do(item):
    try:
        return True, _work(item)
    except SystemExit as stop:  # which would end the helper without a word
        return False, str(stop)


def spread(work, items):
    """`work` for each of `items`, in order, in several processes, as Python runs on one processor only. They begin as copies of this
    one, so `work` can use all that is known by now, but what it changes is lost: only what it returns comes back."""
    global _work
    items = list(items)
    n = min(WORKERS, len(items))
    if n < 2:
        return [work(i) for i in items]
    _work = work
    gc.freeze()  # or looking for garbage would copy all the memory that they share
    with ProcessPoolExecutor(n, mp_context=get_context("fork"), initializer=_mind, initargs=(os.getpid(),)) as pool:
        done = list(pool.map(_do, items))
    gc.unfreeze()
    for fine, what in done:
        if not fine:
            raise SystemExit(what)
    return [what for _, what in done]


def shares(sizes):
    """The processors for each region that is built side by side with others, by how much there is to do in it: {name: how many}."""
    whole = sum(sizes.values()) or 1
    return {name: max(int(WORKERS * size / whole), 1) for name, size in sizes.items()}
