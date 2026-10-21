from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import ReviewIn, VocabAdd, vocab_out
from ..services import srs

router = APIRouter(prefix="/vocab", tags=["vocab"])

STARTER_WORDS = 20


def enroll(db, user: User, word_ids: list[int]) -> int:
    """Put words into the learner's review queue (due now). Returns how many were new."""
    have = set(db.scalars(select(UserVocab.word_id).where(UserVocab.user_id == user.id, UserVocab.word_id.in_(word_ids))))
    added = 0
    for wid in word_ids:
        if wid not in have:
            db.add(UserVocab(user_id=user.id, word_id=wid, due_at=datetime.now(timezone.utc)))
            added += 1
    return added


def enroll_for_level(db, user: User, n: int = STARTER_WORDS) -> int:
    enrolled = select(UserVocab.word_id).where(UserVocab.user_id == user.id)
    ids = db.scalars(select(VocabWord.id).where(VocabWord.level == user.level, VocabWord.id.not_in(enrolled)).order_by(VocabWord.id).limit(n)).all()
    return enroll(db, user, list(ids))


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rows(db, user: User) -> list[UserVocab]:
    return list(db.scalars(select(UserVocab).where(UserVocab.user_id == user.id).order_by(UserVocab.due_at)).unique())


@router.get("")
def my_vocab(user: CurrentUser, db: DbDep):
    if db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id)) == 0:
        enroll_for_level(db, user)
        db.commit()
    now = _now()
    rows = _rows(db, user)
    words = [vocab_out(uv, srs.is_learned(uv), now) for uv in rows]
    return {"due_now": sum(1 for w in words if w["status"] == "due_now"), "learned": sum(1 for w in words if w["status"] == "learned"), "words": words}


@router.get("/review")
def review_queue(user: CurrentUser, db: DbDep, limit: int = 20):
    """Cards due now, oldest first."""
    if db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id)) == 0:
        enroll_for_level(db, user)
        db.commit()
    now = _now()
    rows = [uv for uv in _rows(db, user) if (uv.due_at if uv.due_at.tzinfo else uv.due_at.replace(tzinfo=timezone.utc)) <= now]
    return [vocab_out(uv, srs.is_learned(uv), now) for uv in rows[: max(1, min(limit, 100))]]


@router.post("/{word_id}/review")
def review_word(word_id: int, body: ReviewIn, user: CurrentUser, db: DbDep):
    uv = db.get(UserVocab, (user.id, word_id))
    if uv is None:
        raise HTTPException(404, "Word is not in your review list")
    srs.review(uv, body.grade, _now())
    db.commit()
    return vocab_out(uv, srs.is_learned(uv), _now())


@router.post("")
def add_words(body: VocabAdd, user: CurrentUser, db: DbDep):
    """Add words to review, by id or by spelling (unknown spellings are reported, not created)."""
    ids = set(body.word_ids)
    missing: list[str] = []
    for w in body.words:
        found = db.scalars(select(VocabWord.id).where(func.lower(VocabWord.word) == w.strip().lower())).all()
        if found:
            ids.update(found)
        else:
            missing.append(w)
    existing = set(db.scalars(select(VocabWord.id).where(VocabWord.id.in_(ids))))
    added = enroll(db, user, sorted(existing))
    db.commit()
    return {"added": added, "unknown": missing, "unknown_ids": sorted(ids - existing)}
