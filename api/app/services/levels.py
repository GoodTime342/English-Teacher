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


def placement_level(correct: int, total: int) -> str:
    share = correct / total if total else 0
    if share >= 0.9:
        return "B2"
    if share >= 0.5:
        return "B1"
    return "A2"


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
