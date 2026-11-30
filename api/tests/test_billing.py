"""Paying with PayOS: the price list, making a payment link, settling an order once (return page or webhook), and spending credits."""
from datetime import timedelta

import pytest

from app.config import get_settings
from app.db import SessionLocal
from app.models import CreditEntry, PaymentOrder, User, now
from app.services import billing, payos

CHECKSUM = "test-checksum-key"


@pytest.fixture()
def pay(monkeypatch):
    """PayOS set up, and a pretend PayOS: links are made, and the status of an order is whatever the test sets."""
    s = get_settings()
    for k, v in (("payos_client_id", "cid"), ("payos_api_key", "key"), ("payos_checksum_key", CHECKSUM), ("public_url", "https://parlavo.test")):
        monkeypatch.setattr(s, k, v)
    fake = {"status": "PENDING", "links": [], "cancelled": []}

    def create_link(order_code, amount, description, return_url, cancel_url, item_name):
        fake["links"].append({"order_code": order_code, "amount": amount, "description": description, "return_url": return_url, "cancel_url": cancel_url})
        return {"checkoutUrl": f"https://pay.payos.test/web/{order_code}", "paymentLinkId": f"link{order_code}"}

    monkeypatch.setattr(payos, "create_link", create_link)
    monkeypatch.setattr(payos, "get_status", lambda code: fake["status"])
    monkeypatch.setattr(payos, "cancel", lambda code: fake["cancelled"].append(code))
    return fake


def sign_in(client, email="pay@example.com"):
    r = client.post("/api/auth/register", json={"email": email, "password": "correct-horse-1", "name": "Pay"})
    assert r.status_code in (200, 201), r.text


def webhook_body(order_code, amount, code="00", tamper=False):
    data = {"orderCode": order_code, "amount": amount, "description": f"Parlavo {order_code}", "accountNumber": "123", "reference": "FT1", "transactionDateTime": "2026-11-30 10:00:00", "currency": "VND", "paymentLinkId": "x", "code": code, "desc": "success", "counterAccountBankId": None}
    body = {"code": code, "desc": "success", "success": code == "00", "data": data, "signature": payos.sign(data, CHECKSUM)}
    if tamper:
        body["data"] = {**data, "amount": 1}
    return body


def user_row(client):
    me = client.get("/api/users/me").json()
    with SessionLocal() as db:
        return db.get(User, __import__("uuid").UUID(me["id"]))


def test_price_list_needs_no_payos(client):
    r = client.get("/api/billing")
    assert r.status_code == 200
    body = r.json()
    assert body["enabled"] is False and body["account"] is False and body["credits"] == 0 and body["premium"] is False
    assert {p["id"] for p in body["products"]} == {"credits_50", "credits_150", "credits_400", "premium_month"}


def test_guest_cannot_pay(client, pay):
    r = client.post("/api/billing/checkout", json={"product": "credits_50"})
    assert r.status_code == 403 and r.json()["detail"] == "account_required"


def test_unknown_product_and_not_set_up(client, monkeypatch):
    sign_in(client)
    assert client.post("/api/billing/checkout", json={"product": "free_money"}).status_code == 422
    for k in ("payos_client_id", "payos_api_key", "payos_checksum_key"):
        monkeypatch.setattr(get_settings(), k, None)
    r = client.post("/api/billing/checkout", json={"product": "credits_50"})
    assert r.status_code == 503 and r.json()["detail"] == "payments_not_set_up"


def test_checkout_makes_a_link(client, pay):
    sign_in(client)
    r = client.post("/api/billing/checkout", json={"product": "credits_150"})
    assert r.status_code == 201, r.text
    code = r.json()["order"]["code"]
    assert r.json()["checkout_url"] == f"https://pay.payos.test/web/{code}"
    link = pay["links"][0]
    assert link["amount"] == 129_000 and link["return_url"] == f"https://parlavo.test/billing?order={code}" and link["cancel_url"].endswith("&cancel=1")
    assert len(link["description"]) <= 25
    assert client.get("/api/billing").json()["credits"] == 0  # nothing until it is paid


def test_return_page_settles_a_paid_order_once(client, pay):
    sign_in(client)
    code = client.post("/api/billing/checkout", json={"product": "credits_50"}).json()["order"]["code"]
    assert client.get(f"/api/billing/orders/{code}").json()["order"]["status"] == "pending"
    pay["status"] = "PAID"
    first = client.get(f"/api/billing/orders/{code}").json()
    assert first["order"]["status"] == "paid" and first["credits"] == 50
    assert client.get(f"/api/billing/orders/{code}").json()["credits"] == 50  # asking again gives nothing more
    with SessionLocal() as db:
        assert db.query(CreditEntry).count() == 1


def test_webhook_settles_and_checks_signature_and_amount(client, pay):
    sign_in(client)
    code = client.post("/api/billing/checkout", json={"product": "credits_400"}).json()["order"]["code"]
    assert client.post("/api/billing/webhook", json=webhook_body(code, 299_000, tamper=True)).status_code == 400
    assert client.post("/api/billing/webhook", json={"code": "00", "success": True, "data": {"orderCode": code, "amount": 299_000}, "signature": "nope"}).status_code == 400
    assert client.get("/api/billing").json()["credits"] == 0
    assert client.post("/api/billing/webhook", json=webhook_body(code, 1)).status_code == 200  # signed, but not the price: gives nothing
    assert client.get("/api/billing").json()["credits"] == 0
    assert client.post("/api/billing/webhook", json=webhook_body(code, 299_000)).status_code == 200
    assert client.post("/api/billing/webhook", json=webhook_body(code, 299_000)).status_code == 200  # PayOS retries
    assert client.get("/api/billing").json()["credits"] == 400


def test_webhook_for_an_unknown_order_is_fine(client, pay):
    """PayOS sends a sample payment when the webhook address is saved: it must be answered 200."""
    assert client.post("/api/billing/webhook", json=webhook_body(123, 3000)).status_code == 200


def test_monthly_plan_adds_thirty_days_each_time(client, pay):
    sign_in(client)
    for _ in range(2):
        code = client.post("/api/billing/checkout", json={"product": "premium_month"}).json()["order"]["code"]
        pay["status"] = "PAID"
        client.get(f"/api/billing/orders/{code}")
        pay["status"] = "PENDING"
    until = user_row(client).premium_until
    assert billing.is_premium(user_row(client))
    assert timedelta(days=59) < until.replace(tzinfo=now().tzinfo) - now() <= timedelta(days=60)
    assert client.get("/api/billing").json()["premium"] is True


def test_cancel_closes_a_pending_order(client, pay):
    sign_in(client)
    code = client.post("/api/billing/checkout", json={"product": "credits_50"}).json()["order"]["code"]
    r = client.get(f"/api/billing/orders/{code}?cancelled=true")
    assert r.json()["order"]["status"] == "cancelled" and pay["cancelled"] == [code]


def test_orders_are_private(client, pay):
    sign_in(client)
    code = client.post("/api/billing/checkout", json={"product": "credits_50"}).json()["order"]["code"]
    client.cookies.clear()
    client.headers["X-Device-Id"] = "other-device-0002"
    assert client.get(f"/api/billing/orders/{code}").status_code == 404


def test_pending_limit(client, pay):
    sign_in(client)
    for _ in range(billing.PENDING_LIMIT):
        assert client.post("/api/billing/checkout", json={"product": "credits_50"}).status_code == 201
    assert client.post("/api/billing/checkout", json={"product": "credits_50"}).status_code == 429


def test_spend_credits_and_premium_is_free(client, pay):
    sign_in(client)
    me = user_row(client)
    with SessionLocal() as db:
        u = db.get(User, me.id)
        u.credits = 3
        db.commit()
        assert billing.spend(db, u, 2, "pronunciation") is True and u.credits == 1
        with pytest.raises(billing.InsufficientCredits):
            billing.spend(db, u, 2, "pronunciation")
        assert u.credits == 1
        u.premium_until = now() + timedelta(days=1)
        db.commit()
        assert billing.spend(db, u, 5, "pronunciation") is False and u.credits == 1
        assert [e.delta for e in db.query(CreditEntry).all()] == [-2]


def test_signature_matches_payos_documentation():
    """The signed text is key=value pairs sorted by key (PayOS's documented way)."""
    assert payos.sign({"orderCode": 1, "amount": 2, "z": None}, "k") == payos.sign({"z": "", "amount": 2, "orderCode": 1}, "k")
