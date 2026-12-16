"""The status light: not set up, working, or failing."""
from types import SimpleNamespace

import httpx
import pytest

from app.services import openrouter, llm_status
from app.services.openrouter import OpenRouter


@pytest.fixture(autouse=True)
def fresh_state():
    openrouter.last_call.update(ok=None, at=0.0, detail="")
    yield
    openrouter.last_call.update(ok=None, at=0.0, detail="")


def settings(key):
    return lambda: SimpleNamespace(openrouter_api_key=key, analysis_model="m")


def stub(monkeypatch, status=200, calls=None):
    """Make every OpenRouter call answer `status` (and count them)."""
    def handler(request):
        if calls is not None:
            calls.append(1)
        return httpx.Response(status, json={"choices": [{"message": {"content": "ok"}}]} if status == 200 else {})

    real = OpenRouter.__init__
    monkeypatch.setattr(OpenRouter, "__init__", lambda self, key, client=None: real(self, key, httpx.Client(transport=httpx.MockTransport(handler))))


def test_no_key_is_not_configured_and_makes_no_call(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings(None))
    calls = []
    stub(monkeypatch, calls=calls)
    r = client.get("/api/llm/status").json()
    assert r == {"configured": False, "ok": False, "model": "m", "detail": "no_key"} and calls == []


def test_a_working_key_is_ok_after_one_probe_and_the_probe_is_not_repeated(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings("k"))
    calls = []
    stub(monkeypatch, calls=calls)
    assert client.get("/api/llm/status").json() == {"configured": True, "ok": True, "model": "m", "detail": ""}
    client.get("/api/llm/status")
    assert len(calls) == 1  # the second look reuses the outcome


def test_a_failing_key_says_why(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings("k"))
    stub(monkeypatch, status=403)
    r = client.get("/api/llm/status").json()
    assert r["configured"] is True and r["ok"] is False and r["detail"] == "OpenRouter answered 403"


def test_a_real_call_that_fails_turns_the_light_red_without_a_probe(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings("k"))
    calls = []
    stub(monkeypatch, status=503, calls=calls)
    with pytest.raises(openrouter.OpenRouterError):
        OpenRouter("k").chat("m", "s", [("user", "hi")])
    r = client.get("/api/llm/status").json()
    assert r["ok"] is False and r["detail"] == "OpenRouter answered 503" and len(calls) == 2  # the chat and its one retry; the light asked for no probe of its own


def test_an_old_outcome_is_probed_again(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings("k"))
    calls = []
    stub(monkeypatch, calls=calls)
    openrouter.last_call.update(ok=False, at=1.0, detail="OpenRouter answered 503")  # long ago
    assert client.get("/api/llm/status").json()["ok"] is True and len(calls) == 1


def test_the_key_never_appears_in_the_status(client, monkeypatch):
    monkeypatch.setattr(llm_status, "get_settings", settings("super-secret-key"))
    stub(monkeypatch, status=500)
    assert "super-secret-key" not in client.get("/api/llm/status").text
