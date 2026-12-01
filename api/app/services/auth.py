"""Accounts: signing in with Google, and the sessions that keep a learner signed in.

Without an account a learner is known by a random id their browser keeps (see deps.current_user). Signing in with Google
gives them an account that follows them to any device:

  * the browser gets a Google "ID token" (a signed statement that this person owns this Google account) for a one-time
    nonce this server issued; verify_google checks the signature against Google's published keys, that it was made for this
    app (aud), who issued it (iss), that it has not expired, and that the email is verified;
  * a learner who signs in for the first time keeps what they had as a guest: the guest profile becomes the account;
  * the server then starts a session: a random token kept in an HttpOnly cookie, stored here only as a hash.
"""
import hashlib
import json
import re
import secrets
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from google.auth.exceptions import GoogleAuthError, TransportError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from sqlalchemy import delete, func, or_, select

from ..config import get_settings, on_host
from ..models import AuthNonce, AuthSession, User
from .passwords import hash_password, password_problem, verify_password

SESSION_COOKIE = "tw_session"
NONCE_MINUTES = 5
TOUCH_EVERY = timedelta(minutes=10)  # how often a session's "last used" is written


class AuthError(Exception):
    """code: invalid_google_token, google_unavailable, google_off, email_not_verified, invalid_nonce, invalid_email, weak_password,
    email_taken, invalid_credentials."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass
class GoogleIdentity:
    sub: str  # Google's permanent id for the account (the email can change, this cannot)
    email: str
    name: str
    nonce: str | None


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


# ---- Google ----

class _CachedCerts:
    """google-auth fetches Google's signing keys with the request it is given; keep them for an hour instead of asking at every sign-in."""

    def __init__(self):
        self.inner = google_requests.Request()
        self.cache: dict[str, tuple[float, object]] = {}

    def __call__(self, url, method="GET", body=None, headers=None, timeout=10, **kwargs):
        hit = self.cache.get(url)
        if hit and hit[0] > time.monotonic():
            return hit[1]
        response = self.inner(url, method=method, body=body, headers=headers, timeout=timeout, **kwargs)
        if response.status == 200:
            self.cache[url] = (time.monotonic() + 3600, response)
        return response


_certs_request = None
_request_override = None  # tests put a fake here


def set_google_request(request) -> None:
    global _request_override
    _request_override = request


def _google_request():
    global _certs_request
    if _request_override is not None:
        return _request_override
    if _certs_request is None:
        _certs_request = _CachedCerts()
    return _certs_request


def fake_tokens_allowed() -> bool:
    """Testing only: "fake:{json}" is accepted as a Google credential. Never on Render or Railway."""
    return get_settings().google_fake_tokens and not on_host()


def verify_google(credential: str) -> GoogleIdentity:
    """The Google account a sign-in credential is for. Raises AuthError."""
    s = get_settings()
    if fake_tokens_allowed() and credential.startswith("fake:"):
        try:
            claims = json.loads(credential[5:])
        except ValueError:
            raise AuthError("invalid_google_token")
    else:
        if not s.google_client_id:
            raise AuthError("google_off")
        try:
            claims = id_token.verify_oauth2_token(credential, _google_request(), s.google_client_id)  # signature, audience, issuer, expiry
        except TransportError:
            raise AuthError("google_unavailable")
        except (ValueError, GoogleAuthError):
            raise AuthError("invalid_google_token")
    if not isinstance(claims, dict) or not claims.get("sub") or not isinstance(claims.get("sub"), str):
        raise AuthError("invalid_google_token")
    if claims.get("email_verified") is not True or not claims.get("email"):
        raise AuthError("email_not_verified")
    return GoogleIdentity(sub=claims["sub"], email=str(claims["email"])[:200], name=str(claims.get("name") or "")[:80], nonce=claims.get("nonce"))


# ---- one-time nonces: a sign-in credential is only good for the nonce this server issued, once ----

def new_nonce(db) -> str:
    db.execute(delete(AuthNonce).where(AuthNonce.expires_at < utcnow()))
    nonce = secrets.token_urlsafe(24)
    db.add(AuthNonce(nonce=nonce, expires_at=utcnow() + timedelta(minutes=NONCE_MINUTES)))
    db.commit()
    return nonce


def consume_nonce(db, nonce: str | None) -> bool:
    """True once for a nonce that was issued and has not expired; the nonce is then used up."""
    if not nonce:
        return False
    row = db.get(AuthNonce, nonce)
    if row is None:
        return False
    db.delete(row)
    db.commit()
    return _aware(row.expires_at) >= utcnow()


# ---- who the Google account is in this app ----

def account_device_id() -> str:
    """The device id of an account user: random and never given to a browser, so nobody can sign in as the account with it."""
    return "acct-" + uuid.uuid4().hex


def user_for_identity(db, ident: GoogleIdentity, guest: User | None) -> tuple[User, str]:
    """(user, how): 'login' an account that already exists, 'claimed' a guest profile that becomes the account (it keeps all its
    progress, and its device id is replaced so the old id no longer opens it), or 'created' a new account."""
    user = db.scalar(select(User).where(User.google_sub == ident.sub))
    if user is not None:
        user.email = ident.email
        return user, "login"
    if guest is not None and guest.google_sub is None:
        guest.google_sub, guest.email, guest.device_id = ident.sub, ident.email, account_device_id()
        if not guest.name:
            guest.name = ident.name
        return guest, "claimed"
    user = User(device_id=account_device_id(), google_sub=ident.sub, email=ident.email, name=ident.name)
    db.add(user)
    return user, "created"


# ---- accounts with an email and a password ----

EMAIL = re.compile(r"^[^@\s]{1,100}@[^@\s]+\.[^@\s]+$")


def normalise_email(raw: str) -> str:
    """The email as it is compared (trimmed, lower case). Raises AuthError('invalid_email')."""
    email = (raw or "").strip().lower()
    if len(email) > 200 or not EMAIL.match(email):
        raise AuthError("invalid_email")
    return email


def email_in_use(db, email: str) -> bool:
    """Any account, made either way, already has this address."""
    return db.scalar(select(User.id).where(or_(User.email_key == email, func.lower(User.email) == email)).limit(1)) is not None


def register_user(db, email: str, password: str, name: str, guest: User | None) -> tuple[User, str]:
    """A new account with an email and password. A guest profile becomes the account (so it keeps all its progress, and its device
    id is replaced so the old id no longer opens it); without one a new account is made. Raises AuthError."""
    if password_problem(password, email):
        raise AuthError("weak_password")
    if email_in_use(db, email):
        raise AuthError("email_taken")
    name = " ".join(name.split())[:80]
    if guest is not None and guest.google_sub is None and guest.password_hash is None:
        guest.email, guest.email_key, guest.password_hash, guest.device_id = email, email, hash_password(password), account_device_id()
        if not guest.name:
            guest.name = name
        return guest, "claimed"
    user = User(device_id=account_device_id(), email=email, email_key=email, password_hash=hash_password(password), name=name)
    db.add(user)
    return user, "created"


def take_address(db, holder: User, password: str) -> User:
    """The owner of an address has proved it (they opened a reset link sent there), but the account holding it never confirmed it: somebody
    typed it by mistake, or took it on purpose so the owner could not sign up. The address moves to a new, confirmed account of the owner with
    this password; the holder keeps its progress and its sign-ins, without the address (it can give its own one, see /auth/change-email).
    Nobody's progress is handed to a stranger, and an address cannot be held by someone who cannot read its mail."""
    email = holder.email_key
    holder.email, holder.email_key = None, None
    db.flush()  # the address is free before the new account takes it (one account per address)
    owner = User(device_id=account_device_id(), email=email, email_key=email, password_hash=hash_password(password),
                 email_verified_at=datetime.now(timezone.utc))
    db.add(owner)
    return owner


def user_for_password(db, email: str, password: str) -> User | None:
    """The account these credentials open, or None. An unknown address costs the same time as a wrong password."""
    user = db.scalar(select(User).where(User.email_key == email))
    ok = verify_password(password, user.password_hash if user else None)
    return user if user is not None and ok else None


# ---- sessions ----

def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db, user: User, user_agent: str = "") -> str:
    """A new session for the user; returns the token for the cookie (only its hash is kept)."""
    db.execute(delete(AuthSession).where(AuthSession.expires_at < utcnow()))  # tidy up
    token = secrets.token_urlsafe(32)
    now = utcnow()
    db.add(AuthSession(user_id=user.id, token_hash=hash_token(token), created_at=now, last_used_at=now, expires_at=now + timedelta(days=get_settings().session_days), user_agent=user_agent[:200]))
    db.commit()
    return token


def user_for_token(db, token: str, now: datetime | None = None) -> User | None:
    now = now or utcnow()
    row = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    if row is None or _aware(row.expires_at) < now:
        return None
    if now - _aware(row.last_used_at) > TOUCH_EVERY:
        row.last_used_at = now
        db.commit()
    return db.get(User, row.user_id)


def end_session(db, token: str) -> None:
    db.execute(delete(AuthSession).where(AuthSession.token_hash == hash_token(token)))
    db.commit()
