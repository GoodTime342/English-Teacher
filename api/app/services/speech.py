"""Reads the assistant's answer aloud with Cartesia (a hosted voice), as a WAV the browser plays in an audio element.

Why not the browser's own voice: the browser removes the echo of its speakers from the microphone only for sound it plays
itself through an audio element, not for the system voice (speechSynthesis). With this the learner can talk over her without
headphones. The key goes in a header, never in the address. Without CARTESIA_API_KEY and CARTESIA_VOICE_ID nothing here runs
and the web page keeps using the browser's voice.
"""

from collections import OrderedDict

import httpx

URL = "https://api.cartesia.ai/tts/bytes"
VERSION = "2026-03-01"
SAMPLE_RATE = 24000
MAX_CHARS = 800  # an answer is short; a cap also keeps one call from costing much


class SpeechError(Exception):
    pass


def available(settings) -> bool:
    return bool(settings.cartesia_api_key and settings.cartesia_voice_id)


def body(text: str, settings, voice_id: str | None = None) -> dict:
    return {
        "model_id": settings.cartesia_model,
        "transcript": text[:MAX_CHARS],
        "voice": {"mode": "id", "id": voice_id or settings.cartesia_voice_id},
        "language": "en",
        "output_format": {"container": "wav", "encoding": "pcm_s16le", "sample_rate": SAMPLE_RATE},
    }


def synthesize(text: str, settings, client: httpx.Client | None = None) -> bytes:
    """The WAV of `text` read aloud. Raises SpeechError when it is not set up or Cartesia does not answer."""
    if not available(settings):
        raise SpeechError("not_set_up")
    if not text.strip():
        raise SpeechError("empty")
    try:
        r = (client or httpx.Client(timeout=20)).post(
            URL, json=body(text, settings), headers={"X-API-Key": settings.cartesia_api_key, "Cartesia-Version": VERSION}
        )
    except httpx.HTTPError as e:
        raise SpeechError("unreachable") from e
    if r.status_code != 200 or not r.content:
        raise SpeechError(f"cartesia_{r.status_code}")  # the status only: the body could repeat what was sent
    return r.content


# ---- words and short phrases, in one of four voices ----

GENDERS = ("female", "male")
ACCENTS = ("us", "uk")
WORD_MAX_CHARS = 200
_cache: "OrderedDict[tuple, bytes]" = OrderedDict()  # the same words are asked for over and over: each is paid for once
CACHE_SIZE = 400


def voice_for(settings, gender: str, accent: str) -> str | None:
    """The voice of one of the four choices: its own, else the general one."""
    return getattr(settings, f"cartesia_voice_{gender}_{accent}", None) or getattr(settings, "cartesia_voice_id", None) or None


def slots_available(settings) -> dict[str, bool]:
    """Which of the four choices can be read by a hosted voice, as `female-us` ... `male-uk`."""
    has_key = bool(getattr(settings, "cartesia_api_key", None))
    return {f"{g}-{a}": has_key and bool(voice_for(settings, g, a)) for g in GENDERS for a in ACCENTS}


def synthesize_word(text: str, gender: str, accent: str, settings, client: httpx.Client | None = None) -> bytes:
    """The WAV of a word or short phrase in the chosen voice. Raises SpeechError when that voice is not set up or Cartesia does not answer."""
    voice = voice_for(settings, gender, accent)
    if not getattr(settings, "cartesia_api_key", None) or not voice:
        raise SpeechError("not_set_up")
    text = text.strip()[:WORD_MAX_CHARS]
    if not text:
        raise SpeechError("empty")
    key = (text.lower(), voice)
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    try:
        r = (client or httpx.Client(timeout=20)).post(
            URL, json=body(text, settings, voice), headers={"X-API-Key": settings.cartesia_api_key, "Cartesia-Version": VERSION}
        )
    except httpx.HTTPError as e:
        raise SpeechError("unreachable") from e
    if r.status_code != 200 or not r.content:
        raise SpeechError(f"cartesia_{r.status_code}")
    _cache[key] = r.content
    while len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return r.content
