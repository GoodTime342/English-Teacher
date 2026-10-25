"""Level rules. Tunable constants live at the top.

- Placement: share of correct answers decides the starting level.
- Level progress: every finished session adds points based on its score. 100 points = next level.
"""

from ..models import User

LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]
LEVEL_NAMES = {
    "A1": "Beginner",
    "A2": "Elementary",
    "B1": "Intermediate",
    "B2": "Upper intermediate",
    "C1": "Advanced",
    "C2": "Proficient",
}
POINTS_TO_LEVEL_UP = 100
BREAK_EVEN_SCORE = 50  # sessions scoring at or below this add no points


PASS_SHARE = 0.6  # a level is passed with 60% of its placement questions right


def placement_level(by_level: dict[str, tuple[int, int]]) -> str:
    """Starting level from {level: (right, asked)}.

    Walk up from A1: the learner is placed at the last level they pass before the first one they do not. Levels with no
    questions are skipped, and someone who does not pass A1 starts at A1. Stopping at the first failure means a lucky
    guess on a hard level cannot place anyone above a level they failed.
    """
    placed = LEVELS[0]
    for level in LEVELS:
        right, asked = by_level.get(level, (0, 0))
        if asked == 0:
            continue
        if right / asked < PASS_SHARE:
            break
        placed = level
    return placed


def next_level(level: str) -> str | None:
    i = LEVELS.index(level)
    return LEVELS[i + 1] if i + 1 < len(LEVELS) else None


def points_for(score: int) -> int:
    return max(0, (score - BREAK_EVEN_SCORE) // 5)


def apply_session_score(user: User, score: int) -> tuple[str, str]:
    """Add the session's points; returns (old_level, new_level)."""
    old = user.level
    nxt = next_level(user.level)
    if nxt is None:
        return old, old
    total = user.level_points + points_for(score)
    if total >= POINTS_TO_LEVEL_UP:
        user.level = nxt
        user.level_points = total - POINTS_TO_LEVEL_UP
    else:
        user.level_points = total
    return old, user.level
