"""A teacher's line read aloud by the voice-cloning service of Multilingual-TTS on Modal (POST /clone), as VoiceAgent-Engine calls it.

The service clones the voice of a reference clip sent with every request. A teacher's clip is uploaded on the admin page
(routers/teacher_voices.py): the file goes to the bucket (services/storage.py, R2) and the teacher's row keeps where it is, in
teacher_personas.voice["clone"] = {key, type, size, text, updated_at}. Changing a voice is an upload, never a deploy. A teacher without
one is read in the default voice, TTS_REF_AUDIO (with TTS_REF_TEXT), the same settings as VoiceAgent-Engine's; with neither, the page
reads the line with the browser's voice. The answer streams as NDJSON (meta, audio chunks of PCM16, done or error) and is returned as
one WAV.

This module only calls it from the server, so the Modal proxy token never reaches the browser. Waking the service is done from
Multilingual-TTS's console; a request to a sleeping one waits up to MODEL_REQUEST_TIMEOUT_S and fails, and the page then reads the
line with another voice.
"""

import base64
import io
import json
import uuid
import wave
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import httpx

from .storage import get_storage

VOICE = "clone"  # the entry of teacher_personas.voice this app owns; other entries (other engines' voices) are left alone
CLIP_TYPES = {"audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
              "audio/flac": "flac", "audio/x-flac": "flac", "audio/ogg": "ogg"}
MIN_CLIP_BYTES = 8_000  # well under a second of any of these: not a voice
MAX_CLIP_BYTES = 4_500_000  # the service refuses a clip over 6 MB of Base64
MAX_TEXT = 1000  # the words said in a clip of up to 30 seconds
CLONE_PATH = "/clone"
MAX_CHARS = 1500  # the service's limit for a streamed request
MAX_REF_BASE64 = 6 * 1024 * 1024


class CloneError(Exception):
    pass


# ---- where a teacher's voice is ----

def clip_of(teacher) -> dict | None:
    """The teacher's own uploaded clip ({key, type, size, text, updated_at}), or None."""
    entry = (getattr(teacher, "voice", None) or {}).get(VOICE)
    return entry if isinstance(entry, dict) and entry.get("key") else None


def default_clip(settings) -> Path | None:
    """The default voice (TTS_REF_AUDIO, a path relative to the api folder), when it is a file."""
    path = getattr(settings, "tts_ref_audio", None)
    return Path(path) if path and Path(path).is_file() else None


def source(settings, teacher) -> str:
    """Which voice reads this teacher: "own" (uploaded), "default" (TTS_REF_AUDIO) or "none"."""
    if clip_of(teacher) and get_storage() is not None:
        return "own"
    return "default" if default_clip(settings) else "none"


def available(settings, teacher) -> bool:
    return bool(getattr(settings, "tts_url", "")) and source(settings, teacher) != "none"


def new_key(teacher_id: str, content_type: str) -> str:
    """A fresh name for each upload, so a cached clip is never a stale one."""
    return f"voices/{teacher_id}/{uuid.uuid4().hex}.{CLIP_TYPES[content_type]}"


def set_clip(teacher, key: str, content_type: str, size: int, text: str | None) -> str | None:
    """Point the teacher at a new clip; returns the key of the one it replaces (to delete), if any."""
    old = clip_of(teacher)
    entry = {"key": key, "type": content_type, "size": size, "updated_at": datetime.now(timezone.utc).isoformat()}
    if text and text.strip():
        entry["text"] = text.strip()
    teacher.voice = {**(teacher.voice or {}), VOICE: entry}  # a new dict, so SQLAlchemy sees the change
    return old["key"] if old else None


def clear_clip(teacher) -> str | None:
    """Remove the teacher's own clip; returns its key (to delete), if there was one."""
    old = clip_of(teacher)
    if old:
        rest = {k: v for k, v in (teacher.voice or {}).items() if k != VOICE}
        teacher.voice = rest or None
    return old["key"] if old else None


def check_clip(data: bytes, content_type: str) -> str | None:
    """None when `data` can be a reference clip, else why not (clip_type, clip_too_small, clip_too_large, clip_unreadable)."""
    if content_type not in CLIP_TYPES:
        return "clip_type"
    if len(data) < MIN_CLIP_BYTES:
        return "clip_too_small"
    if len(data) > MAX_CLIP_BYTES:
        return "clip_too_large"
    if CLIP_TYPES[content_type] == "wav":
        try:
            with wave.open(io.BytesIO(data)) as w:
                seconds = w.getnframes() / float(w.getframerate())
        except (wave.Error, EOFError, ZeroDivisionError):
            return "clip_unreadable"
        if not 1 <= seconds <= 30:
            return "clip_length"
    return None


# ---- reading a line ----

@lru_cache(maxsize=64)
def _stored(key: str) -> str:
    """A stored clip as Base64, read from the bucket once (each upload has a new key, so this never goes stale)."""
    storage = get_storage()
    try:
        data = storage.get(key) if storage is not None else None
    except Exception as e:  # the bucket did not answer: the line is read with another voice, and the next press tries again
        raise CloneError("storage_unreachable") from e
    if not data:
        raise CloneError("clip_missing")
    return base64.b64encode(data).decode("ascii")


@lru_cache(maxsize=4)
def _file(path: str, mtime: float) -> str:
    return base64.b64encode(Path(path).read_bytes()).decode("ascii")


def _reference(settings, teacher) -> tuple[str, str | None]:
    """(clip as Base64, the words said in it or None) of the voice that reads this teacher."""
    own = clip_of(teacher) if get_storage() is not None else None
    if own:
        return _stored(own["key"]), (own.get("text") or None)
    path = default_clip(settings)
    if path is None:
        raise CloneError("not_set_up")
    return _file(str(path), path.stat().st_mtime), ((getattr(settings, "tts_ref_text", None) or "").strip() or None)


def _headers(settings) -> dict[str, str]:
    """Like VoiceAgent-Engine's ModelHttp: the Modal proxy token (both halves or none), and the service's own key if any."""
    h = {}
    if settings.tts_modal_key and settings.tts_modal_secret:
        h |= {"Modal-Key": settings.tts_modal_key, "Modal-Secret": settings.tts_modal_secret}
    if getattr(settings, "tts_api_key", None):
        h["X-API-Key"] = settings.tts_api_key
    return h


def _wav(pcm: bytes, rate: int) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return out.getvalue()


def synthesize(text: str, settings, teacher, client: httpx.Client | None = None) -> bytes:
    """The WAV of `text` read in the teacher's voice. Raises CloneError (its message is a code, never the service's answer)."""
    if not settings.tts_url:
        raise CloneError("not_set_up")
    text = text.strip()[:MAX_CHARS]
    if not text:
        raise CloneError("empty")
    ref, prompt = _reference(settings, teacher)
    if len(ref) > MAX_REF_BASE64:
        raise CloneError("clip_too_large")
    body = {"text": text, "ref_audio_base64": ref, "language": "auto", "stream": True}
    if prompt:
        body["prompt_text"] = prompt  # Ultimate Cloning: closer, and keeps the clip's language and accent too
    timeout = httpx.Timeout(settings.model_request_timeout_s, connect=settings.model_connect_timeout_s)
    http = client or httpx.Client(timeout=timeout)
    pcm, rate = bytearray(), 48000
    try:
        with http.stream("POST", settings.tts_url.rstrip("/") + CLONE_PATH, json=body, headers=_headers(settings), timeout=timeout) as r:
            if r.status_code != 200:
                raise CloneError(f"clone_{r.status_code}")
            for line in r.iter_lines():
                if not line.strip():
                    continue
                msg = json.loads(line)
                kind = msg.get("type")
                if kind == "meta":
                    rate = int(msg.get("sample_rate") or rate)
                elif kind == "audio":
                    pcm += base64.b64decode(msg["chunk"])
                elif kind == "error":
                    raise CloneError(f"clone_{msg.get('error_code') or 'error'}")
                elif kind == "done":
                    if not pcm:
                        raise CloneError("clone_silent")
                    return _wav(bytes(pcm), rate)
    except httpx.HTTPError as e:
        raise CloneError("unreachable") from e
    except (ValueError, KeyError) as e:
        raise CloneError("clone_bad_answer") from e
    raise CloneError("clone_dropped")  # the stream ended without "done"
