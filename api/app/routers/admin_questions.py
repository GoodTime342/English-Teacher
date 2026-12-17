"""The placement test on the admin page: list the questions (hidden ones too), add, edit, hide or show, and delete. Admin only.

The test asks them from the easiest level up (level, then position). An edit makes a question the admin's (`source` = "admin"), so the seed,
which runs at every start and matches by position, leaves it alone. A built-in one (app/seed_data.py) can be hidden but not deleted, as the
seed would add it again. There is always at least one question shown. Every change is written to the admin log.
"""
from typing import Annotated

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select

from ..deps import AdminUser, DbDep
from ..models import AdminAction, PlacementQuestion
from ..schemas import CEFR_LEVELS
from ..seed_data import PLACEMENT_QUESTIONS

router = APIRouter(prefix="/admin/questions", tags=["admin"])

SEED_POSITIONS = frozenset(q["position"] for q in PLACEMENT_QUESTIONS)
FIRST_OWN_POSITION = 1000  # admins' questions sit far after the built-in ones, so a question added to the seed later does not land on one

Option = Annotated[str, Field(min_length=1, max_length=200)]


class QuestionIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    level: str
    prompt: str = Field(min_length=1, max_length=500)
    options: list[Option] = Field(min_length=4, max_length=4)
    answer: int = Field(ge=0, le=3)

    @field_validator("level")
    @classmethod
    def _level(cls, v: str) -> str:
        if v not in CEFR_LEVELS:
            raise ValueError("level_invalid")
        return v

    @model_validator(mode="after")
    def _one_right_answer(self):
        if len({o.lower() for o in self.options}) != len(self.options):
            raise ValueError("options_repeat")
        return self


class ActiveIn(BaseModel):
    active: bool


def _row(q: PlacementQuestion) -> dict:
    return {"id": q.id, "level": q.level, "prompt": q.prompt, "options": q.options, "answer": q.answer, "active": q.active, "builtin": q.position in SEED_POSITIONS}


def _question(db, question_id: int) -> PlacementQuestion:
    q = db.get(PlacementQuestion, question_id)
    if q is None:
        raise HTTPException(404, "not_found")
    return q


def _keep_one(db, q: PlacementQuestion) -> None:
    """Taking `q` away must leave a question in the test."""
    others = db.scalar(select(func.count()).select_from(PlacementQuestion).where(PlacementQuestion.active.is_(True), PlacementQuestion.id != q.id))
    if q.active and not others:
        raise HTTPException(409, "last_question")


def _log(db, admin, action: str, q: PlacementQuestion) -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=str(q.id)[:8], detail=f"{q.level}: {q.prompt}"[:80]))


@router.get("")
def questions(_: AdminUser, db: DbDep):
    return [_row(q) for q in db.scalars(select(PlacementQuestion).order_by(PlacementQuestion.level, PlacementQuestion.position))]


@router.post("", status_code=201)
def add(body: QuestionIn, admin: AdminUser, db: DbDep):
    last = db.scalar(select(func.max(PlacementQuestion.position))) or 0
    q = PlacementQuestion(position=max(last + 1, FIRST_OWN_POSITION), source="admin", active=True, **body.model_dump())
    db.add(q)
    db.flush()
    _log(db, admin, "question_add", q)
    db.commit()
    return _row(q)


@router.put("/{question_id}")
def edit(question_id: int, body: QuestionIn, admin: AdminUser, db: DbDep):
    q = _question(db, question_id)
    for name, value in body.model_dump().items():
        setattr(q, name, value)
    q.source = "admin"
    _log(db, admin, "question_edit", q)
    db.commit()
    return _row(q)


@router.patch("/{question_id}")
def set_active(question_id: int, body: ActiveIn, admin: AdminUser, db: DbDep):
    q = _question(db, question_id)
    if q.active != body.active:
        if not body.active:
            _keep_one(db, q)
        q.active = body.active
        _log(db, admin, "question_show" if body.active else "question_hide", q)
        db.commit()
    return _row(q)


@router.delete("/{question_id}", status_code=204)
def delete(question_id: int, admin: AdminUser, db: DbDep):
    q = _question(db, question_id)
    if q.position in SEED_POSITIONS:
        raise HTTPException(409, "question_builtin")
    _keep_one(db, q)
    _log(db, admin, "question_delete", q)
    db.delete(q)
    db.commit()
    return Response(status_code=204)
