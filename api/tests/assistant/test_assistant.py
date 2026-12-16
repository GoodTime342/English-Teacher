"""The chatbot assistant (the round chat button): looks words up without a key, uses Gemini with one."""
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.routers import assistant as router
from app.services import assistant


def ask(client, *texts, role_first="user"):
    msgs = [{"role": "user" if i % 2 == 0 else "assistant", "text": t} for i, t in enumerate(texts)]
    return client.post("/api/assistant/chat", json={"messages": msgs})


@pytest.fixture()
def rude(client):
    with SessionLocal() as db:
        db.add(VocabWord(word="rudeword", pos="adjective", level="A2", definition="not polite", example="It is rude to shout."))
        db.add(VocabWord(word="rudeword", pos="noun", level="B1", definition="a rude person", example=""))
        db.add(VocabWord(word="nomeaning", pos="noun", level="B1", definition="", example=""))
        db.commit()


# ---- without a key ----

@pytest.mark.parametrize("text", ["what does rudeword mean", "What is rudeword?", "define rudeword", "meaning of rudeword", "what's the word rudeword mean?", "rudeword nghĩa là gì"])
def test_it_looks_a_word_up_in_the_app_dictionary(client, rude, text):
    r = ask(client, text).json()
    assert r["source"] == "scripted" and "not polite" in r["reply"] and "It is rude to shout." in r["reply"] and "a rude person" in r["reply"]


def test_a_word_it_does_not_have_says_so(client, rude):
    assert "do not have “zzzunknown”" in ask(client, "what does zzzunknown mean").json()["reply"]
    assert "do not have “nomeaning”" in ask(client, "what does nomeaning mean").json()["reply"]  # an entry without a meaning does not count


def test_it_answers_greetings_thanks_and_how_are_you(client):
    assert ask(client, "Hello!").json()["reply"].startswith("Hello! I'm Emma")
    assert ask(client, "hi", "x", "Thanks a lot").json()["reply"].startswith("You're welcome")
    assert "doing well" in ask(client, "how are you?").json()["reply"]


def test_anything_else_says_what_it_can_do_in_the_learners_language(client):
    assert "explain English words" in ask(client, "tell me a joke").json()["reply"]
    client.patch("/api/users/me", json={"settings": {"ui_lang": "Vietnamese"}})
    assert "giải thích từ tiếng Anh" in ask(client, "tell me a joke").json()["reply"]


# ---- with Gemini ----

class FakeOpenRouter:
    last = {}

    def __init__(self, key):
        FakeOpenRouter.last = {"key": key}

    def chat(self, model, system, turns, max_tokens=300, as_json=False, temperature=0.8):
        FakeOpenRouter.last.update(model=model, system=system, turns=turns, max_tokens=max_tokens)
        return " “Rude” means not polite. "


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(assistant, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(assistant, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))


def test_gemini_answers_as_emma_the_helper_at_the_learners_level(client, with_openrouter):
    r = ask(client, "what does rude mean").json()
    assert (r["reply"], r["source"]) == ("“Rude” means not polite.", "llm") and r["chat_id"]
    sys = FakeOpenRouter.last["system"]
    assert "Emma" in sys and "Parlavo" in sys and "plain text" in sys.lower()
    assert FakeOpenRouter.last["turns"] == [("user", "what does rude mean")]


def test_it_answers_in_the_language_the_learner_wrote(client, with_openrouter):
    ask(client, "what does rude mean")
    system = FakeOpenRouter.last["system"]
    assert "language of the learner's LAST message" in system
    assert "write the whole explanation in natural Vietnamese" in system and "each example on its own line in double quotes" in system  # Vietnamese in, Vietnamese explanation
    assert "answer only in simple English" in system and "no Vietnamese" in system  # English in, English out
    assert "do not know live information" in system  # no made-up weather
    assert "{" not in system  # every placeholder was filled


def test_the_interface_language_only_decides_when_the_language_is_unclear(client, with_openrouter):
    ask(client, "hmm")
    assert "answer in simple English" in FakeOpenRouter.last["system"]
    client.patch("/api/users/me", json={"settings": {"ui_lang": "Vietnamese"}})
    ask(client, "hmm")
    assert "answer in Vietnamese" in FakeOpenRouter.last["system"] and "cannot tell which language they use, answer in simple English" not in FakeOpenRouter.last["system"]


def test_a_failing_gemini_falls_back_to_the_scripted_assistant(client, monkeypatch, rude):
    class Broken(FakeOpenRouter):
        def chat(self, *a, **kw):
            raise RuntimeError("boom")

    monkeypatch.setattr(assistant, "OpenRouter", Broken)
    monkeypatch.setattr(assistant, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    r = ask(client, "what does rudeword mean").json()
    assert r["source"] == "scripted" and "not polite" in r["reply"]


# ---- the endpoint ----

def test_the_learner_must_speak_last_and_the_text_is_bounded(client):
    assert client.post("/api/assistant/chat", json={"messages": [{"role": "assistant", "text": "Hi"}]}).status_code == 422
    assert client.post("/api/assistant/chat", json={"messages": []}).status_code == 422
    assert client.post("/api/assistant/chat", json={"messages": [{"role": "user", "text": "x" * 501}]}).status_code == 422


def test_answers_are_limited_per_learner(client, monkeypatch):
    monkeypatch.setattr(router, "REPLY_LIMIT", (2, 3600))
    router._hits.clear()
    assert [ask(client, "hello").status_code for _ in range(3)] == [200, 200, 429]
    router._hits.clear()
