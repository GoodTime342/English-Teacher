"""The teachers' profiles on the admin page: list them all, add, edit, publish or take back, and delete. Admin only. (Their voices are in
teacher_voices.py.)

The rows are read by English Tutor, which silently skips one it cannot read, so what is saved here is checked against its rules (english_tutor
models.Persona): the gender and age group, how teacher and learner address each other in every learner age group, which {placeholders} a line
may use, and 3 to 5 lines for each kind of filler. Its own seed script (scripts/seed_personas.py there) writes its built-in teachers over this
table when somebody runs it; `reviewed_by` says which rows an admin wrote ("admin:<ref>").

Only a published teacher is offered. The default one (ENGLISH_TUTOR_DEFAULT_PERSONA) stays published. Taking a teacher back sends the learners
who picked them back to the default. A teacher is deleted only when an admin added them and nobody has had a chat with them.
"""
import re
import unicodedata
from string import Formatter
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select, update

from ..config import get_settings
from ..deps import AdminUser, DbDep
from ..models import AdminAction, Message, Session, TeacherPersona, User, now
from ..services import voice_clone
from ..services.storage import get_storage

router = APIRouter(prefix="/admin/personas", tags=["admin"])

PLACEHOLDERS = frozenset({"teacher", "learner", "Teacher", "Learner", "name"})
AGE_BANDS = ("under_18", "adult", "senior", "unknown")
FILLER_CONTEXTS = ("ask_repeat", "ask_question", "silence", "next_step")
FILLERS = (3, 5)  # lines for a kind of filler that has any


def _template(value: str) -> str:
    try:
        names = {name for _, name, _, _ in Formatter().parse(value) if name is not None}
    except ValueError:
        raise ValueError("placeholder_invalid") from None
    if not names <= PLACEHOLDERS:
        raise ValueError("placeholder_invalid")
    return value


Pronoun = Annotated[str, Field(min_length=1, max_length=20)]
Line = Annotated[str, Field(min_length=1, max_length=200)]


class Address(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    teacher: Pronoun
    learner: Pronoun


class PersonaIn(BaseModel):
    """All of a teacher's profile (an edit sends every field again)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=80)
    gender: Literal["female", "male"]
    age_band: Literal["under_18", "adult", "senior", "unknown"]
    personality: str = Field(min_length=1, max_length=2000)  # English, goes into the teacher's prompt
    description_vi: str = Field(default="", max_length=500)
    switch_greeting: str = Field(min_length=1, max_length=500)
    address: dict[str, Address]
    fillers: dict[str, list[Line]] = Field(default_factory=dict)

    @field_validator("switch_greeting")
    @classmethod
    def _greeting(cls, v: str) -> str:
        return _template(v)

    @field_validator("address")
    @classmethod
    def _every_age_group(cls, v: dict) -> dict:
        if set(v) != set(AGE_BANDS):
            raise ValueError("address_incomplete")
        return v

    @field_validator("fillers")
    @classmethod
    def _filler_lines(cls, v: dict) -> dict:
        if set(v) - set(FILLER_CONTEXTS):
            raise ValueError("filler_context_invalid")
        for lines in v.values():
            if lines and not FILLERS[0] <= len(lines) <= FILLERS[1]:
                raise ValueError("filler_count")
            for line in lines:
                _template(line)
        return {context: lines for context, lines in v.items() if lines}


class StatusIn(BaseModel):
    status: Literal["draft", "published"]


def _is_default(teacher_id: str) -> bool:
    return teacher_id == get_settings().english_tutor_default_persona


def _chats(db, teacher_id: str) -> int:
    """Chats this teacher took part in (opened with them, or one of their lines is in it)."""
    ids = set(db.scalars(select(Session.id).where(Session.persona_id == teacher_id)))
    ids |= set(db.scalars(select(Message.session_id).where(Message.persona_id == teacher_id).distinct()))
    return len(ids)


def _added_here(db, teacher_id: str) -> bool:
    return db.scalar(select(AdminAction.id).where(AdminAction.action == "persona_add", AdminAction.detail == teacher_id).limit(1)) is not None


def _row(db, t: TeacherPersona) -> dict:
    return {
        "id": t.id, "name": t.name, "gender": t.gender, "age_band": t.age_band, "personality": t.personality, "description_vi": t.description_vi or "",
        "switch_greeting": t.switch_greeting, "address": t.address or {}, "fillers": t.fillers or {}, "status": t.status,
        "default": _is_default(t.id), "added_here": _added_here(db, t.id), "chats": _chats(db, t.id),
        "learners": db.scalar(select(func.count()).select_from(User).where(User.persona_id == t.id)) or 0,
    }


def _persona(db, teacher_id: str) -> TeacherPersona:
    t = db.get(TeacherPersona, teacher_id)
    if t is None:
        raise HTTPException(404, "teacher_not_found")
    return t


def _log(db, admin, action: str, teacher_id: str) -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=teacher_id[:8], detail=teacher_id))


def _reviewed(t: TeacherPersona, admin) -> None:
    t.reviewed_by, t.reviewed_at = f"admin:{str(admin.id)[:8]}", now()


def _new_id(db, name: str) -> str:
    plain = unicodedata.normalize("NFKD", name.replace("đ", "d").replace("Đ", "D")).encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:36].rstrip("-") or "teacher"
    candidate, n = slug, 1
    while db.get(TeacherPersona, candidate) is not None or candidate == get_settings().english_tutor_default_persona:
        n += 1
        candidate = f"{slug}-{n}"
    return candidate


@router.get("")
def personas(_: AdminUser, db: DbDep):
    return [_row(db, t) for t in db.scalars(select(TeacherPersona).order_by(TeacherPersona.id))]


@router.post("", status_code=201)
def add(body: PersonaIn, admin: AdminUser, db: DbDep):
    """A new teacher starts as a draft: learners see them once published."""
    data = body.model_dump()
    t = TeacherPersona(id=_new_id(db, body.name), version=1, status="draft", **{**data, "description_vi": data["description_vi"] or None})
    _reviewed(t, admin)
    db.add(t)
    _log(db, admin, "persona_add", t.id)
    db.commit()
    return _row(db, t)


@router.put("/{teacher_id}")
def edit(teacher_id: str, body: PersonaIn, admin: AdminUser, db: DbDep):
    t = _persona(db, teacher_id)
    for name, value in body.model_dump().items():
        setattr(t, name, value)
    t.description_vi = body.description_vi or None
    t.version += 1
    _reviewed(t, admin)
    _log(db, admin, "persona_edit", t.id)
    db.commit()
    return _row(db, t)


@router.patch("/{teacher_id}")
def set_status(teacher_id: str, body: StatusIn, admin: AdminUser, db: DbDep):
    t = _persona(db, teacher_id)
    if t.status != body.status:
        if body.status != "published":
            if _is_default(t.id):
                raise HTTPException(409, "teacher_default")
            db.execute(update(User).where(User.persona_id == t.id).values(persona_id=None))  # English Tutor would refuse to open a chat with them
        t.status = body.status
        _reviewed(t, admin)
        _log(db, admin, "persona_publish" if body.status == "published" else "persona_unpublish", t.id)
        db.commit()
    return _row(db, t)


@router.delete("/{teacher_id}", status_code=204)
def delete(teacher_id: str, admin: AdminUser, db: DbDep):
    t = _persona(db, teacher_id)
    if _is_default(t.id):
        raise HTTPException(409, "teacher_default")
    if not _added_here(db, t.id):
        raise HTTPException(409, "teacher_builtin")
    if _chats(db, t.id):
        raise HTTPException(409, "teacher_in_use")
    clip = voice_clone.clip_of(t)
    db.execute(update(User).where(User.persona_id == t.id).values(persona_id=None))
    _log(db, admin, "persona_delete", t.id)
    db.delete(t)
    db.commit()
    storage = get_storage()
    if clip and storage is not None:
        storage.delete(clip["key"])
    return Response(status_code=204)
