"""The "find pictures for my words" button: the picture filler (services/autofill.py) run for one learner's list, in the background.

A run looks at up to JOB_LIMIT words on the learner's own list that have no picture (nouns of the shared list; verbs, adjectives and
ideas get pictures from the icon sets or by hand) and takes a good, openly licensed picture for each as `fill_images` does. It
shares Openverse's allowance with everyone, so one run goes at a time across the server and each takes a few minutes at most.
"""

import threading
from datetime import datetime, timezone

from ..db import SessionLocal
from . import autofill
from .image_search import get_provider
from .storage import get_storage

JOB_LIMIT = 20
PAUSE = 3.2  # seconds between searches: Openverse allows 20 a minute
_spawn = None  # tests set this to run the job in the calling thread
_lock = threading.Lock()  # guards the state below
_state: dict = {"user": None, "running": False, "total": 0, "done": 0, "found": 0, "no_match": 0, "stopped": "", "finished_at": None}


class Busy(Exception):
    """Another run is going."""


def status(user_id) -> dict:
    """What the learner's last run is doing or did (nothing at all if it was somebody else's)."""
    with _lock:
        mine = _state["user"] == str(user_id)
        return {"running": mine and _state["running"], "busy": _state["running"] and not mine, "total": _state["total"] if mine else 0, "done": _state["done"] if mine else 0, "found": _state["found"] if mine else 0,
                "no_match": _state["no_match"] if mine else 0, "stopped": _state["stopped"] if mine else "", "finished_at": _state["finished_at"] if mine else None}


def how_many(db, user_id) -> int:
    """How many words a run would work on now."""
    now = datetime.now(timezone.utc)
    return min(JOB_LIMIT, len(db.scalars(autofill.pending(db, now, user_id=user_id)).all()))


def start(user_id, total: int, spawn=None) -> dict:
    """Begin a run in the background (`spawn` or `_spawn` is for tests: it is given the function to run). Raises Busy when one is going."""
    with _lock:
        if _state["running"]:
            raise Busy()
        _state.update(user=str(user_id), running=True, total=total, done=0, found=0, no_match=0, stopped="", finished_at=None)
    (spawn or _spawn or (lambda fn: threading.Thread(target=fn, daemon=True).start()))(lambda: run(user_id))
    return status(user_id)


def run(user_id, pause: float | None = None) -> None:
    def progress(report, searched):
        with _lock:
            _state.update(done=searched, found=len(report.filled), no_match=len(report.no_match) + len(report.unusable))

    try:
        with SessionLocal() as db:
            report = autofill.fill(db, get_provider(), get_storage(), limit=JOB_LIMIT, user_id=user_id, concrete_only=False, on_progress=progress, log=lambda *_: None, pause=PAUSE if pause is None else pause)
        with _lock:
            _state["stopped"] = report.stopped
    except Exception:  # noqa: BLE001 - a failed run must not leave the button stuck on "running"
        with _lock:
            _state["stopped"] = "error"
    finally:
        with _lock:
            _state.update(running=False, finished_at=datetime.now(timezone.utc).isoformat())
