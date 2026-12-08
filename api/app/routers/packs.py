from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import KnownWord, UserVocab, VocabWord
from ..schemas import dictionary_out
from ..services import packs, picture_job
from ..services.vocab import enroll, ensure_starter_words

router = APIRouter(prefix="/packs", tags=["packs"])
SAMPLE = 4  # words shown on a set's card


def _package(db, pack_id: str) -> dict:
    pkg = packs.packages(db).get(pack_id)
    if pkg is None:
        raise HTTPException(404, "Word package not found")
    return pkg


def _ids(db, user, pack_id: str) -> list[int]:
    return _package(db, pack_id)["ids"]


def _state(db, user, ids: list[int]) -> tuple[set[int], set[int]]:
    """Which of these words are in the learner's list, and which they said they know."""
    mine = set(db.scalars(select(UserVocab.word_id).where(UserVocab.user_id == user.id, UserVocab.word_id.in_(ids))))
    known = set(db.scalars(select(KnownWord.word_id).where(KnownWord.user_id == user.id, KnownWord.word_id.in_(ids))))
    return mine, known


def _summary(pack_id: str, pkg: dict, mine: set[int], known: set[int], sample: list[str] | None = None) -> dict:
    p = packs.definitions()[pkg["set"]]
    ids = pkg["ids"]
    ours = set(ids)
    return {
        "id": pack_id,
        "set": pkg["set"],
        "part": pkg["part"],
        "parts": pkg["parts"],
        **{k: p[k] for k in ("title", "title_vi", "description", "description_vi", "source", "license", "url")},
        "total": len(ids),
        "added": len(ours & mine),
        "known": len(ours & known - mine),
        "left": len(ours - mine - known),
        "icon": p.get("icon"),  # a themed set's card icon (Phosphor name); None for the frequency lists
        "band": p.get("band"),  # a themed set's levels, "A1-A2"
        "sample": sample or [],  # the first words of the package, so a card says what is in it
    }


def _card(db, user, pack_id: str) -> dict:
    """The set with its counts, and the next word: the first one in the set the learner neither has nor knows (null when they are through)."""
    pkg = _package(db, pack_id)
    ids = pkg["ids"]
    mine, known = _state(db, user, ids)
    nxt = next((i for i in ids if i not in mine and i not in known), None)
    word = db.get(VocabWord, nxt) if nxt is not None else None
    return {"pack": _summary(pack_id, pkg, mine, known), "word": dictionary_out(word, False) if word else None}


@router.get("")
def list_packs(user: CurrentUser, db: DbDep):
    every = packs.packages(db)
    all_ids = [i for pkg in every.values() for i in pkg["ids"]]
    mine, known = _state(db, user, all_ids) if all_ids else (set(), set())
    firsts = {i for pkg in every.values() for i in pkg["ids"][:SAMPLE]}
    words = dict(db.execute(select(VocabWord.id, VocabWord.word).where(VocabWord.id.in_(firsts))).all()) if firsts else {}
    return [_summary(pid, pkg, mine, known, [words[i] for i in pkg["ids"][:SAMPLE] if i in words]) for pid, pkg in every.items()]


@router.get("/{pack_id}")
def next_word(pack_id: str, user: CurrentUser, db: DbDep):
    return _card(db, user, pack_id)


@router.get("/{pack_id}/words")
def all_words(pack_id: str, user: CurrentUser, db: DbDep):
    """The whole package in order, each word with where the learner stands: in their list (added), known, or still to see (todo)."""
    ids = _ids(db, user, pack_id)
    mine, known = _state(db, user, ids)
    rows = {w.id: w for w in db.scalars(select(VocabWord).where(VocabWord.id.in_(ids)))}
    return [{"id": i, "word": rows[i].word, "pos": rows[i].pos, "level": rows[i].level, "status": "added" if i in mine else "known" if i in known else "todo"} for i in ids if i in rows]


def _member(db, user, pack_id: str, word_id: int) -> VocabWord:
    if word_id not in _ids(db, user, pack_id):
        raise HTTPException(404, "Word not in this set")
    return db.get(VocabWord, word_id)


@router.post("/{pack_id}/words/{word_id}/add")
def add_word(pack_id: str, word_id: int, user: CurrentUser, db: DbDep):
    """Put the word in the learner's list, and answer with the next word of the set."""
    _member(db, user, pack_id, word_id)
    ensure_starter_words(db, user)
    enroll(db, user, [word_id])
    known = db.get(KnownWord, (user.id, word_id))
    if known is not None:
        db.delete(known)
    db.commit()
    picture_job.kick(user.id)  # a picture for the word, in the background
    return _card(db, user, pack_id)


@router.post("/{pack_id}/words/{word_id}/known")
def know_word(pack_id: str, word_id: int, user: CurrentUser, db: DbDep):
    """The learner already knows the word: it is not put in the list, and not offered again. Answers with the next word."""
    _member(db, user, pack_id, word_id)
    if db.get(KnownWord, (user.id, word_id)) is None:
        db.add(KnownWord(user_id=user.id, word_id=word_id, created_at=datetime.now(timezone.utc)))
        db.commit()
    return _card(db, user, pack_id)


@router.delete("/{pack_id}/words/{word_id}/known")
def forget_known(pack_id: str, word_id: int, user: CurrentUser, db: DbDep):
    """Take a word back off the "known" words (an undo): it is offered again."""
    _member(db, user, pack_id, word_id)
    known = db.get(KnownWord, (user.id, word_id))
    if known is not None:
        db.delete(known)
        db.commit()
    return _card(db, user, pack_id)
