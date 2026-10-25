from datetime import datetime, timezone

from fastapi import APIRouter
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import Scenario, Session, UserVocab
from ..schemas import scenario_out, user_out
from ..services import activity, srs
from ..services.levels import LEVELS

router = APIRouter(tags=["dashboard"])

REVIEW_TARGET = activity.REVIEW_TARGET


@router.get("/dashboard")
def dashboard(user: CurrentUser, db: DbDep):
    now = datetime.now(timezone.utc)
    today = now.date()
    start_of_day = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)

    scenarios = sorted(db.scalars(select(Scenario).where(Scenario.active.is_(True))).all(), key=lambda s: (abs(LEVELS.index(s.level) - LEVELS.index(user.level)), s.title))
    recent = [s.scenario_id for s in db.scalars(select(Session).where(Session.user_id == user.id, Session.status == "done").order_by(Session.ended_at.desc()).limit(3)).unique()]
    # Closest to the learner's level first; skip what they just practised.
    fresh = [s for s in scenarios if s.id not in recent] or scenarios
    recs = (fresh + [s for s in scenarios if s not in fresh])[:3]

    reviewed_today = db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id, UserVocab.last_reviewed >= start_of_day)) or 0
    done_today = db.scalar(select(func.count()).select_from(Session).where(Session.user_id == user.id, Session.status == "done", Session.ended_at >= start_of_day)) or 0
    learned = sum(1 for uv in db.scalars(select(UserVocab).where(UserVocab.user_id == user.id)).unique() if srs.is_learned(uv))
    goal_min = activity.daily_goal_min(user)
    speak_min = activity.seconds_on(db, user, today) // 60

    return {
        "user": user_out(user),
        "next": scenario_out(recs[0]) if recs else None,
        "recommended": [scenario_out(s) for s in recs],
        "streak": activity.streak(db, user, today),
        "words_learned": learned,
        "daily": [
            {"key": "speak", "value": speak_min, "target": goal_min, "unit": "min", "done": speak_min >= goal_min},
            {"key": "review", "value": reviewed_today, "target": REVIEW_TARGET, "unit": "words", "done": reviewed_today >= REVIEW_TARGET},
            {"key": "scenario", "value": done_today, "target": 1, "unit": "scenario", "done": done_today >= 1},
        ],
    }
