"""An example sentence from Gemini for the shared words that have none: only an empty example is ever filled."""
import json
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.services import ai_example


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
        return json.dumps({"items": [{"id": w["id"], "example": f"I like the {w['word']} very much."} for w in data["words"]]})


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(ai_example, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(ai_example, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    FakeOpenRouter.calls, FakeOpenRouter.answer = [], None


def add(word, example="", level="", user_id=None, pos="noun"):
    with SessionLocal() as db:
        row = VocabWord(word=word, pos=pos, level=level, definition="", definition_vi="nghĩa", example=example, user_id=user_id)
        db.add(row)
        db.commit()
        return row.id


def test_waiting_are_the_shared_words_without_an_example_those_with_a_level_first(client):
    add("zzplain")
    add("zzlevel", level="B1")
    add("zzhas", example="Already here.")
    with SessionLocal() as db:
        words = [w.word for w in ai_example.pending(db)]
    assert words.index("zzlevel") < words.index("zzplain") and "zzhas" not in words


def test_a_sentence_is_kept_only_when_it_uses_the_word_and_a_written_example_is_never_replaced(client, with_openrouter):
    a, b, c = add("zzbright", pos="adj"), add("zzother"), add("zzkept", example="Mine.")
    FakeOpenRouter.answer = lambda data: json.dumps({"items": [
        {"id": data["words"][0]["id"], "example": "The zzbrighter day began early."},  # an inflected form is fine
        {"id": data["words"][1]["id"], "example": "A sentence without it at all."},
        {"id": 999999, "example": "Nobody asked for zzbright."},
    ]})
    with SessionLocal() as db:
        rows = db.query(VocabWord).filter(VocabWord.id.in_([a, b, c])).order_by(VocabWord.id).all()
        assert ai_example.fill(db, rows) == 1
        got = {r.word: r.example for r in db.query(VocabWord).filter(VocabWord.id.in_([a, b, c]))}
    assert got == {"zzbright": "The zzbrighter day began early.", "zzother": "", "zzkept": "Mine."}
    assert [w["word"] for w in FakeOpenRouter.calls[0]] == ["zzbright", "zzother"]  # the word with an example is not sent


def test_a_cut_off_answer_still_gives_the_sentences_that_were_written():
    raw = '{"items": [{"id": 1, "example": "She wore a \\"red\\" coat today."}, {"id": 2, "example": "He likes to cook'
    assert ai_example.parse(raw, {1: "coat", 2: "cook"}) == {1: 'She wore a "red" coat today.'}


@pytest.mark.parametrize("word, text, ok", [("run", "I run every day.", True), ("run", "Nothing here.", False), ("a", "A.", False), ("ice cream", "We ate ice cream.", True)])
def test_usable(word, text, ok):
    assert ai_example.usable(word, text) is ok
