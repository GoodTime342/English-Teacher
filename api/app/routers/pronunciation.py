import base64
import binascii
import re
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import PronunciationAttempt
from ..services import ipa, limits, pronunciation, xp
from ..services.openrouter import OpenRouterError

router = APIRouter(prefix="/pronunciation", tags=["pronunciation"])

ASSESS_LIMIT = (60, 3600)  # recordings assessed per learner per hour (each is a call to the language model)
_hits: dict = defaultdict(deque)
TARGET = re.compile(r"^[A-Za-z0-9 ,.'’!?;:\-]+$")


class AssessIn(BaseModel):
    target: str = Field(min_length=1, max_length=pronunciation.MAX_TARGET)
    audio: str = Field(min_length=10, max_length=pronunciation.MAX_AUDIO * 4 // 3 + 8)  # the recording: a 16 kHz mono WAV, base64 (too long is refused before it is decoded)


@router.get("/sounds")
def sounds(user: CurrentUser):
    """The sounds of English (American IPA) with example words and a tip, vowels first."""
    return [{"ipa": s, "kind": k, "examples": [{"word": w, "ipa": ipa.word_ipa(w)} for w in ex], "tip_vi": vi, "tip_en": en} for s, k, ex, vi, en in pronunciation.SOUNDS]


@router.get("/words")
def basic_words(user: CurrentUser):
    """Words learners often find hard, each with its IPA and what to look out for."""
    return [{"word": w, "ipa": ipa.word_ipa(w), "focus": focus} for w, focus in pronunciation.BASIC_WORDS]


@router.get("/ipa")
def ipa_of(user: CurrentUser, text: str = Query("", max_length=pronunciation.MAX_TARGET), words: str = Query("", max_length=1500)):
    """IPA of a text (word by word), or of up to 60 words given comma separated: `{words: [{word, ipa}]}`."""
    items = ipa.text_ipa(text) if text else [{"word": w, "ipa": ipa.word_ipa(w)} for w in [x.strip() for x in words.split(",") if x.strip()][:60]]
    return {"words": items, "ipa": " ".join(i["ipa"] for i in items) if items and all(i["ipa"] for i in items) else None}


def _progress_rows(db, user, targets: list[str] | None = None):
    q = select(PronunciationAttempt.target, func.max(PronunciationAttempt.score), func.count(), func.max(PronunciationAttempt.created_at)).where(PronunciationAttempt.user_id == user.id)
    if targets is not None:
        q = q.where(func.lower(PronunciationAttempt.target).in_(targets))
    return db.execute(q.group_by(PronunciationAttempt.target).order_by(func.max(PronunciationAttempt.created_at).desc()).limit(300)).all()


@router.get("/progress")
def progress(user: CurrentUser, db: DbDep):
    """The learner's best score and number of tries for each thing they practised, newest first, and the average of the bests."""
    rows = _progress_rows(db, user)
    items = [{"target": t, "best": int(best), "tries": int(n), "last_at": last.isoformat()} for t, best, n, last in rows]
    return {"items": items, "average": round(sum(i["best"] for i in items) / len(items)) if items else None}


@router.post("/assess")
def assess(body: AssessIn, user: CurrentUser, db: DbDep):
    """Score a recording of the learner saying `target`: `{assessment, best, tries}`. 503 `ai_off` without an OpenRouter key."""
    target = " ".join(body.target.split())
    if not target or not TARGET.match(target) or not re.search(r"[A-Za-z]", target):
        raise HTTPException(422, "target_invalid")
    try:
        audio = base64.b64decode(body.audio, validate=True)
        pronunciation.check_audio(audio)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "not_wav")
    except pronunciation.AudioProblem as e:
        raise HTTPException(422, e.code)
    limits.check(db, user, "pron")
    limit, window = ASSESS_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)  # counted before the call: a failed or slow call costs money too, and parallel requests must not all slip under the limit
    try:
        result = pronunciation.assess(target, audio, (user.settings or {}).get("ui_lang", "English"), user.level)
    except pronunciation.AiOff:
        raise HTTPException(503, "ai_off")
    except (OpenRouterError, ValueError, KeyError):  # an answer that is not the JSON asked for counts as a failed call
        raise HTTPException(502, "ai_failed")
    kind = "sentence" if len(target.split()) > 1 else "word"
    db.add(PronunciationAttempt(user_id=user.id, target=target, kind=kind, score=result.overall, detail=result.model_dump()))
    xp.add(db, user, "pron")  # a scored try, in the coach or in shadowing
    limits.use(db, user, "pron")
    db.commit()
    row = next(iter(_progress_rows(db, user, [target.lower()])), None)
    return {"assessment": result.model_dump(), "best": int(row[1]) if row else result.overall, "tries": int(row[2]) if row else 1}
