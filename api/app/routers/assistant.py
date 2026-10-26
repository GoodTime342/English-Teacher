import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException

from ..deps import CurrentUser, DbDep
from ..schemas import SessionReply
from ..services import assistant, learner

router = APIRouter(prefix="/assistant", tags=["assistant"])

REPLY_LIMIT = (120, 3600)  # answers per learner per hour (each may be a call to the language model)
_hits: dict = defaultdict(deque)


@router.post("/chat")
def chat(body: SessionReply, user: CurrentUser, db: DbDep):
    """The assistant's answer to the conversation so far (the learner's newest line last)."""
    if body.messages[-1].role != "user":
        raise HTTPException(422, "The last message must be the learner's")
    limit, window = REPLY_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    text, source = assistant.reply(db, user.level, (user.settings or {}).get("ui_lang", "English"), [m.model_dump() for m in body.messages], learner.summary(db, user))
    return {"reply": text, "source": source}
