"""Spaced repetition, a simplified SM-2."""

from datetime import datetime, timedelta

from ..models import UserVocab

LEARNED_AFTER_REPS = 3
MIN_EASE = 1.3


def review(uv: UserVocab, grade: str, at: datetime) -> None:
    """grade is 'again' or 'good'."""
    if grade == "again":
        uv.reps = 0
        uv.interval_days = 0
        uv.ease = max(MIN_EASE, uv.ease - 0.2)
        uv.due_at = at + timedelta(minutes=10)
    else:
        uv.reps += 1
        if uv.reps == 1:
            uv.interval_days = 1
        elif uv.reps == 2:
            uv.interval_days = 3
        else:
            uv.interval_days = max(1, round(uv.interval_days * uv.ease))
        uv.due_at = at + timedelta(days=uv.interval_days)
    uv.last_reviewed = at


def is_learned(uv: UserVocab) -> bool:
    return uv.reps >= LEARNED_AFTER_REPS
