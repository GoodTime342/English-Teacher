import time
import uuid
from collections import defaultdict, deque
from datetime import timezone

from fastapi import APIRouter, HTTPException, Response

from ..deps import CurrentUser, DbDep
from ..schemas import AssistantReply, AssistantSpeech, TalkSave, iso
from ..config import get_settings
from ..services import assistant, assistant_history, learner, limits, speech

router = APIRouter(prefix="/assistant", tags=["assistant"])

REPLY_LIMIT = (120, 3600)  # answers per learner per hour (each may be a call to the language model)
_hits: dict = defaultdict(deque)
SPEECH_LIMIT = (200, 3600)  # spoken answers per learner per hour (each is a paid call)
_speech_hits: dict = defaultdict(deque)


def _when(d):
    return iso(d if d.tzinfo else d.replace(tzinfo=timezone.utc))  # SQLite gives back times without a zone; they are UTC


@router.post("/chat")
def chat(body: AssistantReply, user: CurrentUser, db: DbDep):
    """The assistant's answer to the conversation so far (the learner's newest line last). The exchange is saved: in the conversation
    `chat_id` names, or in a new one; the answer says which (`chat_id`)."""
    if body.messages[-1].role != "user":
        raise HTTPException(422, "The last message must be the learner's")
    limits.check(db, user, "assistant")
    limit, window = REPLY_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    turns = [m.model_dump() for m in body.messages]
    text, source = assistant.reply(db, user.level, (user.settings or {}).get("ui_lang", "English"), turns, learner.summary(db, user))
    limits.use(db, user, "assistant")
    saved = assistant_history.save(db, user, body.chat_id, turns, text)
    return {"reply": text, "source": source, "chat_id": str(saved.id)}


@router.post("/talk")
def save_talk(body: TalkSave, user: CurrentUser, db: DbDep):
    """Keep what was said in a spoken conversation with the buddy, so it can be read again with the chat conversations."""
    c = assistant_history.save_talk(db, user, [m.model_dump() for m in body.messages])
    return {"chat_id": str(c.id)}


@router.post("/speech")
def read_aloud(body: AssistantSpeech, user: CurrentUser):
    """The answer read aloud, as a WAV. 503 `voice_not_set_up` when there is no hosted voice: the page then uses the browser's."""
    settings = get_settings()
    if not speech.available(settings):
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
        wav = speech.synthesize(body.text, settings)
    except speech.SpeechError as e:
        raise HTTPException(502, "voice_unavailable") from e
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "no-store"})


@router.get("/chats")
def chats(user: CurrentUser, db: DbDep):
    """The learner's saved conversations (at most 5), the one used last first."""
    return [{"id": str(c.id), "title": c.title, "updated_at": _when(c.updated_at), "messages": len(c.messages)} for c in assistant_history.listing(db, user)]


@router.get("/chats/{chat_id}")
def one(chat_id: uuid.UUID, user: CurrentUser, db: DbDep):
    c = assistant_history.get(db, user, chat_id)
    if c is None:
        raise HTTPException(404, "Conversation not found")
    return {"id": str(c.id), "title": c.title, "updated_at": _when(c.updated_at), "messages": c.messages}


@router.delete("/chats/{chat_id}", status_code=204)
def remove(chat_id: uuid.UUID, user: CurrentUser, db: DbDep):
    c = assistant_history.get(db, user, chat_id)
    if c is not None:
        db.delete(c)
        db.commit()
    return Response(status_code=204)
