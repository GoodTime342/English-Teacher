"""A teacher's line read by the voice-cloning service (services/voice_clone.py, POST /api/teachers/{id}/speech), and the teachers' voices
on the admin page (routers/teacher_voices.py): uploaded to the bucket, recorded on the teacher's row."""
import base64
import io
import json
import wave
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import AdminAction, TeacherPersona
from app.routers import teacher_voices as voices_router
from app.routers import teachers as teachers_router
from app.services import storage as storage_mod
from app.services import voice_clone
from app.services.storage import MemoryStorage
from tests.admin.test_admin import boss  # noqa: F401  (makes the client an admin)

KEY, SECRET = "wk-test-not-real", "ws-test-not-real"
PCM = b"\x01\x00\x02\x00" * 100


def a_wav(seconds: float = 2.0, rate: int = 16000) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x00\x01" * int(seconds * rate))
    return out.getvalue()


@pytest.fixture(autouse=True)
def bucket():
    """A bucket in memory, with lan's clip in it; caches emptied."""
    store = MemoryStorage()
    store.put("voices/lan/abc.wav", b"RIFFlan", "audio/wav")
    storage_mod.set_storage(store)
    voice_clone._stored.cache_clear()
    voice_clone._file.cache_clear()
    yield store
    storage_mod.set_storage(False)


LAN = SimpleNamespace(id="lan", voice={"clone": {"key": "voices/lan/abc.wav", "type": "audio/wav", "size": 7, "text": "Xin chào."}, "other": {"x": 1}})
MINH = SimpleNamespace(id="minh", voice=None)


@pytest.fixture
def default_voice(tmp_path):
    p = tmp_path / "default.mp3"
    p.write_bytes(b"ID3default")
    return p


def settings(default=None, **kw):
    base = dict(tts_url="https://ws--voice-cloning-voicecloning-web.modal.run/", tts_modal_key=KEY, tts_modal_secret=SECRET, tts_api_key=None,
                tts_ref_audio=str(default) if default else None, tts_ref_text="Hello, I am your teacher.", model_connect_timeout_s=5.0, model_request_timeout_s=15.0)
    return SimpleNamespace(**{**base, **kw})


def service(lines, status=200, seen=None):
    def handler(request: httpx.Request):
        if seen is not None:
            seen.append(request)
        return httpx.Response(status, content="".join(json.dumps(m) + "\n" for m in lines).encode())
    return httpx.Client(transport=httpx.MockTransport(handler))


GOOD = [
    {"type": "meta", "sample_rate": 48000, "channels": 1, "format": "pcm_s16le"},
    {"type": "audio", "index": 0, "chunk": base64.b64encode(PCM[:200]).decode()},
    {"type": "audio", "index": 1, "chunk": base64.b64encode(PCM[200:]).decode()},
    {"type": "done", "total_chunks": 2},
]


def test_it_calls_clone_like_voiceagent_with_the_stored_clip(default_voice):
    seen = []
    wav = voice_clone.synthesize("Good morning!", settings(default_voice), LAN, service(GOOD, seen=seen))
    with wave.open(io.BytesIO(wav)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (48000, 1, 2)
        assert w.readframes(w.getnframes()) == PCM
    req = seen[0]
    assert str(req.url) == "https://ws--voice-cloning-voicecloning-web.modal.run/clone"
    assert req.headers["Modal-Key"] == KEY and req.headers["Modal-Secret"] == SECRET and "X-API-Key" not in req.headers
    sent = json.loads(req.content)
    assert base64.b64decode(sent["ref_audio_base64"]) == b"RIFFlan" and sent["prompt_text"] == "Xin chào."
    assert sent["text"] == "Good morning!" and sent["stream"] is True and sent["language"] == "auto"


def test_a_clip_without_its_words_is_sent_alone(default_voice):
    seen = []
    plain = SimpleNamespace(id="lan", voice={"clone": {"key": "voices/lan/abc.wav", "type": "audio/wav"}})
    voice_clone.synthesize("Hi", settings(default_voice), plain, service(GOOD, seen=seen))
    assert "prompt_text" not in json.loads(seen[0].content)  # not TTS_REF_TEXT: those are the default voice's words


def test_a_teacher_without_a_clip_uses_the_default_voice(default_voice):
    seen = []
    voice_clone.synthesize("Hi", settings(default_voice, tts_api_key="srv-key"), MINH, service(GOOD, seen=seen))
    sent = json.loads(seen[0].content)
    assert base64.b64decode(sent["ref_audio_base64"]) == b"ID3default" and sent["prompt_text"] == "Hello, I am your teacher."
    assert seen[0].headers["X-API-Key"] == "srv-key"


def test_which_voice_reads_a_teacher(default_voice, bucket):
    assert voice_clone.source(settings(default_voice), LAN) == "own" and voice_clone.source(settings(default_voice), MINH) == "default"
    assert voice_clone.source(settings(), MINH) == "none"
    assert not voice_clone.available(settings(default_voice, tts_url=""), LAN)
    assert not voice_clone.available(settings(), MINH) and voice_clone.available(settings(), LAN)
    storage_mod.set_storage(None)  # no bucket: an uploaded clip cannot be read
    assert voice_clone.source(settings(default_voice), LAN) == "default" and not voice_clone.available(settings(), LAN)


def test_a_clip_gone_from_the_bucket_is_an_error(bucket):
    bucket.delete("voices/lan/abc.wav")
    with pytest.raises(voice_clone.CloneError, match="clip_missing"):
        voice_clone.synthesize("Hi", settings(), LAN, service(GOOD))


def test_no_token_sends_no_proxy_headers():
    seen = []
    voice_clone.synthesize("Hi", settings(tts_modal_secret=None), LAN, service(GOOD, seen=seen))
    assert "Modal-Key" not in seen[0].headers and "Modal-Secret" not in seen[0].headers


@pytest.mark.parametrize("lines,status,code", [
    ([], 401, "clone_401"),
    ([{"type": "meta", "sample_rate": 48000}, {"type": "error", "error_code": "INFERENCE_ERROR", "message": "x"}], 200, "clone_INFERENCE_ERROR"),
    ([{"type": "meta", "sample_rate": 48000}, {"type": "audio", "index": 0, "chunk": base64.b64encode(PCM).decode()}], 200, "clone_dropped"),
    ([{"type": "done", "total_chunks": 0}], 200, "clone_silent"),
])
def test_failures_are_codes_that_do_not_repeat_the_answer(lines, status, code):
    with pytest.raises(voice_clone.CloneError) as e:
        voice_clone.synthesize("Hi", settings(), LAN, service(lines, status=status))
    assert str(e.value) == code


def test_a_sleeping_service_is_an_error():
    def slow(request):
        raise httpx.ReadTimeout("cold start")
    with pytest.raises(voice_clone.CloneError, match="unreachable"):
        voice_clone.synthesize("Hi", settings(), LAN, httpx.Client(transport=httpx.MockTransport(slow)))


@pytest.mark.parametrize("data,ctype,reason", [
    (a_wav(), "audio/wav", None),
    (b"ID3" + b"\x00" * 20_000, "audio/mpeg", None),
    (a_wav(), "text/plain", "clip_type"),
    (b"RIFF", "audio/wav", "clip_too_small"),
    (b"\x00" * 20_000, "audio/wav", "clip_unreadable"),
    (a_wav(0.5), "audio/wav", "clip_length"),
    (a_wav(31), "audio/wav", "clip_length"),
    (b"\x00" * (voice_clone.MAX_CLIP_BYTES + 1), "audio/mpeg", "clip_too_large"),
])
def test_what_a_clip_may_be(data, ctype, reason):
    assert voice_clone.check_clip(data, ctype) == reason


def test_setting_a_clip_keeps_the_other_voices():
    t = SimpleNamespace(id="lan", voice={"clone": {"key": "old"}, "other": {"x": 1}})
    assert voice_clone.set_clip(t, "new", "audio/wav", 10, "  ") == "old"
    assert t.voice["other"] == {"x": 1} and t.voice["clone"]["key"] == "new" and "text" not in t.voice["clone"]
    assert voice_clone.clear_clip(t) == "new" and t.voice == {"other": {"x": 1}}
    assert voice_clone.clear_clip(SimpleNamespace(voice={"clone": {"key": "k"}})) == "k"


# ---- the learner's endpoint ----

@pytest.fixture
def teachers(monkeypatch):
    cfg = get_settings()
    for k, v in dict(teacher_engine="english_tutor", english_tutor_url="https://tutor.example", english_tutor_api_key="k" * 64,
                     english_tutor_token_secret="s" * 64, tts_url="https://ws--voice-cloning-voicecloning-web.modal.run", tts_ref_audio=None).items():
        monkeypatch.setattr(cfg, k, v)
    with SessionLocal() as db:
        for tid, status in (("lan", "published"), ("minh", "published"), ("draft1", "draft")):
            db.merge(TeacherPersona(id=tid, name=tid.title(), gender="female", age_band="adult", personality="Kind.", address={}, switch_greeting="Chào {learner}.",
                                    fillers={}, status=status, voice=LAN.voice if tid == "lan" else None))
        db.commit()
    return cfg


def test_each_teacher_says_whether_it_has_a_voice(client, teachers, default_voice, monkeypatch):
    has = {t["id"]: t["has_voice"] for t in client.get("/api/teachers").json()["items"]}
    assert has["lan"] and not has["minh"] and "draft1" not in has
    monkeypatch.setattr(teachers, "tts_ref_audio", str(default_voice))
    assert all(t["has_voice"] for t in client.get("/api/teachers").json()["items"])


def test_the_endpoint_returns_the_teachers_line(client, teachers, monkeypatch):
    asked = []
    monkeypatch.setattr(teachers_router.voice_clone, "synthesize", lambda text, s, t, client=None: asked.append((text, t.id)) or b"RIFFok")
    r = client.post("/api/teachers/lan/speech", json={"text": "Good morning! How are you?"})
    assert r.status_code == 200 and r.content == b"RIFFok" and r.headers["content-type"] == "audio/wav"
    assert asked == [("Good morning! How are you?", "lan")]


def test_the_endpoint_refuses_what_it_cannot_read(client, teachers):
    assert client.post("/api/teachers/minh/speech", json={"text": "Hi"}).json()["detail"] == "voice_not_set_up"
    assert client.post("/api/teachers/draft1/speech", json={"text": "Hi"}).status_code == 404
    assert client.post("/api/teachers/nobody/speech", json={"text": "Hi"}).status_code == 404
    assert client.post("/api/teachers/lan/speech", json={"text": ""}).status_code == 422
    assert client.post("/api/teachers/lan/speech", json={"text": "x" * 801}).status_code == 422


def test_a_failing_service_hides_why_and_logs_it(client, teachers, monkeypatch, caplog):
    def fail(text, s, t, client=None):
        raise voice_clone.CloneError("clone_401")
    monkeypatch.setattr(teachers_router.voice_clone, "synthesize", fail)
    r = client.post("/api/teachers/lan/speech", json={"text": "Secret words"})
    assert r.status_code == 502 and r.json()["detail"] == "voice_unavailable" and "401" not in r.text
    assert "teacher=lan source=own reason=clone_401" in caplog.text and "Secret words" not in caplog.text


def test_an_hourly_allowance(client, teachers, monkeypatch):
    monkeypatch.setattr(teachers_router.voice_clone, "synthesize", lambda text, s, t, client=None: b"RIFFok")
    monkeypatch.setattr(teachers_router, "SPEECH_LIMIT", (2, 3600))
    teachers_router._speech_hits.clear()
    assert [client.post("/api/teachers/lan/speech", json={"text": "Hi"}).status_code for _ in range(3)] == [200, 200, 429]


# ---- the admin page ----

def test_only_an_admin_sees_the_voices(client, teachers):
    assert client.get("/api/admin/teachers").status_code in (401, 403)
    assert client.put("/api/admin/teachers/minh/voice", content=a_wav(), headers={"Content-Type": "audio/wav"}).status_code in (401, 403)


def test_the_list_says_which_voice_reads_each_teacher(client, teachers, boss):
    body = client.get("/api/admin/teachers").json()
    assert body["service"] and body["storage"] and not body["default_voice"]
    rows = {r["id"]: r for r in body["items"]}
    assert rows["lan"]["source"] == "own" and rows["lan"]["clip"]["text"] == "Xin chào." and "key" not in rows["lan"]["clip"]
    assert rows["minh"]["source"] == "none" and rows["minh"]["clip"] is None and rows["draft1"]["status"] == "draft"


def test_uploading_replacing_and_removing_a_voice(client, teachers, boss, bucket):
    clip = a_wav()
    r = client.put("/api/admin/teachers/minh/voice", params={"text": "Xin chào, mình là Minh."}, content=clip, headers={"Content-Type": "audio/wav"})
    assert r.status_code == 200 and r.json()["source"] == "own" and r.json()["clip"]["size"] == len(clip)
    with SessionLocal() as db:
        first = db.get(TeacherPersona, "minh").voice["clone"]
    assert first["key"].startswith("voices/minh/") and bucket.get(first["key"]) == clip and first["text"] == "Xin chào, mình là Minh."
    assert client.get("/api/admin/teachers/minh/voice").content == clip
    assert {t["id"]: t["has_voice"] for t in client.get("/api/teachers").json()["items"]}["minh"]  # at once: no deploy

    again = a_wav(3)
    client.put("/api/admin/teachers/minh/voice", content=again, headers={"Content-Type": "audio/wav"})
    with SessionLocal() as db:
        second = db.get(TeacherPersona, "minh").voice["clone"]
    assert second["key"] != first["key"] and bucket.get(first["key"]) is None and "text" not in second  # the old clip is deleted

    r = client.delete("/api/admin/teachers/minh/voice")
    assert r.json()["source"] == "none" and bucket.get(second["key"]) is None
    assert client.get("/api/admin/teachers/minh/voice").status_code == 404
    with SessionLocal() as db:
        acts = [a.action for a in db.scalars(select(AdminAction).where(AdminAction.target_ref == "minh")).all()]
    assert acts.count("voice_set") == 2 and acts.count("voice_clear") == 1


def test_an_upload_that_cannot_be_a_voice_is_refused(client, teachers, boss, bucket):
    put = lambda data, ctype: client.put("/api/admin/teachers/minh/voice", content=data, headers={"Content-Type": ctype})  # noqa: E731
    assert put(a_wav(), "text/plain").json()["detail"] == "clip_type"
    assert put(a_wav(40), "audio/wav").json()["detail"] == "clip_length"
    assert client.put("/api/admin/teachers/nobody/voice", content=a_wav(), headers={"Content-Type": "audio/wav"}).status_code == 404
    storage_mod.set_storage(None)
    assert put(a_wav(), "audio/wav").json()["detail"] == "storage_off"


def test_trying_a_voice_shows_the_admin_why_it_failed(client, teachers, boss, monkeypatch):
    monkeypatch.setattr(voices_router.voice_clone, "synthesize", lambda text, s, t, client=None: b"RIFFtry")
    r = client.post("/api/admin/teachers/lan/voice/try", json={})
    assert r.status_code == 200 and r.content == b"RIFFtry"

    def fail(text, s, t, client=None):
        raise voice_clone.CloneError("unreachable")
    monkeypatch.setattr(voices_router.voice_clone, "synthesize", fail)
    assert client.post("/api/admin/teachers/lan/voice/try", json={"text": "Hi"}).json()["detail"] == "unreachable"
    assert client.post("/api/admin/teachers/minh/voice/try", json={}).json()["detail"] == "voice_not_set_up"



# ---- the voice bot's clip ----

BOT_KEY = "vb-test-not-real"


def test_the_voice_bot_gets_a_teachers_clip_with_its_key(client, teachers, monkeypatch):
    monkeypatch.setattr(teachers, "voice_bot_api_key", BOT_KEY)
    r = client.get("/api/teachers/lan/clip", headers={"X-API-Key": BOT_KEY})
    assert r.status_code == 200 and r.content == b"RIFFlan" and r.headers["content-type"] == "audio/wav"
    assert client.get("/api/teachers/minh/clip", headers={"X-API-Key": BOT_KEY}).status_code == 204  # the bot's default voice
    assert client.get("/api/teachers/draft1/clip", headers={"X-API-Key": BOT_KEY}).status_code == 404
    assert client.get("/api/teachers/nobody/clip", headers={"X-API-Key": BOT_KEY}).status_code == 404


def test_the_clip_is_refused_without_the_bots_key(client, teachers, monkeypatch):
    assert client.get("/api/teachers/lan/clip", headers={"X-API-Key": BOT_KEY}).json()["detail"] == "voice_bot_off"
    monkeypatch.setattr(teachers, "voice_bot_api_key", BOT_KEY)
    assert client.get("/api/teachers/lan/clip").status_code == 401  # a signed-in learner's browser has no key
    assert client.get("/api/teachers/lan/clip", headers={"X-API-Key": "wrong"}).status_code == 401
