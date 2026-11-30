import logging
import re
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import case, func, or_, select

from . import pictures
from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import CEFR_LEVELS, my_image, word_image, MAX_TEXT, POS_ALIASES, POS_LIST, WORD_PATTERN, ImageAttach, ImageUpload, ReviewIn, VocabAdd, WordCreate, WordImport, dictionary_out, is_auto_image, vocab_out
from ..services import activity, clock, image_fetch, meaning_search, picture_job, senses, srs, translate, word_level, xp
from ..services.image_search import search_available
from ..services.storage import ALLOWED_TYPES, MAX_IMAGE_BYTES, get_storage, new_key, verify_upload

log = logging.getLogger(__name__)
router = APIRouter(prefix="/vocab", tags=["vocab"])

STARTER_WORDS = 20
PICTURE_DAYS = 3  # "recently added", for the picture progress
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
            db.add(UserVocab(user_id=user.id, word_id=wid, due_at=datetime.now(timezone.utc), added_at=datetime.now(timezone.utc)))
            added += 1
    return added


def enroll_for_level(db, user: User, n: int = STARTER_WORDS) -> int:
    enrolled = select(UserVocab.word_id).where(UserVocab.user_id == user.id)
    ids = db.scalars(select(VocabWord.id).where(VocabWord.user_id.is_(None), VocabWord.level == user.level, VocabWord.id.not_in(enrolled)).order_by(VocabWord.id).limit(n)).all()
    return enroll(db, user, list(ids))


STARTERS_KEY = "_starters_given"  # in the user settings; the leading underscore keeps it out of what the API shows


def ensure_starter_words(db, user: User) -> None:
    """A new learner gets the starter words for their level, once (also when their first word is one they add). A learner who later
    removes words, even all of them, does not get them back: that is remembered in the profile, so an emptied list stays empty."""
    settings = user.settings or {}
    if settings.get(STARTERS_KEY):
        return
    if db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id)) == 0:
        enroll_for_level(db, user)
    user.settings = {**settings, STARTERS_KEY: True}
    db.add(user)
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
    return {"due_now": sum(1 for w in words if w["status"] == "due_now"), "learned": sum(1 for uv in rows if srs.is_learned(uv)), "images_enabled": get_storage() is not None, "picture_search": search_available(), "words": words}


@router.get("/progress")
def vocab_progress(user: CurrentUser, db: DbDep):
    """Today's word reviews against the daily goal, the streak of days that reached it, and the last 7 days."""
    return activity.vocab_progress(db, user, clock.today(_now()))


@router.get("/schedule")
def review_schedule(user: CurrentUser, db: DbDep):
    """Where the learner's words are in the six memory levels and when they come due: `{total, due_now, new, learned, levels: [{level,
    wait_hours, count}], forecast: [{date, count}] (today's rest, then each of the next 6 days), next_due_at}`."""
    now = _now()
    rows = _rows(db, user)

    def due(uv):
        return uv.due_at if uv.due_at.tzinfo else uv.due_at.replace(tzinfo=timezone.utc)

    counts = [0] * (srs.MAX_LEVEL + 1)
    forecast = {clock.local_date(now + timedelta(days=i)): 0 for i in range(7)}
    upcoming = []
    due_now = 0
    for uv in rows:
        counts[min(uv.level or 0, srs.MAX_LEVEL)] += 1
        d = due(uv)
        if srs.is_new(uv):
            continue  # waits for the learning step, not for a review
        if d <= now:
            due_now += 1
        else:
            upcoming.append(d)
            if clock.local_date(d) in forecast:
                forecast[clock.local_date(d)] += 1
    return {
        "total": len(rows),
        "due_now": due_now,
        "new": counts[0],
        "learned": sum(1 for uv in rows if srs.is_learned(uv)),
        "levels": [{"level": i, "wait_hours": srs.WAIT_HOURS[i - 1], "count": counts[i]} for i in range(1, srs.MAX_LEVEL + 1)],
        "forecast": [{"date": d.isoformat(), "count": n} for d, n in forecast.items()],
        "next_due_at": min(upcoming).isoformat() if upcoming else None,
    }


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
    ensure_starter_words(db, user)
    now = _now()
    rows = [uv for uv in _rows(db, user) if not srs.is_new(uv) and (uv.due_at if uv.due_at.tzinfo else uv.due_at.replace(tzinfo=timezone.utc)) <= now]
    return [vocab_out(uv, srs.is_learned(uv), now) for uv in rows[: max(1, min(limit, 100))]]


def _dictionary_by_word(db, q: str, limit: int, offset: int):
    """The search with one entry per word: `limit` and `offset` count words, and every part of speech of a word comes with it."""
    shared = VocabWord.user_id.is_(None)
    if not q:
        return db.scalar(select(func.count(func.distinct(VocabWord.word))).where(shared)), []
    match = VocabWord.word.startswith(q, autoescape=True)
    best = func.min(case((VocabWord.level == "", "~"), else_=VocabWord.level)).label("best")  # the easiest level of the word's entries; no level sorts last
    words = select(VocabWord.word, best).where(shared, match).group_by(VocabWord.word)
    total = db.scalar(select(func.count()).select_from(words.subquery()))
    page = [w for w, _b in db.execute(words.order_by((VocabWord.word == q).desc(), best, VocabWord.word).offset(offset).limit(limit))]
    rows = db.scalars(select(VocabWord).where(shared, VocabWord.word.in_(page)).order_by((VocabWord.level == "").asc(), VocabWord.level, VocabWord.pos, VocabWord.id)).all()
    order = {w: i for i, w in enumerate(page)}
    return total, sorted(rows, key=lambda r: order[r.word])  # a stable sort: each word's entries keep their order


def _dictionary_by_meaning(db, q: str, limit: int, offset: int):
    """The search by Vietnamese meaning, one entry per English word like `_dictionary_by_word`: the words whose meanings have `q` in them,
    ranked by meaning_search.order. `limit` and `offset` count words."""
    shared = VocabWord.user_id.is_(None)
    found = db.execute(select(VocabWord.word, VocabWord.level, VocabWord.definition_vi).where(shared, func.lower(VocabWord.definition_vi).contains(q, autoescape=True)).limit(meaning_search.CANDIDATES)).all()
    ranked = meaning_search.order([(w, lv, vi) for w, lv, vi in found], q)
    page = ranked[offset : offset + limit]
    rows = db.scalars(select(VocabWord).where(shared, VocabWord.word.in_(page)).order_by((VocabWord.level == "").asc(), VocabWord.level, VocabWord.pos, VocabWord.id)).all()
    place = {w: i for i, w in enumerate(page)}
    return len(ranked), sorted(rows, key=lambda r: place[r.word])


@router.get("/dictionary")
def search_dictionary(user: CurrentUser, db: DbDep, q: str = Query("", max_length=80), limit: int = Query(8, ge=1, le=50), offset: int = Query(0, ge=0, le=10_000), by_word: bool = Query(False)):
    """Search the app dictionary: the shared word list, which every learner sees and none can change. Words that start with
    `q`, the exact word first, then the more common (lower level) ones, and last the words with no level. Each says whether it is already in the learner's own
    list. A learner's own words are never part of it. With no `q` only the size of the dictionary is returned.
    With `by_word` the search is by word, not by entry: `total`, `limit` and `offset` count words, and `items` holds all the entries
    (parts of speech) of those words, together. With `by_word`, a Vietnamese `q` (one with an accented letter) is searched in the Vietnamese
    meanings instead, and so is any `q` that no English word starts with: `matched` says which it was, "word" or "meaning"."""
    q = " ".join(q.split()).lower()
    matched = "word"
    if by_word:
        if q and meaning_search.is_vietnamese(q):  # Vietnamese typed: the English words whose meaning it is
            total, rows = _dictionary_by_meaning(db, q, limit, offset)
            matched = "meaning"
        else:
            total, rows = _dictionary_by_word(db, q, limit, offset)
            if q and total == 0:  # no English word starts with it: it may be Vietnamese written without accents or a phrase
                total, rows = _dictionary_by_meaning(db, q, limit, offset)
                matched = "meaning" if total else "word"
    else:
        base = select(VocabWord).where(VocabWord.user_id.is_(None))
        if not q:
            return {"total": db.scalar(select(func.count()).select_from(base.subquery())), "items": []}
        base = base.where(VocabWord.word.startswith(q, autoescape=True))
        total = db.scalar(select(func.count()).select_from(base.subquery()))
        rows = db.scalars(base.order_by((VocabWord.word == q).desc(), (VocabWord.level == "").asc(), VocabWord.level, VocabWord.word, VocabWord.pos).offset(offset).limit(limit)).all()  # rated words before the ones with no CEFR level
    translate.for_search(db, user.id, rows)  # their Vietnamese meanings, made once and kept
    storage = get_storage()
    mine = {
        r[0]: {"senses": r[1], "definition": r[2], "example": r[3], "pos": r[4], "level": r[5], "image": storage.view_url(r[6]) if r[6] and storage is not None else None, "image_credit": r[7]}
        for r in db.execute(select(UserVocab.word_id, UserVocab.senses, UserVocab.my_definition, UserVocab.my_example, UserVocab.my_pos, UserVocab.my_level, UserVocab.my_image_key, UserVocab.my_image_credit).where(UserVocab.user_id == user.id, UserVocab.word_id.in_([w.id for w in rows]))).all()
    }
    best = {}  # the lowest level any entry of a word has, for the entries of it that have none
    for w in rows:
        if w.level and (w.word not in best or word_level.ORDER.index(w.level) < word_level.ORDER.index(best[w.word])):
            best[w.word] = w.level
    return {"total": total, "matched": matched, "items": [dictionary_out(w, w.id in mine, mine.get(w.id), (best[w.word],) if w.word in best else ()) for w in rows]}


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
                check_image_key(user, body.image_key)
            except WordError as e:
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
    ensure_starter_words(db, user)
    before = db.get(UserVocab, (user.id, row.id))
    had = None if before is None else (before.senses, before.my_definition, before.my_example, before.my_pos, before.my_level, before.my_image_key)
    enroll(db, user, [row.id])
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
    ensure_starter_words(db, user)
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
    image = text("image")
    if image and (len(image) > 500 or not re.fullmatch(r"https://\S+", image)):
        raise WordError("image_invalid")
    return {"word": word, "pos": pos, "level": level, "definition": definition, "example": example, "image_key": text("image_key") or None, "image_url": image or None}


def check_image_key(user: User, image_key: str) -> None:
    """A picture the learner uploaded: it must be in their own folder, exist, and be a small image. Else WordError."""
    storage = get_storage()
    if storage is None:
        raise WordError("images_disabled")
    problem = verify_upload(storage, user.id, image_key, "words")
    if problem:
        raise WordError(problem)


def add_word(db, user: User, row: dict) -> tuple[VocabWord, bool]:
    """Add a cleaned word to the learner's list. Returns (word, True) when it was already in the shared list and was
    only added to their review, (word, False) when it is a new word of their own."""
    ensure_starter_words(db, user)
    if row["image_key"]:
        check_image_key(user, row["image_key"])
    have = select(UserVocab.word_id).where(UserVocab.user_id == user.id)
    same = (func.lower(VocabWord.word) == row["word"]) & (VocabWord.pos == row["pos"])
    if db.scalar(select(VocabWord.id).where(VocabWord.id.in_(have), same)) is not None:
        raise WordError("already_in_list")
    shared = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), same).order_by(VocabWord.id))
    if shared is not None:
        if row["image_key"]:  # the shared word keeps its own picture, so the one just uploaded is not needed
            get_storage().delete(row["image_key"])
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
            _, shared = add_word(db, user, clean_row(raw))
        except WordError as e:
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
    """Take many words out of the learner's list at once (what DELETE /vocab/{id} does for one): the words of the app dictionary only
    leave the list, the words the learner added are deleted. An id that is not on their list is skipped; the answer says how many went."""
    ids = set(body.ids)
    rows = db.scalars(select(VocabWord).where(VocabWord.id.in_(ids), or_(VocabWord.user_id.is_(None), VocabWord.user_id == user.id))).all()
    listed = {uv.word_id: uv for uv in db.scalars(select(UserVocab).where(UserVocab.user_id == user.id, UserVocab.word_id.in_(ids)))}
    removed, images = 0, []
    for row in rows:
        uv = listed.get(row.id)
        if row.user_id is None:
            if uv is None:
                continue  # a word of the dictionary that was never on their list
            if uv.my_image_key:
                images.append(uv.my_image_key)  # the learner's own picture goes with the word
            db.delete(uv)
        else:
            if uv is not None:
                db.delete(uv)
            if row.image_key:
                images.append(row.image_key)
            db.delete(row)
        removed += 1
    db.commit()
    if images and get_storage() is not None:
        for key in images:
            get_storage().delete(key)
    return {"removed": removed}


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
        check_image_key(user, body.image_key)
    except WordError as e:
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
