import uuid
import time
from collections import defaultdict, deque
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import Message, Scenario, Session, VocabWord
from ..schemas import SessionComplete, SessionCreate, SessionReply, scenario_out, session_out, user_out
from ..services import activity, analysis, badges, chatbot, learner
from ..services.levels import apply_session_score
from .vocab import enroll, visible_to

router = APIRouter(prefix="/sessions", tags=["sessions"])

REPLY_LIMIT = (120, 3600)  # teacher replies per learner per hour (each is a call to the language model)
_replies: dict = defaultdict(deque)


def _owned(db, user, session_id: uuid.UUID) -> Session:
    s = db.get(Session, session_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, "Session not found")
    return s


@router.post("", status_code=201)
def start(body: SessionCreate, user: CurrentUser, db: DbDep):
    sc = db.get(Scenario, body.scenario_id)
    if sc is None or not sc.active:
        raise HTTPException(404, "Scenario not found")
    s = Session(user_id=user.id, scenario_id=sc.id)
    db.add(s)
    db.commit()
    return {"id": str(s.id), "scenario": scenario_out(sc), "level": user.level, "started_at": s.started_at.isoformat()}


@router.post("/{session_id}/reply")
def teacher_reply(session_id: uuid.UUID, body: SessionReply, user: CurrentUser, db: DbDep):
    """The teacher's next line, given the conversation so far (the learner's newest line last)."""
    s = _owned(db, user, session_id)
    if s.status == "done":
        raise HTTPException(409, "Session already ended")
    if body.messages[-1].role != "user":
        raise HTTPException(422, "The last message must be the learner's")
    limit, window = REPLY_LIMIT
    now = time.monotonic()
    q = _replies[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    text, source = chatbot.reply(scenario_out(s.scenario), user.level, [m.model_dump() for m in body.messages], learner.teacher_note(db, user))
    return {"reply": text, "source": source}


@router.post("/{session_id}/complete")
def complete(session_id: uuid.UUID, body: SessionComplete, user: CurrentUser, db: DbDep):
    s = _owned(db, user, session_id)
    if s.status == "done":  # idempotent: a retried request returns the stored result
        return {**session_out(s), "level_change": None, "new_badges": [], "user": user_out(user)}

    msgs = [m.model_dump() for m in body.messages]
    result = analysis.analyze(scenario_out(s.scenario), user.level, msgs, body.seconds, (user.settings or {}).get("ui_lang", "English"))

    s.messages = [Message(idx=i, role=m["role"], text=m["text"], fix=m["fix"]) for i, m in enumerate(msgs)]
    s.status = "done"
    s.ended_at = datetime.now(timezone.utc)
    s.seconds = body.seconds
    s.score = result.score
    s.analysis = result.model_dump()

    old, new = apply_session_score(user, result.score) if any(m["role"] == "user" for m in msgs) else (user.level, user.level)
    activity.add_seconds(db, user, s.ended_at.date(), body.seconds)

    # Target words and new words that exist in the vocabulary list join the review queue.
    spellings = {w.lower() for w in s.scenario.targets} | {w.word.lower() for w in result.new_words}
    word_ids = db.scalars(select(VocabWord.id).where(visible_to(user), func.lower(VocabWord.word).in_(spellings))).all()
    enroll(db, user, list(word_ids))

    new_badges = badges.award(db, user, s.ended_at.date())

    db.commit()
    return {**session_out(s), "level_change": {"from": old, "to": new} if old != new else None, "new_badges": new_badges, "user": user_out(user)}


@router.get("")
def history(user: CurrentUser, db: DbDep, limit: int = 20):
    q = select(Session).where(Session.user_id == user.id, Session.status == "done").order_by(Session.ended_at.desc()).limit(max(1, min(limit, 100)))
    return [
        {"id": str(s.id), "scenario_id": s.scenario_id, "title": s.scenario.title, "ended_at": s.ended_at.isoformat(), "seconds": s.seconds, "score": s.score}
        for s in db.scalars(q).unique()
    ]


@router.get("/{session_id}")
def detail(session_id: uuid.UUID, user: CurrentUser, db: DbDep):
    return session_out(_owned(db, user, session_id))
