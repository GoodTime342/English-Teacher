"""Signing in with Google, and signing out. See services/auth.py for how it works."""
import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ..config import get_settings
from ..deps import DEVICE_ID, DbDep
from ..models import User
from ..schemas import user_out
from ..services import auth

router = APIRouter(prefix="/auth", tags=["auth"])

ATTEMPTS = (20, 60)  # sign-in attempts and nonces per address per minute
_hits: dict = defaultdict(deque)
STATUS = {"invalid_google_token": 401, "email_not_verified": 403, "invalid_nonce": 401, "google_unavailable": 503, "google_off": 503, "invalid_email": 422, "weak_password": 422, "email_taken": 409, "invalid_credentials": 401}
WRONG_PASSWORDS = (8, 15 * 60)  # wrong passwords per email per 15 minutes, then it waits (so a password cannot be guessed)
_wrong: dict = defaultdict(deque)


class Register(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=256)  # the real limits are in services/passwords.py, which answers with a reason
    name: str = Field(default="", max_length=80)


class PasswordLogin(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(max_length=256)


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=20, max_length=4096)  # a Google ID token (a JWT)


def _client(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else "?")


def _limit(request: Request) -> None:
    limit, window = ATTEMPTS
    now = time.monotonic()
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
    return {"google_client_id": get_settings().google_client_id or None, "password_login": get_settings().email_signup}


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
    guest = None if current is not None else db.scalar(select(User).where(User.device_id == device))  # only a guest can become the account
    try:
        user, how = auth.user_for_identity(db, ident, guest)
        db.commit()
    except IntegrityError:  # two first sign-ins for the same account at once
        db.rollback()
        user, how = auth.user_for_identity(db, ident, None)
        db.commit()
    _set_cookie(response, request, auth.start_session(db, user, request.headers.get("user-agent", "")))
    return {"user": user_out(user), "how": how}


def _signed_in(request: Request, db) -> User | None:
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    return auth.user_for_token(db, cookie) if cookie else None


def _need_email_signup() -> None:
    if not get_settings().email_signup:
        raise HTTPException(404, "email_signup_off")


@router.post("/register")
def register(body: Register, request: Request, response: Response, db: DbDep):
    """Make an account with an email and password. A guest doing so keeps their progress: the guest profile becomes the account."""
    _need_email_signup()
    _limit(request)
    device = _need_device_header(request.headers.get("x-device-id"))
    if _signed_in(request, db) is not None:
        raise HTTPException(409, "already_signed_in")
    try:
        email = auth.normalise_email(body.email)
        guest = db.scalar(select(User).where(User.device_id == device))
        user, how = auth.register_user(db, email, body.password, body.name, guest)
        db.commit()
    except auth.AuthError as e:
        raise HTTPException(STATUS.get(e.code, 400), e.code)
    except IntegrityError:  # the same address registered twice at once
        db.rollback()
        raise HTTPException(409, "email_taken")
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
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    if cookie:
        auth.end_session(db, cookie)  # signing in again replaces the session
    _set_cookie(response, request, auth.start_session(db, user, request.headers.get("user-agent", "")))
    return {"user": user_out(user), "how": "login"}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DbDep):
    _need_device_header(request.headers.get("x-device-id"))
    cookie = request.cookies.get(auth.SESSION_COOKIE)
    if cookie:
        auth.end_session(db, cookie)
    response.delete_cookie(auth.SESSION_COOKIE, path="/")
    response.status_code = 204
    return response
