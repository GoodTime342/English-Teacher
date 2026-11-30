"""The links sent by email: make one, check and use one. Only the hash of a token is stored, a token works once, and it is only good for the
address it was sent to."""
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select

from ..models import EmailToken, User
from .auth import hash_token

LIFETIME = {"verify": timedelta(hours=24), "reset": timedelta(hours=1)}  # long enough to find the mail the next day, short enough that an old link is not lying around; a new one can always be asked for
PER_HOUR = 5  # messages of one kind to one account in an hour


class TooMany(Exception):
    """Too many messages were asked for lately."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def issue(db, user: User, purpose: str, email: str) -> str:
    """A new token for the user and address (the ones before it stop working). Raises TooMany after PER_HOUR in an hour. Returns the token to put in the link."""
    now = _now()
    recent = db.scalars(select(EmailToken).where(EmailToken.user_id == user.id, EmailToken.purpose == purpose, EmailToken.created_at > now - timedelta(hours=1))).all()
    if len(recent) >= PER_HOUR:
        raise TooMany()
    for old in db.scalars(select(EmailToken).where(EmailToken.user_id == user.id, EmailToken.purpose == purpose, EmailToken.used_at.is_(None))).all():
        old.used_at = now  # the one before stops working (and still counts toward the hourly limit)
    db.execute(delete(EmailToken).where(EmailToken.expires_at < now - timedelta(days=7)).execution_options(synchronize_session=False))  # tidy up
    token = secrets.token_urlsafe(32)
    db.add(EmailToken(user_id=user.id, purpose=purpose, token_hash=hash_token(token), email=email, created_at=now, expires_at=now + LIFETIME[purpose]))
    db.commit()
    return token


def consume(db, token: str, purpose: str) -> tuple[User, EmailToken] | None:
    """The user a token belongs to, and the token marked as used; None when it is unknown, used, expired, of another kind, or for an address the
    account no longer has."""
    row = db.scalar(select(EmailToken).where(EmailToken.token_hash == hash_token(token or "")))
    if row is None or row.purpose != purpose or row.used_at is not None or _aware(row.expires_at) < _now():
        return None
    user = db.get(User, row.user_id)
    if user is None or user.email_key != row.email:
        return None
    row.used_at = _now()
    return user, row


def peek(db, token: str, purpose: str) -> bool:
    """Would the token work (nothing is changed)?"""
    row = db.scalar(select(EmailToken).where(EmailToken.token_hash == hash_token(token or "")))
    if row is None or row.purpose != purpose or row.used_at is not None or _aware(row.expires_at) < _now():
        return False
    user = db.get(User, row.user_id)
    return user is not None and user.email_key == row.email
