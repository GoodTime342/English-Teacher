"""The app's day. Streaks, the daily goal, the XP caps, the leaderboard's week and today's tasks all turn over at midnight in APP_TIMEZONE
(Vietnam by default, where the learners are), not at midnight UTC, which is seven in the morning in Vietnam.

Times are still stored in UTC; only the day a moment belongs to is worked out here. Every "today" and "start of today" in the app comes
from these functions, so that one setting moves them all.
"""
import logging
from datetime import date, datetime, time, timezone, tzinfo
from functools import lru_cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..config import get_settings

log = logging.getLogger("talkwise.clock")


@lru_cache
def _zone(name: str) -> tzinfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        log.warning("APP_TIMEZONE %r is not a time zone name (like Asia/Ho_Chi_Minh); days are counted in UTC", name)
        return timezone.utc


def zone() -> tzinfo:
    return _zone(get_settings().app_timezone)


def now() -> datetime:
    return datetime.now(timezone.utc)


def local_date(moment: datetime) -> date:
    """The day `moment` falls on in the app's time zone (a time without a zone is taken as UTC, as the database gives it)."""
    aware = moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return aware.astimezone(zone()).date()


def today(moment: datetime | None = None) -> date:
    return local_date(moment or now())


def day_start(day: date) -> datetime:
    """The moment `day` begins in the app's time zone, in UTC: what stored times are compared with."""
    return datetime.combine(day, time.min, tzinfo=zone()).astimezone(timezone.utc)
