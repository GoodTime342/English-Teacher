"""The Vietnamese meaning of a word: made the first time a shared word is looked up, kept, and optional."""

import json
import time
import uuid
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.services import openrouter as openrouter_mod, translate


class FakeOpenRouter:
    calls = []
    answer = None

    def __init__(self, key):
        pass

    def generate(self, model, system, prompt, max_tokens=1200):
        data = json.loads(prompt)
        FakeOpenRouter.calls.append(data["words"])
        if callable(FakeOpenRouter.answer):
            return FakeOpenRouter.answer(data)
        return json.dumps({"items": [{"id": w["id"], "vi": f"nghĩa của {w['word']}"} for w in data["words"]]})


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(translate, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(translate, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    translate._hits.clear()
    FakeOpenRouter.calls, FakeOpenRouter.answer = [], None


def search(client, q="ru"):
    return client.get("/api/vocab/dictionary", params={"q": q, "limit": 20}).json()


def seed_words(n=3):
    with SessionLocal() as db:
        for i in range(n):
            db.add(VocabWord(word=f"zzword{i}", pos="noun", level="A1", definition=f"english {i}", example="e"))
        db.commit()


def test_without_a_key_the_search_works_and_has_no_vietnamese(client):
    seed_words()
    items = search(client, "zzword")["items"]
    assert len(items) == 3 and all(w["definition_vi"] is None and w["definition"].startswith("english") for w in items)


def test_a_search_makes_the_vietnamese_meanings_once_in_one_call(client, with_openrouter):
    seed_words()
    items = search(client, "zzword")["items"]
    assert [w["definition_vi"] for w in items] == [f"nghĩa của zzword{i}" for i in range(3)]
    assert len(FakeOpenRouter.calls) == 1 and {w["word"] for w in FakeOpenRouter.calls[0]} == {"zzword0", "zzword1", "zzword2"}
    assert FakeOpenRouter.calls[0][0]["en"].startswith("english") and FakeOpenRouter.calls[0][0]["pos"] == "noun"
    assert search(client, "zzword")["items"][0]["definition_vi"] == "nghĩa của zzword0"
    assert len(FakeOpenRouter.calls) == 1  # kept: no second call
    client.headers["X-Device-Id"] = "another-device-02"  # and shared by all learners
    assert search(client, "zzword")["items"][1]["definition_vi"] == "nghĩa của zzword1" and len(FakeOpenRouter.calls) == 1


def test_only_words_still_lacking_one_are_sent(client, with_openrouter):
    seed_words()
    with SessionLocal() as db:
        db.query(VocabWord).filter_by(word="zzword0").one().definition_vi = "đã có"
        db.commit()
    items = {w["word"]: w for w in search(client, "zzword")["items"]}
    assert items["zzword0"]["definition_vi"] == "đã có"
    assert {w["word"] for w in FakeOpenRouter.calls[0]} == {"zzword1", "zzword2"}


def test_a_failing_model_leaves_the_search_working_and_tries_again_next_time(client, with_openrouter):
    seed_words(2)

    def boom(data):
        raise openrouter_mod.OpenRouterError("busy")

    FakeOpenRouter.answer = boom
    items = search(client, "zzword")["items"]
    assert len(items) == 2 and all(w["definition_vi"] is None for w in items)
    FakeOpenRouter.answer = None
    assert all(w["definition_vi"] for w in search(client, "zzword")["items"])


@pytest.mark.parametrize("bad", ["not json", "{}", '{"items": "x"}', '{"items": [{"id": 999, "vi": "x"}, {"vi": "no id"}, {"id": 1}]}'])
def test_a_bad_answer_is_ignored(client, with_openrouter, bad):
    seed_words(2)
    FakeOpenRouter.answer = lambda data: bad
    assert all(w["definition_vi"] is None for w in search(client, "zzword")["items"])


def test_an_answer_for_some_words_keeps_those(client, with_openrouter):
    seed_words(2)
    FakeOpenRouter.answer = lambda data: json.dumps({"items": [{"id": data["words"][0]["id"], "vi": '  "xin chào"  '}, {"id": data["words"][1]["id"], "vi": "x" * 500}]})
    items = search(client, "zzword")["items"]
    assert items[0]["definition_vi"] == "xin chào" and items[1]["definition_vi"] is None  # trimmed; a rambling answer is not kept


def test_batches_of_25_and_the_hourly_limit(client, with_openrouter):
    seed_words(30)
    search(client, "zzword")  # 20 per page
    assert [len(c) for c in FakeOpenRouter.calls] == [20]
    # a learner over the limit gets English only, and the search still works
    translate._hits.clear()
    me = uuid.UUID(client.get("/api/users/me").json()["id"])
    for _ in range(translate.HOURLY[0]):
        translate._hits[me].append(time.monotonic())
    before = len(FakeOpenRouter.calls)
    items = client.get("/api/vocab/dictionary", params={"q": "zzword", "limit": 50, "offset": 20}).json()["items"]
    assert len(items) == 10 and all(w["definition_vi"] is None for w in items) and len(FakeOpenRouter.calls) == before


def test_a_learners_own_words_are_never_translated(client, with_openrouter):
    with SessionLocal() as db:
        from app.models import User

        client.get("/api/users/me")
        u = db.query(User).filter_by(device_id="test-device-0001").one()
        db.add(VocabWord(word="zzmine", pos="noun", level="A1", definition="my own", user_id=u.id))
        db.commit()
        row = db.query(VocabWord).filter_by(word="zzmine").one()
        assert translate.fill(db, [row]) == 0 and FakeOpenRouter.calls == []


def test_vocab_list_carries_the_vietnamese_meaning_too(client, with_openrouter):
    seed_words(1)
    w = search(client, "zzword")["items"][0]
    client.post(f"/api/vocab/dictionary/{w['id']}")
    mine = [x for x in client.get("/api/vocab").json()["words"] if x["word"] == "zzword0"][0]
    assert mine["definition_vi"] == "nghĩa của zzword0"


def test_the_script_reports_what_is_left(client, capsys, monkeypatch):
    from scripts import translate_definitions

    seed_words(2)
    assert translate_definitions.main(["--dry-run", "--level", "A1"]) == 0
    assert "shared words have no Vietnamese meaning yet" in capsys.readouterr().out
    assert translate_definitions.main([]) == 1  # no key
