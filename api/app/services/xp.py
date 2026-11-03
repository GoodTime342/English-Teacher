"""XP from every kind of practice, the learner's XP level, and this week's XP (what the friends' leaderboard ranks by).

Speaking keeps its old rule, worked out from what is already stored: 2 XP a minute spoken and 20 a finished conversation (see
badges.XP_PER_MINUTE). Everything else is an xp_events row written when it happens: a word reviewed (the first time that day, as for
the daily goal), a new word learned, a pronunciation or shadowing try that was scored, a duel played and a duel won. Each kind has a
daily cap, so repeating one thing cannot buy a place on the leaderboard. Weeks start on Monday (UTC, like the rest of the activity).
"""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..models import DailyActivity, Session, User, XpEvent

XP_PER_MINUTE = 2
XP_PER_SESSION = 20
# kind -> (XP each time, most XP of that kind in a day)
RULES = {
    "review": (2, 200),
    "learn": (3, 90),
    "pron": (5, 60),
    "duel": (10, 100),  # for playing a duel to the end
    "win": (15, 150),  # on top, for winning it
}


def today() -> date:
    return datetime.now(timezone.utc).date()


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def add(db: Db, user: User, kind: str, day: date | None = None) -> int:
    """Give the XP for one `kind` of thing done, within the day's cap. Returns what was given (0 once the cap is reached). The caller commits."""
    each, cap = RULES[kind]
    day = day or today()
    so_far = db.scalar(select(func.coalesce(func.sum(XpEvent.amount), 0)).where(XpEvent.user_id == user.id, XpEvent.day == day, XpEvent.kind == kind)) or 0
    amount = max(0, min(each, cap - so_far))
    if amount:
        db.add(XpEvent(user_id=user.id, kind=kind, amount=amount, day=day))
    return amount


def _speaking(db: Db, user_ids: list, since: date | None) -> dict:
    """user id -> XP from speaking (minutes and finished conversations) since a day, or ever."""
    secs = select(DailyActivity.user_id, func.sum(DailyActivity.seconds)).where(DailyActivity.user_id.in_(user_ids))
    done = select(Session.user_id, func.count()).where(Session.user_id.in_(user_ids), Session.status == "done")
    if since:
        secs = secs.where(DailyActivity.day >= since)
        done = done.where(Session.ended_at >= datetime.combine(since, datetime.min.time(), tzinfo=timezone.utc))
    out = {u: 0 for u in user_ids}
    for u, s in db.execute(secs.group_by(DailyActivity.user_id)):
        out[u] += int(s or 0) // 60 * XP_PER_MINUTE
    for u, n in db.execute(done.group_by(Session.user_id)):
        out[u] += int(n) * XP_PER_SESSION
    return out


def totals(db: Db, user_ids: list, since: date | None = None) -> dict:
    """user id -> XP since a day (this week: `week_start(today())`), or ever when `since` is None."""
    out = _speaking(db, user_ids, since)
    q = select(XpEvent.user_id, func.sum(XpEvent.amount)).where(XpEvent.user_id.in_(user_ids))
    if since:
        q = q.where(XpEvent.day >= since)
    for u, n in db.execute(q.group_by(XpEvent.user_id)):
        out[u] += int(n or 0)
    return out


def total(db: Db, user: User) -> int:
    return totals(db, [user.id])[user.id]


def level_of(xp: int) -> dict:
    """The XP level: level 1 from 0 XP, and each level needs 50 XP more than the one before (100 to reach level 2, 150 more for 3, 200
    more for 4...), so the first levels come quickly and later ones mean steady work. `into` of `need` is the progress to the next."""
    level, start, step = 1, 0, 100
    while xp >= start + step:
        start += step
        level += 1
        step += 50
    return {"level": level, "xp": xp, "into": xp - start, "need": step}
