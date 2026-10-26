import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from ..deps import CurrentUser, DbDep
from ..models import LearningPath
from ..services import levels, path

router = APIRouter(prefix="/path", tags=["path"])

PLAN_LIMIT = (10, 3600)  # plans written per learner per hour (each may be a call to the language model)
_hits: dict = defaultdict(deque)


class PathIn(BaseModel):
    target_level: str
    minutes: int = Field(ge=path.MIN_MINUTES, le=path.MAX_MINUTES)


@router.get("")
def read(user: CurrentUser, db: DbDep):
    """The learner's path with today's tasks, or {path: null} when they have not made one."""
    return path.view(db, user)


@router.put("")
def make(body: PathIn, user: CurrentUser, db: DbDep):
    """Make (or remake) the path to `target_level` at `minutes` a day."""
    if body.target_level not in levels.LEVELS or levels.LEVELS.index(body.target_level) <= levels.LEVELS.index(user.level):
        raise HTTPException(422, "target_not_higher")
    limit, window = PLAN_LIMIT
    now = time.monotonic()
    q = _hits[user.id]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "rate_limited")
    q.append(now)
    path.save(db, user, body.target_level, body.minutes)
    return path.view(db, user)


@router.delete("", status_code=204)
def remove(user: CurrentUser, db: DbDep):
    row = db.get(LearningPath, user.id)
    if row is not None:
        db.delete(row)
        db.commit()
    return Response(status_code=204)
