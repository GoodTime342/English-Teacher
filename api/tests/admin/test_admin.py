"""Feedback from the flag button, and the admin pages that read it (and nothing sensitive besides)."""
import uuid
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import Feedback, User
from app.services import admin as admin_service
from app.services import storage as image_storage
from app.services.storage import MemoryStorage


@pytest.fixture()
def boss(client, monkeypatch):
    """The test browser's learner, made an admin: a Google account whose verified email is in ADMIN_EMAILS."""
    monkeypatch.setattr(admin_service, "get_settings", lambda: SimpleNamespace(admin_emails="Boss@Example.com, other@example.com"))
    me = client.get("/api/users/me").json()
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(me["id"]))
        u.google_sub, u.email, u.name = "sub-boss", "boss@example.com", "Linh Tran"
        db.commit()
    return me


def other_learner(client, device="other-device-0002", name="An Nguyen"):
    h = {"X-Device-Id": device}
    client.patch("/api/users/me", json={"name": name}, headers=h)
    return h


def send(client, headers=None, **kw):
    body = {"category": "bug", "message": "The button does nothing", "page": "/vocabulary", "version": "0.90", **kw}
    return client.post("/api/feedback", json=body, headers=headers or {})


def test_a_learner_can_send_a_note_and_it_is_checked(client):
    assert send(client).status_code == 201
    assert send(client, message="no").status_code == 422  # too short
    assert send(client, category="rant").status_code == 422
    assert send(client, message="x" * 2001).status_code == 422
    assert send(client, image_keys=["a", "b", "c", "d"]).status_code == 422


def test_ten_notes_a_day(client):
    for _ in range(10):
        assert send(client).status_code == 201
    assert send(client).status_code == 429


def test_screenshots_must_be_the_learners_own_uploads(client):
    assert client.post("/api/feedback/upload", json={"content_type": "image/png", "size": 1000}).status_code == 503  # no bucket
    storage = MemoryStorage()
    image_storage.set_storage(storage)
    assert client.post("/api/feedback/upload", json={"content_type": "text/html", "size": 10}).status_code == 422
    assert client.post("/api/feedback/upload", json={"content_type": "image/png", "size": 5_000_000}).status_code == 422
    up = client.post("/api/feedback/upload", json={"content_type": "image/png", "size": 1000}).json()
    assert send(client, image_keys=[up["image_key"]]).status_code == 422  # named but never uploaded
    storage.put(up["image_key"], b"x" * 1000, "image/png")
    assert send(client, image_keys=[up["image_key"]]).status_code == 201
    mine = client.get("/api/users/me").json()["id"]
    assert up["image_key"].startswith(f"feedback/{mine}/")
    storage.put("feedback/someone-else/a.png", b"x", "image/png")
    assert send(client, image_keys=["feedback/someone-else/a.png"]).status_code == 422  # not their folder
    assert send(client, image_keys=["words/shared/a.webp"]).status_code == 422


def test_only_an_admin_gets_in_and_a_password_account_never_counts(client, monkeypatch):
    monkeypatch.setattr(admin_service, "get_settings", lambda: SimpleNamespace(admin_emails="boss@example.com"))
    for path in ("/api/admin/overview", "/api/admin/users", "/api/admin/feedback"):
        assert client.get(path).status_code == 403
    assert client.get("/api/users/me").json()["admin"] is False
    me = client.get("/api/users/me").json()
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(me["id"]))
        u.email, u.password_hash = "boss@example.com", "x"  # the right address, but not verified by Google
        db.commit()
    assert client.get("/api/users/me").json()["admin"] is False and client.get("/api/admin/overview").status_code == 403
    monkeypatch.setattr(admin_service, "get_settings", lambda: SimpleNamespace(admin_emails=""))
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(me["id"]))
        u.google_sub = "s"
        db.commit()
    assert client.get("/api/admin/overview").status_code == 403  # nobody is an admin when the list is empty


def test_the_admin_reads_feedback_with_a_first_name_and_no_device_id(client, boss):
    h = other_learner(client)
    send(client, headers=h, message="Please add dark mode", category="idea")
    r = client.get("/api/admin/feedback")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1 and body["counts"] == {"new": 1, "read": 0, "done": 0}
    item = body["items"][0]
    assert item["message"] == "Please add dark mode" and item["category"] == "idea" and item["page"] == "/vocabulary" and item["version"] == "0.90"
    assert item["person"]["name"] == "An" and item["person"]["kind"] == "guest" and len(item["person"]["ref"]) == 8
    text = r.text.lower()
    assert "nguyen" not in text and "other-device" not in text  # a first name only, and no device id


def test_the_admin_sees_the_screenshots_and_sorts_notes(client, boss):
    storage = MemoryStorage()
    image_storage.set_storage(storage)
    up = client.post("/api/feedback/upload", json={"content_type": "image/png", "size": 10}).json()
    storage.put(up["image_key"], b"x" * 10, "image/png")
    send(client, image_keys=[up["image_key"]])
    item = client.get("/api/admin/feedback").json()["items"][0]
    assert item["images"] == [f"/api/dev-uploads/{up['image_key']}"]
    fid = item["id"]
    assert client.patch(f"/api/admin/feedback/{fid}", json={"status": "read"}).json()["status"] == "read"
    assert client.patch(f"/api/admin/feedback/{fid}", json={"status": "maybe"}).status_code == 422
    assert client.patch("/api/admin/feedback/9999", json={"status": "done"}).status_code == 404
    assert client.get("/api/admin/feedback?status=new").json()["total"] == 0
    assert client.get("/api/admin/feedback?status=read").json()["total"] == 1
    assert client.delete(f"/api/admin/feedback/{fid}").status_code == 204
    assert storage.head(up["image_key"]) is None and client.get("/api/admin/feedback").json()["total"] == 0


def test_the_user_list_shows_emails_and_counts_but_no_device_ids(client, boss):
    other_learner(client, "other-device-0003", "Bao Le")
    ov = client.get("/api/admin/overview").json()
    assert ov["users"] == 2 and ov["kinds"] == {"google": 1, "password": 0, "guest": 1} and ov["feedback_new"] == 0
    r = client.get("/api/admin/users")
    body = r.json()
    assert body["total"] == 2
    assert {u["name"] for u in body["items"]} == {"Linh", "Bao"}
    assert set(body["items"][0]) == {"id", "ref", "name", "email", "level", "kind", "joined", "last_active", "words", "disabled", "premium_until", "protected"}
    mine = next(u for u in body["items"] if u["name"] == "Linh")
    assert mine["email"] == "boss@example.com" and mine["protected"] is True and mine["kind"] == "google"  # the email of the account is shown; an admin is protected
    text = r.text.lower()
    assert "other-device" not in text and "test-device" not in text and "tran" not in text and "sub-boss" not in text  # no device id, surname or Google id


def test_a_note_outlives_its_sender(client, boss):
    h = other_learner(client, "other-device-0004")
    send(client, headers=h)
    other_id = client.get("/api/users/me", headers=h).json()["id"]
    with SessionLocal() as db:
        db.delete(db.get(User, uuid.UUID(other_id)))
        db.commit()
        assert db.query(Feedback).count() == 1  # Postgres sets user_id to null here (SQLite does not enforce it); either way the note is shown
    assert client.get("/api/admin/feedback").json()["items"][0]["person"]["kind"] == "deleted"


def test_the_overview_has_thirty_days_for_the_dashboard(client, boss):
    other_learner(client)
    o = client.get("/api/admin/overview").json()
    assert len(o["days"]) == 30 and o["days"][-1]["joined"] >= 2  # the admin and the other learner joined today
    assert set(o["days"][0]) == {"day", "joined", "active", "minutes", "reviews"}
    assert o["paid_30d"] == {"orders": 0, "amount": 0} and o["premium"] == 0


def test_the_log_comes_a_page_at_a_time(client, boss):
    from app.models import AdminAction

    with SessionLocal() as db:
        for i in range(7):
            db.add(AdminAction(admin_ref="a1", action="rename", target_ref=f"t{i}", detail=str(i)))
        db.commit()
    first = client.get("/api/admin/log?limit=5").json()
    second = client.get("/api/admin/log?limit=5&offset=5").json()
    assert first["total"] == second["total"] == 7
    assert len(first["items"]) == 5 and len(second["items"]) == 2
    assert {r["target"] for r in first["items"]}.isdisjoint({r["target"] for r in second["items"]})


def test_an_admin_always_has_premium(client, boss):
    assert client.get("/api/users/me").json()["premium"] is True
    b = client.get("/api/billing").json()
    assert b["premium"] is True and b["admin"] is True
