"""Keys and variables an admin sets from the keys page (/env): stored encrypted, applied to the running app.

Three kinds of name can be set:

- **keys** in EDITABLE: the API keys the app has code for (OpenRouter, R2, email ...). They replace the setting of the same name.
- **config** in CONFIG: plain settings (the AI model, a feature switch ...). The value is checked against the setting's type and
  replaces it, so changing a model needs no redeploy by hand.
- **variables**: any other name made of capitals, digits and underscores. It becomes an environment variable of the running app, for code
  that reads it by that name (it does nothing until some code does).

A setting that says where keys are sent (SENDS_KEYS: ENGLISH_TUTOR_URL, TTS_URL) may be changed only together with those keys, typed again.

What can never be set: every other setting of the app (DATABASE_URL, SECRETS_MASTER_KEY, ADMIN_EMAILS, other URLs that receive keys,
the testing switches ...: a new setting is refused until it is listed here on purpose) and the names that change how the process runs
(PATH, PYTHONPATH, LD_PRELOAD, proxies, certificates ...). A wrong value in those could lock everybody out or send keys elsewhere.

A stored value overrides the environment's; removing it brings the environment's value back. Values are encrypted with SECRETS_MASTER_KEY
(Fernet). The list never carries a value: it says only "set", the source and the last four characters (none for a short value). An admin
can ask to see the value in use of ONE key (reveal; a key that guards a URL never): that is limited (REVEAL_LIMIT per REVEAL_WINDOW_S per admin), written to the admin log by name and
never with the value, and nothing else here logs a value.
"""
import logging
import os
import re
from urllib.parse import urlparse
import threading
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from cryptography.fernet import Fernet, InvalidToken
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..models import AppSecret

log = logging.getLogger("talkwise.secrets")

# name (a Settings field) -> (group, label)
EDITABLE: dict[str, tuple[str, str]] = {
    "openrouter_api_key": ("OpenRouter", "OpenRouter API key"),
    "gemini_api_key": ("Gemini (news)", "Gemini API key"),
    "english_tutor_api_key": ("English Tutor", "English Tutor API key"),
    "english_tutor_token_secret": ("English Tutor", "Token signing secret"),
    "r2_account_id": ("Pictures (R2)", "Account ID"),
    "r2_access_key_id": ("Pictures (R2)", "Access key ID"),
    "r2_secret_access_key": ("Pictures (R2)", "Secret access key"),
    "r2_bucket": ("Pictures (R2)", "Bucket"),
    "r2_public_url": ("Pictures (R2)", "Public URL"),
    "google_client_id": ("Google sign-in", "Client ID"),
    "google_cse_api_key": ("Picture search", "Google search API key"),
    "google_cse_id": ("Picture search", "Google search engine ID"),
    "pixabay_api_key": ("Picture search", "Pixabay API key"),
    "pexels_api_key": ("Picture search", "Pexels API key"),
    "openverse_client_id": ("Picture search", "Openverse client ID"),
    "openverse_client_secret": ("Picture search", "Openverse client secret"),
    "cartesia_api_key": ("Voice (Cartesia)", "Cartesia API key"),
    "cartesia_voice_id": ("Voice (Cartesia)", "Voice ID"),
    "tts_modal_key": ("Teachers' voice (Modal)", "Modal proxy token key"),
    "tts_modal_secret": ("Teachers' voice (Modal)", "Modal proxy token secret"),
    "tts_api_key": ("Teachers' voice (Modal)", "Server API key"),
    "voice_bot_api_key": ("Teachers' voice (Modal)", "Voice bot key (VA_VOICE_API_KEY)"),
    "brevo_api_key": ("Email", "Brevo API key"),
    "resend_api_key": ("Email", "Resend API key"),
    "smtp_password": ("Email", "SMTP password"),
    "payos_client_id": ("Payments (PayOS)", "Client ID"),
    "payos_api_key": ("Payments (PayOS)", "API key"),
    "payos_checksum_key": ("Payments (PayOS)", "Checksum key"),
}
# Plain settings that may be changed (typed). A setting not listed here or above cannot be touched from the page.
CONFIG: frozenset[str] = frozenset({
    "analysis_model", "text_model", "news_models", "news_fast_models", "news_fulltext", "image_search", "word_image_sets",
    "email_provider", "email_from", "email_from_name", "email_signup", "teacher_engine", "english_tutor_default_persona",
    "english_tutor_url", "forwarded_hops", "app_timezone", "tts_url", "tts_ref_text",
})


def _is_zone(name: str) -> bool:
    try:
        ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return False
    return True


# A value of the right type that still makes no sense is refused too: a time zone that does not exist would count days in UTC without a
# word, and a FORWARDED_HOPS out of range would make every sign-in share one address (or let a caller pick his own).
CHECKS: dict[str, object] = {
    "forwarded_hops": lambda v: 0 <= v <= 10,
    "app_timezone": _is_zone,
}
# Settings that say WHERE keys are sent. Changing one needs those keys typed again in the same save: whoever knows them may point them
# anywhere, but a hijacked admin session (which does not know them) cannot redirect the keys already in use to a server of its own.
SENDS_KEYS: dict[str, tuple[str, ...]] = {
    "english_tutor_url": ("english_tutor_api_key", "english_tutor_token_secret"),
    "tts_url": ("tts_modal_key", "tts_modal_secret"),
}
# ... which only works if a hijacked admin session cannot LEARN those keys: so they are never shown (reveal), whatever else is. Otherwise it could read
# them, then save the URL of its own server together with them, and the keys would arrive there.
GUARDING_KEYS: frozenset[str] = frozenset(k for keys in SENDS_KEYS.values() for k in keys)
NAME = re.compile(r"[A-Z][A-Z0-9_]{1,63}")
# Names that change how the process runs, or that other services read: never set from the page.
BLOCKED_NAMES = frozenset({
    "PATH", "HOME", "USER", "SHELL", "LANG", "TZ", "TERM", "TMPDIR", "PORT", "HOST", "HOSTNAME", "PWD", "IFS", "ENV",
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSLKEYLOGFILE", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE",
})
BLOCKED_PREFIXES = ("LD_", "DYLD_", "PYTHON", "UV_", "PIP_", "UVICORN_", "RENDER", "RAILWAY", "PG", "DATABASE", "SECRETS_", "ADMIN_",
                    "COOKIE_", "CORS_", "GOOGLE_FAKE", "ALEMBIC", "SQLALCHEMY", "SSL_", "OPENSSL_", "REQUESTS_", "CURL_", "AWS_")
MAX_VALUE = 2000
REVEAL_LIMIT = 10  # values one admin may look at ...
REVEAL_WINDOW_S = 600  # ... in this many seconds
MAX_ADDED = 100  # variables and config added on top of the listed keys
SHOW_LAST = 4
SHORTEST_WITH_LAST4 = 12  # a shorter value shows nothing of itself

_originals: dict[str, object] | None = None  # what the environment gave the listed keys, to go back to when one is cleared
_added: dict[str, tuple[str, object]] = {}  # added name -> (kind, what it was before: a setting's value, or an environment variable or None)


_reveals: dict[str, list[float]] = {}  # admin ref -> when they last looked at a value
_reveals_lock = threading.Lock()


def _fernet() -> Fernet | None:
    key = get_settings().secrets_master_key
    if not key:
        return None
    try:
        return Fernet(key.encode())
    except ValueError:
        log.warning("SECRETS_MASTER_KEY is not a valid Fernet key; the keys page is read-only")
        return None


def enabled() -> bool:
    """Whether values can be stored (a valid master key is set)."""
    return _fernet() is not None


def _remember_originals(settings: Settings) -> None:
    global _originals
    if _originals is None:
        _originals = {name: getattr(settings, name, None) for name in EDITABLE}


def reset_for_tests() -> None:
    global _originals
    _originals = None
    _added.clear()
    _reveals.clear()


def last4(value: str) -> str:
    return value[-SHOW_LAST:] if len(value) >= SHORTEST_WITH_LAST4 else ""


def kind_of(name: str) -> tuple[str, str]:
    """(field, "key" | "config" | "env") for a name, or ValueError("bad_name" | "reserved_key").

    A listed key may be written in any case (openrouter_api_key); any other name must already be CAPITALS_DIGITS_UNDERSCORES."""
    name = name.strip()
    if name.lower() in EDITABLE:
        return name.lower(), "key"
    if not NAME.fullmatch(name):
        raise ValueError("bad_name")
    field = name.lower()
    if field in CONFIG:
        return field, "config"
    if field in Settings.model_fields or name in BLOCKED_NAMES or name.startswith(BLOCKED_PREFIXES):
        raise ValueError("reserved_key")
    return field, "env"


class Refused(ValueError):
    """A ValueError that also says which name was refused, so the page can point at it (never the value)."""

    def __init__(self, reason: str, name: str):
        super().__init__(reason)
        self.name = name


def _check_url(value: str) -> None:
    """A URL keys are sent to: https, or http only to this computer (local development)."""
    u = urlparse(value)
    local = u.hostname in ("localhost", "127.0.0.1")
    if not u.hostname or u.scheme not in ("https", "http") or (u.scheme == "http" and not local) or any(c.isspace() for c in value):
        raise ValueError("invalid_value")


def _coerce(field: str, value: str):
    try:
        typed = TypeAdapter(Settings.model_fields[field].annotation).validate_python(value)
    except ValidationError:
        raise ValueError("invalid_value") from None
    check = CHECKS.get(field)
    if check is not None and not check(typed):  # type: ignore[operator]
        raise ValueError("invalid_value")
    return typed


def _revert_added(settings: Settings, field: str) -> None:
    kind, before = _added.pop(field)
    if kind == "config":
        setattr(settings, field, before)
    elif before is None:
        os.environ.pop(field.upper(), None)
    else:
        os.environ[field.upper()] = before  # type: ignore[assignment]


def apply_overrides(db: Session, settings: Settings | None = None) -> int:
    """Make the running app match the database: a stored key, setting or variable replaces the environment's, a cleared one gives it back.
    Returns how many come from the database. Safe to call at any time and with no table yet (nothing changes)."""
    settings = settings or get_settings()
    _remember_originals(settings)
    fernet = _fernet()
    try:
        rows = {r.name: r for r in db.scalars(select(AppSecret)).all()}
    except SQLAlchemyError:
        db.rollback()
        return 0
    applied = 0
    for name in EDITABLE:
        row = rows.get(name)
        value = _originals.get(name)  # type: ignore[union-attr]
        if row is not None and fernet is not None:
            try:
                value = fernet.decrypt(row.ciphertext.encode()).decode()
                applied += 1
            except InvalidToken:
                log.warning("Stored key %s cannot be decrypted (wrong SECRETS_MASTER_KEY?); using the environment value", name)
        setattr(settings, name, value)

    extra = {n: r for n, r in rows.items() if n not in EDITABLE}
    for field in [f for f in _added if f not in extra]:
        _revert_added(settings, field)  # removed from the page: back to what it was
    for field, row in extra.items():
        if fernet is None:
            break
        try:
            value = fernet.decrypt(row.ciphertext.encode()).decode()
            _, kind = kind_of(field.upper())
        except InvalidToken:
            log.warning("Stored value %s cannot be decrypted (wrong SECRETS_MASTER_KEY?); ignored", field)
            continue
        except ValueError:
            log.warning("Stored value %s is not allowed (any more); ignored", field)
            continue
        if field not in _added:
            _added[field] = (kind, getattr(settings, field) if kind == "config" else os.environ.get(field.upper()))
        if kind == "config":
            try:
                setattr(settings, field, _coerce(field, value))
            except ValueError:
                log.warning("Stored value %s does not fit the setting's type; ignored", field)
                continue
        else:
            os.environ[field.upper()] = value
        applied += 1
    return applied


def status(db: Session) -> list[dict]:
    """Every listed key, then each added variable, as the page shows it: whether it is set, where it comes from and its last characters.
    Never a value."""
    settings = get_settings()
    _remember_originals(settings)
    rows = {r.name: r for r in db.scalars(select(AppSecret)).all()}
    out = []
    for name, (group, label) in EDITABLE.items():
        row = rows.get(name)
        from_env = bool(_originals.get(name))  # type: ignore[union-attr]
        out.append({
            "name": name.upper(),
            "group": group,
            "label": label,
            "set": row is not None or from_env,
            "source": "admin" if row is not None else "env" if from_env else "none",
            "last4": row.last4 if row is not None else "",
            "updated_at": row.updated_at.isoformat() if row is not None else None,
            "custom": False,
            "ignored": False,
            "revealable": name not in GUARDING_KEYS,
        })
    for name in sorted(n for n in rows if n not in EDITABLE):
        row = rows[name]
        out.append({
            "name": name.upper(), "group": "Added", "label": name.upper(), "set": True, "source": "admin",
            "last4": row.last4, "updated_at": row.updated_at.isoformat(), "custom": True, "revealable": True,
            "ignored": not _allowed(name),  # saved when it was allowed, refused since (e.g. it became a setting of the app): not applied
        })
    return out


def set_many(db: Session, admin_ref: str, values: dict[str, str]) -> list[str]:
    """Store (encrypted) the given values. Raises ValueError("no_master_key" | "bad_name" | "reserved_key" | "empty_value" | "too_long" | "bad_value" |
    "invalid_value" | "url_needs_keys" | "too_many"); a refusal about one name is a Refused, which carries it. All or nothing."""
    fernet = _fernet()
    if fernet is None:
        raise ValueError("no_master_key")
    clean: dict[str, str] = {}
    for name, value in values.items():
        try:
            field, kind = kind_of(name)
            value = value.strip()
            if not value:
                raise ValueError("empty_value")
            if len(value) > MAX_VALUE:
                raise ValueError("too_long")
            if "\n" in value or "\r" in value or "\x00" in value:
                raise ValueError("bad_value")
            if field in SENDS_KEYS:
                _check_url(value)
            if kind == "config":
                _coerce(field, value)  # refused now, not ignored at the next start
        except ValueError as e:
            raise Refused(str(e), name.strip().upper()[:64]) from None
        clean[field] = value
    settings = get_settings()
    for field, keys in SENDS_KEYS.items():
        moved = field in clean and clean[field].rstrip("/") != str(getattr(settings, field) or "").rstrip("/")
        if moved and not all(k in clean for k in keys):
            raise Refused("url_needs_keys", field.upper())
    stored = set(db.scalars(select(AppSecret.name)).all())
    added_after = len({f for f in stored | set(clean) if f not in EDITABLE})
    if added_after > MAX_ADDED:
        raise ValueError("too_many")
    now = datetime.now(timezone.utc)
    for field, value in clean.items():
        row = db.get(AppSecret, field)
        token = fernet.encrypt(value.encode()).decode()
        if row is None:
            db.add(AppSecret(name=field, ciphertext=token, last4=last4(value), updated_at=now, updated_by=admin_ref))
        else:
            row.ciphertext, row.last4, row.updated_at, row.updated_by = token, last4(value), now, admin_ref
    db.flush()
    return [f.upper() for f in clean]


def _allowed(field: str) -> bool:
    try:
        kind_of(field.upper())
    except ValueError:
        return False
    return True


def clear(db: Session, name: str) -> str:
    """Remove a stored value (the environment's, if any, applies again). Returns its name.

    A value saved when its name was allowed and refused since (it became a setting of the app, or a blocked name) can still be removed:
    it is not applied any more, and the page must not be left with a row it cannot get rid of."""
    try:
        field, _ = kind_of(name)
    except ValueError:
        upper = name.strip().upper()
        if not NAME.fullmatch(upper) or db.get(AppSecret, upper.lower()) is None:
            raise
        field = upper.lower()
    row = db.get(AppSecret, field)
    if row is not None:
        db.delete(row)
        db.flush()
    return field.upper()


def reveal_allowed(admin_ref: str) -> bool:
    """Count one look for this admin; False when they have used REVEAL_LIMIT in the last REVEAL_WINDOW_S seconds (failed looks count too)."""
    now = time.monotonic()
    with _reveals_lock:
        recent = [t for t in _reveals.get(admin_ref, []) if now - t < REVEAL_WINDOW_S]
        if len(recent) >= REVEAL_LIMIT:
            _reveals[admin_ref] = recent
            return False
        _reveals[admin_ref] = [*recent, now]
        return True


def reveal(db: Session, name: str) -> tuple[str, str]:
    """The value in use of a name, and where it comes from: ("...", "admin") when it was saved on the page, ("...", "env") when it comes from the
    server settings (Render's Environment; only for the listed keys, and only while nothing is saved on the page for it). Raises
    ValueError("bad_name" | "reserved_key" | "not_revealable" | "not_set" | "no_master_key" | "cannot_decrypt"). A key in GUARDING_KEYS is never
    returned, whatever its source: it protects where keys are sent."""
    field, _ = kind_of(name)
    if field in GUARDING_KEYS:
        raise ValueError("not_revealable")
    row = db.get(AppSecret, field)
    if row is None:
        _remember_originals(get_settings())
        original = (_originals or {}).get(field) if field in EDITABLE else None
        if not original:
            raise ValueError("not_set")
        return str(original), "env"
    fernet = _fernet()
    if fernet is None:
        raise ValueError("no_master_key")
    try:
        return fernet.decrypt(row.ciphertext.encode()).decode(), "admin"
    except InvalidToken:
        raise ValueError("cannot_decrypt") from None
