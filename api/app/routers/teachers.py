"""The teachers a learner can pick for a practice chat (rows of teacher_personas, which English Tutor seeds and reads too)."""

from fastapi import APIRouter
from sqlalchemy import select

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import TeacherPersona
from ..schemas import teacher_out

router = APIRouter(prefix="/teachers", tags=["teachers"])


@router.get("")
def list_teachers(user: CurrentUser, db: DbDep):
    """Published teachers, in a stable order. Empty while the legacy teacher runs the chats (TEACHER_ENGINE=legacy): nothing to pick."""
    if not get_settings().english_tutor_on:
        return {"items": []}
    rows = db.scalars(select(TeacherPersona).where(TeacherPersona.status == "published").order_by(TeacherPersona.id)).all()
    return {"items": [teacher_out(t) for t in rows]}
