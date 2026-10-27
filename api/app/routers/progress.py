from datetime import datetime, timezone

from fastapi import APIRouter
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import Session
from ..services import activity
from ..services.levels import LEVELS
from ..services.vocab_test import LEVEL_STARTS

router = APIRouter(tags=["progress"])

FROM = dict(LEVEL_STARTS)  # the vocabulary size where each level starts: the same numbers as the vocabulary-size test


@router.get("/progress")
def progress(user: CurrentUser, db: DbDep):
    today = datetime.now(timezone.utc).date()
    cur = LEVELS.index(user.level)
    levels = [
        {"level": lv, "words_from": FROM[lv], "state": "done" if i < cur else "current" if i == cur else "locked", "percent": user.level_points if i == cur else (100 if i < cur else 0)}
        for i, lv in enumerate(LEVELS)
    ]
    rows = db.scalars(select(Session).where(Session.user_id == user.id, Session.status == "done").order_by(Session.ended_at.desc()).limit(10)).unique()
    return {
        "levels": levels,
        "week": activity.last_week(db, user, today),
        "history": [{"id": str(s.id), "title": s.scenario.title, "ended_at": s.ended_at.isoformat(), "score": s.score} for s in rows],
    }
