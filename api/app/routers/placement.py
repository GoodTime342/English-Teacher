from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import PlacementQuestion
from ..schemas import PlacementSubmit, user_out
from ..services.levels import LEVEL_NAMES, placement_level
from .vocab import enroll_for_level

router = APIRouter(prefix="/placement", tags=["placement"])


@router.get("/questions")
def questions(db: DbDep):
    """Questions without the answers."""
    rows = db.scalars(select(PlacementQuestion).order_by(PlacementQuestion.position)).all()
    return [{"id": q.id, "prompt": q.prompt, "options": q.options} for q in rows]


@router.post("")
def submit(body: PlacementSubmit, user: CurrentUser, db: DbDep):
    rows = {q.id: q for q in db.scalars(select(PlacementQuestion)).all()}
    if not rows:
        raise HTTPException(409, "No placement questions are configured")
    chosen = {a.question_id: a.choice for a in body.answers}
    if set(chosen) - set(rows):
        raise HTTPException(422, "Unknown question id")
    correct = sum(1 for qid, choice in chosen.items() if rows[qid].answer == choice)
    total = len(rows)  # unanswered questions count as wrong
    user.level = placement_level(correct, total)
    user.level_points = 0
    user.placement_score = correct
    user.onboarded = True
    db.add(user)
    enroll_for_level(db, user)
    db.commit()
    return {"score": correct, "total": total, "level": user.level, "level_name": LEVEL_NAMES[user.level], "user": user_out(user)}
