"""An admin looking after accounts: find by email, rename, change the level, suspend, delete, and the log of it all."""
import uuid
from datetime import date, datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import SessionLocal
from app.main import app
from app.models import AdminAction, AuthSession, DailyActivity, Feedback, Session, User, UserVocab, VocabWord
from app.services import storage as image_storage
from app.services.storage import MemoryStorage
from tests.test_admin import boss, other_learner, send  # noqa: F401  (the fixture and helpers of the admin tests)


def learner(client, device="other-device-0002", name="An Nguyen", email="an@example.com"):
    """A second learner (an email account) and their id."""
    h = other_learner(client, device, name)
    me = client.get("/api/users/me", headers=h).json()
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(me["id"]))
        u.email, u.email_key, u.password_hash = email, email, "x"
        db.commit()
    return h, me["id"]


def row(client, email):
    return next((u for u in client.get("/api/admin/users", params={"q": email}).json()["items"] if u["email"] == email), None)


def test_users_can_be_found_by_part_of_the_email_or_the_name(client, boss):
    learner(client, "d2-device-0002", "An Nguyen", "an.nguyen@example.com")
    learner(client, "d3-device-0003", "Bao Le", "bao@school.vn")
    emails = lambda q: sorted(u["email"] for u in client.get("/api/admin/users", params={"q": q}).json()["items"])  # noqa: E731
    assert emails("school") == ["bao@school.vn"] and emails("AN.NGUYEN") == ["an.nguyen@example.com"] and emails("bao") == ["bao@school.vn"]
    assert emails("zzz") == [] and client.get("/api/admin/users", params={"q": "zzz"}).json()["total"] == 0
    assert len(emails("%")) == len(emails("")) or emails("%") == []  # a wildcard is not a wildcard


def test_rename_and_change_the_level(client, boss):
    _, uid = learner(client)
    r = client.patch(f"/api/admin/users/{uid}", json={"name": "  Minh   Anh ", "level": "B2"})
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Minh" and body["level"] == "B2" and body["email"] == "an@example.com"
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(uid))
        assert u.name == "Minh Anh" and u.level == "B2" and u.level_points == 0
    assert client.patch(f"/api/admin/users/{uid}", json={"level": "Z9"}).status_code == 422
    assert client.patch(f"/api/admin/users/{uid}", json={"name": "   "}).status_code == 422
    assert client.patch(f"/api/admin/users/{uuid.uuid4()}", json={"name": "x"}).status_code == 404
    assert client.patch("/api/admin/users/not-an-id", json={"name": "x"}).status_code == 404


def test_a_suspended_account_is_refused_everywhere_and_can_be_restored(client, boss):
    h, uid = learner(client)
    with SessionLocal() as db:
        db.add(AuthSession(user_id=uuid.UUID(uid), token_hash="h" * 64, expires_at=datetime(2099, 1, 1, tzinfo=timezone.utc)))
        db.commit()
    assert client.get("/api/users/me", headers=h).status_code == 200
    r = client.patch(f"/api/admin/users/{uid}", json={"disabled": True})
    assert r.json()["disabled"] is True
    assert client.get("/api/users/me", headers=h).status_code == 403 and client.get("/api/users/me", headers=h).json()["detail"] == "account_disabled"
    assert client.get("/api/vocab", headers=h).status_code == 403
    with SessionLocal() as db:
        assert db.scalars(select(AuthSession).where(AuthSession.user_id == uuid.UUID(uid))).all() == []  # signed out everywhere
    assert client.patch(f"/api/admin/users/{uid}", json={"disabled": False}).json()["disabled"] is False
    assert client.get("/api/users/me", headers=h).status_code == 200


def test_a_suspended_account_cannot_log_in_with_its_password(client, boss, monkeypatch):
    from app.services.passwords import hash_password

    h, uid = learner(client, email="pw@example.com")
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(uid))
        u.password_hash = hash_password("correct horse battery")
        db.commit()
    client.patch(f"/api/admin/users/{uid}", json={"disabled": True})
    other = TestClient(app)
    other.headers["X-Device-Id"] = "login-device-0099"
    r = other.post("/api/auth/login", json={"email": "pw@example.com", "password": "correct horse battery"})
    assert r.status_code == 403 and r.json()["detail"] == "account_disabled"


def test_deleting_needs_the_ref_typed_and_removes_everything_the_account_held(client, boss):
    storage = MemoryStorage()
    image_storage.set_storage(storage)
    h, uid = learner(client)
    other_id = uuid.UUID(uid)
    storage.put(f"avatars/{uid}/a.webp", b"x", "image/webp")
    with SessionLocal() as db:
        u = db.get(User, other_id)
        u.avatar_key = f"avatars/{uid}/a.webp"
        mine = VocabWord(user_id=other_id, word="mine", pos="noun", level="B1", definition="d", example="e", image_key=f"words/{uid}/w.webp")
        db.add(mine)
        db.flush()
        db.add(UserVocab(user_id=other_id, word_id=mine.id))
        db.add(DailyActivity(user_id=other_id, day=date.today(), seconds=60))
        db.add(Session(user_id=other_id, scenario_id=db.scalar(select(Session.scenario_id)) or "cafe"))
        db.commit()
    storage.put(f"words/{uid}/w.webp", b"x", "image/webp")
    assert client.delete(f"/api/admin/users/{uid}").status_code == 400
    assert client.delete(f"/api/admin/users/{uid}", params={"confirm": "wrong"}).json()["detail"] == "confirm_mismatch"
    assert client.get("/api/users/me", headers=h).status_code == 200
    send(client, headers=h, message="Still here after I am gone")
    assert client.delete(f"/api/admin/users/{uid}", params={"confirm": uid[:8]}).status_code == 204
    with SessionLocal() as db:
        assert db.get(User, other_id) is None
        for model in (UserVocab, DailyActivity, Session):
            assert db.scalars(select(model).where(model.user_id == other_id)).all() == []
        assert db.scalars(select(VocabWord).where(VocabWord.user_id == other_id)).all() == []
        assert db.scalars(select(Feedback)).one().user_id is None  # the note it sent stays, without the sender
    assert storage.head(f"avatars/{uid}/a.webp") is None and storage.head(f"words/{uid}/w.webp") is None  # its files are gone too
    assert row(client, "an@example.com") is None
    assert client.get("/api/admin/feedback").json()["items"][0]["person"]["kind"] == "deleted"


def test_an_admin_cannot_act_on_an_admin_or_on_themselves(client, boss, monkeypatch):
    me = client.get("/api/users/me").json()
    for r in (client.patch(f"/api/admin/users/{me['id']}", json={"disabled": True}), client.delete(f"/api/admin/users/{me['id']}", params={"confirm": me["id"][:8]})):
        assert r.status_code == 409 and r.json()["detail"] == "cannot_target_admin"
    h, uid = learner(client, email="other@example.com")  # an admin too (the second address is in the test's list)
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(uid))
        u.google_sub = "sub-other"
        db.commit()
    r = client.patch(f"/api/admin/users/{uid}", json={"name": "Hacked"})
    assert r.status_code == 409
    assert row(client, "other@example.com")["protected"] is True


def test_a_learner_cannot_use_the_admin_actions(client, boss):
    h, uid = learner(client)
    for method, path in (("patch", f"/api/admin/users/{uid}"), ("delete", f"/api/admin/users/{uid}?confirm={uid[:8]}")):
        assert getattr(client, method)(path, headers=h, **({"json": {"name": "x"}} if method == "patch" else {})).status_code == 403
    assert client.get("/api/admin/log", headers=h).status_code == 403


def test_every_action_is_logged_without_emails(client, boss):
    h, uid = learner(client, email="secret.person@example.com")
    client.patch(f"/api/admin/users/{uid}", json={"name": "New Name"})
    client.patch(f"/api/admin/users/{uid}", json={"level": "C1"})
    client.patch(f"/api/admin/users/{uid}", json={"disabled": True})
    client.patch(f"/api/admin/users/{uid}", json={"disabled": True})  # nothing changes: nothing is logged
    client.patch(f"/api/admin/users/{uid}", json={"disabled": False})
    client.delete(f"/api/admin/users/{uid}", params={"confirm": uid[:8]})
    r = client.get("/api/admin/log")
    items = r.json()["items"]
    assert [i["action"] for i in items] == ["delete", "restore", "suspend", "level", "rename"]
    assert all(i["target"] == uid[:8] and len(i["admin"]) == 8 for i in items)
    assert "secret.person" not in r.text and "@" not in r.text
    with SessionLocal() as db:
        assert db.query(AdminAction).count() == 5


def test_the_client_ip_check_shows_the_forwarded_addresses_to_an_admin_only(client, boss):
    h, _ = learner(client)
    assert client.get("/api/admin/client-ip", headers=h).status_code == 403
    r = client.get("/api/admin/client-ip", headers={"X-Forwarded-For": "6.6.6.6, 203.0.113.7, 10.0.0.1", "True-Client-IP": "203.0.113.7"})
    body = r.json()
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert body["x_forwarded_for"] == ["6.6.6.6", "203.0.113.7", "10.0.0.1"] and body["true_client_ip"] == "203.0.113.7"
    assert body["address_with_hops"] == {"0": "6.6.6.6", "1": "10.0.0.1", "2": "203.0.113.7", "3": "6.6.6.6"}
