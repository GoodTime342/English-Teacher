from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import UserVocab, VocabTest, VocabWord
from ..schemas import dictionary_out, iso
from ..services import translate, vocab_test as vt

router = APIRouter(prefix="/vocab-test", tags=["vocab-test"])

LEARN_WORDS = 12  # words offered at the end: ones below their size that they did not tick


class Answer(BaseModel):
    word: Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z]+$")]
    ticked: bool = False


class Answers(BaseModel):
    answers: list[Answer] = Field(min_length=vt.QUICK1, max_length=vt.PHASE1 + vt.PHASE2)
    quick: bool = False  # the short test: fewer words, a rougher result


class Start(BaseModel):
    quick: bool = False


def _check(body: Answers) -> list[tuple[str, bool]]:
    """The answers as (word, ticked), refusing words the test never shows and a full test with too few answers."""
    if not body.quick and len(body.answers) < vt.PHASE1:
        raise HTTPException(422, "too_few_answers")
    out = []
    for a in body.answers:
        if vt.rank_of(a.word) is None:
            raise HTTPException(422, "unknown_word")
        out.append((a.word, a.ticked))
    if len({w for w, _t in out}) != len(out):
        raise HTTPException(422, "repeated_word")
    return out


def _result_out(t: VocabTest) -> dict:
    return {"id": t.id, "size": t.size, "low": t.low, "high": t.high, "level": t.level, "reliable": t.reliable, "quick": t.quick, "taken_at": iso(t.taken_at)}


@router.get("")
def read(user: CurrentUser, db: DbDep):
    """The learner's earlier results, newest first, and the CEFR table the sizes are read against."""
    rows = db.scalars(select(VocabTest).where(VocabTest.user_id == user.id).order_by(VocabTest.taken_at.desc(), VocabTest.id.desc()).limit(10)).all()
    return {"results": [_result_out(t) for t in rows], "levels": [{"level": n, "from": s} for n, s in vt.LEVEL_STARTS], "available": len(vt.ranked()) >= 1000}


@router.post("/start")
def start(user: CurrentUser, body: Start | None = None):
    """Phase 1: the first list of words (fewer for the quick test)."""
    if len(vt.ranked()) < 1000:
        raise HTTPException(503, "test_unavailable")
    return {"words": vt.phase1(count=vt.QUICK1 if body and body.quick else vt.PHASE1)}


@router.post("/next")
def next_phase(body: Answers, user: CurrentUser):
    """Phase 2: from the ticks of phase 1, a rough size and a list of words around it."""
    answers = _check(body)
    rough = vt.estimate(answers, body.quick)
    return {"rough": rough["size"], "words": vt.phase2(max(rough["size"], 1), {w for w, _t in answers}, count=vt.QUICK2 if body.quick else vt.PHASE2)}


@router.post("/finish")
def finish(body: Answers, user: CurrentUser, db: DbDep):
    """The result from both phases (kept in the learner's history), and words they may want to learn."""
    answers = _check(body)
    est = vt.estimate(answers, body.quick)
    row = VocabTest(user_id=user.id, size=est["size"], low=est["low"], high=est["high"], level=est["level"], reliable=est["reliable"], quick=body.quick)
    db.add(row)
    db.commit()
    db.refresh(row)
    # the words below their size they did not tick: the likeliest gaps
    gaps = sorted((vt.rank_of(w), w) for w, ok in answers if not ok and (vt.rank_of(w) or 0) <= max(est["size"], 1500))
    words = [w for _r, w in gaps[:LEARN_WORDS]]
    learn: list[dict] = []
    if words:
        rows = db.scalars(select(VocabWord).where(VocabWord.user_id.is_(None), VocabWord.word.in_(words))).all()
        translate.for_search(db, user.id, rows)
        mine = set(db.scalars(select(UserVocab.word_id).where(UserVocab.user_id == user.id, UserVocab.word_id.in_([r.id for r in rows]))))
        by_word: dict[str, list[VocabWord]] = {}
        for r in sorted(rows, key=lambda r: (not r.definition_vi, r.level == "", r.pos)):
            by_word.setdefault(r.word, []).append(r)
        learn = [dictionary_out(by_word[w][0], by_word[w][0].id in mine) for w in words if w in by_word]
    return {"result": _result_out(row), "capped": est["capped"], "learn": learn}
