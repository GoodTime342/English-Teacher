"""Signing in with Google, accounts with an email and password (and confirming the address, and choosing a new password), and signing out. See
services/auth.py for how it works."""
import logging
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from ..config import get_settings
from ..deps import DEVICE_ID, DbDep
from ..models import AuthSession, User
from ..schemas import user_out
from ..services import auth, email_tokens, mailer
from ..services.passwords import password_problem, hash_password

router = APIRouter(prefix="/auth", tags=["auth"])

ATTEMPTS = (20, 60)  # sign-in attempts and nonces per address per minute
_hits: dict = defaultdict(deque)
STATUS = {"invalid_google_token": 401, "email_not_verified": 403, "email_unconfirmed": 403, "invalid_token": 400, "invalid_nonce": 401, "google_unavailable": 503, "google_off": 503, "invalid_email": 422, "weak_password": 422, "email_taken": 409, "invalid_credentials": 401}
WRONG_PASSWORDS = (8, 15 * 60)  # wrong passwords per email per 15 minutes, then it waits (so a password cannot be guessed)
_wrong: dict = defaultdict(deque)
FORGOT = (3, 3600)  # reset emails asked for one address per hour (and the same answer however many are asked)
_forgot: dict = defaultdict(deque)
log = logging.getLogger("talkwise.auth")


class Register(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=256)  # the real limits are in services/passwords.py, which answers with a reason
    name: str = Field(default="", max_length=80)
    lang: Literal["en", "vi"] = "en"  # the language of the confirmation email
    claim_guest: bool = False  # the guest profile of this device becomes the account (a guest saving their progress); else a new, empty account


class PasswordLogin(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=256)


Lang = Literal["en", "vi"]


class Forgot(BaseModel):
    email: str = Field(max_length=200)
    lang: Lang = "en"


class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class Reset(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    password: str = Field(max_length=256)


class Resend(BaseModel):
    email: str = Field(default="", max_length=200)  # without a session: the account's own email and password
    password: str = Field(default="", max_length=256)
    lang: Lang = "en"


class ChangeEmail(BaseModel):
    email: str = Field(max_length=200)
    lang: Lang = "en"


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=20, max_length=4096)  # a Google ID token (a JWT)
    claim_guest: bool = False  # the guest profile of this device becomes the account (a guest saving their progress); else a new, empty account


def _client(request: Request) -> str:
    """The address the attempt came from. Behind proxies it is the one they wrote (FORWARDED_HOPS from the right), not what the caller put first."""
    parts = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    hops = get_settings().forwarded_hops
    if parts:
        return parts[-hops] if 0 < hops <= len(parts) else parts[0]
    return request.client.host if request.client else "?"


def _forget_idle(table: dict, now: float, window: float, at: int = 5000) -> None:
    """Drop the addresses (or accounts) that have not tried for a whole window, so the table cannot grow without end."""
    if len(table) > at:
        for key in [k for k, q in table.items() if not q or now - q[-1] > window]:
            del table[key]


def _limit(request: Request) -> None:
    limit, window = ATTEMPTS
    now = time.monotonic()
    _forget_idle(_hits, now, window)
    q = _hits[_client(request)]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)


def _cookie_secure(request: Request) -> bool:
    mode = get_settings().cookie_secure.lower()
    if mode in ("true", "false"):
        return mode == "true"
    forwarded = request.headers.get("x-forwarded-proto", "").split(",")[0].strip()  # Render ends TLS and says so here
    return request.url.scheme == "https" or forwarded == "https"


def _set_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(auth.SESSION_COOKIE, token, max_age=get_settings().session_days * 86400, httponly=True, samesite="lax", secure=_cookie_secure(request), path="/")


def _need_device_header(value: str | None) -> str:
    """Sign-in and sign-out only act on a request that carries X-Device-Id, which a page on another site cannot add (a
    cross-site form or image can send cookies but no custom headers): that is what keeps them from being forged."""
    if not value or not DEVICE_ID.match(value):
        raise HTTPException(401, "Missing or invalid X-Device-Id header")
    return value


@router.get("/config")
def config():
    """What the sign-in screen needs: the Google client id (public) when Google sign-in is set up."""
    return {"google_client_id": get_settings().google_client_id or None, "password_login": get_settings().email_signup, "email_confirmation": mailer.enabled()}


@router.get("/nonce")
def nonce(request: Request, db: DbDep):
    """A one-time value the sign-in credential must carry, so that a stolen credential cannot be replayed."""
    _limit(request)
    return {"nonce": auth.new_nonce(db)}


@router.post("/google")
def google(body: GoogleLogin, request: Request, response: Response, db: DbDep):
    """Sign in with a Google credential. A guest signing in for the first time keeps their progress."""
    _limit(request)
    device = _need_device_header(request.headers.get("x-device-id"))
    try:
        ident = auth.verify_google(body.credential)
        if not auth.consume_nonce(db, ident.nonce):
            raise auth.AuthError("invalid_nonce")
    except auth.AuthError as e:
        raise HTTPException(STATUS.get(e.code, 401), e.code)
    current = None
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    if cookie:
        current = auth.user_for_token(db, cookie)
        auth.end_session(db, cookie)  # signing in again replaces the session
    guest = None if current is not None or not body.claim_guest else db.scalar(select(User).where(User.device_id == device))  # only a guest who asked can become the account
    try:
        user, how = auth.user_for_identity(db, ident, guest)
        db.commit()
    except IntegrityError:  # two first sign-ins for the same account at once
        db.rollback()
        user, how = auth.user_for_identity(db, ident, None)
        db.commit()
    if user.disabled_at is not None:
        db.rollback()
        raise HTTPException(403, "account_disabled")  # an admin suspended it
    _set_cookie(response, request, auth.start_session(db, user, request.headers.get("user-agent", "")))
    return {"user": user_out(user), "how": how}


def _signed_in(request: Request, db) -> User | None:
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    return auth.user_for_token(db, cookie) if cookie else None


def _need_email_signup() -> None:
    if not get_settings().email_signup:
        raise HTTPException(404, "email_signup_off")


@router.post("/register")
def register(body: Register, request: Request, response: Response, db: DbDep, background: BackgroundTasks):
    """Make an account with an email and password. A guest doing so keeps their progress: the guest profile becomes the account."""
    _need_email_signup()
    _limit(request)
    device = _need_device_header(request.headers.get("x-device-id"))
    if _signed_in(request, db) is not None:
        raise HTTPException(409, "already_signed_in")
    try:
        email = auth.normalise_email(body.email)
        guest = db.scalar(select(User).where(User.device_id == device)) if body.claim_guest else None  # signing up on the login screen makes a new account
        user, how = auth.register_user(db, email, body.password, body.name, guest)
        db.commit()
    except auth.AuthError as e:
        raise HTTPException(STATUS.get(e.code, 400), e.code)
    except IntegrityError:  # the same address registered twice at once
        db.rollback()
        raise HTTPException(409, "email_taken")
    if how == "created" or how == "claimed":
        _send_confirmation(db, user, body.lang, background)
    _set_cookie(response, request, auth.start_session(db, user, request.headers.get("user-agent", "")))
    return {"user": user_out(user), "how": how}


@router.post("/login")
def login(body: PasswordLogin, request: Request, response: Response, db: DbDep):
    """Sign in to an account made with an email and password. The browser's guest profile is left as it is (not merged)."""
    _need_email_signup()
    _limit(request)
    _need_device_header(request.headers.get("x-device-id"))
    try:
        email = auth.normalise_email(body.email)
    except auth.AuthError:
        raise HTTPException(401, "invalid_credentials")  # the same answer as a wrong password
    limit, window = WRONG_PASSWORDS
    now = time.monotonic()
    wrong = _wrong[email]
    while wrong and now - wrong[0] > window:
        wrong.popleft()
    if len(wrong) >= limit:
        raise HTTPException(429, "rate_limited")
    user = auth.user_for_password(db, email, body.password)
    if user is None:
        wrong.append(now)
        raise HTTPException(401, "invalid_credentials")
    wrong.clear()
    if user.disabled_at is not None:
        raise HTTPException(403, "account_disabled")  # an admin suspended it
    if mailer.enabled() and user.email_verified_at is None:
        raise HTTPException(403, "email_unconfirmed")  # the right password, but the address was never confirmed: it can be sent again (POST /auth/resend)
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    if cookie:
        auth.end_session(db, cookie)  # signing in again replaces the session
    _set_cookie(response, request, auth.start_session(db, user, request.headers.get("user-agent", "")))
    return {"user": user_out(user), "how": "login"}


# ---- confirming an address, and choosing a new password ----

def _deliver(mail: mailer.Mail) -> None:
    """Send in the background, after the answer: a slow or failing mail service must not slow the page down, and how long the answer took must not
    tell anyone whether an address has an account. A failure is logged without the message (it holds a token)."""
    try:
        mailer.send(mail)
    except mailer.MailError as e:
        log.warning("email to an account could not be sent (%s)", e)


def _send_confirmation(db, user: User, lang: str, background: BackgroundTasks) -> None:
    """Send the link that confirms the address of a password account (nothing when mail is not set up, or the address is confirmed already)."""
    if not mailer.enabled() or not user.email_key or user.email_verified_at is not None:
        return
    try:
        token = email_tokens.issue(db, user, "verify", user.email_key)
    except email_tokens.TooMany:
        raise HTTPException(429, "rate_limited")
    background.add_task(_deliver, mailer.compose("verify", user.email_key, f"{mailer.public_url()}/verify?token={token}", user.name, lang))


@router.post("/verify")
def verify_email(body: TokenIn, request: Request, db: DbDep):
    """The link in the confirmation email was opened: the address is confirmed. It does not sign anybody in."""
    _limit(request)
    found = email_tokens.consume(db, body.token, "verify")
    if found is None:
        raise HTTPException(400, "invalid_token")
    user, _ = found
    user.email_verified_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.post("/resend")
def resend_confirmation(body: Resend, request: Request, db: DbDep, background: BackgroundTasks):
    """Send the confirmation email again: to the signed-in account, or (from the sign-in screen) to the account these credentials open."""
    _limit(request)
    if not mailer.enabled():
        raise HTTPException(404, "email_off")
    user = _signed_in(request, db)
    if user is None:
        try:
            email = auth.normalise_email(body.email)
        except auth.AuthError:
            raise HTTPException(401, "invalid_credentials")
        user = auth.user_for_password(db, email, body.password)
        if user is None:
            raise HTTPException(401, "invalid_credentials")
    if not user.password_hash or user.email_verified_at is not None:
        return {"ok": True, "already": True}
    _send_confirmation(db, user, body.lang, background)
    return {"ok": True}


@router.post("/change-email")
def change_email(body: ChangeEmail, request: Request, db: DbDep, background: BackgroundTasks):
    """A signed-in password account whose address was never confirmed (a typo, probably) gives another one: it is confirmed again."""
    _limit(request)
    if not mailer.enabled():
        raise HTTPException(404, "email_off")
    user = _signed_in(request, db)
    if user is None or not user.password_hash:
        raise HTTPException(401, "not_signed_in")
    if user.email_verified_at is not None:
        raise HTTPException(409, "already_confirmed")
    try:
        email = auth.normalise_email(body.email)
    except auth.AuthError as e:
        raise HTTPException(STATUS.get(e.code, 400), e.code)
    if email != user.email_key and auth.email_in_use(db, email):
        raise HTTPException(409, "email_taken")
    user.email, user.email_key = email, email
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "email_taken")
    _send_confirmation(db, user, body.lang, background)
    return {"user": user_out(user)}


@router.post("/forgot")
def forgot_password(body: Forgot, request: Request, db: DbDep, background: BackgroundTasks):
    """Send a link to choose a new password, if the address belongs to an account with a password; to an address whose
    account signs in with Google, a note saying so (there is no password to reset). The answer is the same whatever the address, so nobody can
    find out who has an account here: the mail goes only to the owner of the address."""
    _limit(request)
    if not mailer.enabled():
        raise HTTPException(404, "email_off")
    try:
        email = auth.normalise_email(body.email)
    except auth.AuthError:
        return {"ok": True}
    limit, window = FORGOT
    now = time.monotonic()
    asked = _forgot[email]
    while asked and now - asked[0] > window:
        asked.popleft()
    if len(asked) >= limit:
        return {"ok": True}  # nothing more is sent, and nothing is said about it
    asked.append(now)
    user = db.scalar(select(User).where(User.email_key == email))
    # also an address nobody confirmed: its owner may be the one asking, kept out by an account somebody else made with it. Opening the link
    # then gives the owner a new account with the address, never the account that held it (see reset_password).
    if user is not None and user.password_hash:
        try:
            token = email_tokens.issue(db, user, "reset", email)
            background.add_task(_deliver, mailer.compose("reset", email, f"{mailer.public_url()}/reset?token={token}", user.name, body.lang))
        except email_tokens.TooMany:
            pass
    elif user is None:
        google = db.scalar(select(User).where(User.google_sub.is_not(None), func.lower(User.email) == email))
        if google is not None:
            background.add_task(_deliver, mailer.compose("google", email, f"{mailer.public_url()}/login", google.name, body.lang))
    return {"ok": True}


@router.post("/reset/check")
def check_reset_link(body: TokenIn, request: Request, db: DbDep):
    """Is the link in a reset email still good? (So the page can show the form, or say it ran out.)"""
    _limit(request)
    return {"valid": email_tokens.peek(db, body.token, "reset")}


@router.post("/reset")
def reset_password(body: Reset, request: Request, db: DbDep):
    """Choose a new password with the link from the email. Every sign-in of the account ends, so whoever had the old password is out.
    The owner of the address has just shown they own it. If the account had confirmed it, the password changes; if not, the account is not
    theirs to take: the address (with the new password) moves to a new account of theirs, and the old one keeps its progress (auth.take_address)."""
    _limit(request)
    if password_problem(body.password):
        raise HTTPException(422, "weak_password")
    found = email_tokens.consume(db, body.token, "reset")
    if found is None:
        raise HTTPException(400, "invalid_token")
    user, _ = found
    if password_problem(body.password, user.email_key or ""):
        db.rollback()
        raise HTTPException(422, "weak_password")
    if user.email_verified_at is None:
        auth.take_address(db, user, body.password)
        db.commit()
        return {"ok": True}
    user.password_hash = hash_password(body.password)
    db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
    db.commit()
    return {"ok": True}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DbDep):
    _need_device_header(request.headers.get("x-device-id"))
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    if cookie:
        auth.end_session(db, cookie)
    response.delete_cookie(auth.SESSION_COOKIE, path="/")
    response.status_code = 204
    return response
