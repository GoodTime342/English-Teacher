"""The teachers a learner can pick for a practice chat (rows of teacher_personas, which English Tutor seeds and reads too), and their
lines read aloud by the voice-cloning service when the learner presses the speaker."""

import logging
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import select

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import TeacherPersona
from ..schemas import TeacherSpeech, teacher_out
from ..services import voice_clone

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
