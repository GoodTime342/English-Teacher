"""A CEFR level from Gemini for the words that have none: kept apart from the stored level, shown as an estimate."""
import json
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.services import ai_level, vocab_test


class FakeOpenRouter:
    calls: list = []
    answer = None

    def __init__(self, key):
        pass

    def generate(self, model, system, prompt, max_tokens=1200):
        data = json.loads(prompt)
        FakeOpenRouter.calls.append(data["words"])
        if callable(FakeOpenRouter.answer):
            return FakeOpenRouter.answer(data)
        return json.dumps({"items": [{"id": w["id"], "level": "B2"} for w in data["words"]]})


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(ai_level, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(ai_level, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", analysis_model="m"))
    FakeOpenRouter.calls, FakeOpenRouter.answer = [], None


def add(word, pos="noun", level="", vi="nghĩa", user_id=None, level_ai=None):
    with SessionLocal() as db:
        row = VocabWord(word=word, pos=pos, level=level, definition="", definition_vi=vi, example="", user_id=user_id, level_ai=level_ai)
        db.add(row)
        db.commit()
        return row.id


def test_only_shared_words_with_no_level_and_no_ai_level_are_waiting_the_commonest_first(client):
    rare, common = "zzrareword", vocab_test.ranked()[40]
    add(rare)
    add(common)
    add("zzrated", level="B1")
    add("zzdone", level_ai="A2")
    with SessionLocal() as db:
        words = [w.word for w in ai_level.pending(db)]
    assert words.index(common) < words.index(rare) and "zzrated" not in words and "zzdone" not in words


def test_the_levels_are_asked_with_the_part_of_speech_and_meaning_and_kept_in_their_own_column(client, with_openrouter):
    a, b = add("zzone", "verb", vi="làm một"), add("zztwo", "noun")
    FakeOpenRouter.answer = lambda data: json.dumps({"items": [{"id": data["words"][0]["id"], "level": "c1"}, {"id": data["words"][1]["id"], "level": "Z9"}, {"id": 999999, "level": "A1"}]})
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_([a, b])).order_by(VocabWord.id).all()
        assert ai_level.fill(db, rows) == 1  # a made-up level and an id nobody asked about are dropped
        got = {r.word: (r.level, r.level_ai) for r in db.query(VocabWord).filter(VocabWord.id.in_([a, b]))}
    assert got == {"zzone": ("", "C1"), "zztwo": ("", None)}  # the stored level stays empty
    sent = {w["word"]: w for w in FakeOpenRouter.calls[0]}
    assert sent["zzone"]["pos"] == "verb" and sent["zzone"]["vi"] == "làm một"


def test_words_go_in_batches_and_what_is_done_stays_done_when_a_call_fails(client, with_openrouter, monkeypatch):
    monkeypatch.setattr(ai_level, "BATCH", 2)
    ids = [add(f"zzbatch{i}") for i in range(5)]
    calls = {"n": 0}

    def answer(data):
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("OpenRouter answered 429")
        return json.dumps({"items": [{"id": w["id"], "level": "A2"} for w in data["words"]]})

    FakeOpenRouter.answer = answer
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_(ids)).order_by(VocabWord.id).all()
        with pytest.raises(RuntimeError):
            ai_level.fill(db, rows)
    with SessionLocal() as db:
        done = sorted(r.word for r in db.query(VocabWord).filter(VocabWord.id.in_(ids), VocabWord.level_ai == "A2"))
    assert done == ["zzbatch0", "zzbatch1"] and [len(c) for c in FakeOpenRouter.calls] == [2, 2]


def test_the_lookup_shows_the_ai_level_as_an_estimate_from_the_ai(client):
    add("zzsplendid", level_ai="C1")
    add("zzplain", level="A2", level_ai="C2")  # its own level wins
    items = {i["word"]: i for i in client.get("/api/vocab/dictionary", params={"q": "zz", "by_word": "true", "limit": 20}).json()["items"]}
    assert (items["zzsplendid"]["level"], items["zzsplendid"]["level_estimated"], items["zzsplendid"]["level_source"]) == ("C1", True, "ai")
    assert (items["zzplain"]["level"], items["zzplain"]["level_estimated"], items["zzplain"]["level_source"]) == ("A2", False, "")


def test_the_script_counts_and_rates(client, with_openrouter, monkeypatch, capsys):
    from scripts import fill_levels

    monkeypatch.setattr(fill_levels, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k"))
    add("zzscript1")
    add("zzscript2")
    assert fill_levels.main(["--dry-run"]) == 0
    assert "no level yet" in capsys.readouterr().out and FakeOpenRouter.calls == []
    assert fill_levels.main(["--limit", "2"]) == 0
    with SessionLocal() as db:
        assert sum(1 for r in db.query(VocabWord).filter(VocabWord.word.like("zzscript%")) if r.level_ai == "B2") <= 2
    assert "rated" in capsys.readouterr().out


def test_a_cut_off_or_untidy_answer_still_gives_the_words_it_reached():
    wanted = {1, 2, 3, 4}
    whole = '{"items": [{"id": 1, "level": "a1"}, {"id": 2, "level": "C2"}]}'
    assert ai_level.parse(whole, wanted) == {1: "A1", 2: "C2"}
    cut = '{"items": [{"id": 1, "level": "B1"}, {"id": 2, "level": "B2"}, {"id": 3, "lev'  # a model that ran out of tokens
    assert ai_level.parse(cut, wanted) == {1: "B1", 2: "B2"}
    untidy = 'Here you go:\n```json\n{"items": [{"id": 3, "level": "A2"}, {"level": "C1", "id": 4},]}\n```'
    assert ai_level.parse(untidy, wanted) == {3: "A2", 4: "C1"}
    assert ai_level.parse('{"items": [{"id": 9, "level": "A1"}, {"id": 1, "level": "Z9"}]}', wanted) == {}  # nobody asked about 9; Z9 is no level
    assert ai_level.parse("sorry, I cannot", wanted) == {}


def test_a_bad_answer_does_not_stop_the_run_and_the_words_stay_waiting(client, with_openrouter):
    ids = [add(f"zzbad{i}") for i in range(3)]
    FakeOpenRouter.answer = lambda data: "not json at all"
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_(ids)).all()
        assert ai_level.fill(db, rows) == 0
        assert {w.word for w in ai_level.pending(db)} >= {f"zzbad{i}" for i in range(3)}


def test_the_batch_size_is_the_default_200_and_can_be_changed_but_not_past_the_maximum(client, with_openrouter):
    ids = [add(f"zzsize{i}") for i in range(7)]
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_(ids)).order_by(VocabWord.id).all()
        assert ai_level.fill(db, rows) == 7 and [len(c) for c in FakeOpenRouter.calls] == [7]  # fewer than 200: one call
    ids = [add(f"zzmany{i}") for i in range(ai_level.MAX_BATCH + 5)]
    FakeOpenRouter.calls.clear()
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_(ids)).order_by(VocabWord.id).all()
        ai_level.fill(db, rows, batch=10_000)  # asking for more than the maximum gets the maximum
    assert [len(c) for c in FakeOpenRouter.calls] == [ai_level.MAX_BATCH, 5]
    assert ai_level.BATCH == 200


def test_parts_share_the_words_out_without_overlap():
    rows = list(range(10))
    parts = [ai_level.part_of(rows, f"{k}/3") for k in (1, 2, 3)]
    assert parts == [[0, 3, 6, 9], [1, 4, 7], [2, 5, 8]]
    assert sorted(x for p in parts for x in p) == rows and ai_level.part_of(rows, None) == rows and ai_level.part_of(rows, "1/1") == rows
    for bad in ("0/4", "5/4", "1/21", "a/b", "1", "1/0", "1/2/3"):
        with pytest.raises(ValueError):
            ai_level.part_of(rows, bad)


def test_the_script_takes_only_its_part(client, with_openrouter, monkeypatch, capsys):
    from scripts import fill_levels

    monkeypatch.setattr(fill_levels, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k"))
    for i in range(6):
        add(f"zzpart{i}")
    assert fill_levels.main(["--part", "2/3", "--limit", "100000"]) == 0
    with SessionLocal() as db:
        done = {r.word for r in db.query(VocabWord).filter(VocabWord.word.like("zzpart%"), VocabWord.level_ai.is_not(None))}
        left = {r.word for r in db.query(VocabWord).filter(VocabWord.word.like("zzpart%"), VocabWord.level_ai.is_(None))}
    assert len(done) == 2 and len(left) == 4 and not done & left
    assert fill_levels.main(["--part", "9/3"]) == 1 and "needs 1 <= K <= N" in capsys.readouterr().out
