"""The keys page (/env): admin only, values go in and never come out, stored encrypted, applied at once, redeploy asked."""
import uuid
from types import SimpleNamespace

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import AdminAction, AppSecret, User
from app.services import admin as admin_service
from app.services import deploy_hook, secret_store

SECRET = "AIzaSyTESTKEY-0123456789abcdef"


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    """Each test starts with no stored keys remembered, no recent deploy, and the settings it touches put back afterwards."""
    secret_store.reset_for_tests()
    deploy_hook.reset_for_tests()
    settings = get_settings()
    for name in list(secret_store.EDITABLE) + ["secrets_master_key", "render_deploy_hook_url"]:
        monkeypatch.setattr(settings, name, getattr(settings, name))  # monkeypatch restores the original value
    yield
    secret_store.reset_for_tests()


@pytest.fixture()
def boss(client, monkeypatch):
    monkeypatch.setattr(admin_service, "get_settings", lambda: SimpleNamespace(admin_emails="boss@example.com"))
    me = client.get("/api/users/me").json()
    with SessionLocal() as db:
        u = db.get(User, uuid.UUID(me["id"]))
        u.google_sub, u.email, u.name = "sub-boss", "boss@example.com", "Linh Tran"
        db.commit()
    return me


@pytest.fixture()
def master(monkeypatch):
    monkeypatch.setattr(get_settings(), "secrets_master_key", Fernet.generate_key().decode())


@pytest.fixture()
def hook(monkeypatch):
    """A deploy hook whose calls are counted instead of sent."""
    calls = []

    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", "https://api.render.com/deploy/srv-test?key=hook-secret")
    monkeypatch.setattr(deploy_hook.urllib.request, "urlopen", lambda req, timeout=0: calls.append(req.full_url) or Response())
    return calls


def test_only_an_admin_can_open_the_keys(client):
    assert client.get("/api/admin/keys").status_code == 403
    assert client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}}).status_code == 403
    assert client.delete("/api/admin/keys/GEMINI_API_KEY").status_code == 403


def test_the_list_names_the_keys_and_never_a_value(client, boss, master):
    body = client.get("/api/admin/keys").json()
    names = {i["name"]: i for i in body["items"]}
    assert body["enabled"] is True and "GEMINI_API_KEY" in names
    assert names["GEMINI_API_KEY"]["set"] is False and names["GEMINI_API_KEY"]["source"] == "none"
    for forbidden in ("DATABASE_URL", "SECRETS_MASTER_KEY", "ADMIN_EMAILS", "RENDER_DEPLOY_HOOK_URL"):
        assert forbidden not in names
    assert client.get("/api/admin/keys").headers["cache-control"] == "no-store"


def test_saving_stores_it_encrypted_applies_it_and_shows_only_the_end(client, boss, master, hook):
    r = client.put("/api/admin/keys", json={"values": {"gemini_api_key": f"  {SECRET}  "}})
    assert r.status_code == 200
    assert SECRET not in r.text  # never in the answer
    item = next(i for i in r.json()["items"] if i["name"] == "GEMINI_API_KEY")
    assert item["set"] and item["source"] == "admin" and item["last4"] == SECRET[-4:]
    assert r.json()["saved"] == ["GEMINI_API_KEY"] and r.json()["deploy"] == "started"
    assert get_settings().gemini_api_key == SECRET  # in use now, no restart needed
    with SessionLocal() as db:
        row = db.get(AppSecret, "gemini_api_key")
        assert SECRET not in row.ciphertext and row.ciphertext.startswith("gAAAA")  # encrypted
    assert SECRET not in client.get("/api/admin/keys").text


def test_a_short_value_shows_none_of_itself(client, boss, master):
    client.put("/api/admin/keys", json={"values": {"R2_BUCKET": "bucket-1"}})
    item = next(i for i in client.get("/api/admin/keys").json()["items"] if i["name"] == "R2_BUCKET")
    assert item["set"] and item["last4"] == ""


def test_clearing_brings_the_environment_value_back(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "from-the-environment")
    secret_store.reset_for_tests()  # the app remembered the environment at start-up, before this test set its value
    client.get("/api/admin/keys")  # remembers what the environment gave
    client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}})
    assert get_settings().gemini_api_key == SECRET
    r = client.delete("/api/admin/keys/GEMINI_API_KEY")
    assert r.status_code == 200 and r.json()["cleared"] == "GEMINI_API_KEY"
    assert get_settings().gemini_api_key == "from-the-environment"
    item = next(i for i in r.json()["items"] if i["name"] == "GEMINI_API_KEY")
    assert item["source"] == "env"


@pytest.mark.parametrize("values", [{"DATABASE_URL": "x"}, {"SECRETS_MASTER_KEY": "x"}, {"ADMIN_EMAILS": "me@x.com"}, {"nope": "x"}])
def test_only_listed_keys_can_be_set(client, boss, master, values):
    r = client.put("/api/admin/keys", json={"values": values})
    assert r.status_code == 422 and r.json()["detail"] == "unknown_key"
    assert client.delete("/api/admin/keys/DATABASE_URL").status_code == 422


@pytest.mark.parametrize("value", ["", "   ", "line\nbreak", "x" * 2001])
def test_bad_values_are_refused_and_nothing_is_stored(client, boss, master, value):
    r = client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET, "PEXELS_API_KEY": value}})
    assert r.status_code == 422
    with SessionLocal() as db:
        assert db.scalars(select(AppSecret)).all() == []  # all or nothing


def test_without_a_master_key_nothing_can_be_saved(client, boss, monkeypatch):
    monkeypatch.setattr(get_settings(), "secrets_master_key", None)
    assert client.get("/api/admin/keys").json()["enabled"] is False
    r = client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}})
    assert r.status_code == 503 and r.json()["detail"] == "no_master_key"


def test_saving_twice_quickly_redeploys_once(client, boss, master, hook):
    assert client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}}).json()["deploy"] == "started"
    assert client.put("/api/admin/keys", json={"values": {"PEXELS_API_KEY": "pexels-0123456789"}}).json()["deploy"] == "cooldown"
    assert len(hook) == 1


def test_without_a_deploy_hook_it_still_saves(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", None)
    body = client.get("/api/admin/keys").json()
    assert body["redeploy"] is False
    assert client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}}).json()["deploy"] == "not_configured"


def test_a_failing_deploy_hook_does_not_hide_the_save_or_leak_its_url(client, boss, master, monkeypatch, caplog):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", "https://api.render.com/deploy/srv-test?key=hook-secret")

    def boom(req, timeout=0):
        raise OSError("network down")

    monkeypatch.setattr(deploy_hook.urllib.request, "urlopen", boom)
    r = client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}})
    assert r.status_code == 200 and r.json()["deploy"] == "failed"
    assert "hook-secret" not in caplog.text and "hook-secret" not in r.text


def test_the_log_names_the_key_but_never_its_value(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}})
    client.delete("/api/admin/keys/GEMINI_API_KEY")
    with SessionLocal() as db:
        rows = db.scalars(select(AdminAction).where(AdminAction.action.in_(["key_set", "key_clear"]))).all()
    assert [(r.action, r.detail) for r in rows] == [("key_set", "GEMINI_API_KEY"), ("key_clear", "GEMINI_API_KEY")]
    assert SECRET not in client.get("/api/admin/log").text


def test_a_key_that_cannot_be_decrypted_falls_back_to_the_environment(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "gemini_api_key", "from-the-environment")
    secret_store.reset_for_tests()
    client.put("/api/admin/keys", json={"values": {"GEMINI_API_KEY": SECRET}})
    monkeypatch.setattr(get_settings(), "secrets_master_key", Fernet.generate_key().decode())  # the master key was replaced
    with SessionLocal() as db:
        secret_store.apply_overrides(db)
    assert get_settings().gemini_api_key == "from-the-environment"
