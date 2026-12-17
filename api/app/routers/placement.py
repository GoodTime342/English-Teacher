from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import PlacementQuestion
from ..schemas import PlacementSubmit, user_out
from ..services.levels import LEVEL_NAMES, LEVELS, placement_level
from ..services.vocab import enroll_for_level

router = APIRouter(prefix="/placement", tags=["placement"])


@router.get("/questions")
def questions(db: DbDep):
    """Questions without the answers."""
    rows = db.scalars(select(PlacementQuestion).where(PlacementQuestion.active.is_(True)).order_by(PlacementQuestion.level, PlacementQuestion.position)).all()
    return [{"id": q.id, "prompt": q.prompt, "options": q.options} for q in rows]


@router.post("")
def submit(body: PlacementSubmit, user: CurrentUser, db: DbDep):
    every = db.scalars(select(PlacementQuestion).order_by(PlacementQuestion.level, PlacementQuestion.position)).all()
    ordered = [q for q in every if q.active]
    if not ordered:
        raise HTTPException(409, "No placement questions are configured")
    chosen = {a.question_id: a.choice for a in body.answers}
    if set(chosen) - {q.id for q in every}:  # one hidden while the learner was answering is accepted, and not counted
        raise HTTPException(422, "Unknown question id")
    # The learner may stop at any point (the questions go from A1 to C2): what comes after the last answer is left out of the
    # result, so stopping early places them by what they did answer; a question skipped before it counts as wrong.
    last = max((i for i, q in enumerate(ordered) if q.id in chosen), default=-1)
    counted = ordered[: last + 1]
    right = {level: 0 for level in LEVELS}
    asked = {level: 0 for level in LEVELS}
    for q in counted:
        asked[q.level] += 1
        right[q.level] += 1 if chosen.get(q.id) == q.answer else 0
    by_level = {level: (right[level], asked[level]) for level in LEVELS if asked[level]}
    correct, total = sum(right.values()), len(ordered)
    user.level = placement_level(by_level)
    user.level_points = 0
    user.placement_score = correct
    user.onboarded = True
    db.add(user)
    enroll_for_level(db, user)
    db.commit()
    return {
        "score": correct,
        "total": total,
        "answered": len(counted),  # fewer than total when the learner stopped early
        "by_level": {level: {"right": r, "asked": a} for level, (r, a) in by_level.items()},
        "level": user.level,
        "level_name": LEVEL_NAMES[user.level],
        "user": user_out(user),
    }
