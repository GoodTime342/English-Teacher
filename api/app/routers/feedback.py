"""Feedback from the flag button: a note, up to three screenshots, and where the learner was. The admin pages read it (routers/admin.py)."""
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import Feedback
from ..schemas import ImageUpload
from ..services.storage import ALLOWED_TYPES, get_storage, max_bytes, new_key, verify_upload

router = APIRouter(prefix="/feedback", tags=["feedback"])

MAX_IMAGES = 3
PER_DAY = 10  # notes a learner may send in 24 hours
UPLOADS = (20, 600)  # screenshot uploads per learner per 10 minutes
_uploads: dict = defaultdict(deque)


class FeedbackIn(BaseModel):
    category: Literal["bug", "idea", "other"] = "other"
    message: str = Field(min_length=3, max_length=2000)
    image_keys: list[str] = Field(default_factory=list, max_length=MAX_IMAGES)
    page: str = Field(default="", max_length=120)
    version: str = Field(default="", max_length=20)


@router.post("/upload")
def start_upload(body: ImageUpload, user: CurrentUser):
    """Step 1 of attaching a screenshot: a short lived link to upload the file to, and the name it will have."""
    storage = get_storage()
    if storage is None:
        raise HTTPException(503, "images_disabled")
    if body.content_type not in ALLOWED_TYPES:
        raise HTTPException(422, "image_invalid")
    if body.size > max_bytes("feedback"):
        raise HTTPException(422, "image_too_big")
    now = time.monotonic()
    hits = _uploads[user.id]
    while hits and now - hits[0] > UPLOADS[1]:
        hits.popleft()
    if len(hits) >= UPLOADS[0]:
        raise HTTPException(429, "rate_limited")
    hits.append(now)
    name = new_key(user.id, body.content_type, "feedback")
    return {"image_key": name, **storage.upload(name, body.content_type)}


@router.post("", status_code=201)
def send(body: FeedbackIn, user: CurrentUser, db: DbDep):
    since = datetime.now(timezone.utc) - timedelta(days=1)
    if db.scalar(select(func.count()).select_from(Feedback).where(Feedback.user_id == user.id, Feedback.created_at > since)) >= PER_DAY:
        raise HTTPException(429, "rate_limited")
    keys = list(dict.fromkeys(body.image_keys))
    if keys:
        storage = get_storage()
        if storage is None:
            raise HTTPException(503, "images_disabled")
        for key in keys:
            problem = verify_upload(storage, user.id, key, "feedback")
            if problem:
                raise HTTPException(422, problem)
    row = Feedback(user_id=user.id, category=body.category, message=body.message.strip(), image_keys=keys, page=body.page.strip(), app_version=body.version.strip())
    db.add(row)
    db.commit()
    return {"id": row.id}
