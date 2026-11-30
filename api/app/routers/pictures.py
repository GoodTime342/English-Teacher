"""Finding a picture for a word on the web, and keeping the one the learner picks.

1. GET  /vocab/{id}/picture-candidates   a handful of pictures to choose from (Google or Openverse, see services/image_search.py)
2. POST /vocab/{id}/picture              the learner picked one: the server downloads it, shrinks it, stores it in the image
                                         bucket and attaches it to the word
   POST /vocab/{id}/auto-picture         the same without choosing: the first search result that downloads is used

Who may give a word a picture: its owner for a word they made (replacing the old one), and any learner who has a shared
word that has no picture yet (the first one found stays for everybody; a shared word's picture is never replaced).
"""
import time
from collections import defaultdict, deque
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import User, UserVocab, VocabWord
from ..schemas import PictureChoice, is_auto_image, vocab_out
from ..services import image_fetch
from ..services.image_search import SearchError, auto_query, get_provider
from ..services.picture_pick import rank
from ..services.srs import is_learned
from ..services.storage import get_storage, new_key, new_shared_key

router = APIRouter(prefix="/vocab", tags=["pictures"])

RATE_LIMIT = (40, 3600)  # searches and downloads per learner per hour
_hits: dict = defaultdict(deque)
AUTO_TRIES = 4  # how many search results auto-picture tries before giving up

FETCH_STATUS = {"fetch_blocked": 422, "fetch_not_image": 422, "fetch_too_big": 422, "fetch_failed": 502}
SEARCH_STATUS = {"search_quota": 429, "search_failed": 502}


def rate_limit(user: User) -> None:
    limit, window = RATE_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)


def _need_search():
    provider = get_provider()
    if provider is None or get_storage() is None:
        raise HTTPException(503, "picture_search_off")
    return provider


def _word_for_picture(db, user: User, word_id: int) -> VocabWord:
    row = db.get(VocabWord, word_id)
    if row is None or not (row.user_id is None or row.user_id == user.id) or db.get(UserVocab, (user.id, word_id)) is None:
        raise HTTPException(404, "Word not found")
    if row.user_id is None and (row.image_key or row.image_url) and not is_auto_image(row):
        raise HTTPException(409, "has_picture")  # one from a set, or the first a learner found: only a picture the filler chose can be replaced
    return row


def _search(provider, query: str, count: int, trace: list | None = None):
    """Search; when `trace` is given, what each source did is added to it (see Chain.search_traced)."""
    try:
        if trace is not None and hasattr(provider, "search_traced"):
            found, steps = provider.search_traced(query, count)
            trace.extend(steps)
            return found
        found = provider.search(query, count)
        if trace is not None:
            trace.append({"source": provider.name, "found": len(found)})
        return found
    except SearchError as e:
        if trace is not None and not hasattr(provider, "search_traced"):
            trace.append({"source": provider.name, "error": e.code})
        raise HTTPException(SEARCH_STATUS.get(e.code, 502), e.code)


def sources_summary(trace: list[dict]) -> list[dict]:
    """One line per source over all the queries tried: how many pictures it gave in all, and the last error it had (if any)."""
    out: dict[str, dict] = {}
    for step in trace:
        row = out.setdefault(step["source"], {"source": step["source"], "found": 0, "error": ""})
        row["found"] += step.get("found", 0)
        if "error" in step:
            row["error"] = step["error"]
    return list(out.values())


def search_word(provider, word: str, definition: str, count: int, trace: list | None = None) -> tuple[str, list]:
    """Search for a word's pictures: the word with the telling words of its meaning first (it finds the race for "sprint", not the
    phone company), and when that finds nothing (more words means fewer matches: "invoice itemized statement money" finds none)
    the word with one telling word, then the word alone. Returns the query that found something and what it found."""
    tried: list[str] = []
    for hints in (3, 1, 0):
        query = auto_query(word, definition, hints)
        if query in tried:
            continue
        tried.append(query)
        found = _search(provider, query, count, trace)
        if found:
            return query, found
    return tried[0], []


def _store(db, user: User, row: VocabWord, url: str, credit: str | None) -> None:
    """Download, shrink and keep a picture, then attach it. Raises FetchError."""
    storage = get_storage()
    webp = image_fetch.to_webp(image_fetch.download(url, allow_private=get_settings().image_fetch_allow_private))
    name = new_key(user.id, "image/webp") if row.user_id else new_shared_key()  # a shared word's picture is not in anybody's folder
    storage.put(name, webp, "image/webp")
    old = row.image_key
    row.image_key, row.image_url, row.image_credit = name, None, (credit or "").strip()[:400] or None
    db.commit()
    if old:
        storage.delete(old)


def _out(db, user: User, word_id: int) -> dict:
    uv = db.get(UserVocab, (user.id, word_id))
    return vocab_out(uv, is_learned(uv), datetime.now(timezone.utc))


@router.get("/{word_id}/picture-candidates")
def picture_candidates(word_id: int, user: CurrentUser, db: DbDep, q: str = Query("", max_length=120), count: int = Query(8, ge=1, le=10)):
    provider = _need_search()
    row = _word_for_picture(db, user, word_id)
    rate_limit(user)
    query = " ".join(q.split())
    trace: list[dict] = []
    if query:
        results = _search(provider, query, count, trace)
    else:
        query, results = search_word(provider, row.word, row.definition, count, trace)
    found = [c for _s, c in rank(results, row.word, row.definition)]  # best first
    return {"query": query, "provider": provider.name, "sources": sources_summary(trace), "items": [c.asdict() for c in found]}


@router.post("/{word_id}/picture")
def choose_picture(word_id: int, body: PictureChoice, user: CurrentUser, db: DbDep):
    _need_search()
    row = _word_for_picture(db, user, word_id)
    rate_limit(user)
    try:
        _store(db, user, row, body.url, body.credit)
    except image_fetch.FetchError as e:
        raise HTTPException(FETCH_STATUS.get(e.code, 502), e.code)
    return _out(db, user, word_id)


@router.post("/{word_id}/auto-picture")
def auto_picture(word_id: int, user: CurrentUser, db: DbDep):
    provider = _need_search()
    row = _word_for_picture(db, user, word_id)
    rate_limit(user)
    _query, results = search_word(provider, row.word, row.definition, AUTO_TRIES * 2)
    for _s, c in rank(results, row.word, row.definition)[:AUTO_TRIES]:
        try:
            _store(db, user, row, c.url, c.credit)
            return _out(db, user, word_id)
        except image_fetch.FetchError:
            continue  # this one would not download or was not a picture: try the next
    raise HTTPException(404, "no_picture_found")


@router.get("/dictionary/{word_id}/picture-candidates")
def dictionary_picture_candidates(word_id: int, user: CurrentUser, db: DbDep, q: str = Query("", max_length=120), count: int = Query(8, ge=1, le=10)):
    """Pictures to choose from for a word of the app dictionary the learner is about to add (it need not be in their list yet): the
    same search as for a word they have, so the add box can show them. Nothing is stored until the learner adds the word."""
    provider = _need_search()
    row = db.get(VocabWord, word_id)
    if row is None or row.user_id is not None:
        raise HTTPException(404, "Word not found")
    rate_limit(user)
    query = " ".join(q.split())
    trace: list[dict] = []
    if query:
        results = _search(provider, query, count, trace)
    else:
        query, results = search_word(provider, row.word, row.definition, count, trace)
    found = [c for _s, c in rank(results, row.word, row.definition)]
    return {"query": query, "provider": provider.name, "sources": sources_summary(trace), "items": [c.asdict() for c in found]}
