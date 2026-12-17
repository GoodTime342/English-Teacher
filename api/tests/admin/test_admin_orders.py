"""An admin and the money: the list of orders, asking PayOS again about one, and giving or taking away Premium."""
import uuid
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import PaymentOrder, User
from app.services import billing, payos
from tests.admin.test_admin import boss, other_learner  # noqa: F401  (the fixture and helpers of the admin tests)
from tests.admin.test_admin_manage import learner
from tests.test_billing import pay  # noqa: F401  (PayOS set up, and a pretend one)


def order(uid, code=123456789012, status="pending"):
    with SessionLocal() as db:
        db.add(PaymentOrder(user_id=uuid.UUID(uid) if uid else None, order_code=code, product="premium_month", premium_days=30, amount=99_000, status=status))
        db.commit()
    return code


def premium_until(uid):
    with SessionLocal() as db:
        until = db.get(User, uuid.UUID(uid)).premium_until
    return billing.aware(until) if until else None


def days_left(uid):
    return (premium_until(uid) - datetime.now(timezone.utc)) / timedelta(days=1)


def actions(client):
    return [(i["action"], i["target"], i["detail"]) for i in client.get("/api/admin/log").json()["items"]]


def test_orders_are_listed_filtered_and_found(client, boss):
    _, uid = learner(client)
    order(uid, 111111111111, "paid")
    order(None, 222222222222, "pending")
    listed = lambda **p: [o["code"] for o in client.get("/api/admin/orders", params=p).json()["items"]]  # noqa: E731
    assert sorted(listed()) == ["111111111111", "222222222222"]
    assert listed(status="paid") == ["111111111111"] and listed(q="22222") == ["222222222222"] and listed(q="AN@example") == ["111111111111"]
    assert listed(q="zzz") == [] and client.get("/api/admin/orders", params={"limit": 1}).json()["total"] == 2
    gone = client.get("/api/admin/orders", params={"q": "22222"}).json()["items"][0]
    assert gone["person"]["kind"] == "deleted" and gone["amount"] == 99_000


def test_checking_a_paid_order_gives_the_days_once(client, boss, pay):
    _, uid = learner(client)
    code = order(uid, status="expired")  # the learner paid, but the site had already given up on the order
    pay["status"] = "PAID"
    r = client.post(f"/api/admin/orders/{code}/check")
    assert r.status_code == 200 and r.json()["payos"] == "PAID" and r.json()["order"]["status"] == "paid"
    assert 29.9 < days_left(uid) <= 30
    client.post(f"/api/admin/orders/{code}/check")
    assert 29.9 < days_left(uid) <= 30
    assert ("order_check", uid[:8], f"{code}: PAID") in actions(client)


def test_checking_an_unpaid_order_gives_nothing(client, boss, pay):
    _, uid = learner(client)
    code = order(uid)
    assert client.post(f"/api/admin/orders/{code}/check").json()["order"]["status"] == "pending"
    pay["status"] = "CANCELLED"
    assert client.post(f"/api/admin/orders/{code}/check").json()["order"]["status"] == "cancelled"
    assert premium_until(uid) is None
    assert client.post("/api/admin/orders/999/check").status_code == 404


def test_checking_when_payos_is_off_or_fails(client, boss, pay, monkeypatch):
    _, uid = learner(client)
    code = order(uid)

    def down(_):
        raise payos.PayosError("payos_unreachable")

    monkeypatch.setattr(payos, "get_status", down)
    r = client.post(f"/api/admin/orders/{code}/check")
    assert r.status_code == 502 and r.json()["detail"] == "payos_unreachable"
    monkeypatch.setattr(payos, "configured", lambda: False)
    assert client.post(f"/api/admin/orders/{code}/check").status_code == 503


def test_give_extend_and_take_away_premium(client, boss):
    _, uid = learner(client)
    r = client.post(f"/api/admin/users/{uid}/premium", json={"days": 10})
    assert r.status_code == 200 and r.json()["premium_until"].endswith("+00:00")
    client.post(f"/api/admin/users/{uid}/premium", json={"days": 5})
    assert 14.9 < days_left(uid) <= 15
    r = client.delete(f"/api/admin/users/{uid}/premium")
    assert r.json()["premium_until"] is None and premium_until(uid) is None
    client.delete(f"/api/admin/users/{uid}/premium")  # nothing to take: nothing logged
    assert [a for a, _, _ in actions(client)].count("premium_revoke") == 1
    for days in (0, -1, 367):
        assert client.post(f"/api/admin/users/{uid}/premium", json={"days": days}).status_code == 422


def test_premium_is_not_for_guests_or_admins(client, boss):
    h = other_learner(client)
    guest = client.get("/api/users/me", headers=h).json()["id"]
    r = client.post(f"/api/admin/users/{guest}/premium", json={"days": 30})
    assert r.status_code == 409 and r.json()["detail"] == "account_required"
    me = client.get("/api/users/me").json()["id"]
    assert client.post(f"/api/admin/users/{me}/premium", json={"days": 30}).status_code == 409
    assert client.delete(f"/api/admin/users/{me}/premium").status_code == 409


def test_only_an_admin_may(client):
    assert client.get("/api/admin/orders").status_code == 403
    assert client.post("/api/admin/orders/1/check").status_code == 403
    assert client.post(f"/api/admin/users/{uuid.uuid4()}/premium", json={"days": 1}).status_code == 403
    assert client.delete(f"/api/admin/users/{uuid.uuid4()}/premium").status_code == 403
