"""Badges, XP and the achievements snapshot.

Everything is computed from data that already exists (sessions, daily activity, vocabulary), so there is nothing to keep
in sync. Only the moment a badge was earned is stored, so earned badges stay earned even if, say, a word is forgotten.
"""

from dataclasses import dataclass
from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..models import Session, User, UserBadge, UserVocab
from . import activity, srs

XP_PER_MINUTE = 2
XP_PER_SESSION = 20


@dataclass(frozen=True)
class Badge:
    id: str
    metric: str  # a key of stats()
    target: int


BADGES = [
    Badge("first_session", "sessions", 1),
    Badge("sessions_10", "sessions", 10),
    Badge("sessions_25", "sessions", 25),
    Badge("streak_3", "longest_streak", 3),
    Badge("streak_7", "longest_streak", 7),
    Badge("streak_30", "longest_streak", 30),
    Badge("minutes_30", "minutes", 30),
    Badge("minutes_120", "minutes", 120),
    Badge("words_10", "words_learned", 10),
    Badge("words_50", "words_learned", 50),
    Badge("high_score", "best_score", 90),
]


def stats(db: Db, user: User, today: date) -> dict:
    done = Session.user_id == user.id, Session.status == "done"
    sessions = db.scalar(select(func.count()).select_from(Session).where(*done)) or 0
    best = db.scalar(select(func.max(Session.score)).where(*done)) or 0
    minutes = activity.total_seconds(db, user) // 60
    days = activity.active_days(db, user)
    learned = sum(1 for uv in db.scalars(select(UserVocab).where(UserVocab.user_id == user.id)).unique() if srs.is_learned(uv))
    return {
        "sessions": sessions,
        "best_score": best,
        "minutes": minutes,
        "longest_streak": activity.longest_streak(days),
        "current_streak": activity.current_streak(days, today),
        "words_learned": learned,
        "xp": minutes * XP_PER_MINUTE + sessions * XP_PER_SESSION,
    }


def award(db: Db, user: User, today: date | None = None) -> list[str]:
    """Record any badge the learner has now earned. Returns the ids that are new. The caller commits."""
    today = today or datetime.now(timezone.utc).date()
    have = set(db.scalars(select(UserBadge.badge_id).where(UserBadge.user_id == user.id)))
    s = stats(db, user, today)
    new = [b.id for b in BADGES if b.id not in have and s[b.metric] >= b.target]
    for badge_id in new:
        db.add(UserBadge(user_id=user.id, badge_id=badge_id))
    if new:
        db.flush()
    return new


def snapshot(db: Db, user: User, today: date | None = None) -> dict:
    today = today or datetime.now(timezone.utc).date()
    s = stats(db, user, today)
    earned = {b.badge_id: b.earned_at for b in db.scalars(select(UserBadge).where(UserBadge.user_id == user.id))}
    return {
        "xp": s["xp"],
        "streak": {"current": s["current_streak"], "longest": s["longest_streak"]},
        "totals": {"sessions": s["sessions"], "minutes": s["minutes"], "words_learned": s["words_learned"], "best_score": s["best_score"]},
        "calendar": activity.calendar(db, user, today),
        "badges": [
            {
                "id": b.id,
                "target": b.target,
                "progress": min(s[b.metric], b.target),
                "earned": b.id in earned,
                "earned_at": earned[b.id].isoformat() if b.id in earned else None,
            }
            for b in BADGES
        ],
    }
