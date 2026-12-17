"""A learner's word list: the starter words, adding (from the dictionary, their own words, a file), taking words out, the review
schedule, and searching the app dictionary. The HTTP side (routers/vocab.py) only checks the request and turns WordError into an answer."""
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import case, func, or_, select

from ..models import User, UserVocab, VocabWord
from ..starter_words import STARTER_LIST
from ..schemas import CEFR_LEVELS, MAX_TEXT, POS_ALIASES, POS_LIST, WORD_PATTERN, dictionary_out, my_image, vocab_out
from . import clock, meaning_search, picture_job, senses, srs, translate, word_level
from .storage import get_storage, verify_upload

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
            db.add(UserVocab(user_id=user.id, word_id=wid, due_at=datetime.now(timezone.utc), added_at=datetime.now(timezone.utc)))
            added += 1
    return added


def curated_starters(db) -> list[int]:
    """The ids of the hand-written starter words (app/starter_words.py), made right in the shared list: a word that is there already gets
    the written meaning, example and level (the bulk import may hold a rare sense of it), a missing one is added."""
    ids = []
    for w in STARTER_LIST:
        row = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), VocabWord.word == w["word"], VocabWord.pos == w["pos"]))
        if row is None:
            row = VocabWord(user_id=None, word=w["word"], pos=w["pos"], level=w["level"])
            db.add(row)
        elif row.edited:  # an admin changed it: theirs stays
            ids.append(row.id)
            continue
        row.level, row.definition, row.definition_vi, row.example = w["level"], w["definition"], w["definition_vi"], w["example"]
        row.level_ai = None
        row.phonetic = row.phonetic or w["phonetic"]
        db.flush()
        ids.append(row.id)
    return ids


def enroll_for_level(db, user: User, n: int = STARTER_WORDS) -> int:
    if user.level in ("A1", "A2", "B1"):
        return enroll(db, user, curated_starters(db)[:n])  # beginners: the written list, the same for all of them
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


def remove(db, user: User, ids: set[int]) -> int:
    """Take words out of the learner's list: the words of the app dictionary only leave the list, the words the learner added are deleted
    (with the pictures the learner gave them). An id that is not on their list is skipped. Returns how many went."""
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
    return removed


def schedule(rows: list[UserVocab], now: datetime) -> dict:
    """Where the learner's words are in the six memory levels and when they come due: `{total, due_now, new, learned, levels: [{level,
    wait_hours, count}], forecast: [{date, count}] (today's rest, then each of the next 6 days), next_due_at}`."""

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


def _by_word(db, q: str, limit: int, offset: int):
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


def _by_meaning(db, q: str, limit: int, offset: int):
    """The search by Vietnamese meaning, one entry per English word like `_by_word`: the words whose meanings have `q` in them,
    ranked by meaning_search.order. `limit` and `offset` count words."""
    shared = VocabWord.user_id.is_(None)
    found = db.execute(select(VocabWord.word, VocabWord.level, VocabWord.definition_vi).where(shared, func.lower(VocabWord.definition_vi).contains(q, autoescape=True)).limit(meaning_search.CANDIDATES)).all()
    ranked = meaning_search.order([(w, lv, vi) for w, lv, vi in found], q)
    page = ranked[offset : offset + limit]
    rows = db.scalars(select(VocabWord).where(shared, VocabWord.word.in_(page)).order_by((VocabWord.level == "").asc(), VocabWord.level, VocabWord.pos, VocabWord.id)).all()
    place = {w: i for i, w in enumerate(page)}
    return len(ranked), sorted(rows, key=lambda r: place[r.word])


def search(db, user: User, q: str, limit: int, offset: int, by_word: bool) -> dict:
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
            total, rows = _by_meaning(db, q, limit, offset)
            matched = "meaning"
        else:
            total, rows = _by_word(db, q, limit, offset)
            if q and total == 0:  # no English word starts with it: it may be Vietnamese written without accents or a phrase
                total, rows = _by_meaning(db, q, limit, offset)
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


def keep_from_dictionary(db, user: User, row: VocabWord, now: datetime, *, chosen: bool = False, pos: str | None = None, level: str | None = None,
                         kept: list[int] | None = None, definition: str | None = None, example: str | None = None,
                         new_image: tuple[str, str | None] | None = None, remove_image: bool = False) -> dict:
    """Put a word of the app dictionary into the learner's list, or change their choice for it (POST /vocab/dictionary/{id}, which has
    checked the values). Without `chosen` all its meanings are kept. With it: the meanings `kept`, the learner's own `definition`,
    `example`, `pos` and `level` (each kept only when it differs from the dictionary's), and a picture of theirs (`new_image`, its key
    and credit) or `remove_image`. A picture it replaces is deleted once the change is saved. `already` says nothing changed."""
    total = len(senses.split(row.definition_vi))
    stale_image: str | None = None
    ensure_starter_words(db, user)
    before = db.get(UserVocab, (user.id, row.id))
    had = None if before is None else (before.senses, before.my_definition, before.my_example, before.my_pos, before.my_level, before.my_image_key)
    enroll(db, user, [row.id])
    db.flush()
    uv = db.get(UserVocab, (user.id, row.id))
    if chosen:
        uv.my_pos = pos if pos and pos != row.pos else None
        uv.my_level = level if level and level != row.level else None
        old_image = uv.my_image_key
        if new_image is not None:
            uv.my_image_key, uv.my_image_credit = new_image
        elif remove_image:
            uv.my_image_key = uv.my_image_credit = None
        if old_image and old_image != uv.my_image_key:
            stale_image = old_image  # replaced or taken away
        uv.senses = senses.pick(kept, total)
        shown = senses.chosen(row.definition_vi, uv.senses) or row.definition  # what the dictionary itself would show for this choice
        text, example = (definition or "").strip(), (example or "").strip()
        uv.my_definition = text if text and text != shown else None
        uv.my_example = example if example and example != row.example else None
    elif before is None:
        uv.senses = uv.my_definition = uv.my_example = None
    mine = {"senses": uv.senses, "definition": uv.my_definition, "example": uv.my_example, "pos": uv.my_pos, "level": uv.my_level, "image": my_image(uv), "image_credit": uv.my_image_credit if uv.my_image_key else None}
    already = before is not None and had == (uv.senses, uv.my_definition, uv.my_example, uv.my_pos, uv.my_level, uv.my_image_key)
    out = vocab_out(uv, srs.is_learned(uv), now)
    db.commit()
    if stale_image and get_storage() is not None:
        get_storage().delete(stale_image)
    if before is None and new_image is None:
        picture_job.kick(user.id)  # a picture for the new word, in the background
    return {"word": out, "already": already, "mine": mine}
