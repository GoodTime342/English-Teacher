"""The teacher's replies in a practice conversation: Gemini when there is a key, a scripted teacher when not."""
from types import SimpleNamespace

import pytest

from app.routers import sessions
from app.services import chatbot
from app.services.openrouter import OpenRouterError

CAFE = {"title": "Ordering at a café", "goal": "Order a drink", "targets": ["would like", "refill"], "replies": ["What size would you like?", "Anything to eat?", "Anything else?"]}


def turns(*texts):
    return [{"role": "user" if i % 2 == 0 else "assistant", "text": t} for i, t in enumerate(texts)]


# ---- the scripted teacher ----

def test_it_walks_through_the_scenarios_own_lines_as_the_learner_speaks():
    m = turns("I'd like a coffee")
    assert chatbot.scripted(CAFE, m) == "What size would you like?"
    m = turns("I'd like a coffee", "What size would you like?", "A large one please")
    assert chatbot.scripted(CAFE, m) == "Anything to eat?"
    many = [{"role": "user", "text": f"answer {i}"} for i in range(6)]
    assert chatbot.scripted(CAFE, many) == "Anything else?"  # stays on the last line


def test_it_recognises_greetings_thanks_and_how_are_you():
    assert chatbot.scripted(CAFE, turns("Hello there")).startswith("Hello!")
    assert chatbot.scripted(CAFE, turns("A coffee please", "Sure", "Thank you so much")).startswith("You're welcome!")
    assert chatbot.scripted(CAFE, turns("How are you today?")).startswith("I'm doing well")


def test_it_asks_to_repeat_when_it_got_no_english():
    assert "say it again in English" in chatbot.scripted(CAFE, turns("???"))
    assert chatbot.scripted({"replies": []}, turns("I like tea")) in chatbot.GENERIC  # a scenario without lines


# ---- with Gemini ----

class FakeOpenRouter:
    last = {}

    def __init__(self, key):
        FakeOpenRouter.last["key"] = key

    def chat(self, model, system, turns, max_tokens=300, as_json=False, temperature=0.8):
        FakeOpenRouter.last.update(model=model, system=system, turns=turns, as_json=as_json)
        return "  Sure! Would you like it hot or iced?  "


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(chatbot, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(chatbot, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    FakeOpenRouter.last = {}


def test_gemini_plays_emma_at_the_learners_level_and_sees_the_conversation(with_openrouter):
    text, source = chatbot.reply(CAFE, "A2", [{"role": "assistant", "text": "Welcome!"}, {"role": "user", "text": "A coffee please"}])
    assert (text, source) == ("Sure! Would you like it hot or iced?", "llm")
    sys = FakeOpenRouter.last["system"]
    assert "Emma" in sys and "Ordering at a café" in sys and "refill" in sys and "A2" in sys and "simple words" in sys
    assert FakeOpenRouter.last["turns"] == [("user", "A coffee please")]  # a leading teacher line is dropped: it must start with the learner
    assert FakeOpenRouter.last["as_json"] is False


def test_the_model_only_sees_the_latest_turns(with_openrouter):
    many = [{"role": "user" if i % 2 == 0 else "assistant", "text": f"t{i}"} for i in range(61)]
    chatbot.reply(CAFE, "B1", many)
    assert len(FakeOpenRouter.last["turns"]) <= chatbot.HISTORY and FakeOpenRouter.last["turns"][-1] == ("user", "t60")


def test_a_failing_or_empty_answer_falls_back_to_the_scripted_teacher(monkeypatch):
    class Broken(FakeOpenRouter):
        def chat(self, *a, **kw):
            raise OpenRouterError("OpenRouter answered 429")

    monkeypatch.setattr(chatbot, "OpenRouter", Broken)
    monkeypatch.setattr(chatbot, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    assert chatbot.reply(CAFE, "B1", turns("A coffee")) == ("What size would you like?", "scripted")

    class Empty(FakeOpenRouter):
        def chat(self, *a, **kw):
            return "   "

    monkeypatch.setattr(chatbot, "OpenRouter", Empty)
    assert chatbot.reply(CAFE, "B1", turns("A coffee"))[1] == "scripted"


# ---- the endpoint ----

def start(client):
    return client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]


def test_the_endpoint_answers_with_a_reply_and_its_source(client):
    sid = start(client)
    r = client.post(f"/api/sessions/{sid}/reply", json={"messages": [{"role": "assistant", "text": "Hi!"}, {"role": "user", "text": "A coffee please"}]})
    assert r.status_code == 200 and r.json()["source"] == "scripted" and r.json()["reply"]  # no key in the tests


def test_the_endpoint_checks_the_session_and_the_input(client):
    sid = start(client)
    ok = {"messages": [{"role": "user", "text": "hello"}]}
    assert client.post("/api/sessions/00000000-0000-0000-0000-000000000000/reply", json=ok).status_code == 404
    assert client.post(f"/api/sessions/{sid}/reply", json={"messages": [{"role": "assistant", "text": "Hi"}]}).status_code == 422  # the learner speaks last
    assert client.post(f"/api/sessions/{sid}/reply", json={"messages": []}).status_code == 422
    assert client.post(f"/api/sessions/{sid}/reply", json={"messages": [{"role": "user", "text": "x" * 501}]}).status_code == 422
    client.headers["X-Device-Id"] = "someone-else-0002"
    assert client.post(f"/api/sessions/{sid}/reply", json=ok).status_code == 404  # not their session


def test_an_ended_session_gets_no_more_replies(client):
    sid = start(client)
    client.post(f"/api/sessions/{sid}/complete", json={"messages": [{"role": "user", "text": "hi"}], "seconds": 5})
    assert client.post(f"/api/sessions/{sid}/reply", json={"messages": [{"role": "user", "text": "hello"}]}).status_code == 409


def test_replies_are_limited_per_learner(client, monkeypatch):
    monkeypatch.setattr(sessions, "REPLY_LIMIT", (2, 3600))
    sessions._replies.clear()
    sid = start(client)
    body = {"messages": [{"role": "user", "text": "hello"}]}
    assert [client.post(f"/api/sessions/{sid}/reply", json=body).status_code for _ in range(3)] == [200, 200, 429]
    sessions._replies.clear()
