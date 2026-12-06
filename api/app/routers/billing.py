"""Buying the monthly plan with PayOS. See services/billing.py for what is sold and services/payos.py for the PayOS side.

The learner starts a payment (POST /billing/checkout), pays on PayOS's page and comes back to /billing?order=<code>; the page then asks
GET /billing/orders/<code>, which asks PayOS and settles the order. PayOS also calls POST /billing/webhook by itself, so a learner who
closes the tab after paying still gets what they paid for. Either one settles an order once (billing.fulfil).
"""
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import CurrentUser, DbDep
from ..models import PaymentOrder, now
from ..services import billing, limits, mailer, payos
from ..services.admin import is_admin

router = APIRouter(prefix="/billing", tags=["billing"])

CHECKOUTS = (10, 600)  # payment links a learner may make per 10 minutes
_checkouts: dict = defaultdict(deque)


class CheckoutIn(BaseModel):
    product: str


def _is_account(user) -> bool:
    return bool(user.google_sub or user.password_hash)


def order_out(o: PaymentOrder) -> dict:
    return {"code": o.order_code, "product": o.product, "amount": o.amount, "premium_days": o.premium_days, "status": o.status, "created_at": o.created_at, "paid_at": o.paid_at}


@router.get("")
def overview(user: CurrentUser, db: DbDep):
    """The price, the learner's plan, and their last payments."""
    recent = db.scalars(select(PaymentOrder).where(PaymentOrder.user_id == user.id, PaymentOrder.status == "paid").order_by(PaymentOrder.paid_at.desc()).limit(10)).all()
    return {
        "enabled": payos.configured(),
        "account": _is_account(user),  # a guest has nothing to keep a payment against: it must sign up first
        "premium": billing.is_premium(user),
        "admin": is_admin(user),  # Premium comes with the admin role: the page says so instead of offering to buy
        "premium_until": user.premium_until,
        "limits": limits.overview(db, user),  # today's free use against the free limits; null for Premium
        "products": [{"id": p.id, "name": p.name, "amount": p.amount, "days": p.days} for p in billing.PRODUCTS],
        "orders": [order_out(o) for o in recent],
    }


@router.post("/checkout", status_code=201)
def checkout(body: CheckoutIn, user: CurrentUser, db: DbDep):
    product = billing.BY_ID.get(body.product)
    if product is None:
        raise HTTPException(422, "unknown_product")
    if not _is_account(user):
        raise HTTPException(403, "account_required")
    if not payos.configured():
        raise HTTPException(503, "payments_not_set_up")
    t = time.monotonic()
    hits = _checkouts[user.id]
    while hits and t - hits[0] > CHECKOUTS[1]:
        hits.popleft()
    if len(hits) >= CHECKOUTS[0]:
        raise HTTPException(429, "rate_limited")
    hits.append(t)
    since = now() - timedelta(hours=billing.PENDING_HOURS)
    # orders nobody paid are closed here, so the limit below counts only the live ones
    for old in db.scalars(select(PaymentOrder).where(PaymentOrder.user_id == user.id, PaymentOrder.status == "pending", PaymentOrder.created_at < since)).all():
        old.status = "expired"
    db.commit()
    open_orders = db.scalar(select(func.count()).select_from(PaymentOrder).where(PaymentOrder.user_id == user.id, PaymentOrder.status == "pending"))
    if open_orders >= billing.PENDING_LIMIT:
        raise HTTPException(429, "too_many_pending")
    order = PaymentOrder(user_id=user.id, order_code=billing.new_order_code(db), product=product.id, premium_days=product.days, amount=product.amount)
    db.add(order)
    db.commit()
    base = mailer.public_url()
    if not base:
        raise HTTPException(503, "payments_not_set_up")  # without our own address PayOS has nowhere to send the learner back to
    try:
        link = payos.create_link(order.order_code, order.amount, f"Parlavo {order.order_code}", f"{base}/billing?order={order.order_code}", f"{base}/billing?order={order.order_code}&cancel=1", product.name)
    except payos.PayosError as e:
        order.status = "cancelled"
        db.commit()
        raise HTTPException(502 if e.code != "payments_not_set_up" else 503, e.code) from None
    order.payment_link_id = str(link.get("paymentLinkId") or "")[:64] or None
    order.checkout_url = str(link.get("checkoutUrl") or "")[:300] or None
    db.commit()
    if not order.checkout_url:
        raise HTTPException(502, "payos_failed")
    return {"order": order_out(order), "checkout_url": order.checkout_url}


@router.get("/orders/{code}")
def order_status(code: int, user: CurrentUser, db: DbDep, cancelled: bool = False):
    """One of the learner's orders. While it is pending PayOS is asked what happened, so a paid order is settled even if the webhook never came
    (a site on a developer's computer cannot receive one). `cancelled=true` (the learner pressed cancel on PayOS's page) closes a pending order."""
    order = db.scalar(select(PaymentOrder).where(PaymentOrder.order_code == code, PaymentOrder.user_id == user.id))
    if order is None:
        raise HTTPException(404, "order_not_found")
    if order.status == "pending" and payos.configured():
        try:
            status = payos.get_status(order.order_code)
        except payos.PayosError:
            status = ""  # PayOS did not answer: the page tries again
        if status == "PAID":
            billing.fulfil(db, order)
        elif status in ("CANCELLED", "EXPIRED"):
            billing.close(db, order, "cancelled" if status == "CANCELLED" else "expired")
        elif cancelled:
            payos.cancel(order.order_code)
            billing.close(db, order, "cancelled")
    db.refresh(user)
    return {"order": order_out(order), "premium": billing.is_premium(user), "premium_until": user.premium_until}


@router.post("/webhook")
async def webhook(request: Request, db: DbDep):
    """PayOS says a payment happened. No sign-in: the signature is the proof. Always answers 200 for a body that is signed (PayOS retries on
    anything else), and 400 for one that is not."""
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(400, "bad_request") from None
    if not isinstance(body, dict) or not payos.verify_webhook(body):
        raise HTTPException(400, "bad_signature")
    data = body["data"]
    if body.get("success") is True and str(body.get("code")) == "00" and str(data.get("code", "00")) == "00":
        try:
            code = int(data.get("orderCode"))
        except (TypeError, ValueError):
            return {"ok": True}
        order = db.scalar(select(PaymentOrder).where(PaymentOrder.order_code == code))
        # the amount PayOS says was paid must be the amount we asked for: a smaller payment gives nothing
        if order is not None and data.get("amount") == order.amount:
            billing.fulfil(db, order)
    return {"ok": True}
