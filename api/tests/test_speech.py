"""The assistant's answer read aloud (services/speech.py, POST /api/assistant/speech)."""
from types import SimpleNamespace

import httpx
import pytest

from app.routers import assistant as router
from app.services import speech

KEY = "test-cartesia-key-not-real"


def settings(**kw):
    base = dict(cartesia_api_key=KEY, cartesia_voice_id="voice-123", cartesia_model="sonic-test")
    return SimpleNamespace(**{**base, **kw})


def fake_cartesia(status=200, content=b"RIFFwavdata", seen=None):
    def handler(request: httpx.Request):
        if seen is not None:
            seen.append(request)
        return httpx.Response(status, content=content)
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_it_asks_cartesia_for_a_wav_with_the_key_in_a_header():
    seen = []
    wav = speech.synthesize("Hello there", settings(), fake_cartesia(seen=seen))
    assert wav == b"RIFFwavdata"
    req = seen[0]
    assert req.headers["X-API-Key"] == KEY and KEY not in str(req.url)
    import json
    sent = json.loads(req.content)
    assert sent["voice"] == {"mode": "id", "id": "voice-123"} and sent["transcript"] == "Hello there"
    assert sent["output_format"]["container"] == "wav" and sent["model_id"] == "sonic-test"


def test_a_long_answer_is_cut():
    seen = []
    speech.synthesize("x" * 5000, settings(), fake_cartesia(seen=seen))
    import json
    assert len(json.loads(seen[0].content)["transcript"]) == speech.MAX_CHARS


@pytest.mark.parametrize("kw", [{"cartesia_api_key": None}, {"cartesia_voice_id": None}, {"cartesia_api_key": ""}])
def test_it_needs_both_the_key_and_the_voice(kw):
    assert not speech.available(settings(**kw))
    with pytest.raises(speech.SpeechError):
        speech.synthesize("Hello", settings(**kw), fake_cartesia())


def test_a_refusal_or_an_outage_is_an_error_that_does_not_repeat_the_answer():
    with pytest.raises(speech.SpeechError) as e:
        speech.synthesize("Hello", settings(), fake_cartesia(status=401, content=b"bad key " + KEY.encode()))
    assert str(e.value) == "cartesia_401" and KEY not in str(e.value)

    def boom(request):
        raise httpx.ConnectError("down")
    with pytest.raises(speech.SpeechError, match="unreachable"):
        speech.synthesize("Hello", settings(), httpx.Client(transport=httpx.MockTransport(boom)))


def test_the_endpoint_says_when_no_voice_is_set_up(client, monkeypatch):
    monkeypatch.setattr(router, "get_settings", lambda: settings(cartesia_api_key=None))
    r = client.post("/api/assistant/speech", json={"text": "Hello"})
    assert r.status_code == 503 and r.json()["detail"] == "voice_not_set_up"


def test_the_endpoint_returns_the_audio(client, monkeypatch):
    monkeypatch.setattr(router, "get_settings", lambda: settings())
    monkeypatch.setattr(router.speech, "synthesize", lambda text, s, client=None: b"RIFFok")
    r = client.post("/api/assistant/speech", json={"text": "Hello"})
    assert r.status_code == 200 and r.content == b"RIFFok" and r.headers["content-type"] == "audio/wav"
    assert r.headers["cache-control"] == "no-store"


def test_the_endpoint_hides_why_cartesia_failed(client, monkeypatch):
    monkeypatch.setattr(router, "get_settings", lambda: settings())
    def fail(text, s, client=None):
        raise speech.SpeechError("cartesia_401")
    monkeypatch.setattr(router.speech, "synthesize", fail)
    r = client.post("/api/assistant/speech", json={"text": "Hello"})
    assert r.status_code == 502 and r.json()["detail"] == "voice_unavailable" and "401" not in r.text


def test_the_endpoint_needs_text_and_a_signed_in_learner(client, monkeypatch):
    monkeypatch.setattr(router, "get_settings", lambda: settings())
    assert client.post("/api/assistant/speech", json={"text": ""}).status_code == 422
    assert client.post("/api/assistant/speech", json={"text": "x" * 801}).status_code == 422


def test_each_learner_has_an_hourly_allowance(client, monkeypatch):
    monkeypatch.setattr(router, "get_settings", lambda: settings())
    monkeypatch.setattr(router.speech, "synthesize", lambda text, s, client=None: b"RIFFok")
    monkeypatch.setattr(router, "SPEECH_LIMIT", (2, 3600))
    router._speech_hits.clear()
    assert [client.post("/api/assistant/speech", json={"text": "Hi"}).status_code for _ in range(3)] == [200, 200, 429]
