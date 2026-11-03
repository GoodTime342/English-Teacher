"""Badges, XP and the achievements snapshot.

Everything is computed from data that already exists (sessions, daily activity, vocabulary), so there is nothing to keep
in sync. Only the moment a badge was earned is stored, so earned badges stay earned even if, say, a word is forgotten.
"""

from dataclasses import dataclass
from datetime import date, datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session as Db

from ..models import Duel, DuelPlay, Friendship, Session, User, UserBadge, UserVocab
from . import activity, srs, xp

XP_PER_MINUTE = xp.XP_PER_MINUTE
XP_PER_SESSION = xp.XP_PER_SESSION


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
    # the arena
    Badge("duel_first_win", "duel_wins", 1),
    Badge("duel_streak_5", "duel_win_streak", 5),
    Badge("friends_5", "friends", 5),
    Badge("duel_perfect", "duel_best_right", 10),
]


def duel_stats(db: Db, user: User) -> dict:
    """Duels won, the longest run of wins in a row, and the most right answers in one duel; friends."""
    rows = db.scalars(select(Duel).where(Duel.status == "done", or_(Duel.challenger_id == user.id, Duel.opponent_id == user.id)).order_by(Duel.finished_at)).all()
    run = best_run = 0
    for d in rows:
        run = run + 1 if d.winner_id == user.id else 0
        best_run = max(best_run, run)
    right = 0
    for p in db.scalars(select(DuelPlay).where(DuelPlay.user_id == user.id, DuelPlay.finished_at.is_not(None))):
        right = max(right, sum(1 for a in p.answers if a.get("correct")))
    friends = db.scalar(select(func.count()).select_from(Friendship).where(Friendship.accepted_at.is_not(None), or_(Friendship.user_id == user.id, Friendship.friend_id == user.id))) or 0
    return {"duel_wins": sum(1 for d in rows if d.winner_id == user.id), "duel_win_streak": best_run, "duel_best_right": right, "friends": friends}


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
        "xp": xp.total(db, user),
        **duel_stats(db, user),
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
        "xp_level": xp.level_of(s["xp"]),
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
