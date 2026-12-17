"""The practice scenarios on the admin page: list them all (hidden ones too), add, edit, hide or show, and delete. Admin only (ADMIN_EMAILS).

Hiding (`active`) is how a scenario is taken away: it leaves the lists and no new chat starts on it, while the chats learners already had keep
their title. Deleting is only for a scenario nobody has practised and that is not one of the built-in ones (app/seed_data.py): the seed runs at
every start and would add it again. An edit makes the row the admin's (`source` = "admin"), so the seed and the importer leave it alone.
Every change is written to the admin log.
"""
import re
import unicodedata
from typing import Annotated

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from ..deps import AdminUser, DbDep
from ..models import AdminAction, Scenario, Session
from ..schemas import CEFR_LEVELS, scenario_out
from ..seed_data import SCENARIOS

router = APIRouter(prefix="/admin/scenarios", tags=["admin"])

SEED_IDS = frozenset(s["id"] for s in SCENARIOS)

Target = Annotated[str, Field(min_length=1, max_length=60)]
Line = Annotated[str, Field(min_length=1, max_length=500)]


class ScenarioIn(BaseModel):
    """All of a scenario's content (an edit sends every field again). The Vietnamese fields are optional: without them the page shows English."""

    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=3, max_length=120)
    level: str
    minutes: int = Field(ge=3, le=30)
    description: Line
    goal: Line
    opener: Line
    targets: list[Target] = Field(min_length=1, max_length=8)
    replies: list[Line] = Field(default_factory=list, max_length=10)  # the teacher's lines when no model answers
    title_vi: str = Field(default="", max_length=120)
    description_vi: str = Field(default="", max_length=500)
    goal_vi: str = Field(default="", max_length=500)

    @field_validator("level")
    @classmethod
    def _level(cls, v: str) -> str:
        if v not in CEFR_LEVELS:
            raise ValueError("level_invalid")
        return v

    def columns(self) -> dict:
        data = self.model_dump()
        for name in ("replies", "title_vi", "description_vi", "goal_vi"):
            data[name] = data[name] or None
        return data


class ActiveIn(BaseModel):
    active: bool


def _row(s: Scenario, sessions: int) -> dict:
    return {**scenario_out(s), "replies": s.replies or [], "title_vi": s.title_vi or "", "description_vi": s.description_vi or "",
            "goal_vi": s.goal_vi or "", "active": s.active, "sessions": sessions, "builtin": s.id in SEED_IDS}


def _sessions(db, scenario_id: str) -> int:
    return db.scalar(select(func.count()).select_from(Session).where(Session.scenario_id == scenario_id)) or 0


def _scenario(db, scenario_id: str) -> Scenario:
    s = db.get(Scenario, scenario_id)
    if s is None:
        raise HTTPException(404, "not_found")
    return s


def _log(db, admin, action: str, scenario_id: str) -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=scenario_id[:8], detail=scenario_id))


def _new_id(db, title: str) -> str:
    """A slug from the title, with a number after it when taken."""
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:50].rstrip("-") or "scenario"
    candidate, n = slug, 1
    while candidate in SEED_IDS or db.get(Scenario, candidate) is not None:
        n += 1
        candidate = f"{slug}-{n}"
    return candidate


@router.get("")
def scenarios(_: AdminUser, db: DbDep):
    used = dict(db.execute(select(Session.scenario_id, func.count()).group_by(Session.scenario_id)).all())
    rows = db.scalars(select(Scenario)).all()
    return [_row(s, used.get(s.id, 0)) for s in sorted(rows, key=lambda s: (s.level, s.title))]


@router.post("", status_code=201)
def add(body: ScenarioIn, admin: AdminUser, db: DbDep):
    s = Scenario(id=_new_id(db, body.title), source="admin", active=True, **body.columns())
    db.add(s)
    _log(db, admin, "scenario_add", s.id)
    db.commit()
    return _row(s, 0)


@router.put("/{scenario_id}")
def edit(scenario_id: str, body: ScenarioIn, admin: AdminUser, db: DbDep):
    s = _scenario(db, scenario_id)
    for name, value in body.columns().items():
        setattr(s, name, value)
    s.source = "admin"
    _log(db, admin, "scenario_edit", s.id)
    db.commit()
    return _row(s, _sessions(db, s.id))


@router.patch("/{scenario_id}")
def set_active(scenario_id: str, body: ActiveIn, admin: AdminUser, db: DbDep):
    s = _scenario(db, scenario_id)
    if s.active != body.active:
        s.active = body.active
        _log(db, admin, "scenario_show" if body.active else "scenario_hide", s.id)
        db.commit()
    return _row(s, _sessions(db, s.id))


@router.delete("/{scenario_id}", status_code=204)
def delete(scenario_id: str, admin: AdminUser, db: DbDep):
    s = _scenario(db, scenario_id)
    if s.id in SEED_IDS:
        raise HTTPException(409, "scenario_builtin")
    if _sessions(db, s.id):
        raise HTTPException(409, "scenario_in_use")
    _log(db, admin, "scenario_delete", s.id)
    db.delete(s)
    db.commit()
    return Response(status_code=204)
