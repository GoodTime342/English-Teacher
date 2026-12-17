"""The admin pages: what learners sent, who is using the app, looking after accounts (rename, change the level, suspend, delete), and the
payments and the monthly plan (see the orders, ask PayOS again about one, give or take away Premium). Admin only
(ADMIN_EMAILS, see services/admin.py).

A learner appears as a first name, the account's email, a level, a kind of account, until when they have Premium, their orders and counts. Never a password, a device id, a session, their
settings, the words they added or anything they wrote to the teacher. An admin cannot act on an admin or on themselves, and every action is
written to a log (without emails).
"""
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import String, cast, delete, func, or_, select

from ..deps import AdminUser, DbDep
from ..models import AdminAction, AuthSession, DailyActivity, Feedback, PaymentOrder, User, UserVocab
from ..schemas import CEFR_LEVELS
from ..config import get_settings
from ..services import accounts, billing, clock, deploy_hook, payos, secret_store
from ..services.admin import account_kind, is_admin, person
from ..services.storage import get_storage

router = APIRouter(prefix="/admin", tags=["admin"])


def _count(db, query) -> int:
    return db.scalar(select(func.count()).select_from(query.subquery())) or 0


@router.get("/overview")
def overview(_: AdminUser, db: DbDep):
    week = clock.today() - timedelta(days=6)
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
        **_dashboard(db),
    }


DASH_DAYS = 30


def _dashboard(db) -> dict:
    """The last DASH_DAYS days, one row a day (local dates, oldest first): who joined, who was active, minutes spoken and words reviewed;
    and who has Premium now and what was paid in that time."""
    today = clock.today()
    first = today - timedelta(days=DASH_DAYS - 1)
    rows = {first + timedelta(days=i): {"joined": 0, "active": 0, "minutes": 0, "reviews": 0} for i in range(DASH_DAYS)}
    since = datetime.combine(first - timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)  # a day early: local dates can be ahead of UTC
    for (created,) in db.execute(select(User.created_at).where(User.created_at >= since)):
        d = clock.local_date(created) if created else None
        if d in rows:
            rows[d]["joined"] += 1
    for day, active, seconds, reviews in db.execute(
        select(DailyActivity.day, func.count(func.distinct(DailyActivity.user_id)), func.coalesce(func.sum(DailyActivity.seconds), 0), func.coalesce(func.sum(DailyActivity.reviews), 0))
        .where(DailyActivity.day >= first).group_by(DailyActivity.day)
    ):
        if day in rows:
            rows[day].update(active=int(active), minutes=round(int(seconds) / 60), reviews=int(reviews))
    paid = db.execute(select(func.count(), func.coalesce(func.sum(PaymentOrder.amount), 0)).where(PaymentOrder.status == "paid", PaymentOrder.paid_at >= since)).one()
    return {
        "days": [{"day": d.isoformat(), **v} for d, v in rows.items()],
        "premium": db.scalar(select(func.count()).select_from(User).where(User.premium_until > datetime.now(timezone.utc))) or 0,
        "paid_30d": {"orders": int(paid[0]), "amount": int(paid[1])},
    }


def _utc(d: datetime | None) -> str | None:
    return billing.aware(d).isoformat() if d else None


def _user_row(u: User, words: int = 0, seen: date | None = None) -> dict:
    return {**person(u), "id": str(u.id), "joined": clock.local_date(u.created_at).isoformat() if u.created_at else "", "last_active": seen.isoformat() if seen else "", "words": words,
            "disabled": u.disabled_at is not None, "premium_until": _utc(u.premium_until), "protected": is_admin(u)}  # protected: an admin, whom no admin can change here


def _like(q: str) -> str:
    """What was typed as a LIKE pattern ("" for nothing typed); its own wildcards are dropped."""
    needle = q.strip().lower()
    return f"%{needle.replace('%', '').replace('_', '')}%" if needle else ""


@router.get("/users")
def users(_: AdminUser, db: DbDep, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0), q: str = Query("", max_length=100)):
    """The learners, newest first; `q` finds by part of the email or of the name."""
    where = []
    like = _like(q)
    if like:
        where.append(or_(func.lower(User.email).like(like), func.lower(User.name).like(like)))
    total = db.scalar(select(func.count()).select_from(User).where(*where)) or 0
    rows = db.scalars(select(User).where(*where).order_by(User.created_at.desc(), User.id).limit(limit).offset(offset)).all()
    ids = [u.id for u in rows]
    words = dict(db.execute(select(UserVocab.user_id, func.count()).where(UserVocab.user_id.in_(ids)).group_by(UserVocab.user_id)).all()) if ids else {}
    seen = dict(db.execute(select(DailyActivity.user_id, func.max(DailyActivity.day)).where(DailyActivity.user_id.in_(ids)).group_by(DailyActivity.user_id)).all()) if ids else {}
    return {"total": total, "items": [_user_row(u, words.get(u.id, 0), seen.get(u.id)) for u in rows]}


def _target(db, admin: User, user_id: str) -> User:
    """The learner to act on: not an admin, and not the admin themselves."""
    try:
        target = db.get(User, uuid.UUID(user_id))
    except ValueError:
        target = None
    if target is None:
        raise HTTPException(404, "not_found")
    if target.id == admin.id or is_admin(target):
        raise HTTPException(409, "cannot_target_admin")
    return target


def _log(db, admin: User, action: str, target: User, detail: str = "") -> None:
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action=action, target_ref=str(target.id)[:8], detail=detail[:200]))


class UserPatch(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    level: str | None = None
    disabled: bool | None = None


@router.patch("/users/{user_id}")
def edit_user(user_id: str, body: UserPatch, admin: AdminUser, db: DbDep):
    """Rename a learner, change their level, or suspend or restore the account. A suspended account is refused on every request and cannot sign in."""
    target = _target(db, admin, user_id)
    if body.name is not None:
        name = " ".join(body.name.split())
        if not name:
            raise HTTPException(422, "name_empty")
        target.name = name
        _log(db, admin, "rename", target, name)
    if body.level is not None:
        if body.level not in CEFR_LEVELS:
            raise HTTPException(422, "level_invalid")
        target.level, target.level_points = body.level, 0
        _log(db, admin, "level", target, body.level)
    if body.disabled is not None and body.disabled != (target.disabled_at is not None):
        if body.disabled:
            target.disabled_at = datetime.now(timezone.utc)
            db.execute(delete(AuthSession).where(AuthSession.user_id == target.id))  # signed out everywhere
        else:
            target.disabled_at = None
        _log(db, admin, "suspend" if body.disabled else "restore", target)
    db.commit()
    return _user_row(target)


@router.delete("/users/{user_id}", status_code=204)
def delete_user(user_id: str, admin: AdminUser, db: DbDep, confirm: str = Query("", max_length=40)):
    """Delete a learner's account and everything it holds, for good. `confirm` must be the learner's ref (the first 8 characters of the id): the
    page asks for it to be typed, so a click cannot do this by mistake. Notes the learner sent from the feedback button stay."""
    target = _target(db, admin, user_id)
    if confirm != str(target.id)[:8]:
        raise HTTPException(400, "confirm_mismatch")
    _log(db, admin, "delete", target, account_kind(target))
    keys = accounts.delete_user(db, target)
    storage = get_storage()
    for key in keys if storage is not None else []:
        storage.delete(key)
    return Response(status_code=204)


class PremiumIn(BaseModel):
    days: int = Field(ge=1, le=366)


@router.post("/users/{user_id}/premium")
def give_premium(user_id: str, body: PremiumIn, admin: AdminUser, db: DbDep):
    """Give a learner days of the monthly plan without a payment (to make up for a problem, say): added to the end of what they have left.
    A guest cannot have it, as a guest cannot buy it: the account may be gone with the browser."""
    target = _target(db, admin, user_id)
    if account_kind(target) == "guest":
        raise HTTPException(409, "account_required")
    billing.extend_premium(target, body.days)
    _log(db, admin, "premium_grant", target, f"+{body.days}d")
    db.commit()
    return _user_row(target)


@router.delete("/users/{user_id}/premium")
def take_premium(user_id: str, admin: AdminUser, db: DbDep):
    """End a learner's monthly plan now (after a refund, say). Their orders stay as they were: this moves no money."""
    target = _target(db, admin, user_id)
    if target.premium_until is not None:
        _log(db, admin, "premium_revoke", target, f"was {billing.aware(target.premium_until).date().isoformat()}")
        target.premium_until = None
        db.commit()
    return _user_row(target)


# ---- Payments ------------------------------------------------------------------------------------------------------------------------------
# An order is a record of money: it can be looked at and asked about again, never edited or deleted here.


def _order_row(o: PaymentOrder, u: User | None) -> dict:
    return {"code": str(o.order_code), "person": person(u), "product": o.product, "amount": o.amount, "premium_days": o.premium_days,
            "status": o.status, "created_at": _utc(o.created_at), "paid_at": _utc(o.paid_at)}


@router.get("/orders")
def orders(_: AdminUser, db: DbDep, status: Literal["pending", "paid", "cancelled", "expired", "all"] = "all",
           limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0), q: str = Query("", max_length=100)):
    """The orders, newest first; `q` finds by part of the order code, or of the learner's email or name."""
    query = select(PaymentOrder, User).outerjoin(User, User.id == PaymentOrder.user_id)
    if status != "all":
        query = query.where(PaymentOrder.status == status)
    like = _like(q)
    if like:
        query = query.where(or_(cast(PaymentOrder.order_code, String).like(like), func.lower(User.email).like(like), func.lower(User.name).like(like)))
    total = _count(db, query)
    rows = db.execute(query.order_by(PaymentOrder.created_at.desc(), PaymentOrder.id.desc()).limit(limit).offset(offset)).all()
    return {"total": total, "items": [_order_row(o, u) for o, u in rows]}


@router.post("/orders/{code}/check")
def check_order(code: int, admin: AdminUser, db: DbDep):
    """Ask PayOS what happened to an order and settle it: for a learner who says they paid and got nothing. A paid order gives its days once
    only (billing.fulfil), however often this is pressed; an order nobody paid gives nothing."""
    order = db.scalar(select(PaymentOrder).where(PaymentOrder.order_code == code))
    if order is None:
        raise HTTPException(404, "not_found")
    if not payos.configured():
        raise HTTPException(503, "payments_not_set_up")
    try:
        status = payos.get_status(order.order_code)
    except payos.PayosError as e:
        raise HTTPException(502, e.code) from None
    if status == "PAID":
        billing.fulfil(db, order)
    elif status in ("CANCELLED", "EXPIRED"):
        billing.close(db, order, status.lower())
    user = db.get(User, order.user_id) if order.user_id else None
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action="order_check", target_ref=str(order.user_id)[:8] if order.user_id else "", detail=f"{order.order_code}: {status}"[:200]))
    db.commit()
    return {"order": _order_row(order, user), "payos": status}


@router.get("/log")
def action_log(_: AdminUser, db: DbDep, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    """What admins did, newest first, a page at a time (no emails: a learner is its ref)."""
    total = db.scalar(select(func.count()).select_from(AdminAction)) or 0
    rows = db.scalars(select(AdminAction).order_by(AdminAction.created_at.desc(), AdminAction.id.desc()).limit(limit).offset(offset)).all()
    return {"total": total, "items": [{"admin": r.admin_ref, "action": r.action, "target": r.target_ref, "detail": r.detail, "at": r.created_at.isoformat()} for r in rows]}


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


# ---- API keys (the /env page) -----------------------------------------------------------------------------------------------------------
# Admin only, like everything here. A value goes in and never comes out: the page learns whether a key is set, where it comes from and its last four
# characters. Saving encrypts the value, applies it to the running process and asks Render to redeploy (a deploy hook), so the service restarts clean.


class KeysIn(BaseModel):
    values: dict[str, str] = Field(max_length=100)  # a listed key, a setting that may be changed, or a new variable (see services/secret_store.py); many at once


def _keys_out(db) -> dict:
    return {"enabled": secret_store.enabled(), "redeploy": bool(get_settings().render_deploy_hook_url), "items": secret_store.status(db)}


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


@router.get("/keys")
def keys(_: AdminUser, db: DbDep, response: Response):
    _no_store(response)
    return _keys_out(db)


@router.put("/keys")
def save_keys(body: KeysIn, admin: AdminUser, db: DbDep, response: Response):
    """Store the given keys (a key left out is untouched), apply them now, and redeploy."""
    _no_store(response)
    try:
        names = secret_store.set_many(db, str(admin.id)[:8], body.values)
    except ValueError as e:
        db.rollback()
        reason = str(e)
        body = {"detail": reason, **({"name": e.name} if isinstance(e, secret_store.Refused) else {})}  # which name, never a value
        return JSONResponse(body, status_code=503 if reason == "no_master_key" else 422, headers={"Cache-Control": "no-store"})
    for name in names:
        db.add(AdminAction(admin_ref=str(admin.id)[:8], action="key_set", target_ref="", detail=name))
    db.commit()
    secret_store.apply_overrides(db)
    return {**_keys_out(db), "saved": names, "deploy": deploy_hook.trigger()}


@router.post("/keys/{name}/reveal")
def reveal_key(name: str, admin: AdminUser, db: DbDep, response: Response):
    """Show the value in use of one key to the admin who asks: the one saved on this page, or the one that comes from the server settings (Render's
    Environment). The page asks for confirmation first and hides it after 30 seconds. Never cached, limited per admin, and written to the log by
    the key's name only. Keys that guard a URL are never shown."""
    _no_store(response)
    ref = str(admin.id)[:8]
    if not secret_store.reveal_allowed(ref):
        raise HTTPException(429, "too_many_reveals")
    try:
        value, source = secret_store.reveal(db, name)
    except ValueError as e:
        reason = str(e)
        raise HTTPException({"not_set": 404, "not_revealable": 403, "no_master_key": 503, "cannot_decrypt": 409}.get(reason, 422), reason)
    shown = name.strip().upper()
    db.add(AdminAction(admin_ref=ref, action="key_view", target_ref="", detail=shown if source == "admin" else f"{shown} (server settings)"))
    db.commit()
    return {"name": shown, "value": value, "source": source}


@router.delete("/keys/{name}")
def clear_key(name: str, admin: AdminUser, db: DbDep, response: Response):
    """Remove a stored key: the environment variable of the same name, if there is one, applies again."""
    _no_store(response)
    try:
        cleared = secret_store.clear(db, name)
    except ValueError as e:
        raise HTTPException(422, str(e))
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action="key_clear", target_ref="", detail=cleared))
    db.commit()
    secret_store.apply_overrides(db)
    return {**_keys_out(db), "cleared": cleared, "deploy": deploy_hook.trigger()}


@router.post("/redeploy")
def redeploy(admin: AdminUser, db: DbDep, response: Response):
    """Ask Render to redeploy now (the deploy hook), without saving anything. At most once every two minutes."""
    _no_store(response)
    result = deploy_hook.trigger()
    db.add(AdminAction(admin_ref=str(admin.id)[:8], action="redeploy", target_ref="", detail=result))
    db.commit()
    return {"deploy": result}
