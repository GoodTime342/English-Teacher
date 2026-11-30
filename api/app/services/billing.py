"""What can be bought, and what a payment does to a learner.

Two kinds of product: **credits** (a pack the learner spends on the costly AI features, one by one) and the **monthly plan** (premium for 30
days, which uses those features without spending credits). PayOS has no automatic renewal, so each month is a payment of its own: paying
again while premium is on adds 30 days to the end of it.

A payment is turned into credits / days exactly once (fulfil), whichever tells us first: the webhook, or the learner coming back to the site.
The prices are the plan list below: change them here (VND, whole numbers).
"""
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session as Db

from ..models import CreditEntry, PaymentOrder, User, now


@dataclass(frozen=True)
class Product:
    id: str
    kind: str  # credits | premium
    name: str  # what the bank transfer and PayOS show (no accents: some banks cut them)
    amount: int  # VND
    credits: int = 0
    days: int = 0


PRODUCTS: tuple[Product, ...] = (
    Product("credits_50", "credits", "Parlavo 50 credits", 49_000, credits=50),
    Product("credits_150", "credits", "Parlavo 150 credits", 129_000, credits=150),
    Product("credits_400", "credits", "Parlavo 400 credits", 299_000, credits=400),
    Product("premium_month", "premium", "Parlavo Premium 1 thang", 99_000, days=30),
)
BY_ID = {p.id: p for p in PRODUCTS}

# a link that was not paid is given up on after this long (PayOS's own links last longer, the order is closed here first)
PENDING_HOURS = 24
PENDING_LIMIT = 5  # unpaid orders a learner may have open at once (stops a loop of "pay" clicks filling the table)


class InsufficientCredits(Exception):
    pass


def new_order_code(db: Db) -> int:
    """PayOS wants a whole number of at most 15 digits that was never used: a random one, checked."""
    while True:
        code = secrets.randbelow(9 * 10**11) + 10**11
        if db.scalar(select(PaymentOrder.id).where(PaymentOrder.order_code == code)) is None:
            return code


def _aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def is_premium(user: User, at: datetime | None = None) -> bool:
    return user.premium_until is not None and _aware(user.premium_until) > (at or now())


def fulfil(db: Db, order: PaymentOrder) -> bool:
    """Give the learner what the order is for, once. False when it had already been done (or the order was closed): safe to call again."""
    done = db.execute(update(PaymentOrder).where(PaymentOrder.id == order.id, PaymentOrder.status.in_(("pending", "expired", "cancelled"))).values(status="paid", paid_at=now()))
    if done.rowcount != 1:
        db.rollback()
        return False
    user = db.get(User, order.user_id) if order.user_id else None
    if user is not None:
        if order.credits:
            user.credits = (user.credits or 0) + order.credits
            db.add(CreditEntry(user_id=user.id, delta=order.credits, reason=f"purchase:{order.product}", order_id=order.id))
        if order.premium_days:
            start = max(now(), _aware(user.premium_until)) if user.premium_until else now()
            user.premium_until = start + timedelta(days=order.premium_days)
    db.commit()
    db.refresh(order)
    return True


def close(db: Db, order: PaymentOrder, status: str) -> None:
    """The learner cancelled or the link ran out: only an order that is still pending changes (a paid one stays paid)."""
    db.execute(update(PaymentOrder).where(PaymentOrder.id == order.id, PaymentOrder.status == "pending").values(status=status))
    db.commit()
    db.refresh(order)


def spend(db: Db, user: User, cost: int, reason: str) -> bool:
    """Use `cost` credits for a feature. Returns True when credits were taken, False when it was free (a premium learner, or no cost).
    Raises InsufficientCredits when the learner has too few: nothing is taken then."""
    if cost <= 0 or is_premium(user):
        return False
    done = db.execute(update(User).where(User.id == user.id, User.credits >= cost).values(credits=User.credits - cost))
    if done.rowcount != 1:
        db.rollback()
        raise InsufficientCredits()
    db.add(CreditEntry(user_id=user.id, delta=-cost, reason=f"use:{reason}"[:60]))
    db.commit()
    db.refresh(user)
    return True
