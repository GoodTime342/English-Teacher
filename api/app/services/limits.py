"""What the free plan allows each day, and holding learners to it. Premium (services/billing.is_premium) has no limit.

Four things are limited: speaking with the teacher (seconds, from DailyActivity, so a conversation that has ended counts for the
time it really took), the pronunciation coach (tries), the chat assistant (messages) and the learning of new words (words that leave "new"). A limit is checked BEFORE the feature runs and
refuses with 402 `free_limit_<kind>`; the page then offers Premium. The day is the app's own day (services/clock).

A conversation already open is not cut off when the minutes run out: the limit stops the next one from starting.
To change what the free plan gives, change FREE below.
"""
from fastapi import HTTPException
from sqlalchemy.orm import Session as Db

from ..models import DailyActivity, DailyUsage, User
from . import billing, clock

FREE = {"speak": 5 * 60, "pron": 5, "assistant": 10, "newword": 5}  # speak in seconds; the others in uses per day (newword: new words learned)


def _used(db: Db, user: User, kind: str) -> int:
    day = clock.today()
    if kind == "speak":
        row = db.get(DailyActivity, (user.id, day))
        return row.seconds if row else 0
    row = db.get(DailyUsage, (user.id, day, kind))
    return row.count if row else 0


def check(db: Db, user: User, kind: str) -> None:
    """Refuse (402) when a free learner has used the day's share of `kind`. Premium learners always pass."""
    if billing.is_premium(user):
        return
    if _used(db, user, kind) >= FREE[kind]:
        raise HTTPException(402, f"free_limit_{kind}")


def remaining(db: Db, user: User, kind: str) -> int | None:
    """How many more uses of `kind` today; None for a Premium learner (no limit)."""
    if billing.is_premium(user):
        return None
    return max(0, FREE[kind] - _used(db, user, kind))


def use(db: Db, user: User, kind: str) -> None:
    """Count one use of `kind` (pron, assistant) today. Not committed: the caller commits with what it saves."""
    day = clock.today()
    row = db.get(DailyUsage, (user.id, day, kind))
    if row is None:
        db.add(DailyUsage(user_id=user.id, day=day, kind=kind, count=1))
    else:
        row.count += 1


def overview(db: Db, user: User) -> dict | None:
    """Today's use against the free limits, for the Premium page; None for a Premium learner."""
    if billing.is_premium(user):
        return None
    return {k: {"used": _used(db, user, k), "limit": v} for k, v in FREE.items()}
