"""Words read aloud in one of four voices (services/speech.py synthesize_word, GET /api/speech/word and /voices)."""
import json
from types import SimpleNamespace

import httpx
import pytest

from app.services import speech

KEY = "test-cartesia-key-not-real"


def settings(**kw):
    base = dict(cartesia_api_key=KEY, cartesia_voice_id="general", cartesia_model="sonic-test",
                cartesia_voice_female_us="fus", cartesia_voice_female_uk="fuk", cartesia_voice_male_us=None, cartesia_voice_male_uk=None)
    return SimpleNamespace(**{**base, **kw})


def fake(seen):
    def handler(request: httpx.Request):
        seen.append(json.loads(request.content))
        return httpx.Response(200, content=b"RIFFword")
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_each_choice_uses_its_own_voice_else_the_general_one():
    s = settings()
    assert [speech.voice_for(s, g, a) for g in ("female", "male") for a in ("us", "uk")] == ["fus", "fuk", "general", "general"]
    assert speech.slots_available(s) == {"female-us": True, "female-uk": True, "male-us": True, "male-uk": True}


def test_nothing_is_available_without_the_key_or_any_voice():
    assert not any(speech.slots_available(settings(cartesia_api_key=None)).values())
    bare = settings(cartesia_voice_id=None)
    assert speech.slots_available(bare) == {"female-us": True, "female-uk": True, "male-us": False, "male-uk": False}


def test_a_word_is_read_in_the_chosen_voice_and_asked_for_once():
    speech._cache.clear()
    seen = []
    client = fake(seen)
    assert speech.synthesize_word("Serendipity", "female", "uk", settings(), client) == b"RIFFword"
    assert seen[0]["voice"] == {"mode": "id", "id": "fuk"}
    speech.synthesize_word("serendipity ", "female", "uk", settings(), client)
    assert len(seen) == 1  # the second one came from the cache
    speech.synthesize_word("serendipity", "female", "us", settings(), client)
    assert len(seen) == 2 and seen[1]["voice"]["id"] == "fus"


def test_a_voice_that_is_not_set_up_is_refused():
    with pytest.raises(speech.SpeechError):
        speech.synthesize_word("hello", "male", "us", settings(cartesia_voice_id=None), fake([]))


def test_the_endpoints_say_not_set_up_without_a_voice(client, monkeypatch):
    from app.routers import word_speech
    monkeypatch.setattr(word_speech, "get_settings", lambda: settings(cartesia_api_key=None))  # whatever this computer has set up
    assert not any(client.get("/api/speech/voices").json().values())
    assert client.get("/api/speech/word", params={"text": "hello"}).status_code == 503
    assert client.get("/api/speech/word", params={"text": "hello", "gender": "robot"}).status_code == 422
