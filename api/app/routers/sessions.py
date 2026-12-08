import logging
import uuid
import time
from collections import defaultdict, deque
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import Message, Scenario, Session, TeacherPersona, VocabWord
from ..schemas import SessionComplete, SessionCreate, SessionDraft, SessionReply, scenario_out, session_out, user_out
from ..services import activity, analysis, badges, chatbot, clock, learner, limits, english_tutor
from ..services.levels import apply_session_score
from ..services.vocab import enroll, visible_to

log = logging.getLogger(__name__)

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
    """Open a practice chat. With TEACHER_ENGINE=english_tutor English Tutor opens it and the answer carries `english_tutor` (its address and a token):
    the page then talks to English Tutor. When English Tutor cannot open it, the chat opens here with the legacy teacher, so practice goes on."""
    sc = db.get(Scenario, body.scenario_id)
    if sc is None or not sc.active:
        raise HTTPException(404, "Scenario not found")
    limits.check(db, user, "speak")
    if get_settings().english_tutor_on:
        if body.persona_id is not None:
            teacher = db.get(TeacherPersona, body.persona_id)
            if teacher is None or teacher.status != "published":
                raise HTTPException(404, "Teacher not found")
            user.persona_id = teacher.id  # picked first next time
            db.commit()
        try:
            session_id = english_tutor.open_session(user, sc.id, body.persona_id)
        except english_tutor.EnglishTutorError as e:
            log.warning("English Tutor did not open a session for user %s, scenario %s: %s; using the legacy teacher", user.id, sc.id, e)
        else:
            _abandon_others(db, user, sc.id, keep=session_id)
            opened = db.get(Session, session_id)
            started = opened.started_at if opened is not None else datetime.now(timezone.utc)
            return {"id": str(session_id), "scenario": scenario_out(sc), "level": user.level, "started_at": started.isoformat(), "english_tutor": english_tutor.connection(user, session_id)}
    s = Session(user_id=user.id, scenario_id=sc.id)
    db.add(s)
    db.flush()
    _abandon_others(db, user, sc.id, keep=s.id)
    db.commit()
    return {"id": str(s.id), "scenario": scenario_out(sc), "level": user.level, "started_at": s.started_at.isoformat()}


def _abandon_others(db, user, scenario_id: str, keep: uuid.UUID) -> None:
    """A new chat of a scenario replaces the one left unfinished: only one is ever there to come back to."""
    for old in db.scalars(select(Session).where(Session.user_id == user.id, Session.scenario_id == scenario_id, Session.status == "active", Session.id != keep)).unique():
        old.status = "abandoned"
        old.ended_at = datetime.now(timezone.utc)
    db.commit()


@router.get("/active")
def active(scenario_id: str, user: CurrentUser, db: DbDep):
    """The learner's unfinished chat of this scenario, to carry on where they left off (with every line said so far); `session` null when
    there is none. One English Tutor opened comes with a fresh token, unless English Tutor is no longer in use: then the learner starts again."""
    s = db.scalars(select(Session).where(Session.user_id == user.id, Session.scenario_id == scenario_id, Session.status == "active").order_by(Session.started_at.desc()).limit(1)).unique().first()
    if s is None or s.scenario is None:
        return {"session": None}
    out = {**session_out(s), "persona_id": s.persona_id or (s.snapshot or {}).get("persona_id"), "messages": [{"role": m.role, "text": m.text, "fix": m.fix, "by": m.persona_id} for m in s.messages if m.text]}
    if english_tutor.is_english_tutor(s):
        if not get_settings().english_tutor_on:
            return {"session": None}
        out["english_tutor"] = english_tutor.connection(user, s.id)
    return {"session": out}


@router.put("/{session_id}/draft", status_code=204)
def save_draft(session_id: uuid.UUID, body: SessionDraft, user: CurrentUser, db: DbDep):
    """Keep the chat so far (after each turn), so that leaving the page does not lose it."""
    s = _owned(db, user, session_id)
    if s.status != "active":
        raise HTTPException(409, "Session already ended")
    if not english_tutor.is_english_tutor(s):
        s.messages = [Message(idx=i, role=m.role, text=m.text, fix=m.fix.model_dump() if m.fix else None) for i, m in enumerate(body.messages)]
    s.seconds = body.seconds
    db.commit()


@router.post("/{session_id}/discard", status_code=204)
def discard(session_id: uuid.UUID, user: CurrentUser, db: DbDep):
    """Start over: the unfinished chat is set aside (kept, never scored nor shown) and the next one starts from the beginning."""
    s = _owned(db, user, session_id)
    if s.status == "done":
        raise HTTPException(409, "Session already ended")
    s.status = "abandoned"
    s.ended_at = s.ended_at or datetime.now(timezone.utc)
    db.commit()


@router.post("/{session_id}/tutor-token")
def tutor_token(session_id: uuid.UUID, user: CurrentUser, db: DbDep):
    """A fresh token for an English Tutor chat that is still open (each one lasts a few minutes)."""
    s = _owned(db, user, session_id)
    if not english_tutor.is_english_tutor(s):
        raise HTTPException(409, "not_english_tutor_session")
    if s.status != "active":
        raise HTTPException(409, "Session already ended")
    if not get_settings().english_tutor_token_secret:
        raise HTTPException(503, "english_tutor_not_configured")
    return english_tutor.connection(user, s.id)


@router.post("/{session_id}/reply")
def teacher_reply(session_id: uuid.UUID, body: SessionReply, user: CurrentUser, db: DbDep):
    """The teacher's next line, given the conversation so far (the learner's newest line last)."""
    s = _owned(db, user, session_id)
    if s.status != "active":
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
    if s.status != "active":  # set aside by "Start over"
        raise HTTPException(409, "Session already ended")

    if english_tutor.is_english_tutor(s):
        # English Tutor stored the conversation as it went: score that, not what the page sends, and leave the rows as they are.
        msgs = [{"role": m.role, "text": m.text, "fix": m.fix} for m in s.messages if m.text]
    else:
        msgs = [m.model_dump() for m in body.messages]
    result = analysis.analyze(scenario_out(s.scenario), user.level, msgs, body.seconds, (user.settings or {}).get("ui_lang", "English"))

    if not english_tutor.is_english_tutor(s):
        s.messages = [Message(idx=i, role=m["role"], text=m["text"], fix=m["fix"]) for i, m in enumerate(msgs)]
    s.status = "done"
    s.ended_at = datetime.now(timezone.utc)
    s.seconds = body.seconds
    s.score = result.score
    s.analysis = result.model_dump()

    old, new = apply_session_score(user, result.score) if any(m["role"] == "user" for m in msgs) else (user.level, user.level)
    activity.add_seconds(db, user, clock.local_date(s.ended_at), body.seconds)

    # Target words and new words that exist in the vocabulary list join the review queue.
    spellings = {w.lower() for w in s.scenario.targets} | {w.word.lower() for w in result.new_words}
    word_ids = db.scalars(select(VocabWord.id).where(visible_to(user), func.lower(VocabWord.word).in_(spellings))).all()
    enroll(db, user, list(word_ids))

    new_badges = badges.award(db, user, clock.local_date(s.ended_at))

    db.commit()
    return {**session_out(s), "level_change": {"from": old, "to": new} if old != new else None, "new_badges": new_badges, "user": user_out(user)}


@router.get("")
def history(user: CurrentUser, db: DbDep, limit: int = 20, scenario_id: str | None = None):
    """The learner's finished chats, newest first; with `scenario_id`, those of that scenario only."""
    q = select(Session).where(Session.user_id == user.id, Session.status == "done")
    if scenario_id:
        q = q.where(Session.scenario_id == scenario_id)
    q = q.order_by(Session.ended_at.desc()).limit(max(1, min(limit, 100)))
    return [
        {"id": str(s.id), "scenario_id": s.scenario_id, "title": s.scenario.title, "ended_at": s.ended_at.isoformat(), "seconds": s.seconds, "score": s.score}
        for s in db.scalars(q).unique()
    ]


@router.get("/{session_id}")
def detail(session_id: uuid.UUID, user: CurrentUser, db: DbDep):
    return session_out(_owned(db, user, session_id))
