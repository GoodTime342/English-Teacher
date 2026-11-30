"""Giving the shared words a picture without anybody choosing: the scoring, the filler and its command."""
from datetime import datetime, timedelta, timezone
from io import BytesIO

import pytest
from PIL import Image

from app.db import SessionLocal
from app.models import UserVocab, VocabWord
from app.services import autofill, image_search
from app.services import storage as image_storage
from app.services.image_fetch import FetchError
from app.services.image_search import Candidate, SearchError
from app.services.picture_pick import MIN_AUTO_SCORE, eligible, is_adult, is_concrete, meaning_words, rank, score, stem, word_matches
from scripts import fill_images


def cand(title="", tags=(), license="by", width=1024, height=768, url="https://img.example.com/a.jpg", credit="credit"):
    return Candidate(url=url, thumb=url, title=title, page="https://p.example/1", credit=credit, width=width, height=height, tags=list(tags), license=license)


# ---- scoring ----

def test_stems_let_plurals_and_endings_meet():
    assert stem("running") == stem("run") == stem("runs") == "run"
    assert stem("birds") == stem("bird") and stem("batteries") == "battery"
    assert stem("races") == stem("race") == stem("racing")
    assert stem("sprinted") == "sprint" and stem("tree") == stem("trees")


def test_the_word_must_be_in_the_tags_or_the_title():
    assert word_matches(cand(tags=["penguin", "antarctica"]), "penguin") == (True, False)
    assert word_matches(cand(tags=["penguins"]), "penguin") == (True, False)  # plural
    assert word_matches(cand(title="Emperor Penguins at dusk"), "penguin") == (False, True)
    assert word_matches(cand(title="Penguinesque"), "penguin") == (False, False)  # only a whole word counts in a title
    assert word_matches(cand(tags=["ice", "cream"]), "ice cream") == (True, False)
    assert word_matches(cand(tags=["icecream"]), "ice cream") == (True, False)
    assert word_matches(cand(title="Vanilla ice cream cone"), "ice cream") == (False, True)
    assert word_matches(cand(tags=["dog"]), "penguin") == (False, False)


def test_scoring_prefers_the_word_in_the_tags_good_size_and_an_open_licence():
    best = cand(title="Penguin", tags=["penguin"], width=1000, height=800, license="cc0")
    assert score(best, "penguin", []) == 4 + 3 + 1 + 1 + 1
    assert score(cand(tags=["penguin"], width=200, height=900, license="by-nc"), "penguin", []) == 4  # small, odd shape, NC
    assert score(cand(tags=["penguin"], license="by-nd"), "penguin", []) == 4 + 1 + 1 - 3  # NoDerivatives counts against it
    assert score(cand(title="Penguin logo", tags=["penguin"]), "penguin", []) == 4 + 3 + 1 + 1 + 1 - 4  # a logo is not a photo of one
    assert score(cand(tags=["penguin", "antarctic", "bird"]), "penguin", ["antarctic", "birds", "cold"]) == 4 + 2 * 2 + 1 + 1 + 1  # up to two meaning words count


def test_rank_puts_the_best_first_and_keeps_the_searchs_order_for_ties():
    a, b, c = cand(url="https://a/1", tags=["x"]), cand(url="https://a/2", tags=["penguin"]), cand(url="https://a/3", tags=["x"])
    assert [x.url for _s, x in rank([a, b, c], "penguin")] == ["https://a/2", "https://a/1", "https://a/3"]


def test_a_result_is_used_automatically_only_when_it_is_good_enough():
    good = cand(title="Penguin group", tags=["penguin", "antarctica", "birds"], license="by-sa")
    assert eligible(good, score(good, "penguin", []), "penguin", "") is True
    # the word is not in it
    other = cand(title="Antarctica", tags=["ice", "snow"])
    assert eligible(other, score(other, "penguin", []), "penguin", "") is False
    # a licence that does not allow keeping a copy (NC, ND, or unknown)
    for lic in ("by-nc", "by-nd", "by-nc-sa", ""):
        c = cand(title="Penguin", tags=["penguin"], license=lic)
        assert eligible(c, 99, "penguin", "") is False, lic
    # too low a score
    weak = cand(title="penguin", tags=[], width=100, height=300, license="by")  # in the title only, small and tall
    assert score(weak, "penguin", []) < MIN_AUTO_SCORE and eligible(weak, score(weak, "penguin", []), "penguin", "") is False


def test_the_meaning_decides_between_the_race_and_the_phone_company():
    definition = "a quick run"
    assert meaning_words("sprint", definition) == ["quick", "run"]
    phone = cand(title="Sprint store", tags=["sprint", "phone", "retail"], license="by-sa")
    runner = cand(title="Sprint finish", tags=["sprint", "athletics", "running"], license="by-sa")
    assert eligible(phone, 9, "sprint", definition) is False  # says "sprint" but nothing of the meaning
    assert eligible(runner, 9, "sprint", definition) is True  # "running" meets "run"
    assert eligible(phone, 9, "sprint", "") is True  # no meaning to check: the word is all there is


# ---- the filler ----

class Provider:
    name = "fake"

    def __init__(self, results=None, error=None):
        self.results, self.error, self.calls = results or {}, error, []

    def search(self, query, count, safe_licenses=False):
        self.calls.append((query, count, safe_licenses))
        err = self.error(query) if callable(self.error) else self.error
        if err:
            raise SearchError(err)
        return self.results.get(query, [])


class Storage:
    def __init__(self):
        self.files = {}

    def put(self, key, data, content_type):
        self.files[key] = (data, content_type)


def shared(db, word, pos="noun", level="A1", definition="", **kw):
    w = VocabWord(word=word, pos=pos, level=level, definition=definition, example="", **kw)
    db.add(w)
    db.commit()
    return w.id


def good(word, **kw):
    return cand(title=word.title(), tags=[word], license="by-sa", credit=f"“{word}” by Ann, BY-SA 4.0, example.org", **kw)


def png(size=(900, 600)):
    out = BytesIO()
    Image.new("RGB", size, (30, 120, 200)).save(out, "PNG")
    return out.getvalue()


@pytest.fixture()
def env(client, monkeypatch):
    downloads = []

    def fake_download(url, **kw):
        downloads.append(url)
        if "bad" in url:
            raise FetchError("fetch_failed")
        return png()

    monkeypatch.setattr(autofill.image_fetch, "download", fake_download)
    with SessionLocal() as db:  # the seed's own words are not part of these tests
        db.query(UserVocab).delete()
        db.query(VocabWord).delete()
        db.commit()
    e = type("Env", (), {})()
    e.storage, e.downloads, e.logs = Storage(), downloads, []
    e.run = lambda provider, **kw: _run(e, provider, **kw)
    return e


def _run(e, provider, **kw):
    kw.setdefault("limit", 50)
    kw.setdefault("pause", 0)
    with SessionLocal() as db:
        return autofill.fill(db, provider, e.storage, log=e.logs.append, sleep=lambda s: None, **kw)


def row(word, pos="noun"):
    with SessionLocal() as db:
        return db.query(VocabWord).filter(VocabWord.word == word, VocabWord.pos == pos).one()


def test_a_word_gets_the_best_good_result_stored_under_the_shared_folder(env):
    with SessionLocal() as db:
        shared(db, "penguin")
    p = Provider({"penguin": [cand(title="Antarctica", tags=["ice"]), good("penguin", url="https://img.example.com/p.jpg")]})
    r = env.run(p)
    assert r.filled == ["penguin (noun)"] and env.downloads == ["https://img.example.com/p.jpg"]
    w = row("penguin")
    assert w.image_key.startswith("words/shared/") and w.image_key.endswith(".webp") and w.image_credit.startswith("“penguin” by Ann")
    data, ctype = env.storage.files[w.image_key]
    assert ctype == "image/webp" and Image.open(BytesIO(data)).format == "WEBP"
    assert p.calls == [("penguin", autofill.SEARCH_SIZE, True)]  # the word alone, asking for licences that allow keeping a copy


def test_it_does_the_words_learners_have_first_then_the_easy_levels(env):
    ids = {}
    with SessionLocal() as db:
        ids["c2"] = shared(db, "beaver", level="C2")
        ids["a1"] = shared(db, "horse", level="A1")
        ids["b1"] = shared(db, "kitchen", level="B1")
        ids["listed"] = shared(db, "penguin", level="C1")
        from app.models import User
        u = User(device_id="x" * 16, name="n")
        db.add(u)
        db.commit()
        db.add(UserVocab(user_id=u.id, word_id=ids["listed"]))
        db.commit()
    p = Provider({})
    env.run(p)
    assert [q for q, *_ in p.calls][:4] == ["penguin", "horse", "kitchen", "beaver"]


def test_only_things_you_can_photograph_without_a_picture_are_tried(env):
    with SessionLocal() as db:
        shared(db, "tree")  # a plant
        shared(db, "potato")  # food
        shared(db, "confession")  # an idea
        shared(db, "week")  # a stretch of time
        shared(db, "run", pos="verb")
        shared(db, "happy", pos="adjective")
        shared(db, "the", pos="determiner")
        shared(db, "near", pos="preposition")
        shared(db, "horse", image_key="words/shared/x.webp")
        shared(db, "dog", image_url="https://static.arasaac.org/pictograms/1/1_300.png")
        db.commit()
        from app.models import User
        u = User(device_id="y" * 16, name="n")
        db.add(u)
        db.commit()
        db.add(VocabWord(word="cup", pos="noun", level="A1", definition="", example="", user_id=u.id))
        db.commit()
    p = Provider({})
    r = env.run(p)
    assert sorted(q for q, *_ in p.calls) == ["potato", "tree"]  # not an idea, a verb, an adjective, a small word, a word with a picture, nor a learner's own word
    assert r.abstract == 2  # "confession" and "week" were passed over without a search
    assert row("confession").image_tried_at is None  # and are not marked: they are not a failure


def test_which_words_count_as_things():
    for w in ("penguin", "potato", "kitchen", "umbrella", "dish", "tree", "ice cream", "horse"):
        assert is_concrete(w, "noun"), w
    for w in ("confession", "awareness", "sprint", "week", "lawyer", "voice", "division"):
        assert not is_concrete(w, "noun"), w
    assert not is_concrete("run", "verb") and not is_concrete("happy", "adjective") and not is_concrete("zzzxyq", "noun")


def test_adult_pictures_are_never_used(env):
    bad = cand(title="Thigh", tags=["thigh", "leg", "sexy"], license="by-sa")
    assert is_adult(bad) and score(bad, "thigh", []) < 0 and eligible(bad, 99, "thigh", "") is False
    assert is_adult(cand(title="Nude beach")) and is_adult(cand(tags=["porn"])) and is_adult(cand(tags=["fuckable"]))
    for fine in (cand(title="Horse in a field", tags=["horse", "grass"]), cand(title="Sussex cocktail", tags=["essex", "middlesex", "dickens", "cockatoo"])):
        assert not is_adult(fine), fine.title  # whole words only


def test_a_word_with_no_good_match_is_left_alone_and_not_tried_again_for_90_days(env):
    with SessionLocal() as db:
        shared(db, "umbrella", definition="a lightweight handheld shelter against rain")
    junk = [cand(title="Rainy street", tags=["rain", "street"], license="by")]
    r = env.run(Provider({"umbrella": junk}))
    assert r.no_match == ["umbrella (noun)"] and r.filled == [] and env.storage.files == {}
    assert row("umbrella").image_key is None and row("umbrella").image_tried_at is not None
    assert any("no good match" in line for line in env.logs)
    p = Provider({})
    env.run(p)
    assert p.calls == []  # tried just now
    later = datetime.now(timezone.utc) + timedelta(days=91)
    p = Provider({})
    env.run(p, now=later)
    assert [q for q, *_ in p.calls] == ["umbrella"]  # a new try after 90 days


def test_the_next_good_result_is_tried_when_one_cannot_be_downloaded(env):
    with SessionLocal() as db:
        shared(db, "kitchen")
    p = Provider({"kitchen": [good("kitchen", url="https://img.example.com/bad1.jpg"), good("kitchen", url="https://img.example.com/ok.jpg")]})
    assert env.run(p).filled == ["kitchen (noun)"] and env.downloads == ["https://img.example.com/bad1.jpg", "https://img.example.com/ok.jpg"]
    with SessionLocal() as db:
        shared(db, "garden")
    p = Provider({"garden": [good("garden", url=f"https://img.example.com/bad{i}.jpg") for i in range(6)]})
    env.downloads.clear()
    r = env.run(p)
    assert r.unusable == ["garden (noun)"] and len(env.downloads) == autofill.TRIES_PER_WORD
    assert row("garden").image_key is None and row("garden").image_tried_at is not None


def test_it_stops_cleanly_when_the_allowance_is_used_up_and_does_not_mark_the_rest(env):
    with SessionLocal() as db:
        for w in ("horse", "kitchen", "potato"):
            shared(db, w)
    p = Provider({"horse": [good("horse")]}, error=lambda q: "search_quota" if q == "kitchen" else None)
    r = env.run(p)
    assert r.filled == ["horse (noun)"] and r.stopped == "quota" and r.remaining == 2
    assert row("kitchen").image_tried_at is None and row("potato").image_tried_at is None  # they wait for the next run
    assert any("allowance is used up" in line for line in env.logs)


def test_a_search_that_fails_is_retried_once_and_many_in_a_row_stop_the_run(env):
    with SessionLocal() as db:
        for w in ("horse", "dog", "cup", "bird", "kitchen", "potato", "umbrella", "penguin"):
            shared(db, w)
    seen = {}

    def flaky(q):
        seen[q] = seen.get(q, 0) + 1
        return "search_failed" if q == "bird" and seen[q] == 1 else None  # the first try of one word fails, the second works

    r = env.run(Provider({}, error=flaky))
    assert seen["bird"] == 2 and r.stopped == ""
    with SessionLocal() as db:
        db.query(VocabWord).update({VocabWord.image_tried_at: None})
        db.commit()
    p = Provider({}, error="search_failed")
    r = env.run(p)
    assert r.stopped == "failures" and r.filled == []
    assert len(p.calls) == autofill.MAX_SEARCH_FAILURES * 2  # each word was searched twice before counting as a failure


def test_the_limit_counts_searches_and_the_rest_stay_pending(env):
    with SessionLocal() as db:
        for w in ("horse", "dog", "cup", "bird", "kitchen"):
            shared(db, w)
    p = Provider({})
    r = env.run(p, limit=2)
    assert len(p.calls) == 2 and r.stopped == "limit" and r.remaining == 3
    assert r.no_match and len(r.no_match) == 2


def test_dry_run_shows_the_pick_and_changes_nothing(env):
    with SessionLocal() as db:
        shared(db, "penguin")
        shared(db, "umbrella")
    r = env.run(Provider({"penguin": [good("penguin")]}), dry_run=True)
    assert r.filled == ["penguin (noun)"] and r.no_match == ["umbrella (noun)"]
    assert env.downloads == [] and env.storage.files == {}
    assert row("penguin").image_key is None and row("umbrella").image_tried_at is None
    assert any(line.startswith("would use: penguin") for line in env.logs)


def test_one_word_and_learners_words_only(env):
    with SessionLocal() as db:
        shared(db, "penguin")
        shared(db, "kitchen")
    p = Provider({})
    env.run(p, word="Kitchen")
    assert [q for q, *_ in p.calls] == ["kitchen"]
    p = Provider({})
    env.run(p, listed_only=True)
    assert p.calls == []  # nobody has either word on a list


def test_running_again_finds_nothing_left_to_do(env):
    with SessionLocal() as db:
        shared(db, "penguin")
    p = Provider({"penguin": [good("penguin")]})
    assert env.run(p).filled == ["penguin (noun)"]
    p2 = Provider({"penguin": [good("penguin")]})
    r = env.run(p2)
    assert p2.calls == [] and r.filled == [] and r.remaining == 0


# ---- the command ----

def test_the_command_needs_a_bucket_and_a_search(client, capsys):
    assert fill_images.main([]) == 2
    assert "image bucket is not set up" in capsys.readouterr().out
    image_storage.set_storage(Storage())
    assert fill_images.main([]) == 2
    assert "Picture search is off" in capsys.readouterr().out


def test_the_command_runs_and_reports(client, capsys, monkeypatch):
    with SessionLocal() as db:
        db.query(UserVocab).delete()
        db.query(VocabWord).delete()
        db.commit()
        shared(db, "penguin")
        shared(db, "umbrella")
        shared(db, "confession")
    storage = Storage()
    image_storage.set_storage(storage)
    image_search.set_provider(Provider({"penguin": [good("penguin")]}))
    monkeypatch.setattr(autofill.image_fetch, "download", lambda url, **kw: png())
    monkeypatch.setattr(autofill.time, "sleep", lambda s: None)
    assert fill_images.main(["--limit", "10", "--pause", "0"]) == 0
    out = capsys.readouterr().out
    assert "1 words passed over" in out and "done: 1 filled, 1 with no good match, 0 that would not download; 0 words still wait" in out and "filled: penguin (noun)" in out
    assert len(storage.files) == 1


def test_without_wordnet_the_command_stops_and_says_so_instead_of_passing_every_word_over(client, capsys, monkeypatch):
    with SessionLocal() as db:
        shared(db, "penguin")
    image_storage.set_storage(Storage())
    image_search.set_provider(Provider({"penguin": [good("penguin")]}))
    monkeypatch.setattr(autofill, "wordnet_ready", lambda: False)
    with SessionLocal() as db, pytest.raises(autofill.WordNetMissing):
        autofill.fill(db, Provider({}), Storage(), limit=5, pause=0)
    assert fill_images.main(["--limit", "10", "--pause", "0"]) == 2
    assert "WordNet is not installed" in capsys.readouterr().out
    with SessionLocal() as db:  # a learner's own run does not need WordNet
        autofill.fill(db, Provider({}), Storage(), limit=5, pause=0, concrete_only=False, lenient=True)
