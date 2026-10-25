import re
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import func, or_, select

from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import CEFR_LEVELS, MAX_TEXT, POS_ALIASES, POS_LIST, WORD_PATTERN, ReviewIn, VocabAdd, WordCreate, WordImport, vocab_out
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


class WordError(Exception):
    """Why a word could not be added; the code is what the page turns into a message."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def clean_row(raw: dict) -> dict:
    """Tidy one submitted word (spaces, case, pos aliases like "adj") or raise WordError."""

    def text(key: str) -> str:
        v = raw.get(key)
        return "" if v is None else str(v).strip()

    word = " ".join(text("word").split()).lower()
    if not word or len(word) > 80 or not re.match(WORD_PATTERN, word):
        raise WordError("word_invalid")
    pos = text("pos").lower().rstrip(".")
    pos = POS_ALIASES.get(pos, pos)
    if pos not in POS_LIST:
        raise WordError("pos_invalid")
    level = text("level").upper()
    if level not in CEFR_LEVELS:
        raise WordError("level_invalid")
    definition, example = text("definition"), text("example")
    if len(definition) > MAX_TEXT or len(example) > MAX_TEXT:
        raise WordError("text_too_long")
    return {"word": word, "pos": pos, "level": level, "definition": definition, "example": example}


def add_word(db, user: User, row: dict) -> tuple[VocabWord, bool]:
    """Add a cleaned word to the learner's list. Returns (word, True) when it was already in the shared list and was
    only added to their review, (word, False) when it is a new word of their own."""
    ensure_starter_words(db, user)
    have = select(UserVocab.word_id).where(UserVocab.user_id == user.id)
    same = (func.lower(VocabWord.word) == row["word"]) & (VocabWord.pos == row["pos"])
    if db.scalar(select(VocabWord.id).where(VocabWord.id.in_(have), same)) is not None:
        raise WordError("already_in_list")
    shared = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), same).order_by(VocabWord.id))
    if shared is not None:
        enroll(db, user, [shared.id])
        db.flush()
        return shared, True
    if db.scalar(select(func.count()).select_from(VocabWord).where(VocabWord.user_id == user.id)) >= MAX_OWN_WORDS:
        raise WordError("too_many_words")
    word = VocabWord(user_id=user.id, **row)
    db.add(word)
    db.flush()
    enroll(db, user, [word.id])
    db.flush()
    return word, False


@router.post("/words")
def create_word(body: WordCreate, user: CurrentUser, db: DbDep):
    """A learner adds a word of their own (private to them). A word the shared list already has is just added to their review."""
    try:
        word, shared = add_word(db, user, clean_row(body.model_dump()))
    except WordError as e:
        raise HTTPException(409 if e.code in ("already_in_list", "too_many_words") else 422, e.code)
    out = vocab_out(db.get(UserVocab, (user.id, word.id)), False, _now())
    db.commit()
    return {"word": out, "existing": shared}


@router.post("/words/import")
def import_words(body: WordImport, user: CurrentUser, db: DbDep):
    """Add many words from a file. Rows that cannot be added are reported with the reason; the rest are added."""
    added = existing = 0
    skipped: list[dict] = []
    for i, raw in enumerate(body.rows, start=1):
        try:
            _, shared = add_word(db, user, clean_row(raw))
        except WordError as e:
            skipped.append({"row": i, "word": str(raw.get("word") or "")[:80], "reason": e.code})
            continue
        existing += shared
        added += not shared
    db.commit()
    return {"added": added, "existing": existing, "skipped": skipped}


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
