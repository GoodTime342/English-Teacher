import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import or_, select

from ..config import get_settings
from ..deps import CurrentUser, DbDep
from ..models import KnownWord, NewsArticle, NewsInterest, UserVocab, VocabWord, now
from ..schemas import dictionary_out
from ..services import news, news_feeds, news_text

router = APIRouter(prefix="/news", tags=["news"])

LIKED_MIN_OPENS = 2  # a topic is "liked" after the learner opened this many of its articles
LIKED_MAX = 3  # and at most this many are suggested at once
TRANSLATE_LIMIT = (30, 3600)  # translations a learner may start per hour (each is a few calls to the language model)
_hits: dict = defaultdict(deque)


def _rank(user) -> int:
    return news_text.LEVELS.index(user.level) if user.level in news_text.LEVELS else 2


def _have(db, user) -> set[int]:
    """Words the learner has on their list or said they know: not worth suggesting."""
    return set(db.scalars(select(UserVocab.word_id).where(UserVocab.user_id == user.id))) | set(db.scalars(select(KnownWord.word_id).where(KnownWord.user_id == user.id)))


def _card(a, new_words: int, title_vi=None, translated: bool | None = None, has_body: bool | None = None) -> dict:
    """The card of an article. `a` is a whole article, or a row of the list (see LIST_COLUMNS) with the three facts it cannot carry given."""
    src = news_feeds.SOURCE_NAMES.get(a.source)
    return {
        "id": a.id,
        "title": a.title,
        "title_vi": (a.translation or {}).get("title") if translated is None else title_vi,
        "summary": a.summary,
        "kind": a.kind,
        "topic": a.topic,
        "source": a.source,
        "source_name": src.name if src else a.source,
        "published_at": a.published_at.isoformat(),
        "image": a.image_url,
        "level": a.level,
        "minutes": a.minutes,
        "words": a.words,
        "new_words": new_words,
        "translated": news.covers(a) if translated is None else translated,
        "has_body": bool(a.body) if has_body is None else has_body,
    }


def list_columns(db) -> list:
    """What a card of the list needs. The paragraphs and the translation are the big parts of an article (about 7 KB of 8): they are only counted
    in the database, so the list does not carry them over the network on every visit."""
    return [
        NewsArticle.id, NewsArticle.title, NewsArticle.summary, NewsArticle.kind, NewsArticle.topic, NewsArticle.source, NewsArticle.published_at,
        NewsArticle.image_url, NewsArticle.level, NewsArticle.minutes, NewsArticle.words, NewsArticle.vocab,
        NewsArticle.translation["title"].as_string().label("title_vi"),
        news._array_length(db, NewsArticle.translation["paragraphs"]).label("translated_paragraphs"),
        news._array_length(db, NewsArticle.body).label("body_paragraphs"),
    ]


def liked_topics(db, user, mine: list[str]) -> list[dict]:
    """The topics the learner keeps opening and has not chosen yet (most opened first, the latest read breaking a tie): [{id, opens}]."""
    rows = db.scalars(select(NewsInterest).where(NewsInterest.user_id == user.id, NewsInterest.opens >= LIKED_MIN_OPENS).order_by(NewsInterest.opens.desc(), NewsInterest.last_at.desc())).all()
    return [{"id": r.topic, "opens": r.opens} for r in rows if r.topic in news_feeds.TOPIC_IDS and r.topic not in mine][:LIKED_MAX]


def remember_open(db, user, topic: str) -> None:
    """Count an opening of an article of `topic` for this learner."""
    if topic not in news_feeds.TOPIC_IDS:
        return
    row = db.get(NewsInterest, (user.id, topic))
    if row is None:
        db.add(NewsInterest(user_id=user.id, topic=topic, opens=1, last_at=now()))
    else:
        row.opens += 1
        row.last_at = now()
    db.commit()


@router.get("/topics")
def topics(user: CurrentUser, db: DbDep):
    """The topics to choose from, the ones this learner chose, and the ones they seem to like (they open them often) but have not chosen."""
    mine = [t for t in (user.settings or {}).get("news_topics", []) if t in news_feeds.TOPIC_IDS]
    return {"topics": [{"id": i, "en": en, "vi": vi} for i, en, vi in news_feeds.TOPICS], "mine": mine, "liked": liked_topics(db, user, mine)}


@router.get("")
def list_news(
    user: CurrentUser,
    db: DbDep,
    topics: str = Query("", max_length=200),  # comma separated topic ids; "" = the learner's own; "all" = every topic
    levels: str = Query("", max_length=30),  # comma separated, e.g. B1,B2; "" = all
    max_minutes: int = Query(0, ge=0, le=60),
    kind: str = Query("", pattern="^(|full|brief)$"),
    limit: int = Query(30, ge=1, le=60),
    offset: int = Query(0, ge=0, le=1000),
):
    """The newest articles, filtered by topic (the learner's chosen ones unless asked otherwise), level, reading minutes and kind, each with
    its level, minutes and how many words in it are worth adding for this learner. Starts gathering in the background when the news is old."""
    refreshing = news.ensure_fresh(db) or news.state["running"]
    news.ensure_translations(db)  # the newest articles are translated before anybody asks
    mine = [t for t in (user.settings or {}).get("news_topics", []) if t in news_feeds.TOPIC_IDS]
    wanted = [t for t in topics.split(",") if t in news_feeds.TOPIC_IDS] if topics and topics != "all" else (mine if not topics else [])
    q = select(*list_columns(db)).where(NewsArticle.hidden.is_(False), or_(NewsArticle.kind == "full", NewsArticle.full_at.is_not(None)))  # only articles with their whole text: a headline and a summary is not listed
    if wanted:
        q = q.where(NewsArticle.topic.in_(wanted))
    lv = [x for x in levels.split(",") if x in news_text.LEVELS]
    if lv:
        q = q.where(NewsArticle.level.in_(lv))
    if max_minutes:
        q = q.where(NewsArticle.minutes <= max_minutes)
    if kind:
        q = q.where(NewsArticle.kind == kind)
    total_rows = db.execute(q.order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc()).offset(offset).limit(limit + 1)).all()
    page, more = total_rows[:limit], len(total_rows) > limit
    _lex, levels_by_id = news.lexicon(db)
    have, rank = _have(db, user), _rank(user)
    cards = [
        _card(a, len(news_text.suggest(a.vocab, levels_by_id, have, rank, 99)), a.title_vi, news.covered(a.title_vi, a.translated_paragraphs, a.body_paragraphs), a.body_paragraphs > 0)
        for a in page
    ]
    return {"items": cards, "more": more, "topics": wanted, "mine": mine, "refreshing": bool(refreshing)}


def _forms(paras: list[str], lex: news_text.Lexicon, ids: set[int]) -> dict[int, list[str]]:
    """The spellings of each wanted word as they appear in the text (so the page can mark them: "countries" for "country")."""
    from ..services.picture_pick import stem

    found: dict[int, list[str]] = defaultdict(list)
    for w in news_text.words_of("\n".join(paras)):
        hit = lex.get(stem(w.lower().replace("’", "'").split("'")[0]))
        if hit and hit[0] in ids and w.lower() not in found[hit[0]]:
            found[hit[0]].append(w.lower())
    return found


@router.get("/{article_id}")
def article(article_id: int, user: CurrentUser, db: DbDep):
    """An article to read: its paragraphs (or, for a big paper's, the summary and the link), the Vietnamese when it exists, and the
    words worth adding for this learner, each with its meaning and the spellings to mark in the text."""
    a = db.get(NewsArticle, article_id)
    if a is None or a.hidden:
        raise HTTPException(404, "Article not found")
    remember_open(db, user, a.topic)
    news.ensure_body(db, a)  # a big paper's article: read its page now when the owner has allowed it
    lex, levels_by_id = news.lexicon(db)
    picks = news_text.suggest(a.vocab, levels_by_id, _have(db, user), _rank(user), 12)
    ids = {i for i, _n in picks}
    forms = _forms(a.body or [a.title, a.summary], lex, ids)
    rows = {w.id: w for w in db.scalars(select(VocabWord).where(VocabWord.id.in_(ids)))} if ids else {}
    words = [{**dictionary_out(rows[i], False), "times": n, "forms": forms.get(i, [rows[i].word.lower()])} for i, n in picks if i in rows]
    src = news_feeds.SOURCE_NAMES.get(a.source)
    return {
        **_card(a, len(news_text.suggest(a.vocab, levels_by_id, _have(db, user), _rank(user), 99))),
        "paragraphs": a.body or [],
        "translation": a.translation if news.covers(a) else None,
        "translating": news.is_translating(a.id),
        "translation_error": news.errors.get(a.id),
        "author": a.author,
        "url": a.url,
        "license": src.license if src else "",
        "license_url": src.license_url if src else "",
        "can_read_full": bool(getattr(get_settings(), "news_fulltext", False) and a.kind == "brief" and not a.body),
        "suggested": words,
    }


@router.post("/{article_id}/translate")
def translate(article_id: int, user: CurrentUser, db: DbDep):
    """Start translating an article into Vietnamese (in the background, once; it is shared). Poll `GET /news/{id}` for it."""
    a = db.get(NewsArticle, article_id)
    if a is None or a.hidden:
        raise HTTPException(404, "Article not found")
    if news.covers(a):
        return {"translating": False, "done": True}
    if not get_settings().gemini_api_key:
        raise HTTPException(503, "ai_off")
    limit, window = TRANSLATE_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    news.start_translation(a.id)
    return {"translating": True, "done": False}
