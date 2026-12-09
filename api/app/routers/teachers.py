"""The teachers a learner can pick for a practice chat (rows of teacher_personas, which English Tutor seeds and reads too), and their
lines read aloud by the voice-cloning service when the learner presses the speaker."""

import hmac
import logging
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Header, HTTPException, Response
from sqlalchemy import select

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import TeacherPersona
from ..schemas import TeacherSpeech, teacher_out
from ..services import voice_clone
from ..services.storage import get_storage

router = APIRouter(prefix="/teachers", tags=["teachers"])
log = logging.getLogger(__name__)

SPEECH_LIMIT = (300, 3600)  # lines read aloud per learner per hour (each is GPU time on the service)
_speech_hits: dict = defaultdict(deque)


@router.get("")
def list_teachers(user: CurrentUser, db: DbDep):
    """Published teachers, in a stable order, each saying whether its lines can be heard in a cloned voice (`has_voice`). Empty while
    the legacy teacher runs the chats (TEACHER_ENGINE=legacy): nothing to pick."""
    settings = get_settings()
    if not settings.english_tutor_on:
        return {"items": []}
    rows = db.scalars(select(TeacherPersona).where(TeacherPersona.status == "published").order_by(TeacherPersona.id)).all()
    return {"items": [{**teacher_out(t), "has_voice": voice_clone.available(settings, t)} for t in rows]}


@router.post("/{teacher_id}/speech")
def read_aloud(teacher_id: str, body: TeacherSpeech, user: CurrentUser, db: DbDep):
    """A line of the teacher read aloud by the voice-cloning service (their own uploaded clip, else the default voice), as a WAV. Only a proxy:
    the Modal token stays on the server. 404 for an unknown teacher, 503 `voice_not_set_up` (the page then uses the browser's voice),
    502 `voice_unavailable` when the service fails or is asleep, 429 `rate_limited`."""
    settings = get_settings()
    t = db.get(TeacherPersona, teacher_id)
    if t is None or t.status != "published":
        raise HTTPException(404, "teacher_not_found")
    if not voice_clone.available(settings, t):
        raise HTTPException(503, "voice_not_set_up")
    limit, window = SPEECH_LIMIT
    now = time.monotonic()
    q = _speech_hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    try:
        wav = voice_clone.synthesize(body.text, settings, t)
    except voice_clone.CloneError as e:
        log.warning("teacher voice failed: teacher=%s source=%s reason=%s", t.id, voice_clone.source(settings, t), e)  # a code, never the text
        raise HTTPException(502, "voice_unavailable") from e
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})


@router.get("/{teacher_id}/clip")
def voice_bot_clip(teacher_id: str, db: DbDep, x_api_key: str | None = Header(default=None)):
    """A teacher's own clip for the voice bot, which speaks the practice chat in that voice. Only for the bot (X-API-Key = VOICE_BOT_API_KEY),
    never for a browser: the clip is what the voice is cloned from. 204 when the teacher has no clip of their own (the bot then uses its
    default voice), 404 for an unknown teacher, 401 for a wrong key, 503 `voice_bot_off` without a key set here."""
    expected = get_settings().voice_bot_api_key
    if not expected:
        raise HTTPException(503, "voice_bot_off")
    if not x_api_key or not hmac.compare_digest(x_api_key.encode(), expected.encode()):
        raise HTTPException(401, "bad_key")
    t = db.get(TeacherPersona, teacher_id)
    if t is None or t.status != "published":
        raise HTTPException(404, "teacher_not_found")
    own = voice_clone.clip_of(t)
    storage = get_storage()
    data = storage.get(own["key"]) if own and storage is not None else None
    if not data:
        return Response(status_code=204)
    return Response(content=data, media_type=own["type"], headers={"Cache-Control": "no-store"})
