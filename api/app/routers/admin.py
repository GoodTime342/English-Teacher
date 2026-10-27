"""The admin pages: what learners sent, and a count of who is using the app. Admin only (ADMIN_EMAILS, see services/admin.py).

A learner appears as a first name, a level, a kind of account and counts. Never an email, a device id, a password, their settings, the words
they added or anything they wrote to the teacher.
"""
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import AdminUser, DbDep
from ..models import DailyActivity, Feedback, User, UserVocab
from ..services.admin import account_kind, person
from ..services.storage import get_storage

router = APIRouter(prefix="/admin", tags=["admin"])


def _count(db, query) -> int:
    return db.scalar(select(func.count()).select_from(query.subquery())) or 0


@router.get("/overview")
def overview(_: AdminUser, db: DbDep):
    week = date.today() - timedelta(days=6)
    joined = datetime.now(timezone.utc) - timedelta(days=7)
    kinds = {"google": 0, "password": 0, "guest": 0}
    for google_sub, password_hash in db.execute(select(User.google_sub, User.password_hash)):
        kinds["google" if google_sub else "password" if password_hash else "guest"] += 1
    return {
        "users": sum(kinds.values()),
        "kinds": kinds,
        "new_7d": db.scalar(select(func.count()).select_from(User).where(User.created_at > joined)) or 0,
        "active_7d": db.scalar(select(func.count(func.distinct(DailyActivity.user_id))).where(DailyActivity.day >= week)) or 0,
        "feedback_new": db.scalar(select(func.count()).select_from(Feedback).where(Feedback.status == "new")) or 0,
        "feedback_total": db.scalar(select(func.count()).select_from(Feedback)) or 0,
    }


@router.get("/users")
def users(_: AdminUser, db: DbDep, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    total = db.scalar(select(func.count()).select_from(User)) or 0
    rows = db.scalars(select(User).order_by(User.created_at.desc(), User.id).limit(limit).offset(offset)).all()
    ids = [u.id for u in rows]
    words = dict(db.execute(select(UserVocab.user_id, func.count()).where(UserVocab.user_id.in_(ids)).group_by(UserVocab.user_id)).all()) if ids else {}
    seen = dict(db.execute(select(DailyActivity.user_id, func.max(DailyActivity.day)).where(DailyActivity.user_id.in_(ids)).group_by(DailyActivity.user_id)).all()) if ids else {}
    items = [{**person(u), "joined": u.created_at.date().isoformat() if u.created_at else "", "last_active": seen[u.id].isoformat() if u.id in seen else "", "words": words.get(u.id, 0)} for u in rows]
    return {"total": total, "items": items}


def _feedback_out(db, row: Feedback, users_by_id: dict) -> dict:
    storage = get_storage()
    return {
        "id": row.id, "person": person(users_by_id.get(row.user_id)), "category": row.category, "message": row.message, "page": row.page, "version": row.app_version,
        "status": row.status, "created_at": row.created_at.isoformat(), "images": [storage.view_url(k) for k in row.image_keys or []] if storage is not None else [],
    }


@router.get("/feedback")
def feedback(_: AdminUser, db: DbDep, status: Literal["new", "read", "done", "all"] = "all", limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0)):
    q = select(Feedback)
    if status != "all":
        q = q.where(Feedback.status == status)
    total = _count(db, q)
    rows = db.scalars(q.order_by(Feedback.created_at.desc(), Feedback.id.desc()).limit(limit).offset(offset)).all()
    ids = {r.user_id for r in rows if r.user_id}
    by_id = {u.id: u for u in db.scalars(select(User).where(User.id.in_(ids))).all()} if ids else {}
    counts = dict(db.execute(select(Feedback.status, func.count()).group_by(Feedback.status)).all())
    return {"total": total, "counts": {k: counts.get(k, 0) for k in ("new", "read", "done")}, "items": [_feedback_out(db, r, by_id) for r in rows]}


class StatusIn(BaseModel):
    status: Literal["new", "read", "done"]


@router.patch("/feedback/{feedback_id}")
def set_status(feedback_id: int, body: StatusIn, _: AdminUser, db: DbDep):
    row = db.get(Feedback, feedback_id)
    if row is None:
        raise HTTPException(404, "not_found")
    row.status = body.status
    db.commit()
    return {"id": row.id, "status": row.status}


@router.delete("/feedback/{feedback_id}", status_code=204)
def delete_feedback(feedback_id: int, _: AdminUser, db: DbDep):
    row = db.get(Feedback, feedback_id)
    if row is None:
        raise HTTPException(404, "not_found")
    keys = list(row.image_keys or [])
    db.delete(row)
    db.commit()
    storage = get_storage()
    for key in keys if storage is not None else []:
        storage.delete(key)
