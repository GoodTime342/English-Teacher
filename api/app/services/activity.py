"""Daily speaking time, streaks and the weekly chart. Days are UTC dates."""

from datetime import date, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..models import DailyActivity, User

STREAK_MIN_SECONDS = 60  # a day counts toward the streak after one minute of speaking
DEFAULT_DAILY_GOAL_MIN = 10
CALENDAR_DAYS = 84  # 12 weeks


def daily_goal_min(user: User) -> int:
    return int((user.settings or {}).get("daily_goal_min", DEFAULT_DAILY_GOAL_MIN))


def add_seconds(db: Db, user: User, day: date, seconds: int) -> None:
    row = db.get(DailyActivity, (user.id, day))
    if row is None:
        db.add(DailyActivity(user_id=user.id, day=day, seconds=seconds))
    else:
        row.seconds += seconds


def seconds_on(db: Db, user: User, day: date) -> int:
    row = db.get(DailyActivity, (user.id, day))
    return row.seconds if row else 0


def active_days(db: Db, user: User) -> set[date]:
    """Days with at least STREAK_MIN_SECONDS of speaking."""
    rows = db.scalars(select(DailyActivity).where(DailyActivity.user_id == user.id, DailyActivity.seconds >= STREAK_MIN_SECONDS)).all()
    return {r.day for r in rows}


def current_streak(days: set[date], today: date) -> int:
    # Today may not have practice yet; the streak then ends yesterday.
    cur = today if today in days else today - timedelta(days=1)
    n = 0
    while cur in days:
        n += 1
        cur -= timedelta(days=1)
    return n


def longest_streak(days: set[date]) -> int:
    best = run = 0
    prev: date | None = None
    for d in sorted(days):
        run = run + 1 if prev is not None and d - prev == timedelta(days=1) else 1
        best = max(best, run)
        prev = d
    return best


def streak(db: Db, user: User, today: date) -> int:
    return current_streak(active_days(db, user), today)


def total_seconds(db: Db, user: User) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(DailyActivity.seconds), 0)).where(DailyActivity.user_id == user.id)) or 0)


def calendar(db: Db, user: User, today: date, days: int = CALENDAR_DAYS) -> list[dict]:
    """One entry per day for the last `days` days (oldest first), for the practice calendar."""
    start = today - timedelta(days=days - 1)
    rows = db.scalars(select(DailyActivity).where(DailyActivity.user_id == user.id, DailyActivity.day >= start)).all()
    by_day = {r.day: r.seconds for r in rows}
    return [{"date": (start + timedelta(days=i)).isoformat(), "minutes": round(by_day.get(start + timedelta(days=i), 0) / 60, 1)} for i in range(days)]


def last_week(db: Db, user: User, today: date) -> list[dict]:
    start = today - timedelta(days=6)
    rows = db.scalars(select(DailyActivity).where(DailyActivity.user_id == user.id, DailyActivity.day >= start)).all()
    by_day = {r.day: r.seconds for r in rows}
    out = []
    for i in range(7):
        d = start + timedelta(days=i)
        out.append({"date": d.isoformat(), "day": d.strftime("%a"), "minutes": round(by_day.get(d, 0) / 60, 1)})
    return out
