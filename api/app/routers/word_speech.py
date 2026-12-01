"""Words and short phrases read aloud by a hosted voice, in one of the four voices a learner can pick."""
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Query, Response

from ..config import get_settings
from ..deps import CurrentUser
from ..services import speech

router = APIRouter(prefix="/speech", tags=["speech"])

LIMIT = (600, 3600)  # words per learner per hour (the page also keeps what it has heard, so a repeated word costs nothing)
_hits: dict = defaultdict(deque)


@router.get("/voices")
def voices(user: CurrentUser):
    """Which of the four choices a hosted voice can read: `{"female-us": true, ...}`. All false when none is set up."""
    return speech.slots_available(get_settings())


@router.get("/word")
def word(
    user: CurrentUser,
    text: str = Query(min_length=1, max_length=speech.WORD_MAX_CHARS),
    gender: str = Query("female", pattern="^(female|male)$"),
    accent: str = Query("us", pattern="^(us|uk)$"),
):
    """The text read aloud, as a WAV. 503 `voice_not_set_up` when that voice is not set up (the page then uses the browser's)."""
    settings = get_settings()
    if not speech.slots_available(settings)[f"{gender}-{accent}"]:
        raise HTTPException(503, "voice_not_set_up")
    limit, window = LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    try:
        wav = speech.synthesize_word(text, gender, accent, settings)
    except speech.SpeechError as e:
        raise HTTPException(502, "voice_unavailable") from e
    return Response(content=wav, media_type="audio/wav", headers={"Cache-Control": "private, max-age=86400"})
