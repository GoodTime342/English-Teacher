"""The AI teacher service (English Tutor): opening a practice chat there, and the token the browser streams the teacher's replies with.

English Tutor keeps the conversation itself (its own rows in `sessions` and `messages`): this server only opens the session, signs a
short-lived token for the learner, and scores the session at the end from the stored messages. Turned on by TEACHER_ENGINE=english_tutor
(see config.py); a session English Tutor opened is recognised by its `snapshot`.
"""

import logging
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import jwt

from ..config import get_settings
from ..models import Session, User

log = logging.getLogger(__name__)

AUDIENCE = "english-tutor"  # the audience English Tutor checks (its own setting): only tokens made for it are accepted
TOKEN_MINUTES = 10  # the browser asks for a new one when it runs out (English Tutor refuses more than an hour)
OPEN_TIMEOUT = 15.0  # seconds; a cold English Tutor and database can take about 5 s to answer the first request


class EnglishTutorError(Exception):
    """English Tutor could not open the session (down, refused, or answered something unexpected)."""


def is_english_tutor(s: Session) -> bool:
    """Whether English Tutor opened this session (it writes the snapshot; the legacy teacher never does)."""
    return s.snapshot is not None


def open_session(user: User, scenario_id: str, persona_id: str | None = None) -> uuid.UUID:
    """Open a scenario chat for the learner in English Tutor with the teacher picked for it (none: the last one picked, else the default);
    English Tutor writes the session row. Raises EnglishTutorError."""
    cfg = get_settings()
    teacher = persona_id or user.persona_id or cfg.english_tutor_default_persona
    body = {"user_id": str(user.id), "persona_id": teacher, "mode": "scenario", "scenario_id": scenario_id}
    try:
        r = httpx.post(f"{cfg.english_tutor_url.rstrip('/')}/sessions", json=body, headers={"X-API-Key": cfg.english_tutor_api_key or ""}, timeout=OPEN_TIMEOUT)
    except httpx.HTTPError as e:
        raise EnglishTutorError(f"cannot reach English Tutor: {type(e).__name__}") from e
    if r.status_code != 201:
        raise EnglishTutorError(f"English Tutor answered {r.status_code}: {_error_code(r)}")
    try:
        return uuid.UUID(r.json()["session_id"])
    except (ValueError, KeyError, TypeError) as e:
        raise EnglishTutorError("English Tutor answered without a session id") from e


def connection(user: User, session_id: uuid.UUID, now: datetime | None = None) -> dict:
    """What the browser needs to talk to English Tutor for this session: its address and a token for this learner and session only."""
    cfg = get_settings()
    now = now or datetime.now(timezone.utc)
    expires = now + timedelta(minutes=TOKEN_MINUTES)
    claims = {"sub": str(user.id), "sid": str(session_id), "aud": AUDIENCE, "iat": int(now.timestamp()), "exp": int(expires.timestamp())}
    token = jwt.encode(claims, cfg.english_tutor_token_secret or "", algorithm="HS256")
    return {"url": cfg.english_tutor_url.rstrip("/"), "token": token, "expires_at": expires.isoformat()}


def _error_code(r: httpx.Response) -> str:
    """The error code from English Tutor's error body ({"error": {"code": ...}}), never the rest of it."""
    try:
        return str(r.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        return "unknown"
