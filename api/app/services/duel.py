"""Vocabulary duels: the ten questions, the scoring, and who won.

The questions are made from the app dictionary when the duel is created and kept with it, answers included, so both players get the
same ones; a question is only sent without its answer, one at a time, and the server times it. Three kinds, all four-choice so a
question can be answered in a few seconds: the meaning of a word, the word for a meaning, and the meaning of a word heard (read aloud by
the browser). Wrong choices come from the same source, in the same language as the right one (Vietnamese when the word has a Vietnamese
meaning), so the odd one out does not give the answer away.
"""

import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..models import Duel, DuelPlay, VocabWord
from . import packs

QUESTIONS = 10
SECONDS = 15  # to answer one question
GRACE_MS = 1500  # the network's share: an answer this late is still in time
RIGHT = 100  # points for a right answer ...
FAST = 50  # ... and up to this many more for a quick one (all of it at once, none at the end of the time)
DAYS_TO_PLAY = 2  # the opponent has 48 hours once the challenger has played
KINDS = ("meaning", "word", "listen")
LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")


def _meaning(w) -> str:
    text = (w.definition_vi or w.definition or "").strip()
    return text.split(";")[0].strip()[:120]


def source_ok(source: str) -> bool:
    return source in LEVELS or source in packs.definitions()


def _words(*where):
    """The words of a pool with what a question uses: the spelling and the first 300 characters of each meaning (`_meaning` keeps 120 of the
    first sense), not whole entries."""
    return select(VocabWord.word, func.substr(VocabWord.definition_vi, 1, 300).label("definition_vi"), func.substr(VocabWord.definition, 1, 300).label("definition")).where(*where)


def _pool(db: Db, source: str) -> list:
    """Shared words of the source that have a meaning, one per spelling."""
    if source in LEVELS:
        rows = db.execute(_words(VocabWord.user_id.is_(None), VocabWord.level == source)).all()
    else:
        ids = packs.matched(db).get(source, [])
        rows = db.execute(_words(VocabWord.id.in_(ids))).all() if ids else []
    seen: set[str] = set()
    out = []
    for w in rows:
        if _meaning(w) and w.word not in seen and " " not in w.word.strip():
            seen.add(w.word)
            out.append(w)
    return out


def make_questions(db: Db, source: str, rng: random.Random | None = None) -> list[dict]:
    """Ten questions from the source, or fewer than ten when it has too few words (the caller refuses the duel then)."""
    rng = rng or random.Random()
    pool = _pool(db, source)
    if len(pool) < QUESTIONS + 3:
        return []
    vi = [w for w in pool if w.definition_vi]
    en = [w for w in pool if not w.definition_vi]
    picks = rng.sample(pool, QUESTIONS)
    out = []
    for i, w in enumerate(picks):
        kind = KINDS[i % len(KINDS)] if i < QUESTIONS - 1 else rng.choice(KINDS)
        same = vi if w.definition_vi else en
        if len(same) < 4:
            same = pool
        others = [o for o in same if o.word != w.word and _meaning(o) != _meaning(w)]
        wrong = rng.sample(others, 3)
        if kind == "word":
            options = [w.word] + [o.word for o in wrong]
            prompt = _meaning(w)
        else:
            options = [_meaning(w)] + [_meaning(o) for o in wrong]
            prompt = w.word
        order = list(range(4))
        rng.shuffle(order)
        out.append({"kind": kind, "prompt": prompt, "options": [options[k] for k in order], "answer": order.index(0), "word": w.word})
    rng.shuffle(out)
    return out


def public(q: dict, index: int) -> dict:
    """A question as it is sent: no answer. A heard question has no text to read, only the word to say."""
    shown = {"index": index, "kind": q["kind"], "options": q["options"], "seconds": SECONDS}
    if q["kind"] == "listen":
        shown["say"] = q["prompt"]
    else:
        shown["prompt"] = q["prompt"]
    return shown


def points(correct: bool, ms: int) -> int:
    """100 for a right answer and up to 50 more for speed; nothing for a wrong one or one too late."""
    if not correct or ms > SECONDS * 1000 + GRACE_MS:
        return 0
    left = max(0.0, 1 - ms / (SECONDS * 1000))
    return RIGHT + round(FAST * left)


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(t: datetime | None) -> datetime | None:
    return t if t is None or t.tzinfo else t.replace(tzinfo=timezone.utc)


def expire_if_due(duel: Duel, at: datetime | None = None) -> bool:
    """A duel the opponent did not play in time (or a challenger's draft left for as long) ends with no winner. True when it ended now."""
    at = at or now()
    if duel.status == "waiting" and duel.expires_at and aware(duel.expires_at) < at:
        duel.status = "expired"
        return True
    if duel.status == "draft" and aware(duel.created_at) < at - timedelta(days=DAYS_TO_PLAY):
        duel.status = "expired"
        return True
    return False


def decide(duel: Duel, mine: DuelPlay, theirs: DuelPlay) -> None:
    """Both have played: the higher score wins; on the same score, the one with more right answers, then the quicker in total; else a draw."""
    def key(p: DuelPlay):
        return (p.score, sum(1 for a in p.answers if a.get("correct")), -sum(a.get("ms", 0) for a in p.answers))

    a, b = key(mine), key(theirs)
    duel.winner_id = mine.user_id if a > b else theirs.user_id if b > a else None
    duel.status = "done"
    duel.finished_at = now()
