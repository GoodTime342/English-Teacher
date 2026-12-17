"""What can be bought, and what a payment does to a learner.

There is one product: the **monthly plan** (premium for 30 days). PayOS has no automatic renewal, so each month is a payment of its own:
paying again while premium is on adds 30 days to the end of it.

A payment is turned into days exactly once (fulfil), whichever tells us first: the webhook, or the learner coming back to the site.
The price is below: change it here (VND, whole number).
"""
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session as Db

from ..models import PaymentOrder, User, now


@dataclass(frozen=True)
class Product:
    id: str
    name: str  # what the bank transfer and PayOS show (no accents: some banks cut them)
    amount: int  # VND
    days: int = 0


PRODUCTS: tuple[Product, ...] = (Product("premium_month", "Parlavo Premium 1 thang", 99_000, days=30),)
BY_ID = {p.id: p for p in PRODUCTS}

# a link that was not paid is given up on after this long (PayOS's own links last longer, the order is closed here first)
PENDING_HOURS = 24
PENDING_LIMIT = 5  # unpaid orders a learner may have open at once (stops a loop of "pay" clicks filling the table)


def new_order_code(db: Db) -> int:
    """PayOS wants a whole number of at most 15 digits that was never used: a random one, checked."""
    while True:
        code = secrets.randbelow(9 * 10**11) + 10**11
        if db.scalar(select(PaymentOrder.id).where(PaymentOrder.order_code == code)) is None:
            return code


def aware(d: datetime) -> datetime:
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def is_premium(user: User, at: datetime | None = None) -> bool:
    """A paid month that has not run out, or an admin (who always has every feature, with nothing to buy)."""
    from .admin import is_admin  # here, not at the top: admin is a small module, but keep billing importable on its own

    return is_admin(user) or (user.premium_until is not None and aware(user.premium_until) > (at or now()))


def extend_premium(user: User, days: int) -> None:
    """Add days of the monthly plan: to the end of the time still left, else from now."""
    start = max(now(), aware(user.premium_until)) if user.premium_until else now()
    user.premium_until = start + timedelta(days=days)


def fulfil(db: Db, order: PaymentOrder) -> bool:
    """Give the learner what the order is for, once. False when it had already been done (or the order was closed): safe to call again."""
    done = db.execute(update(PaymentOrder).where(PaymentOrder.id == order.id, PaymentOrder.status.in_(("pending", "expired", "cancelled"))).values(status="paid", paid_at=now()))
    if done.rowcount != 1:
        db.rollback()
        return False
    user = db.get(User, order.user_id) if order.user_id else None
    if user is not None:
        if order.premium_days:
            extend_premium(user, order.premium_days)
    db.commit()
    db.refresh(order)
    return True


def close(db: Db, order: PaymentOrder, status: str) -> None:
    """The learner cancelled or the link ran out: only an order that is still pending changes (a paid one stays paid)."""
    db.execute(update(PaymentOrder).where(PaymentOrder.id == order.id, PaymentOrder.status == "pending").values(status=status))
    db.commit()
    db.refresh(order)
