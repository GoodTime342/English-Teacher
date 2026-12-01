import logging
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from . import pictures
from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import CEFR_LEVELS, my_image, word_image, POS_ALIASES, POS_LIST, WORD_PATTERN, ImageAttach, ImageUpload, ReviewIn, VocabAdd, WordCreate, WordImport, is_auto_image, vocab_out
from ..services import activity, clock, image_fetch, picture_job, senses, srs, translate, vocab, xp
from ..services.image_search import search_available
from ..services.storage import ALLOWED_TYPES, MAX_IMAGE_BYTES, get_storage, new_key

log = logging.getLogger(__name__)
router = APIRouter(prefix="/vocab", tags=["vocab"])

PICTURE_DAYS = 3  # "recently added", for the picture progress


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rows(db, user: User) -> list[UserVocab]:
    return list(db.scalars(select(UserVocab).where(UserVocab.user_id == user.id).order_by(UserVocab.due_at)).unique())


@router.get("")
def my_vocab(user: CurrentUser, db: DbDep):
    vocab.ensure_starter_words(db, user)
    now = _now()
    rows = _rows(db, user)
    words = [vocab_out(uv, srs.is_learned(uv), now) for uv in rows]
    return {"due_now": sum(1 for w in words if w["status"] == "due_now"), "learned": sum(1 for uv in rows if srs.is_learned(uv)), "images_enabled": get_storage() is not None, "picture_search": search_available(), "words": words}


@router.get("/progress")
def vocab_progress(user: CurrentUser, db: DbDep):
    """Today's word reviews against the daily goal, the streak of days that reached it, and the last 7 days."""
    return activity.vocab_progress(db, user, clock.today(_now()))


@router.get("/schedule")
def review_schedule(user: CurrentUser, db: DbDep):
    """Where the learner's words are in the six memory levels and when they come due (services/vocab.py, schedule)."""
    return vocab.schedule(_rows(db, user), _now())


@router.get("/pictures")
def picture_progress(user: CurrentUser, db: DbDep):
    """How many of the words the learner added in the last few days have a picture (what the bell reports first) and which words they are (those still without a picture first), and the same count for the whole list."""
    since = _now() - timedelta(days=PICTURE_DAYS)
    recent = have = total = with_picture = 0
    words = []
    for uv in _rows(db, user):
        pic = bool(word_image(uv.word))
        total += 1
        with_picture += pic
        added = uv.added_at if uv.added_at is None or uv.added_at.tzinfo else uv.added_at.replace(tzinfo=timezone.utc)
        if added is not None and added >= since:
            recent += 1
            have += pic
            words.append({"id": uv.word.id, "word": uv.word.word, "pos": uv.word.pos, "has_picture": pic})
    return {"days": PICTURE_DAYS, "recent": recent, "recent_with_picture": have, "total": total, "with_picture": with_picture, "words": sorted(words, key=lambda w: (w["has_picture"], w["word"]))}


@router.get("/pictures/find")
def find_pictures_status(user: CurrentUser, db: DbDep):
    """Where the learner's "find pictures" run is: `{running, busy, total, done, found, no_match, stopped, finished_at}`, and `can_start`/`waiting`: how many words a run would work on."""
    return {**picture_job.status(user.id), "waiting": picture_job.how_many(db, user.id), "available": search_available() and get_storage() is not None}


@router.post("/pictures/find")
def find_pictures(user: CurrentUser, db: DbDep):
    """Start looking for pictures for the words on the learner's list that have none (up to 20 at a time), in the background."""
    if not search_available() or get_storage() is None:
        raise HTTPException(503, "picture_search_off")
    total = picture_job.how_many(db, user.id)
    if total == 0:
        raise HTTPException(409, "nothing_to_find")
    try:
        picture_job.start(user.id, total)
    except picture_job.Busy:
        raise HTTPException(409, "busy")
    return {**picture_job.status(user.id), "waiting": total, "available": True}


@router.get("/review")
def review_queue(user: CurrentUser, db: DbDep, limit: int = 20):
    """Cards due now, oldest first."""
    vocab.ensure_starter_words(db, user)
    now = _now()
    rows = [uv for uv in _rows(db, user) if not srs.is_new(uv) and (uv.due_at if uv.due_at.tzinfo else uv.due_at.replace(tzinfo=timezone.utc)) <= now]
    return [vocab_out(uv, srs.is_learned(uv), now) for uv in rows[: max(1, min(limit, 100))]]


@router.get("/dictionary")
def search_dictionary(user: CurrentUser, db: DbDep, q: str = Query("", max_length=80), limit: int = Query(8, ge=1, le=50), offset: int = Query(0, ge=0, le=10_000), by_word: bool = Query(False)):
    """Search the app dictionary, the shared word list (services/vocab.py, search)."""
    return vocab.search(db, user, q, limit, offset, by_word)


class SuggestIn(BaseModel):
    word: str = Field(min_length=1, max_length=80)


SUGGEST_LIMIT = (30, 3600)  # suggestions per learner per hour (each is a call to the language model)
_suggest_hits: dict = defaultdict(deque)


@router.post("/suggest")
def suggest_word(body: SuggestIn, user: CurrentUser):
    """For a word the dictionary does not have: its part of speech, a Vietnamese meaning and an example, written by the AI, to fill the
    add form (the learner can change them). 503 `ai_off` without a key, 422 `word_invalid`, 429 `rate_limited`, 502 `ai_failed`."""
    word = " ".join(body.word.split())
    if not re.match(WORD_PATTERN, word):
        raise HTTPException(422, "word_invalid")
    if not get_settings().gemini_api_key:
        raise HTTPException(503, "ai_off")
    limit, window = SUGGEST_LIMIT
    now = time.monotonic()
    q = _suggest_hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    try:
        return translate.suggest(word, POS_LIST)
    except Exception as e:  # noqa: BLE001 - the form still works by hand
        log.warning("A suggestion for %r failed: %s", word, e)
        raise HTTPException(502, "ai_failed") from e


class DictionaryAdd(BaseModel):
    senses: list[Annotated[int, Field(ge=0, le=99)]] | None = Field(None, max_length=30)  # the meanings to keep (their numbers in the entry); none: all
    definition: str | None = Field(None, max_length=500)  # the meaning as the learner wants it (they may have edited it)
    example: str | None = Field(None, max_length=300)
    pos: str | None = Field(None, max_length=20)  # the part of speech and level as the learner sets them (the dictionary's when they leave them)
    level: str | None = Field(None, max_length=2)
    image_key: str | None = Field(None, max_length=200)  # a picture the learner uploaded (step 1 of the upload: POST /vocab/images)
    image_url: str | None = Field(None, max_length=1000)  # or one they picked from the web search: the server downloads and keeps it
    image_credit: str | None = Field(None, max_length=400)
    remove_image: bool = False  # take away the picture they gave (the word shows the dictionary's again)


@router.post("/dictionary/{word_id}")
def add_from_dictionary(word_id: int, user: CurrentUser, db: DbDep, body: DictionaryAdd | None = None):
    """Put a word of the app dictionary into the learner's own list (it is not copied: the learner's list points at it).

    Without a body all its meanings are added. With one, the learner has looked at the meanings and chosen: `senses` are the meanings
    they keep (a word has several, and they may know some), `definition` and `example` are the text as they want it (the dictionary's
    may not be what they meant), `pos` and `level` the part of speech and level they give it, and a picture of their own: an uploaded one
    (`image_key`) or one picked from the web search (`image_url`, `image_credit`). Sending it again for a word already in the list changes
    that choice. `already` says nothing changed."""
    row = db.get(VocabWord, word_id)
    if row is None or row.user_id is not None:
        raise HTTPException(404, "Word not found")
    total = len(senses.split(row.definition_vi))
    pos = level = None
    stale_image: str | None = None  # the picture the learner had, deleted once the change is saved
    new_image: tuple[str, str | None] | None = None  # the key of the learner's new picture, and its credit
    if body is not None:
        pos = POS_ALIASES.get((body.pos or "").strip().lower(), (body.pos or "").strip().lower()) or None
        if pos and pos not in POS_LIST:
            raise HTTPException(422, "pos_invalid")
        level = (body.level or "").strip().upper() or None
        if level and level not in CEFR_LEVELS:
            raise HTTPException(422, "level_invalid")
        if body.senses is not None and total > 0 and any(i >= total for i in body.senses):
            raise HTTPException(422, "sense_invalid")  # before a picture is downloaded and stored, so a refusal leaves nothing behind
        if body.image_key and body.image_url:
            raise HTTPException(422, "image_invalid")
        if body.image_key:
            try:
                vocab.check_image_key(user, body.image_key)
            except vocab.WordError as e:
                raise HTTPException(503 if e.code == "images_disabled" else 422, e.code)
            new_image = (body.image_key, None)
        elif body.image_url:
            if not re.fullmatch(r"https://\S+", body.image_url):
                raise HTTPException(422, "image_invalid")
            storage = get_storage()
            if storage is None:
                raise HTTPException(503, "images_disabled")
            pictures.rate_limit(user)
            try:
                webp = image_fetch.to_webp(image_fetch.download(body.image_url, allow_private=get_settings().image_fetch_allow_private))
            except image_fetch.FetchError as e:
                raise HTTPException(pictures.FETCH_STATUS.get(e.code, 502), e.code)
            name = new_key(user.id, "image/webp")
            storage.put(name, webp, "image/webp")
            new_image = (name, (body.image_credit or "").strip()[:400] or None)
    vocab.ensure_starter_words(db, user)
    before = db.get(UserVocab, (user.id, row.id))
    had = None if before is None else (before.senses, before.my_definition, before.my_example, before.my_pos, before.my_level, before.my_image_key)
    vocab.enroll(db, user, [row.id])
    db.flush()
    uv = db.get(UserVocab, (user.id, row.id))
    if body is not None:
        uv.my_pos = pos if pos and pos != row.pos else None
        uv.my_level = level if level and level != row.level else None
        old_image = uv.my_image_key
        if new_image is not None:
            uv.my_image_key, uv.my_image_credit = new_image
        elif body.remove_image:
            uv.my_image_key = uv.my_image_credit = None
        if old_image and old_image != uv.my_image_key:
            stale_image = old_image  # replaced or taken away
        uv.senses = senses.pick(body.senses, total)
        shown = senses.chosen(row.definition_vi, uv.senses) or row.definition  # what the dictionary itself would show for this choice
        text, example = (body.definition or "").strip(), (body.example or "").strip()
        uv.my_definition = text if text and text != shown else None
        uv.my_example = example if example and example != row.example else None
    elif before is None:
        uv.senses = uv.my_definition = uv.my_example = None
    mine = {"senses": uv.senses, "definition": uv.my_definition, "example": uv.my_example, "pos": uv.my_pos, "level": uv.my_level, "image": my_image(uv), "image_credit": uv.my_image_credit if uv.my_image_key else None}
    already = before is not None and had == (uv.senses, uv.my_definition, uv.my_example, uv.my_pos, uv.my_level, uv.my_image_key)
    out = vocab_out(uv, srs.is_learned(uv), _now())
    db.commit()
    if stale_image and get_storage() is not None:
        get_storage().delete(stale_image)
    if before is None and new_image is None:
        picture_job.kick(user.id)  # a picture for the new word, in the background
    return {"word": out, "already": already, "mine": mine}


@router.get("/learn")
def learn_queue(user: CurrentUser, db: DbDep, limit: int = Query(20, ge=1, le=100)):
    """The new words waiting for the learning step, the ones added first first: `{total, words}` (`words` is at most `limit`)."""
    vocab.ensure_starter_words(db, user)
    now = _now()
    waiting = [uv for uv in _rows(db, user) if srs.is_new(uv)]
    waiting.sort(key=lambda uv: (uv.added_at is None, uv.added_at.timestamp() if uv.added_at else 0, uv.word_id))
    return {"total": len(waiting), "words": [vocab_out(uv, False, now) for uv in waiting[:limit]]}


class LearnIn(BaseModel):
    known: bool = False  # "I already know it": skip the exercises and start at the level where a word counts as learned


@router.post("/{word_id}/learn")
def learn_word(word_id: int, body: LearnIn, user: CurrentUser, db: DbDep):
    """The learning step of a new word is done (the exercises, or `known`): it enters the review levels. Calling it again for a word that is
    no longer new changes nothing."""
    uv = db.get(UserVocab, (user.id, word_id))
    if uv is None:
        raise HTTPException(404, "Word is not in your list")
    now = _now()
    if srs.is_new(uv):
        activity.add_review(db, user, clock.local_date(now))  # learning a word counts toward the day's goal like a review
        xp.add(db, user, "learn", clock.local_date(now))
        srs.start(uv, body.known, now)
        db.commit()
    return vocab_out(uv, srs.is_learned(uv), now)


@router.post("/{word_id}/review")
def review_word(word_id: int, body: ReviewIn, user: CurrentUser, db: DbDep):
    uv = db.get(UserVocab, (user.id, word_id))
    if uv is None:
        raise HTTPException(404, "Word is not in your review list")
    now = _now()
    last = uv.last_reviewed
    if last is None or clock.local_date(last) != clock.local_date(now):
        activity.add_review(db, user, clock.local_date(now))  # the first time this word is reviewed today: it counts toward the day's goal
        xp.add(db, user, "review", clock.local_date(now))
    srs.review(uv, body.grade, now)
    db.commit()
    return vocab_out(uv, srs.is_learned(uv), now)


@router.post("")
def add_words(body: VocabAdd, user: CurrentUser, db: DbDep):
    """Add words to review, by id or by spelling (unknown spellings are reported, not created)."""
    ids = set(body.word_ids)
    missing: list[str] = []
    for w in body.words:
        found = db.scalars(select(VocabWord.id).where(vocab.visible_to(user), func.lower(VocabWord.word) == w.strip().lower())).all()
        if found:
            ids.update(found)
        else:
            missing.append(w)
    existing = set(db.scalars(select(VocabWord.id).where(vocab.visible_to(user), VocabWord.id.in_(ids))))
    added = vocab.enroll(db, user, sorted(existing))
    db.commit()
    return {"added": added, "unknown": missing, "unknown_ids": sorted(ids - existing)}


@router.post("/words")
def create_word(body: WordCreate, user: CurrentUser, db: DbDep):
    """A learner adds a word of their own (private to them). A word the shared list already has is just added to their review."""
    try:
        word, shared = vocab.add_word(db, user, vocab.clean_row(body.model_dump()))
    except vocab.WordError as e:
        raise HTTPException(409 if e.code in ("already_in_list", "too_many_words") else 503 if e.code == "images_disabled" else 422, e.code)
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
            _, shared = vocab.add_word(db, user, vocab.clean_row(raw))
        except vocab.WordError as e:
            skipped.append({"row": i, "word": str(raw.get("word") or "")[:80], "reason": e.code})
            continue
        existing += shared
        added += not shared
    db.commit()
    if added or existing:
        picture_job.kick(user.id)  # pictures for the new words, in the background
    return {"added": added, "existing": existing, "skipped": skipped}


@router.delete("/{word_id}", status_code=204)
def delete_word(word_id: int, user: CurrentUser, db: DbDep):
    """Take a word out of the learner's list. A word the learner added is deleted. A word of the app dictionary only leaves their
    list (with its review progress); it stays in the dictionary, so it can be added again."""
    row = db.get(VocabWord, word_id)
    if row is None or row.user_id not in (None, user.id):
        raise HTTPException(404, "Word not found")
    uv = db.get(UserVocab, (user.id, word_id))
    if row.user_id is None:
        if uv is None:
            raise HTTPException(404, "Word is not in your list")
        own_picture = uv.my_image_key  # a picture the learner gave this dictionary word
        db.delete(uv)
        db.commit()
        if own_picture and get_storage() is not None:
            get_storage().delete(own_picture)
        return Response(status_code=204)
    if uv is not None:
        db.delete(uv)
    old = row.image_key
    db.delete(row)
    db.commit()
    if old and get_storage() is not None:
        get_storage().delete(old)
    return Response(status_code=204)


class WordsRemove(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=5000)


@router.post("/remove")
def remove_words(body: WordsRemove, user: CurrentUser, db: DbDep):
    """Take many words out of the learner's list at once (what DELETE /vocab/{id} does for one); the answer says how many went."""
    return {"removed": vocab.remove(db, user, set(body.ids))}


@router.post("/images")
def start_image_upload(body: ImageUpload, user: CurrentUser):
    """Step 1 of adding a picture: get a short lived link to upload the file to, and the name it will have."""
    storage = get_storage()
    if storage is None:
        raise HTTPException(503, "images_disabled")
    if body.content_type not in ALLOWED_TYPES:
        raise HTTPException(422, "image_invalid")
    if body.size > MAX_IMAGE_BYTES:
        raise HTTPException(422, "image_too_big")
    name = new_key(user.id, body.content_type)
    return {"image_key": name, **storage.upload(name, body.content_type)}


def _own_word(db, user: User, word_id: int) -> VocabWord:
    row = db.get(VocabWord, word_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(404, "Word not found")
    return row


def _word_out(db, user: User, word_id: int) -> dict:
    return vocab_out(db.get(UserVocab, (user.id, word_id)), False, _now())


@router.put("/{word_id}/image")
def set_word_image(word_id: int, body: ImageAttach, user: CurrentUser, db: DbDep):
    """Step 2: attach an uploaded picture to a word the learner added (replacing its old one)."""
    row = _own_word(db, user, word_id)
    try:
        vocab.check_image_key(user, body.image_key)
    except vocab.WordError as e:
        raise HTTPException(503 if e.code == "images_disabled" else 422, e.code)
    old = row.image_key
    row.image_key, row.image_url = body.image_key, None
    db.commit()
    if old and old != body.image_key:
        get_storage().delete(old)
    return _word_out(db, user, word_id)


@router.delete("/{word_id}/image")
def remove_word_image(word_id: int, user: CurrentUser, db: DbDep):
    row = db.get(VocabWord, word_id)
    if row is not None and is_auto_image(row) and db.get(UserVocab, (user.id, word_id)) is not None:
        pass  # a shared word's automatic picture can be taken away by a learner who has the word
    else:
        row = _own_word(db, user, word_id)
    old = row.image_key
    row.image_key = row.image_url = None
    db.commit()
    if old and get_storage() is not None:
        get_storage().delete(old)
    return _word_out(db, user, word_id)
