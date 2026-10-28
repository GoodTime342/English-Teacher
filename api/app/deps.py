import re
from typing import Annotated

from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as Db

from .db import get_db
from .models import User
from .services import admin as admin_service, auth

DEVICE_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def current_user(
    request: Request,
    db: Annotated[Db, Depends(get_db)],
    x_device_id: Annotated[str | None, Header()] = None,
) -> User:
    """Who is asking: a learner signed in with Google (the session cookie), else the guest of this browser's device id, created on
    first use. A request that carries a session must also carry X-Device-Id, which a page on another site cannot add: that is what
    stops other sites from acting for a signed-in learner (the cookie alone would be sent along)."""
    token = request.cookies.get(auth.SESSION_COOKIE)
    if token:
        signed_in = auth.user_for_token(db, token)
        if signed_in is not None:
            if not x_device_id or not DEVICE_ID.match(x_device_id):
                raise HTTPException(401, "Missing or invalid X-Device-Id header (8-64 chars: letters, digits, _ or -)")
            return _active(signed_in)
        # an unknown or expired session: carry on as a guest
    if not x_device_id or not DEVICE_ID.match(x_device_id):
        raise HTTPException(401, "Missing or invalid X-Device-Id header (8-64 chars: letters, digits, _ or -)")
    user = db.scalar(select(User).where(User.device_id == x_device_id))
    if user is None:
        user = User(device_id=x_device_id)
        db.add(user)
        try:
            db.commit()
        except IntegrityError:  # two first requests raced
            db.rollback()
            user = db.scalar(select(User).where(User.device_id == x_device_id))
    return _active(user)


def _active(user: User) -> User:
    """A suspended account (an admin did it) cannot be used: every request is refused, whichever way the learner signed in."""
    if user.disabled_at is not None:
        raise HTTPException(403, "account_disabled")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def admin_user(user: CurrentUser) -> User:
    """Only an admin (see services/admin.py); anybody else gets 403 with nothing to tell the page exists."""
    if not admin_service.is_admin(user):
        raise HTTPException(403, "forbidden")
    return user


AdminUser = Annotated[User, Depends(admin_user)]
DbDep = Annotated[Db, Depends(get_db)]
