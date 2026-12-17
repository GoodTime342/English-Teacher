"""The shared word list on the admin page: search it, add a word, edit one, delete one. Admin only. Learners' own words are never shown here.

An edit marks the word `edited`, so the written starter list (app/starter_words.py), which is applied again whenever a beginner is placed, no
longer overwrites it. A word is deleted only when no learner has it (their progress would go with it) and it is not one the app writes itself
(the seed and the starter list would add it again); such a built-in word also keeps its spelling and part of speech. Every change is logged.
"""
import re

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select, update

from ..deps import AdminUser, DbDep
from ..models import AdminAction, KnownWord, UserVocab, VocabWord
from ..schemas import CEFR_LEVELS, POS_LIST, WORD_PATTERN
from ..seed_data import VOCAB
from ..services import packs
from ..starter_words import STARTER_LIST

router = APIRouter(prefix="/admin/words", tags=["admin"])

BUILTIN = frozenset((w["word"], w["pos"]) for w in [*VOCAB, *STARTER_LIST])


class WordIn(BaseModel):
    """All of a word's entry (an edit sends every field again). An empty level means not rated; an empty Vietnamese meaning is written
    again by the language model the next time the word is looked up."""

    model_config = ConfigDict(str_strip_whitespace=True)

    word: str = Field(min_length=1, max_length=80)
    pos: str = Field(default="", max_length=20)
    level: str = ""
    phonetic: str = Field(default="", max_length=80)
    definition: str = Field(default="", max_length=1000)
    definition_vi: str = Field(default="", max_length=1000)
    example: str = Field(default="", max_length=500)

    @field_validator("level")
    @classmethod
    def _level(cls, v: str) -> str:
        if v and v not in CEFR_LEVELS:
            raise ValueError("level_invalid")
        return v

    @model_validator(mode="after")
    def _has_a_meaning(self):
        if not self.definition and not self.definition_vi:
            raise ValueError("meaning_missing")
        return self


def _row(w: VocabWord, learners: int) -> dict:
    return {"id": w.id, "word": w.word, "pos": w.pos, "level": w.level, "phonetic": w.phonetic or "", "definition": w.definition,
            "definition_vi": w.definition_vi or "", "example": w.example, "learners": learners, "builtin": (w.word, w.pos) in BUILTIN}


def _learners(db, ids: list[int]) -> dict[int, int]:
    """How many learners have each word, on their list or marked as known."""
    out: dict[int, set] = {}
    for table in (UserVocab, KnownWord):
        for word_id, user_id in db.execute(select(table.word_id, table.user_id).where(table.word_id.in_(ids))):
            out.setdefault(word_id, set()).add(user_id)
    return {word_id: len(users) for word_id, users in out.items()}


def _word(db, word_id: int) -> VocabWord:
    w = db.get(VocabWord, word_id)
    if w is None or w.user_id is not None:  # a learner's own word is theirs: not looked at, not changed
        raise HTTPException(404, "not_found")
    return w


def _check_spelling(db, word: str, pos: str, own_id: int | None) -> None:
    if not re.match(WORD_PATTERN, word):
        raise HTTPException(422, "word_invalid")
    if pos and pos not in POS_LIST:
        raise HTTPException(422, "pos_invalid")
    taken = select(VocabWord.id).where(VocabWord.user_id.is_(None), VocabWord.word == word, VocabWord.pos == pos, VocabWord.id != (own_id or 0))
    if db.scalar(taken) is not None:
        raise HTTPException(409, "word_exists")


def _log(db, admin, action: str, w: VocabWord) -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=str(w.id)[:8], detail=f"{w.word} ({w.pos or '-'})"[:200]))


def _sets_changed() -> None:
    packs._matched = None  # the word sets are matched to the dictionary once per process


@router.get("")
def words(_: AdminUser, db: DbDep, q: str = Query("", max_length=80), level: str = Query("", max_length=4),
          limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0)):
    """The shared words that start with `q`, the exact word first, then by the alphabet; `level` is a CEFR level or "none" (not rated)."""
    query = select(VocabWord).where(VocabWord.user_id.is_(None))
    needle = " ".join(q.split()).lower()
    if needle:
        query = query.where(func.lower(VocabWord.word).startswith(needle, autoescape=True))
    if level:
        query = query.where(VocabWord.level == ("" if level == "none" else level))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by((func.lower(VocabWord.word) == needle).desc(), VocabWord.word, VocabWord.pos, VocabWord.id).limit(limit).offset(offset)).all()
    learners = _learners(db, [w.id for w in rows])
    return {"total": total, "items": [_row(w, learners.get(w.id, 0)) for w in rows]}


@router.post("", status_code=201)
def add(body: WordIn, admin: AdminUser, db: DbDep):
    _check_spelling(db, body.word, body.pos, None)
    data = body.model_dump()
    w = VocabWord(user_id=None, edited=True, **{**data, "phonetic": data["phonetic"] or None, "definition_vi": data["definition_vi"] or None})
    db.add(w)
    db.flush()
    _log(db, admin, "word_add", w)
    db.commit()
    _sets_changed()
    return _row(w, 0)


@router.put("/{word_id}")
def edit(word_id: int, body: WordIn, admin: AdminUser, db: DbDep):
    w = _word(db, word_id)
    if (body.word, body.pos) != (w.word, w.pos):  # an entry that was imported with an odd spelling can still have its meaning put right
        if (w.word, w.pos) in BUILTIN:
            raise HTTPException(409, "word_builtin")
        _check_spelling(db, body.word, body.pos, w.id)
    meaning_vi = body.definition_vi or None
    if meaning_vi != w.definition_vi:  # a learner's choice of meanings is by their numbers: with new text it would point at other ones
        db.execute(update(UserVocab).where(UserVocab.word_id == w.id).values(senses=None))
    if body.level != w.level:
        w.level_ai = None
    w.word, w.pos, w.level, w.definition, w.example = body.word, body.pos, body.level, body.definition, body.example
    w.phonetic, w.definition_vi, w.edited = body.phonetic or None, meaning_vi, True
    _log(db, admin, "word_edit", w)
    db.commit()
    _sets_changed()
    return _row(w, _learners(db, [w.id]).get(w.id, 0))


@router.delete("/{word_id}", status_code=204)
def delete(word_id: int, admin: AdminUser, db: DbDep):
    w = _word(db, word_id)
    if (w.word, w.pos) in BUILTIN:
        raise HTTPException(409, "word_builtin")
    if _learners(db, [w.id]):
        raise HTTPException(409, "word_in_use")
    _log(db, admin, "word_delete", w)
    db.delete(w)
    db.commit()
    _sets_changed()
    return Response(status_code=204)
