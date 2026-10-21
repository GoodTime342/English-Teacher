import re
from typing import Annotated

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as Db

from .db import get_db
from .models import User

DEVICE_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def current_user(
    db: Annotated[Db, Depends(get_db)],
    x_device_id: Annotated[str | None, Header()] = None,
) -> User:
    """Anonymous identity: one user per browser device id, created on first use."""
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
    return user


CurrentUser = Annotated[User, Depends(current_user)]
DbDep = Annotated[Db, Depends(get_db)]
