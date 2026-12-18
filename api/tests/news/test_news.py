"""Bilingual reading: the feeds, the text work (paragraphs, level, minutes, words worth learning), the news endpoints and the translation."""
import json
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from types import SimpleNamespace

import httpx
import pytest

from app.db import SessionLocal
from app.models import KnownWord, NewsArticle, UserVocab, VocabWord
from app.services import news, news_feeds, news_text
from app.services.gemini import GeminiError

def _ago(**delta) -> str:
    """A feed date (RFC 822) this long before now: the articles must stay younger than news.KEEP_DAYS whenever the tests run."""
    return format_datetime((datetime.now(timezone.utc) - timedelta(**delta)).replace(microsecond=0))


STORY_AT = _ago(days=1)
PARA = "The city council voted on a new plan to build more homes near the river this year."
GV = f"""<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<item><title>  A   long story </title><link>https://gv.example/a-story/?utm=1#x</link><pubDate>{STORY_AT}</pubDate><dc:creator>Ana</dc:creator><category>Environment</category><category>Brazil</category>
<content:encoded><![CDATA[<p>{PARA}</p><figure><p>A caption that must not be read aloud by anyone at all</p></figure><p>{PARA} {PARA}</p><p>Read more: elsewhere</p><p>{PARA}</p>]]></content:encoded><media:thumbnail url="https://img.example/a.jpg" /></item>
<item><title>Old one</title><link>https://gv.example/old/</link><pubDate>{_ago(days=5)}</pubDate><description>x</description></item></channel></rss>"""
BBC = f"""<?xml version="1.0"?><rss version="2.0"><channel><item><title>Storm closes roads</title><link>https://bbc.example/s?at=1</link><pubDate>{_ago(hours=20)}</pubDate><description>Two men were killed by falling trees as the storm hit the coast on Sunday night.</description></item>
<item><title>No summary</title><link>https://bbc.example/n</link><pubDate>{_ago(hours=21)}</pubDate><description>Hi</description></item></channel></rss>"""


# ---- paragraphs, minutes, summaries ----

def test_paragraphs_keep_the_text_and_drop_captions_scripts_and_read_more_lines():
    html = f"<div><script>var x=1</script><p>{PARA}</p><figure><figcaption>Caption words go in here for sure</figcaption></figure><h2>A heading</h2><p>Short.</p><p>Continue reading: more at the paper</p><ul><li>An item with enough words in it</li></ul></div>"
    assert news_text.paragraphs(html) == [PARA, "A heading", "An item with enough words in it"]
    assert news_text.paragraphs("Plain text with four words.\n\nok\nAnother line of enough words") == ["Plain text with four words.", "Another line of enough words"]


def test_a_long_article_is_cut_at_a_paragraph_and_minutes_are_words_over_200():
    paras = ["word " * 100] * 30
    kept, cut = news_text.trim(paras, 1800)
    assert cut and len(kept) == 18 and sum(len(p.split()) for p in kept) <= 1800
    assert news_text.trim(["a b c"], 1800) == (["a b c"], False)
    assert [news_text.minutes(n) for n in (0, 90, 100, 299, 300, 1195, 1800)] == [1, 1, 1, 1, 2, 6, 9]  # at least one, rounded


def test_a_snippet_is_whole_sentences_within_the_limit():
    s = "One sentence is here. " * 30
    out = news_text.snippet(s, 100)
    assert out.endswith(".") and len(out) <= 100 and news_text.snippet("Short text.", 100) == "Short text."
    assert news_text.snippet("x" * 300, 50).endswith("…") and len(news_text.snippet("word " * 100, 50)) <= 51


# ---- level and the words worth adding ----

LEX = {"cat": (1, 0, "cat"), "run": (2, 0, "run"), "plan": (3, 1, "plan"), "council": (4, 3, "council"), "vot": (5, 3, "vote"), "ambiguity": (6, 5, "ambiguity")}
LEVELS_BY_ID = {1: 0, 2: 0, 3: 1, 4: 3, 5: 3, 6: 5}


def test_easy_words_and_short_sentences_are_a_low_level_and_hard_ones_a_high_one():
    easy = news_text.analyse(["The cat can run. The cat can run to the cat."], LEX)
    hard = news_text.analyse(["The council voted on an ambiguity concerning unprecedented jurisdictional ramifications of parliamentary procedure."], LEX)
    assert easy["level"] == "A1" and easy["words"] == 11 and easy["minutes"] == 1
    assert news_text.LEVELS.index(hard["level"]) >= 4
    assert easy["score"] < hard["score"]


def test_long_sentences_raise_the_level_a_little_and_names_are_not_hard_words():
    short = news_text.analyse(["The cat can run."] * 6, LEX)["score"]
    long = news_text.analyse(["The cat can run and the cat can run and the cat can run and the cat can run and the cat can run again."] * 2, LEX)["score"]
    assert long > short
    with_name = news_text.analyse(["I saw Zorgblat Quimby yesterday with the cat."], LEX)
    without = news_text.analyse(["I saw him yesterday with the cat."], LEX)
    assert with_name["score"] <= without["score"] + 0.4  # names count for nothing, so they do not make it hard


def test_the_dictionary_words_used_are_counted_by_stem():
    a = news_text.analyse(["The councils voted. The council votes again and plans ahead."], LEX)
    assert dict(map(tuple, a["vocab"])) == {4: 2, 5: 2, 3: 1}  # council(s), vote(d/s), plan(s)


def test_words_worth_adding_are_one_or_two_levels_above_the_learner_and_not_already_theirs():
    vocab = [[1, 9], [3, 4], [4, 3], [5, 7], [6, 2]]
    assert news_text.suggest(vocab, LEVELS_BY_ID, set(), 1) == [(5, 7), (4, 3)]  # a learner at A2 (rank 1) is offered levels B1 and B2 (ranks 2 and 3): vote and council, most used first; ambiguity (C2) is too far above
    assert news_text.suggest(vocab, LEVELS_BY_ID, {5}, 1) == [(4, 3)]  # vote is already on their list
    assert news_text.suggest(vocab, LEVELS_BY_ID, set(), 1, most=1) == [(5, 7)]
    assert news_text.suggest(vocab, LEVELS_BY_ID, set(), 4) == [(6, 2)] and news_text.suggest(vocab, LEVELS_BY_ID, set(), 5) == []


# ---- the feeds ----

def test_a_feed_item_has_its_url_without_tracking_the_body_the_picture_and_the_author():
    items = news_feeds.parse_feed(GV, 10)
    assert [i.url for i in items] == ["https://gv.example/a-story/", "https://gv.example/old/"]  # newest first, no ?utm or #
    a = items[0]
    assert (a.title, a.author, a.image, a.categories) == ("A long story", "Ana", "https://img.example/a.jpg", ["Environment", "Brazil"]) and format_datetime(a.published) == STORY_AT
    assert len(news_feeds.parse_feed(GV, 1)) == 1 and news_feeds.parse_feed(BBC, 10)[0].html.startswith("Two men")


def test_a_global_voices_post_gets_a_topic_from_its_categories():
    assert news_feeds.topic_from(["Brazil", "Environment"]) == "environment"
    assert news_feeds.topic_from(["Citizen Media", "Technology"]) == "technology"
    assert news_feeds.topic_from(["Women & Gender", "Migration"]) == "society"
    assert news_feeds.topic_from(["Politics"]) == "world" and news_feeds.topic_from([]) == "world"
    assert all(t in news_feeds.TOPIC_IDS for s in news_feeds.SOURCES if s.topic for t in [s.topic])  # every fixed topic is a real one


def test_the_sources_say_which_may_be_read_in_full():
    kinds = {s.id: s.kind for s in news_feeds.SOURCES}
    assert kinds["gv"] == kinds["nasa"] == "full" and kinds["bbc"] == kinds["guardian"] == kinds["npr"] == "brief"
    assert news_feeds.SOURCE_NAMES["gv"].license == "CC BY 3.0" and "VOA" not in " ".join(s.name for s in news_feeds.SOURCES)


# ---- gathering ----

def feed_client(feeds: dict):
    def handler(request: httpx.Request):
        body = feeds.get(str(request.url))
        return httpx.Response(200, content=body) if body else httpx.Response(404)

    return httpx.Client(transport=httpx.MockTransport(handler))


SOURCES = [news_feeds.Source("gv", "Global Voices", "full", "https://x/gv", None, "CC BY 3.0", ""), news_feeds.Source("bbc", "BBC News", "brief", "https://x/bbc", "world", "", ""), news_feeds.Source("npr", "NPR", "brief", "https://x/missing", "world", "", "")]


def run_refresh(client):
    return news.refresh(client, SOURCES)


def test_refresh_keeps_a_full_article_with_its_paragraphs_and_a_brief_one_only_when_its_text_can_be_read(client, monkeypatch):
    monkeypatch.setattr(news, "get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m", news_fulltext=True))
    monkeypatch.setattr(news.news_fetch, "fetch", lambda url, title="", client=None: [])  # the papers' pages cannot be read here
    assert run_refresh(feed_client({"https://x/gv": GV.encode(), "https://x/bbc": BBC.encode()})) == 2  # the story and the storm
    with SessionLocal() as db:
        full = db.query(NewsArticle).filter_by(url="https://gv.example/a-story/").one()
        assert full.kind == "full" and full.topic == "environment" and full.source == "gv" and full.image_url == "https://img.example/a.jpg"
        assert full.body[0] == PARA and len(full.body) == 3 and full.words > 60 and full.minutes == 1 and full.level in news_text.LEVELS
        brief = db.query(NewsArticle).filter_by(url="https://bbc.example/s").one()
        assert brief.kind == "brief" and brief.body is None and brief.summary.startswith("Two men were killed") and brief.topic == "world"
        assert db.query(NewsArticle).filter_by(url="https://bbc.example/n").first() is None  # a summary of two words is not kept
        assert db.query(NewsArticle).filter_by(url="https://gv.example/old/").first() is None  # nor a post too short to read


def test_refresh_does_not_repeat_what_it_has_and_a_feed_that_fails_is_skipped(client):
    feeds = {"https://x/gv": GV.encode(), "https://x/bbc": BBC.encode()}
    assert run_refresh(feed_client(feeds)) == 1 and run_refresh(feed_client(feeds)) == 0  # only the full-text source is read (switch off); the missing one would be skipped anyway
    with SessionLocal() as db:
        assert db.query(NewsArticle).count() == 1


def test_old_articles_go_and_only_the_newest_are_kept(client, monkeypatch):
    with SessionLocal() as db:
        db.add(NewsArticle(url="https://old", source="bbc", kind="brief", topic="world", title="t", published_at=datetime.now(timezone.utc) - timedelta(days=30), summary="s", level="B1", vocab=[]))
        db.commit()
    run_refresh(feed_client({"https://x/gv": GV.encode()}))
    with SessionLocal() as db:
        assert db.query(NewsArticle).filter_by(url="https://old").first() is None
    with SessionLocal() as db:
        db.add(NewsArticle(url="https://newer", source="gv", kind="full", topic="world", title="t", published_at=datetime.now(timezone.utc), summary="s", body=["p"], level="B1", vocab=[]))
        db.commit()
    monkeypatch.setattr(news, "KEEP_MAX", 1)
    run_refresh(feed_client({"https://x/gv": GV.encode()}))
    with SessionLocal() as db:
        assert db.query(NewsArticle).count() == 1


def test_asking_for_news_starts_a_gathering_when_there_is_none_or_it_is_old(client, monkeypatch):
    started = []
    monkeypatch.setattr(news, "_spawn", lambda fn: started.append(fn))
    monkeypatch.setattr(news, "state", {"last": 0.0, "running": False, "added": 0, "error": ""})
    r = client.get("/api/news").json()
    assert r["items"] == [] and r["refreshing"] is True and len(started) == 1
    client.get("/api/news")
    assert len(started) == 1  # one is already going


def seed(client, n=3):
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        words = {w: VocabWord(word=w, pos="noun", level=lv, definition=f"meaning of {w}", example=f"We saw a {w}.") for w, lv in [("council", "B2"), ("river", "A2"), ("ambiguity", "C2"), ("treaty", "B2")]}
        db.add_all(words.values())
        db.commit()
        ids = {w: x.id for w, x in words.items()}
        for i, (topic, kind, level, minutes) in enumerate([("world", "full", "B2", 5), ("sport", "brief", "A2", 1), ("environment", "full", "C1", 9)][:n]):
            db.add(NewsArticle(url=f"https://a/{i}", source="gv" if kind == "full" else "bbc", kind=kind, topic=topic, title=f"Story {i}", published_at=now - timedelta(hours=i), summary=f"Summary {i}.",
                               body=[f"The council met by the river and the treaty was long. Council members said so. Treaty talks go on {i}."] if kind == "full" else None, level=level, minutes=minutes, words=900, vocab=[[ids["council"], 2], [ids["river"], 1], [ids["ambiguity"], 1], [ids["treaty"], 2]]))
        db.commit()
    return ids


def test_the_list_is_newest_first_with_level_minutes_and_the_new_words_for_this_learner(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    ids = seed(client)
    client.patch("/api/users/me", json={"settings": {"news_topics": []}})
    items = client.get("/api/news").json()["items"]
    assert [i["title"] for i in items] == ["Story 0", "Story 2"]  # Story 1 is only a headline and a summary: not listed
    first = items[0]
    assert (first["level"], first["minutes"], first["kind"], first["source_name"], first["topic"]) == ("B2", 5, "full", "Global Voices", "world") and first["translated"] is False
    assert isinstance(first["new_words"], int) and first["new_words"] >= 0
    assert ids["council"]


def test_the_list_follows_the_chosen_topics_and_can_be_filtered(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    seed(client)
    titles = lambda **p: [i["title"] for i in client.get("/api/news", params=p).json()["items"]]
    assert client.patch("/api/users/me", json={"settings": {"news_topics": ["sport", "environment", "sport"]}}).json()["settings"]["news_topics"] == ["sport", "environment"]
    assert titles() == ["Story 2"]  # the learner's topics by default (sport has only a headline)
    assert titles(topics="all") == ["Story 0", "Story 2"]
    assert titles(topics="world,junk") == ["Story 0"]
    assert titles(topics="all", levels="B2,C1") == ["Story 0", "Story 2"]
    assert titles(topics="all", max_minutes=5) == ["Story 0"]
    assert titles(topics="all", kind="brief") == [] and titles(topics="all", kind="full") == ["Story 0", "Story 2"]
    r = client.get("/api/news", params={"topics": "all", "limit": 1}).json()
    assert len(r["items"]) == 1 and r["more"] is True and [i["title"] for i in client.get("/api/news", params={"topics": "all", "limit": 1, "offset": 1}).json()["items"]] == ["Story 2"]
    assert client.get("/api/news", params={"kind": "other"}).status_code == 422


def test_topics_can_only_be_real_ones(client):
    assert client.patch("/api/users/me", json={"settings": {"news_topics": ["world", "nonsense"]}}).status_code == 422
    assert client.patch("/api/users/me", json={"settings": {"news_topics": "world"}}).status_code == 422
    t = client.get("/api/news/topics").json()
    assert [x["id"] for x in t["topics"]][:2] == ["world", "society"] and t["topics"][0]["vi"] == "Thế giới" and t["mine"] == []


def level_of(client):
    return client.get("/api/users/me").json()["level"]


def test_an_article_comes_with_its_paragraphs_credit_and_the_words_worth_adding(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    ids = seed(client)
    client.post("/api/placement", json={"answers": []})  # A1
    a = client.get("/api/news/1").json()
    assert a["paragraphs"][0].startswith("The council met") and a["license"] == "CC BY 3.0" and a["url"] == "https://a/0" and a["translation"] is None and a["translating"] is False
    assert a["source_name"] == "Global Voices"
    got = {w["word"]: w for w in a["suggested"]}
    assert set(got) == {"river"} or set(got) <= {"river", "council", "treaty"}  # a learner at A1 is offered A2 and B1 words
    for w in got.values():
        assert w["definition"] and w["example"] and w["forms"] and w["in_my_list"] is False and w["times"] >= 1
    assert client.get("/api/news/999").status_code == 404
    assert ids["river"]


def test_what_a_learner_has_or_knows_is_not_suggested_and_the_forms_found_in_the_text_are_given(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    ids = seed(client)
    client.patch("/api/users/me", json={"settings": {}})
    me = client.get("/api/users/me").json()["id"]
    import uuid

    with SessionLocal() as db:
        db.add(UserVocab(user_id=uuid.UUID(me), word_id=ids["council"]))
        db.add(KnownWord(user_id=uuid.UUID(me), word_id=ids["treaty"], created_at=datetime.now(timezone.utc)))
        db.commit()
    # make the learner B1 so the B2 words are the ones offered
    with SessionLocal() as db:
        from app.models import User

        db.query(User).filter(User.id == uuid.UUID(me)).update({"level": "B1"})
        db.commit()
    a = client.get("/api/news/1").json()
    assert [w["word"] for w in a["suggested"]] == []  # council is theirs, treaty is known, ambiguity is C2 (too far)
    with SessionLocal() as db:
        db.query(UserVocab).delete()
        db.query(KnownWord).delete()
        db.commit()
    a = client.get("/api/news/1").json()
    by = {w["word"]: w for w in a["suggested"]}
    assert set(by) == {"council", "treaty"} and by["council"]["forms"] == ["council"] and by["treaty"]["times"] == 2
    assert [w["word"] for w in a["suggested"]] == ["council", "treaty"]  # most used first, then the order of the dictionary


# ---- translating ----

class FakeGemini:
    calls = []
    models = []
    limits = []
    fail_models = set()
    bad_models = set()

    def __init__(self, key="", client=None):
        FakeGemini.timeout = getattr(client, "timeout", None)

    def chat(self, model, system, turns, max_tokens=300, as_json=False, temperature=0.8, timeout=None, retries=None):
        FakeGemini.models.append(model)
        FakeGemini.limits.append((model, timeout, retries))
        if model in FakeGemini.fail_models:
            raise GeminiError("busy")
        if model in FakeGemini.bad_models:
            return "not json at all"
        payload = json.loads(turns[0][1].split("\n\n", 1)[1])
        FakeGemini.calls.append(payload)
        if "paragraphs" in payload:
            return json.dumps({"paragraphs": [f"VI: {p[:20]}" for p in payload["paragraphs"]]})
        if "title" in payload:
            return json.dumps({"title": "VI " + payload["title"], "summary": "VI " + payload["summary"]})
        return json.dumps({"text": "VI " + payload["text"]})


@pytest.fixture()
def vi(monkeypatch):
    FakeGemini.calls, FakeGemini.models, FakeGemini.limits, FakeGemini.fail_models, FakeGemini.bad_models = [], [], [], set(), set()
    news._resting.clear()
    monkeypatch.setattr(news, "Gemini", FakeGemini)
    monkeypatch.setattr(news, "_spawn", lambda fn: fn())
    monkeypatch.setattr(news, "get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m"))
    monkeypatch.setattr("app.routers.news.get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m"))
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    news.errors.clear()


def test_an_article_is_translated_once_and_the_translation_is_shared(client, vi):
    seed(client)
    assert client.post("/api/news/1/translate").json() == {"translating": True, "done": False}
    a = client.get("/api/news/1").json()
    t = a["translation"]
    assert t["title"] == "VI Story 0" and t["summary"] == "VI Summary 0." and len(t["paragraphs"]) == 1 and t["paragraphs"][0].startswith("VI: The council met")
    n = len(FakeGemini.calls)
    assert client.post("/api/news/1/translate").json() == {"translating": False, "done": True} and len(FakeGemini.calls) == n  # not translated again
    client.headers["X-Device-Id"] = "another-learner-02"
    assert client.get("/api/news/1").json()["translation"]["title"] == "VI Story 0"  # everybody sees it
    assert client.get("/api/news", params={"topics": "all"}).json()["items"][0]["title_vi"] == "VI Story 0"


def test_a_brief_article_translates_only_its_title_and_summary(client, vi):
    seed(client)
    client.post("/api/news/2/translate")
    t = client.get("/api/news/2").json()["translation"]
    assert t["title"] == "VI Story 1" and t["paragraphs"] == [] and len(FakeGemini.calls) == 1


def test_a_chunk_that_comes_back_with_the_wrong_count_is_done_paragraph_by_paragraph(client, vi, monkeypatch):
    seed(client)
    with SessionLocal() as db:
        a = db.get(NewsArticle, 1)
        a.body = ["First paragraph of the story goes here.", "Second paragraph of the story goes here."]
        db.commit()
    real = FakeGemini.chat

    def short(self, model, system, turns, **kw):
        payload = json.loads(turns[0][1].split("\n\n", 1)[1])
        if "paragraphs" in payload:
            return json.dumps({"paragraphs": ["only one"]})
        return real(self, model, system, turns, **kw)

    monkeypatch.setattr(FakeGemini, "chat", short)
    client.post("/api/news/1/translate")
    assert client.get("/api/news/1").json()["translation"]["paragraphs"] == ["VI First paragraph of the story goes here.", "VI Second paragraph of the story goes here."]


def test_a_failed_translation_says_so_and_can_be_tried_again(client, vi, monkeypatch):
    seed(client)
    monkeypatch.setattr(FakeGemini, "chat", lambda self, *a, **kw: (_ for _ in ()).throw(news.GeminiError("Gemini answered 503")))
    client.post("/api/news/1/translate")
    a = client.get("/api/news/1").json()
    assert a["translation"] is None and a["translating"] is False and a["translation_error"] == "ai_failed"
    monkeypatch.undo()


def test_translating_needs_the_key_and_is_limited_per_learner(client, vi, monkeypatch):
    seed(client)
    monkeypatch.setattr("app.routers.news.get_settings", lambda: SimpleNamespace(gemini_api_key=None, analysis_model="m"))
    assert client.post("/api/news/1/translate").status_code == 503 and client.post("/api/news/99/translate").status_code == 404
    monkeypatch.setattr("app.routers.news.get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m"))
    from app.routers import news as router

    monkeypatch.setattr(router, "TRANSLATE_LIMIT", (1, 3600))
    router._hits.clear()
    assert client.post("/api/news/1/translate").status_code == 200
    assert client.post("/api/news/3/translate").status_code == 429
    router._hits.clear()


# ---- the whole article of a big paper (off unless NEWS_FULLTEXT is on) ----

PAGE = """<html><head><script type="application/ld+json">{"@type":"NewsArticle","headline":"x"}</script></head><body><nav><p>Menu items here for the site</p></nav>
<article><h1>Storm closes roads</h1><p>Get our breaking news email, free app or daily news podcast</p><p>ByAnna Reporter, correspondent</p><p>Updated 47 minutes ago</p>
<p>{p1}</p><figure><p>A caption that is not part of the story text at all</p></figure><p>{p2}</p><p>{p3}</p><p>Explore more on these topics</p><p>NPR does not offer or accept money for coverage or interviews.</p></article><footer><p>Copyright the paper all rights</p></footer></body></html>"""
BODY = [f"Heavy rain and strong winds hit the coast on Sunday night, closing roads across the region and cutting power to {n} homes." for n in ("ten thousand", "twenty thousand", "thirty thousand", "forty thousand", "fifty thousand")]
PAGE = PAGE.replace("{p1}", " ".join(BODY[:2])).replace("{p2}", " ".join(BODY[2:4])).replace("{p3}", BODY[4])


def test_the_article_is_the_text_of_the_page_without_the_headline_bylines_and_share_lines():
    from app.services import news_fetch

    paras = news_fetch.extract(PAGE, "Storm closes roads")
    assert len(paras) == 3 and paras[0].startswith("Heavy rain and strong winds") and paras[2] == BODY[4]
    assert not any(p.startswith(("Get our", "By", "Updated", "Explore", "NPR does", "Menu", "A caption")) for p in paras)


def test_the_text_of_structured_data_is_used_when_the_page_carries_it_and_a_short_page_gives_nothing():
    from app.services import news_fetch

    ld = '<script type="application/ld+json">' + json.dumps({"@graph": [{"@type": "NewsArticle", "articleBody": "\n".join(BODY)}]}) + "</script>"
    assert news_fetch.extract(ld + "<p>x</p>") == BODY
    assert news_fetch.extract("<article><p>Only a few words in this one.</p></article>") == []
    assert news_fetch.extract("<html>no article here</html>") == []


def test_only_the_papers_pages_are_read():
    from app.services import news_fetch

    assert all(news_fetch.allowed(u) for u in ("https://www.bbc.co.uk/news/articles/x", "https://www.theguardian.com/a/b", "https://www.npr.org/2026/x", "http://bbc.com/x"))
    assert not any(news_fetch.allowed(u) for u in ("https://evil.example/bbc.co.uk", "https://bbc.co.uk.evil.example/x", "file:///etc/passwd", "http://localhost/x", "http://169.254.169.254/", "https://notbbc.co.uk/x"))


def page_client(body, status=200, ctype="text/html; charset=utf-8"):
    return httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(status, content=body.encode(), headers={"content-type": ctype})))


def test_a_page_that_is_blocked_or_not_html_gives_nothing():
    from app.services import news_fetch

    assert news_fetch.fetch("https://www.bbc.co.uk/x", client=page_client(PAGE, 403)) == []
    assert news_fetch.fetch("https://www.bbc.co.uk/x", client=page_client(PAGE, ctype="application/json")) == []
    assert news_fetch.fetch("https://evil.example/x", client=page_client(PAGE)) == []
    assert len(news_fetch.fetch("https://www.bbc.co.uk/x", "Storm closes roads", client=page_client(PAGE))) == 3


@pytest.fixture()
def full(monkeypatch, vi):
    monkeypatch.setattr(news, "get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m", news_fulltext=True))
    monkeypatch.setattr("app.routers.news.get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="m", news_fulltext=True))
    monkeypatch.setattr(news.news_fetch, "fetch", lambda url, title="", client=None: list(BODY))
    news._no_full.clear()


def test_with_the_switch_off_a_big_papers_article_stays_a_summary(client, vi, monkeypatch):
    seed(client)
    monkeypatch.setattr(news.news_fetch, "fetch", lambda *a, **kw: pytest.fail("the page must not be read"))
    a = client.get("/api/news/2").json()
    assert a["has_body"] is False and a["paragraphs"] == [] and a["can_read_full"] is False


def test_with_the_switch_on_opening_one_reads_the_page_and_works_out_its_real_size(client, full):
    seed(client)
    assert [i["title"] for i in client.get("/api/news", params={"topics": "all"}).json()["items"]] == ["Story 0", "Story 2"]  # a headline-only article is not listed
    assert client.get("/api/news/2").json()["has_body"] is True
    a = client.get("/api/news/2").json()
    assert a["has_body"] is True and a["paragraphs"] == BODY and a["kind"] == "brief" and a["can_read_full"] is False
    assert a["words"] == sum(len(p.split()) for p in BODY) and a["minutes"] == 1 and a["level"] in news_text.LEVELS
    with SessionLocal() as db:
        assert db.get(NewsArticle, 2).full_at is not None
    assert [i["title"] for i in client.get("/api/news", params={"topics": "all"}).json()["items"]] == ["Story 0", "Story 1", "Story 2"]  # once its text is read it is listed


def test_a_page_that_cannot_be_read_is_not_asked_again_at_once_and_says_so(client, full, monkeypatch):
    seed(client)
    calls = []
    monkeypatch.setattr(news.news_fetch, "fetch", lambda *a, **kw: calls.append(1) or [])
    a = client.get("/api/news/2").json()
    assert a["has_body"] is False and a["can_read_full"] is True and a["paragraphs"] == []
    client.get("/api/news/2")
    assert len(calls) == 1  # not again for half an hour


def test_the_whole_text_is_translated_even_when_only_the_summary_was_before(client, full):
    seed(client)
    client.post("/api/news/2/translate")  # first the summary, before the text was read
    with SessionLocal() as db:
        a = db.get(NewsArticle, 2)
        assert a.translation["paragraphs"] == [] and a.body is None
    assert client.get("/api/news/2").json()["translation"] is None  # now the text is read: the old translation does not cover it
    assert client.post("/api/news/2/translate").json() == {"translating": True, "done": False}
    t = client.get("/api/news/2").json()["translation"]
    assert len(t["paragraphs"]) == len(BODY)
    assert client.post("/api/news/2/translate").json() == {"translating": False, "done": True}


def test_a_read_text_is_dropped_after_a_few_days_and_the_article_is_a_summary_again(client, full):
    seed(client)
    client.get("/api/news/2")
    client.post("/api/news/2/translate")
    with SessionLocal() as db:
        db.get(NewsArticle, 2).full_at = datetime.now(timezone.utc) - timedelta(days=news.news_fetch.FULL_DAYS + 1)
        db.commit()
        assert news.drop_old_bodies(db) == 1
        a = db.get(NewsArticle, 2)
        assert a.body is None and a.translation is None and a.full_at is None and a.words < 20


def chain(monkeypatch, models="best,middle,last", fast="quick"):
    monkeypatch.setattr(news, "get_settings", lambda: SimpleNamespace(gemini_api_key="k", analysis_model="small", news_models=models, news_fast_models=fast))


def test_news_is_translated_with_the_best_model_while_it_answers(client, vi, monkeypatch):
    chain(monkeypatch)
    seed(client)
    news.translate(1)  # ahead of time: the best models
    assert set(FakeGemini.models) == {"best"}
    assert client.get("/api/news/1").json()["translation"]["model"] == "best"
    assert FakeGemini.timeout.read >= 120  # a thinking model takes longer than a minute
    assert all(t == 45 and r == 0 for _m, t, r in FakeGemini.limits)  # the best is not waited for long nor retried: others are behind it


def test_when_the_best_model_fails_the_next_one_is_used_and_the_failed_one_is_left_alone_for_a_while(client, vi, monkeypatch):
    chain(monkeypatch)
    FakeGemini.fail_models = {"best"}
    seed(client)
    news.translate(1)  # ahead of time: the best models
    assert client.get("/api/news/1").json()["translation"]["model"] == "middle" and FakeGemini.models[0] == "best"
    FakeGemini.models.clear()
    news.translate(3)  # ahead of time: the best models  # the next article does not try the one that just failed
    assert "best" not in FakeGemini.models and client.get("/api/news/3").json()["translation"]["model"] == "middle"
    news._resting["best"] = 0  # its rest is over: it is tried again, first
    FakeGemini.fail_models = set()
    FakeGemini.models.clear()
    seed_extra = SessionLocal()
    seed_extra.query(NewsArticle).filter(NewsArticle.id == 1).update({"translation": None})
    seed_extra.commit()
    news.translate(1)  # ahead of time: the best models
    assert FakeGemini.models[0] == "best" and client.get("/api/news/1").json()["translation"]["model"] == "best"


def test_the_last_model_is_given_the_time_it_needs(client, vi, monkeypatch):
    chain(monkeypatch)
    FakeGemini.fail_models = {"best", "middle"}
    seed(client)
    news.translate(1)  # ahead of time: the best models
    assert client.get("/api/news/1").json()["translation"]["model"] == "last"
    assert [(m, t, r) for m, t, r in FakeGemini.limits if m == "last"][0][1:] == (None, None)  # no short limit: nothing is behind it


def test_when_every_model_is_resting_the_last_is_tried_and_when_it_fails_too_the_error_shows(client, vi, monkeypatch):
    chain(monkeypatch)
    seed(client)
    for m in ("best", "middle", "last"):
        news._resting[m] = 9e12
    news.translate(1)  # ahead of time: the best models
    assert set(FakeGemini.models) == {"last"}
    FakeGemini.fail_models = {"last"}
    news._resting["last"] = 9e12
    news.translate(3)  # ahead of time: the best models
    assert client.get("/api/news/3").json()["translation"] is None


def test_a_model_that_answers_badly_is_skipped_for_that_article_only(client, vi, monkeypatch):
    chain(monkeypatch)
    FakeGemini.bad_models = {"best"}
    seed(client)
    news.translate(1)  # ahead of time: the best models
    assert client.get("/api/news/1").json()["translation"]["model"] == "middle"
    assert "best" not in news._resting  # it answered: it is not resting, only this answer was no good


def test_without_a_list_of_models_the_analysis_model_is_used(client, vi, monkeypatch):
    chain(monkeypatch, models="")
    seed(client)
    news.translate(1)
    assert set(FakeGemini.models) == {"small"} and all(t is None for _m, t, _r in FakeGemini.limits)


def test_models_for_reads_a_comma_list(client):
    assert news.models_for(SimpleNamespace(news_models=" a , b ,,c ", analysis_model="z")) == ["a", "b", "c"]
    assert news.models_for(SimpleNamespace(news_models="", analysis_model="z")) == ["z"]


# ---- translating ahead of time ----

def test_every_one_of_the_newest_articles_is_translated_before_anybody_asks(client, vi):
    seed(client)
    assert news.pretranslate() == 3  # Story 0 and Story 2 with their text, and the headline-only Story 1: its title and summary
    for i, title in ((1, "VI Story 0"), (2, "VI Story 1"), (3, "VI Story 2")):
        assert client.get(f"/api/news/{i}").json()["translation"]["title"] == title
    n = len(FakeGemini.calls)
    assert news.pretranslate() == 0 and len(FakeGemini.calls) == n  # nothing left, nothing asked again


def test_the_light_check_of_what_is_left_to_translate_says_what_covers_says(client):
    """The check that runs every few minutes reads three small values per article, not the articles: it must reach the same verdict as `covers`."""
    seed(client)
    with SessionLocal() as db:
        arts = {a.id: a for a in db.query(NewsArticle).order_by(NewsArticle.id)}
        first, second, third = (arts[i] for i in sorted(arts)[:3])
        first.body, first.translation = ["a", "b"], {"title": "t", "summary": "s", "paragraphs": ["x", "y"]}  # whole
        second.body, second.translation = ["a", "b"], {"title": "t", "summary": "s", "paragraphs": ["x"]}  # a paragraph missing
        third.body, third.translation = None, {"title": "t", "summary": "s"}  # a summary only, and nothing else to translate
        db.commit()
        left = set(news.uncovered_ids(db))
        for a in db.query(NewsArticle):
            assert (a.id not in left) == news.covers(a), a.id
        assert second.id in left and first.id not in left and third.id not in left
        third.body = None  # a text that was dropped again: a JSON null, not an empty column
        first.translation = None
        db.commit()
        assert first.id in set(news.uncovered_ids(db))


def test_translating_ahead_stops_at_the_first_failure_and_respects_the_limit(client, vi, monkeypatch):
    monkeypatch.setattr(news, "PRETRANSLATE_WORKERS", 1)  # one at a time, so "the first" is one
    seed(client)
    FakeGemini.fail_models = {"m"}
    assert news.pretranslate() == 0
    assert len(FakeGemini.models) == 1  # one article tried, and it stopped there
    FakeGemini.fail_models, FakeGemini.models = set(), []
    assert news.pretranslate(limit=1) == 1
    assert client.get("/api/news/1").json()["translation"] is not None and client.get("/api/news/3").json()["translation"] is None


def test_without_a_key_nothing_is_translated_ahead(client, monkeypatch):
    seed(client)
    assert news.pretranslate() == 0


def test_asking_for_the_list_starts_translating_ahead_once_in_a_while(client, vi, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    monkeypatch.setattr(news, "_pre", {"last": 0.0, "running": False})
    seed(client)
    client.get("/api/news", params={"topics": "all"})
    assert client.get("/api/news/1").json()["translation"]["title"] == "VI Story 0"  # done by the time somebody opens it
    n = len(FakeGemini.calls)
    client.get("/api/news", params={"topics": "all"})  # not again within five minutes
    assert len(FakeGemini.calls) == n
    news._pre["last"] = 0.0
    assert news.ensure_translations(SessionLocal()) is False  # and nothing is left to do


def test_the_scheduler_translates_what_is_left_without_anybody_opening_the_list(client, vi, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    monkeypatch.setattr(news, "_pre", {"last": 0.0, "running": False})
    seed(client)
    news._catch_up()  # what the scheduler does every few minutes (and once when the server starts)
    assert all(client.get(f"/api/news/{i}").json()["translation"] for i in (1, 2, 3))


def test_the_default_news_models_are_gemini_3_8_then_3_6_then_3_5_then_3_1_and_the_other_tasks_keep_theirs():
    from app.config import Settings

    s = Settings(_env_file=None)  # the defaults, whatever the local settings file says
    assert news.models_for(s) == ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.1-flash-lite"]
    assert news.models_for(s, urgent=True) == ["gemini-3.1-flash-lite"]  # the fastest, for a reader who is waiting
    assert s.text_model == "anthropic/claude-haiku-5.5"
    assert s.analysis_model == "google/gemini-3.1-flash-lite"  # the pronunciation coach sends it recordings


# ---- a reader is waiting ----

def test_an_article_a_reader_opens_is_translated_at_once_with_the_fastest_model(client, vi, monkeypatch):
    chain(monkeypatch)
    seed(client)
    client.post("/api/news/1/translate")  # the reader pressed the translation
    t = client.get("/api/news/1").json()["translation"]
    assert t["model"] == "quick" and set(FakeGemini.models) == {"quick"}
    assert all(lim == [None, None] for _m, *lim in FakeGemini.limits)  # nothing else behind it: no short limit


def test_the_fast_models_are_a_list_too_and_the_analysis_model_stands_in_when_none(client, vi, monkeypatch):
    chain(monkeypatch, fast="fast1, fast2")
    FakeGemini.fail_models = {"fast1"}
    seed(client)
    client.post("/api/news/1/translate")
    assert client.get("/api/news/1").json()["translation"]["model"] == "fast2"
    news._resting.clear()
    chain(monkeypatch, fast="")
    FakeGemini.models.clear()
    client.post("/api/news/3/translate")
    assert set(FakeGemini.models) == {"small"}


def test_translating_ahead_uses_the_best_models_and_leaves_a_readers_job_alone(client, vi, monkeypatch):
    chain(monkeypatch)
    seed(client)
    news._translating.add(1)  # a reader has just asked for article 1
    assert news.pretranslate() == 2  # articles 2 and 3: article 1 is the reader's
    assert set(FakeGemini.models) == {"best"} and 1 in news._translating  # the reader's job was not let go of
    news._translating.discard(1)
    assert client.get("/api/news/3").json()["translation"]["model"] == "best"


def article_ids(client):
    with SessionLocal() as db:
        return {a.topic: a.id for a in db.query(NewsArticle).all()}


def test_topics_a_learner_keeps_opening_are_remembered_and_suggested(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    seed(client)
    ids = article_ids(client)
    liked = lambda: client.get("/api/news/topics").json()["liked"]
    assert liked() == []
    client.get(f"/api/news/{ids['world']}")
    assert liked() == []  # one opening is not a liking
    client.get(f"/api/news/{ids['world']}")
    for _ in range(3):
        client.get(f"/api/news/{ids['environment']}")
    assert liked() == [{"id": "environment", "opens": 3}, {"id": "world", "opens": 2}]  # the most opened first
    client.patch("/api/users/me", json={"settings": {"news_topics": ["environment"]}})
    assert liked() == [{"id": "world", "opens": 2}]  # a topic already chosen is not suggested again


def test_what_one_learner_opens_is_not_another_learners_liking(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    seed(client)
    ids = article_ids(client)
    for _ in range(3):
        client.get(f"/api/news/{ids['world']}")
    other = client.get("/api/news/topics", headers={"X-Device-Id": "another-device-0002"}).json()
    assert other["liked"] == [] and client.get("/api/news/topics").json()["liked"] == [{"id": "world", "opens": 3}]


def test_at_most_three_topics_are_suggested(client, monkeypatch):
    monkeypatch.setattr(news, "state", {"last": 9e12, "running": False, "added": 0, "error": ""})
    seed(client)
    now = datetime.now(timezone.utc)
    with SessionLocal() as db:
        for i, topic in enumerate(["society", "science", "space", "health"]):
            db.add(NewsArticle(url=f"https://b/{i}", source="gv", kind="full", topic=topic, title=f"T{i}", published_at=now, body=["Text."], level="B1", minutes=1, words=100, vocab=[]))
        db.commit()
    ids = article_ids(client)
    for topic in ("society", "science", "space", "health"):
        for _ in range(2):
            client.get(f"/api/news/{ids[topic]}")
    assert len(client.get("/api/news/topics").json()["liked"]) == 3
