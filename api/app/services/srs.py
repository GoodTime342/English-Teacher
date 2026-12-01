"""Spaced repetition with six memory levels.

Every word has a level, 0 (not reviewed yet) to 6, and a level has a wait: the time after a successful review until the word is due
again. Remembering moves the word up a level (the wait grows); forgetting drops it two levels and brings it back in 10 minutes.

    level  1 new           2 hours      4 good recall   3 days
           2 first recall  1 day        5 strong        5 days
           3 basic recall  2 days       6 deep memory   8 days (and stays there)

The grades: again (forgot), hard (remembered with effort: stays on its level), good (up one level), easy (up two). A word the learner
has often forgotten (`lapses`) comes back a little sooner: the wait is cut by 10% for each lapse, down to 60%, from level 2 up.
The same table is in web/src/vocab/srs.ts (for the previews on the buttons); keep them in step.
"""

from datetime import datetime, timedelta

from ..models import UserVocab

WAIT_HOURS = [2, 24, 48, 72, 120, 192]  # the wait of level 1..6
MAX_LEVEL = len(WAIT_HOURS)
RELEARN_MINUTES = 10
LEARNED_AT_LEVEL = 3  # "basic recall": remembered without a hint
LAPSE_CUT, MIN_FACTOR = 0.1, 0.6


def wait(level: int, lapses: int = 0) -> timedelta:
    """How long after a successful review a word that is now on `level` (1-6) is due again."""
    hours = WAIT_HOURS[max(1, min(level, MAX_LEVEL)) - 1]
    if level >= 2:
        hours *= max(MIN_FACTOR, 1 - LAPSE_CUT * lapses)
    return timedelta(hours=hours)


def next_level(level: int, grade: str) -> int:
    """The level after a review: again drops two (to level 1 at the lowest, and a word never reviewed stays at 0), hard stays (a new
    word becomes level 1), good goes up one, easy up two, never above 6."""
    if grade == "again":
        return max(1, level - 2) if level > 0 else 0
    if grade == "hard":
        return max(1, level)
    return min(MAX_LEVEL, level + (2 if grade == "easy" else 1))


def review(uv: UserVocab, grade: str, at: datetime) -> None:
    """Apply a grade ('again', 'hard', 'good' or 'easy') to a word: its level, when it is due next, and the counts."""
    old = uv.level or 0
    uv.level = next_level(old, grade)
    if grade == "again":
        uv.reps = 0
        uv.interval_days = 0
        uv.lapses = (uv.lapses or 0) + (1 if old > 0 else 0)
        uv.ease = max(1.3, uv.ease - 0.2)
        uv.due_at = at + timedelta(minutes=RELEARN_MINUTES)
    else:
        uv.reps += 1
        w = wait(uv.level, uv.lapses or 0)
        uv.interval_days = round(w.total_seconds() / 86400)
        uv.due_at = at + w
    uv.last_reviewed = at


def is_new(uv: UserVocab) -> bool:
    """A word the learner has added but not yet been through the learning step (see `start`): it is not reviewed until then."""
    return (uv.level or 0) == 0 and (uv.reps or 0) == 0


def start(uv: UserVocab, known: bool, at: datetime) -> None:
    """The learning step is over for a new word. After the exercises (`known` False) it becomes level 1 and comes back for its first review
    in 2 hours; a word the learner says they already know skips ahead to the level where a word counts as learned."""
    if known:
        uv.level = LEARNED_AT_LEVEL
        uv.reps = 1
        w = wait(uv.level)
        uv.interval_days = round(w.total_seconds() / 86400)
        uv.due_at = at + w
        uv.last_reviewed = at
    else:
        review(uv, "hard", at)


def is_learned(uv: UserVocab) -> bool:
    return (uv.level or 0) >= LEARNED_AT_LEVEL
