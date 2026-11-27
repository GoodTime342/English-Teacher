"""API keys an admin sets from the keys page (/env): stored encrypted, applied to the running settings.

- Only the names in EDITABLE can be set. Never DATABASE_URL, SECRETS_MASTER_KEY, ADMIN_EMAILS or the deploy hook: a wrong value there
  could lock everybody out, and the page must not be a way to read or change how admins are chosen.
- A stored value overrides the environment variable of the same name; clearing it brings the environment value back.
- Values are encrypted with SECRETS_MASTER_KEY (Fernet). Nothing here returns a value: the page learns only "set", the source and the
  last four characters (none for a short value), and nothing logs one.
"""
import logging
from datetime import datetime, timezone

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..config import Settings, get_settings
from ..models import AppSecret

log = logging.getLogger("talkwise.secrets")

# name (a Settings field) -> (group, label)
EDITABLE: dict[str, tuple[str, str]] = {
    "gemini_api_key": ("Gemini", "Gemini API key"),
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
    "brevo_api_key": ("Email", "Brevo API key"),
    "resend_api_key": ("Email", "Resend API key"),
    "smtp_password": ("Email", "SMTP password"),
}
MAX_VALUE = 2000
SHOW_LAST = 4
SHORTEST_WITH_LAST4 = 12  # a shorter value shows nothing of itself

_originals: dict[str, object] | None = None  # what the environment gave, to go back to when an override is cleared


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


def last4(value: str) -> str:
    return value[-SHOW_LAST:] if len(value) >= SHORTEST_WITH_LAST4 else ""


def apply_overrides(db: Session, settings: Settings | None = None) -> int:
    """Make the running settings match the database: a stored key replaces the environment's, a cleared one gives it back. Returns how many
    keys come from the database. Safe to call at any time and with no table yet (nothing changes)."""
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
    return applied


def status(db: Session) -> list[dict]:
    """Every editable key as the page shows it: whether it is set, where it comes from, and its last characters. Never a value."""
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
        })
    return out


def _field(name: str) -> str:
    field = name.strip().lower()
    if field not in EDITABLE:
        raise ValueError("unknown_key")
    return field


def set_many(db: Session, admin_ref: str, values: dict[str, str]) -> list[str]:
    """Store (encrypted) the given keys. Raises ValueError("unknown_key" | "empty_value" | "too_long" | "no_master_key")."""
    fernet = _fernet()
    if fernet is None:
        raise ValueError("no_master_key")
    clean: dict[str, str] = {}
    for name, value in values.items():
        field = _field(name)
        value = value.strip()
        if not value:
            raise ValueError("empty_value")
        if len(value) > MAX_VALUE or "\n" in value or "\r" in value:
            raise ValueError("too_long")
        clean[field] = value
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


def clear(db: Session, name: str) -> str:
    """Remove a stored key (the environment's value, if any, applies again). Returns the key's name."""
    field = _field(name)
    row = db.get(AppSecret, field)
    if row is not None:
        db.delete(row)
        db.flush()
    return field.upper()
