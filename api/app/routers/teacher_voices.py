"""The teachers' voices on the admin page: which teacher has one, uploading a reference clip, listening to it, trying it on a sentence
and removing it. Admin only (ADMIN_EMAILS).

A clip is sent as the request body (its type in Content-Type, the words said in it, optional, in `text`), checked, stored in the bucket
(R2) under a new name and recorded on the teacher's row (teacher_personas.voice["clone"], see services/voice_clone.py); the clip it
replaces is deleted. It applies at once: no deploy. Every change is written to the admin log.
"""
import logging

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..config import get_settings
from ..deps import AdminUser, DbDep
from ..models import AdminAction, TeacherPersona
from ..services import voice_clone
from ..services.storage import get_storage

router = APIRouter(prefix="/admin/teachers", tags=["admin"])
log = logging.getLogger(__name__)

TRY_TEXT = "Great job! Let's try that sentence again, a little more slowly this time."


def _teacher(db, teacher_id: str) -> TeacherPersona:
    t = db.get(TeacherPersona, teacher_id)
    if t is None:
        raise HTTPException(404, "teacher_not_found")
    return t


def _row(settings, t: TeacherPersona) -> dict:
    own = voice_clone.clip_of(t)
    return {
        "id": t.id, "name": t.name, "gender": t.gender, "age_band": t.age_band, "status": t.status, "description_vi": t.description_vi,
        "source": voice_clone.source(settings, t),
        "clip": {k: own.get(k) for k in ("type", "size", "text", "updated_at")} if own else None,
    }


def _log(db, admin, action: str, t: TeacherPersona, detail: str = "") -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=t.id[:8], detail=(f"{t.id} {detail}".strip())[:200]))


@router.get("")
def list_voices(_: AdminUser, db: DbDep, response: Response):
    """Every teacher (published or not) with the voice that reads it, and what is set up: the service (TTS_URL), the bucket and a default voice."""
    response.headers["Cache-Control"] = "no-store"
    settings = get_settings()
    rows = db.scalars(select(TeacherPersona).order_by(TeacherPersona.id)).all()
    return {
        "service": bool(settings.tts_url),
        "storage": get_storage() is not None,
        "default_voice": voice_clone.default_clip(settings) is not None,
        "items": [_row(settings, t) for t in rows],
    }


@router.put("/{teacher_id}/voice")
async def set_voice(teacher_id: str, request: Request, admin: AdminUser, db: DbDep, text: str = Query("", max_length=voice_clone.MAX_TEXT)):
    """Upload a teacher's reference clip (the body). 422 with the reason when it cannot be one, 503 `storage_off` without a bucket."""
    t = _teacher(db, teacher_id)
    storage = get_storage()
    if storage is None:
        raise HTTPException(503, "storage_off")
    content_type = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > voice_clone.MAX_CLIP_BYTES:
        raise HTTPException(422, "clip_too_large")
    data = await request.body()
    reason = voice_clone.check_clip(data, content_type)
    if reason:
        raise HTTPException(422, reason)
    key = voice_clone.new_key(t.id, content_type)
    storage.put(key, data, content_type)
    old = voice_clone.set_clip(t, key, content_type, len(data), text)
    _log(db, admin, "voice_set", t, f"{len(data) // 1000} KB")
    db.commit()
    if old:
        storage.delete(old)
    return _row(get_settings(), t)


@router.delete("/{teacher_id}/voice")
def clear_voice(teacher_id: str, admin: AdminUser, db: DbDep):
    """Remove a teacher's own clip: the default voice (or the browser's) reads them again."""
    t = _teacher(db, teacher_id)
    old = voice_clone.clear_clip(t)
    if old:
        _log(db, admin, "voice_clear", t)
        db.commit()
        storage = get_storage()
        if storage is not None:
            storage.delete(old)
    return _row(get_settings(), t)


@router.get("/{teacher_id}/voice")
def get_clip(teacher_id: str, _: AdminUser, db: DbDep):
    """The uploaded clip itself, to listen to it (through the server: the bucket may be private)."""
    t = _teacher(db, teacher_id)
    own = voice_clone.clip_of(t)
    storage = get_storage()
    data = storage.get(own["key"]) if own and storage is not None else None
    if not data:
        raise HTTPException(404, "no_clip")
    return Response(content=data, media_type=own["type"], headers={"Cache-Control": "no-store"})


class TryIn(BaseModel):
    text: str = Field(TRY_TEXT, min_length=1, max_length=800)


@router.post("/{teacher_id}/voice/try")
def try_voice(teacher_id: str, body: TryIn, _: AdminUser, db: DbDep):
    """A sentence read in the teacher's cloned voice, as the learner would hear it (a draft teacher too). 502 with the reason's code when
    the service fails or is asleep: the admin may see it, a learner never does."""
    settings = get_settings()
    t = _teacher(db, teacher_id)
    if not voice_clone.available(settings, t):
        raise HTTPException(503, "voice_not_set_up")
    try:
        wav = voice_clone.synthesize(body.text, settings, t)
    except voice_clone.CloneError as e:
        log.warning("teacher voice try failed: teacher=%s reason=%s", t.id, e)
        raise HTTPException(502, str(e)) from e
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})
