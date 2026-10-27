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
MAX_ROUNDS = 5  # a run that follows on after words were added goes on for this many rounds of JOB_LIMIT words at most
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
    return min(JOB_LIMIT, len(db.scalars(autofill.pending(db, now, user_id=user_id, lenient=True)).all()))


def start(user_id, total: int, spawn=None, follow: bool = False) -> dict:
    """Begin a run in the background (`spawn` or `_spawn` is for tests: it is given the function to run). Raises Busy when one is going.
    `follow` keeps the run going, round after round, while words that were added meanwhile are still waiting."""
    with _lock:
        if _state["running"]:
            raise Busy()
        _state.update(user=str(user_id), running=True, total=total, done=0, found=0, no_match=0, stopped="", finished_at=None)
    (spawn or _spawn or (lambda fn: threading.Thread(target=fn, daemon=True).start()))(lambda: run(user_id, follow=follow))
    return status(user_id)


def kick(user_id) -> bool:
    """Words were just added to the learner's list: look for their pictures in the background unless a run is going already (that one
    follows on to them). Never raises, since the words are added whatever happens here. True when a run was started."""
    try:
        if get_provider() is None or get_storage() is None:
            return False
        with SessionLocal() as db:
            total = how_many(db, user_id)
        if total == 0:
            return False
        start(user_id, total, follow=True)
        return True
    except Exception:  # noqa: BLE001 - busy, or anything else: the learner can still press the button
        return False


def run(user_id, pause: float | None = None, follow: bool = False) -> None:
    base = {"done": 0, "found": 0, "no_match": 0}  # what the rounds before this one did

    def progress(report, searched):
        with _lock:
            _state.update(done=base["done"] + searched, found=base["found"] + len(report.filled), no_match=base["no_match"] + len(report.no_match) + len(report.unusable))

    try:
        for _ in range(MAX_ROUNDS if follow else 1):
            with SessionLocal() as db:
                report = autofill.fill(db, get_provider(), get_storage(), limit=JOB_LIMIT, user_id=user_id, concrete_only=False, lenient=True, on_progress=progress, log=lambda *_: None, pause=PAUSE if pause is None else pause)
                more = how_many(db, user_id) if follow and report.stopped == "limit" else 0
            with _lock:
                _state["stopped"] = report.stopped
                base.update(done=_state["done"], found=_state["found"], no_match=_state["no_match"])
                if more:
                    _state["total"] += more
            if not more:
                break
    except Exception:  # noqa: BLE001 - a failed run must not leave the button stuck on "running"
        with _lock:
            _state["stopped"] = "error"
    finally:
        with _lock:
            _state.update(running=False, finished_at=datetime.now(timezone.utc).isoformat())
