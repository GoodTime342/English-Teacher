import re
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import func, or_, select

from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import WORD_PATTERN, ReviewIn, VocabAdd, WordCreate, vocab_out
from ..services import srs

router = APIRouter(prefix="/vocab", tags=["vocab"])

STARTER_WORDS = 20
MAX_OWN_WORDS = 300  # per learner; keeps a careless client from filling the table


def visible_to(user: User):
    """Words a learner may see: the shared list and their own."""
    return or_(VocabWord.user_id.is_(None), VocabWord.user_id == user.id)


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
    ids = db.scalars(select(VocabWord.id).where(VocabWord.user_id.is_(None), VocabWord.level == user.level, VocabWord.id.not_in(enrolled)).order_by(VocabWord.id).limit(n)).all()
    return enroll(db, user, list(ids))


def ensure_starter_words(db, user: User) -> None:
    """A learner with an empty list gets the starter words for their level (also when their first word is one they add)."""
    if db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id)) == 0:
        enroll_for_level(db, user)
        db.commit()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rows(db, user: User) -> list[UserVocab]:
    return list(db.scalars(select(UserVocab).where(UserVocab.user_id == user.id).order_by(UserVocab.due_at)).unique())


@router.get("")
def my_vocab(user: CurrentUser, db: DbDep):
    ensure_starter_words(db, user)
    now = _now()
    rows = _rows(db, user)
    words = [vocab_out(uv, srs.is_learned(uv), now) for uv in rows]
    return {"due_now": sum(1 for w in words if w["status"] == "due_now"), "learned": sum(1 for w in words if w["status"] == "learned"), "words": words}


@router.get("/review")
def review_queue(user: CurrentUser, db: DbDep, limit: int = 20):
    """Cards due now, oldest first."""
    ensure_starter_words(db, user)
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
        found = db.scalars(select(VocabWord.id).where(visible_to(user), func.lower(VocabWord.word) == w.strip().lower())).all()
        if found:
            ids.update(found)
        else:
            missing.append(w)
    existing = set(db.scalars(select(VocabWord.id).where(visible_to(user), VocabWord.id.in_(ids))))
    added = enroll(db, user, sorted(existing))
    db.commit()
    return {"added": added, "unknown": missing, "unknown_ids": sorted(ids - existing)}


@router.post("/words")
def create_word(body: WordCreate, user: CurrentUser, db: DbDep):
    """A learner adds a word of their own. A word the shared list already has is just added to their review."""
    word = " ".join(body.word.split()).lower()
    if not re.match(WORD_PATTERN, word):
        raise HTTPException(422, "word_invalid")
    ensure_starter_words(db, user)
    have = select(UserVocab.word_id).where(UserVocab.user_id == user.id)
    if db.scalar(select(VocabWord.id).where(VocabWord.id.in_(have), func.lower(VocabWord.word) == word)) is not None:
        raise HTTPException(409, "already_in_list")
    existing = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), func.lower(VocabWord.word) == word).order_by(VocabWord.id))
    if existing is not None:
        row, shared = existing, True
    else:
        if db.scalar(select(func.count()).select_from(VocabWord).where(VocabWord.user_id == user.id)) >= MAX_OWN_WORDS:
            raise HTTPException(409, "too_many_words")
        row = VocabWord(
            user_id=user.id, word=word, pos=" ".join(body.pos.split()).lower(), level=body.level or user.level,
            definition=body.definition.strip(), example=body.example.strip(),
        )
        db.add(row)
        db.flush()
        shared = False
    enroll(db, user, [row.id])
    db.flush()
    out = vocab_out(db.get(UserVocab, (user.id, row.id)), False, _now())
    db.commit()
    return {"word": out, "existing": shared}


@router.delete("/{word_id}", status_code=204)
def delete_word(word_id: int, user: CurrentUser, db: DbDep):
    """Remove a word the learner added. Words from the shared list stay."""
    row = db.get(VocabWord, word_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, "Word not found")
    uv = db.get(UserVocab, (user.id, word_id))
    if uv is not None:
        db.delete(uv)
    db.delete(row)
    db.commit()
    return Response(status_code=204)
