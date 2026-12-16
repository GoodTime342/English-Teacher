"""The keys page (/env): admin only, values go in and never come out, stored encrypted, applied at once, redeploy asked."""
import os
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
    for name in list(secret_store.EDITABLE) + sorted(secret_store.CONFIG) + ["secrets_master_key", "render_deploy_hook_url"]:
        monkeypatch.setattr(settings, name, getattr(settings, name))  # monkeypatch restores the original value
    monkeypatch.setattr(os, "environ", dict(os.environ))  # variables added by a test do not outlive it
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
    assert client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}}).status_code == 403
    assert client.delete("/api/admin/keys/OPENROUTER_API_KEY").status_code == 403


def test_the_list_names_the_keys_and_never_a_value(client, boss, master):
    body = client.get("/api/admin/keys").json()
    names = {i["name"]: i for i in body["items"]}
    assert body["enabled"] is True and "OPENROUTER_API_KEY" in names
    assert names["OPENROUTER_API_KEY"]["set"] is False and names["OPENROUTER_API_KEY"]["source"] == "none"
    for forbidden in ("DATABASE_URL", "SECRETS_MASTER_KEY", "ADMIN_EMAILS", "RENDER_DEPLOY_HOOK_URL"):
        assert forbidden not in names
    assert client.get("/api/admin/keys").headers["cache-control"] == "no-store"


def test_saving_stores_it_encrypted_applies_it_and_shows_only_the_end(client, boss, master, hook):
    r = client.put("/api/admin/keys", json={"values": {"openrouter_api_key": f"  {SECRET}  "}})
    assert r.status_code == 200
    assert SECRET not in r.text  # never in the answer
    item = next(i for i in r.json()["items"] if i["name"] == "OPENROUTER_API_KEY")
    assert item["set"] and item["source"] == "admin" and item["last4"] == SECRET[-4:]
    assert r.json()["saved"] == ["OPENROUTER_API_KEY"] and r.json()["deploy"] == "started"
    assert get_settings().openrouter_api_key == SECRET  # in use now, no restart needed
    with SessionLocal() as db:
        row = db.get(AppSecret, "openrouter_api_key")
        assert SECRET not in row.ciphertext and row.ciphertext.startswith("gAAAA")  # encrypted
    assert SECRET not in client.get("/api/admin/keys").text


def test_a_short_value_shows_none_of_itself(client, boss, master):
    client.put("/api/admin/keys", json={"values": {"R2_BUCKET": "bucket-1"}})
    item = next(i for i in client.get("/api/admin/keys").json()["items"] if i["name"] == "R2_BUCKET")
    assert item["set"] and item["last4"] == ""


def test_clearing_brings_the_environment_value_back(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "from-the-environment")
    secret_store.reset_for_tests()  # the app remembered the environment at start-up, before this test set its value
    client.get("/api/admin/keys")  # remembers what the environment gave
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    assert get_settings().openrouter_api_key == SECRET
    r = client.delete("/api/admin/keys/OPENROUTER_API_KEY")
    assert r.status_code == 200 and r.json()["cleared"] == "OPENROUTER_API_KEY"
    assert get_settings().openrouter_api_key == "from-the-environment"
    item = next(i for i in r.json()["items"] if i["name"] == "OPENROUTER_API_KEY")
    assert item["source"] == "env"


@pytest.mark.parametrize("name", [
    "DATABASE_URL", "SECRETS_MASTER_KEY", "ADMIN_EMAILS", "RENDER_DEPLOY_HOOK_URL",  # how the app is run and who may administer it
    "PUBLIC_URL", "COOKIE_SECURE", "CORS_ORIGINS", "GOOGLE_FAKE_TOKENS", "IMAGE_FETCH_ALLOW_PRIVATE",  # other settings: refused until listed
    "PATH", "HOME", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "PYTHONPATH", "HTTPS_PROXY", "SSL_CERT_FILE", "RENDER_EXTERNAL_URL", "PGHOST",  # the process itself
])
def test_dangerous_names_are_refused(client, boss, master, name):
    r = client.put("/api/admin/keys", json={"values": {name: "x" * 20}})
    assert r.status_code == 422 and r.json()["detail"] == "reserved_key"
    assert client.delete(f"/api/admin/keys/{name}").status_code == 422
    with SessionLocal() as db:
        assert db.scalars(select(AppSecret)).all() == []


@pytest.mark.parametrize("name", ["nope", "lower_case", "1ABC", "A", "HAS SPACE", "A-B", "É_X", "X" * 70, ""])
def test_badly_formed_names_are_refused(client, boss, master, name):
    r = client.put("/api/admin/keys", json={"values": {name: "value-12345"}})
    assert r.status_code == 422 and r.json()["detail"] == "bad_name"


def test_a_new_variable_can_be_added_and_becomes_an_environment_variable(client, boss, master, hook, monkeypatch):
    monkeypatch.delenv("MY_NEW_FLAG", raising=False)
    r = client.put("/api/admin/keys", json={"values": {"MY_NEW_FLAG": "  on-for-everybody  "}})
    assert r.status_code == 200 and r.json()["saved"] == ["MY_NEW_FLAG"] and r.json()["deploy"] == "started"
    assert os.environ["MY_NEW_FLAG"] == "on-for-everybody"  # in use now, for code that reads it by name
    assert "on-for-everybody" not in r.text
    item = next(i for i in r.json()["items"] if i["name"] == "MY_NEW_FLAG")
    assert item["custom"] is True and item["group"] == "Added" and item["source"] == "admin" and item["last4"] == "body"
    assert all(i["custom"] is False for i in r.json()["items"] if i["name"] != "MY_NEW_FLAG")
    with SessionLocal() as db:
        assert "on-for-everybody" not in db.get(AppSecret, "my_new_flag").ciphertext  # encrypted like the rest
    r = client.delete("/api/admin/keys/MY_NEW_FLAG")
    assert r.status_code == 200 and "MY_NEW_FLAG" not in os.environ  # removed: gone again
    assert all(i["name"] != "MY_NEW_FLAG" for i in r.json()["items"])


def test_removing_a_variable_restores_what_the_environment_had(client, boss, master, monkeypatch):
    monkeypatch.setenv("MY_NEW_FLAG", "from-render")
    client.put("/api/admin/keys", json={"values": {"MY_NEW_FLAG": "from-the-page"}})
    assert os.environ["MY_NEW_FLAG"] == "from-the-page"
    client.delete("/api/admin/keys/MY_NEW_FLAG")
    assert os.environ["MY_NEW_FLAG"] == "from-render"


def test_a_variable_is_applied_again_after_a_restart(client, boss, master, monkeypatch):
    monkeypatch.delenv("MY_NEW_FLAG", raising=False)
    client.put("/api/admin/keys", json={"values": {"MY_NEW_FLAG": "still-here-123"}})
    monkeypatch.delenv("MY_NEW_FLAG")  # a fresh process does not have it
    secret_store.reset_for_tests()
    with SessionLocal() as db:
        assert secret_store.apply_overrides(db) == 1
    assert os.environ["MY_NEW_FLAG"] == "still-here-123"


def test_a_setting_can_be_changed_and_is_checked_against_its_type(client, boss, master, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "analysis_model", "gemini-3.1-flash-lite")
    monkeypatch.setattr(settings, "news_fulltext", False)
    secret_store.reset_for_tests()
    r = client.put("/api/admin/keys", json={"values": {"ANALYSIS_MODEL": "gemini-flash-lite-latest", "NEWS_FULLTEXT": "true"}})
    assert r.status_code == 200
    assert settings.analysis_model == "gemini-flash-lite-latest" and settings.news_fulltext is True  # typed, not the string "true"
    assert "ANALYSIS_MODEL" not in os.environ
    assert client.put("/api/admin/keys", json={"values": {"NEWS_FULLTEXT": "maybe"}}).json()["detail"] == "invalid_value"
    assert settings.news_fulltext is True  # the bad value changed nothing
    client.delete("/api/admin/keys/ANALYSIS_MODEL")
    client.delete("/api/admin/keys/NEWS_FULLTEXT")
    assert settings.analysis_model == "gemini-3.1-flash-lite" and settings.news_fulltext is False


def test_a_bad_value_for_a_setting_stores_nothing(client, boss, master):
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET, "SESSION_DAYS": "x"}})
    assert r.status_code == 422  # session_days is not a listed setting: refused as a whole
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET, "NEWS_FULLTEXT": "maybe"}})
    assert r.status_code == 422 and r.json()["detail"] == "invalid_value"
    with SessionLocal() as db:
        assert db.scalars(select(AppSecret)).all() == []


def test_only_so_many_variables_can_be_added(client, boss, master, monkeypatch):
    for i in range(secret_store.MAX_ADDED):
        monkeypatch.delenv(f"VAR_{i:02}", raising=False)
    names = {f"VAR_{i:02}": f"value-{i:05}" for i in range(secret_store.MAX_ADDED)}
    assert client.put("/api/admin/keys", json={"values": names}).status_code == 200  # all of them in one request
    too_many = {f"BIG_{i:03}": "value-12345" for i in range(101)}
    assert client.put("/api/admin/keys", json={"values": too_many}).status_code == 422  # a request carries at most 100
    r = client.put("/api/admin/keys", json={"values": {"ONE_TOO_MANY": "value-12345"}})
    assert r.status_code == 422 and r.json()["detail"] == "too_many"
    assert client.put("/api/admin/keys", json={"values": {"VAR_00": "changed-12345"}}).status_code == 200  # changing one is fine
    for name in names:
        os.environ.pop(name, None)


@pytest.mark.parametrize("value", ["", "   ", "line\nbreak", "x" * 2001])
def test_bad_values_are_refused_and_nothing_is_stored(client, boss, master, value):
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET, "PEXELS_API_KEY": value}})
    assert r.status_code == 422
    with SessionLocal() as db:
        assert db.scalars(select(AppSecret)).all() == []  # all or nothing


def test_without_a_master_key_nothing_can_be_saved(client, boss, monkeypatch):
    monkeypatch.setattr(get_settings(), "secrets_master_key", None)
    assert client.get("/api/admin/keys").json()["enabled"] is False
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    assert r.status_code == 503 and r.json()["detail"] == "no_master_key"


def test_saving_twice_quickly_redeploys_once(client, boss, master, hook):
    assert client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}}).json()["deploy"] == "started"
    assert client.put("/api/admin/keys", json={"values": {"PEXELS_API_KEY": "pexels-0123456789"}}).json()["deploy"] == "cooldown"
    assert len(hook) == 1


def test_without_a_deploy_hook_it_still_saves(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", None)
    body = client.get("/api/admin/keys").json()
    assert body["redeploy"] is False
    assert client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}}).json()["deploy"] == "not_configured"


def test_a_failing_deploy_hook_does_not_hide_the_save_or_leak_its_url(client, boss, master, monkeypatch, caplog):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", "https://api.render.com/deploy/srv-test?key=hook-secret")

    def boom(req, timeout=0):
        raise OSError("network down")

    monkeypatch.setattr(deploy_hook.urllib.request, "urlopen", boom)
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    assert r.status_code == 200 and r.json()["deploy"] == "failed"
    assert "hook-secret" not in caplog.text and "hook-secret" not in r.text


def test_the_log_names_the_key_but_never_its_value(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    client.delete("/api/admin/keys/OPENROUTER_API_KEY")
    with SessionLocal() as db:
        rows = db.scalars(select(AdminAction).where(AdminAction.action.in_(["key_set", "key_clear"]))).all()
    assert [(r.action, r.detail) for r in rows] == [("key_set", "OPENROUTER_API_KEY"), ("key_clear", "OPENROUTER_API_KEY")]
    assert SECRET not in client.get("/api/admin/log").text


def test_a_key_that_cannot_be_decrypted_falls_back_to_the_environment(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "from-the-environment")
    secret_store.reset_for_tests()
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    monkeypatch.setattr(get_settings(), "secrets_master_key", Fernet.generate_key().decode())  # the master key was replaced
    with SessionLocal() as db:
        secret_store.apply_overrides(db)
    assert get_settings().openrouter_api_key == "from-the-environment"


def test_many_variables_can_be_saved_in_one_go_and_redeploy_once(client, boss, master, hook, monkeypatch):
    values = {f"BULK_{i:02}": f"value-number-{i:03}" for i in range(30)}
    for name in values:
        monkeypatch.delenv(name, raising=False)
    r = client.put("/api/admin/keys", json={"values": values})
    assert r.status_code == 200 and sorted(r.json()["saved"]) == sorted(values) and r.json()["deploy"] == "started"
    assert all(os.environ[n] == v for n, v in values.items())
    assert len(hook) == 1  # thirty variables, one redeploy
    assert sum(i["custom"] for i in r.json()["items"]) == 30
    assert "value-number-" not in r.text


def test_one_bad_name_among_many_stores_none_of_them(client, boss, master):
    values = {"GOOD_ONE": "value-12345", "ALSO_GOOD": "value-67890", "DATABASE_URL": "x" * 20}
    r = client.put("/api/admin/keys", json={"values": values})
    assert r.status_code == 422 and r.json()["detail"] == "reserved_key"
    with SessionLocal() as db:
        assert db.scalars(select(AppSecret)).all() == []
    assert "GOOD_ONE" not in os.environ


def test_only_an_admin_can_ask_for_a_redeploy(client):
    assert client.post("/api/admin/redeploy").status_code == 403


def test_redeploy_now_calls_the_hook_once_and_is_logged(client, boss, hook):
    assert client.post("/api/admin/redeploy").json() == {"deploy": "started"}
    assert client.post("/api/admin/redeploy").json() == {"deploy": "cooldown"}
    assert len(hook) == 1
    with SessionLocal() as db:
        rows = db.scalars(select(AdminAction).where(AdminAction.action == "redeploy")).all()
    assert [r.detail for r in rows] == ["started", "cooldown"]
    assert "hook-secret" not in client.get("/api/admin/log").text


def test_redeploy_without_a_hook_says_so(client, boss, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", None)
    assert client.post("/api/admin/redeploy").json() == {"deploy": "not_configured"}


# ---- an admin can look at a stored value --------------------------------------------------------------------------------------------------


def test_only_an_admin_can_reveal(client):
    assert client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").status_code == 403


def test_reveal_shows_the_stored_value_once_asked_and_nothing_else_does(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": f"  {SECRET}  "}})
    r = client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal")
    assert r.status_code == 200 and r.json() == {"name": "OPENROUTER_API_KEY", "value": SECRET, "source": "admin"}
    assert r.headers["cache-control"] == "no-store"
    assert SECRET not in client.get("/api/admin/keys").text  # the list still never carries a value
    assert SECRET not in client.get("/api/admin/log").text


def test_reveal_works_for_an_added_variable_and_a_setting(client, boss, master, monkeypatch):
    monkeypatch.delenv("MY_NEW_FLAG", raising=False)
    client.put("/api/admin/keys", json={"values": {"MY_NEW_FLAG": "plain-flag-value", "ANALYSIS_MODEL": "gemini-flash-lite-latest"}})
    assert client.post("/api/admin/keys/MY_NEW_FLAG/reveal").json()["value"] == "plain-flag-value"
    assert client.post("/api/admin/keys/ANALYSIS_MODEL/reveal").json()["value"] == "gemini-flash-lite-latest"


def test_a_key_that_comes_from_the_server_settings_can_be_shown_too(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "from-render-only-12345")
    secret_store.reset_for_tests()
    r = client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal")
    assert r.status_code == 200 and r.json() == {"name": "OPENROUTER_API_KEY", "value": "from-render-only-12345", "source": "env"}
    assert r.headers["cache-control"] == "no-store"
    assert "from-render-only" not in client.get("/api/admin/keys").text  # the list still never carries a value


def test_the_value_saved_on_the_page_wins_and_the_server_settings_come_back_after_removing_it(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "from-render-only-12345")
    secret_store.reset_for_tests()
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    assert client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").json() == {"name": "OPENROUTER_API_KEY", "value": SECRET, "source": "admin"}
    client.delete("/api/admin/keys/OPENROUTER_API_KEY")
    assert client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").json()["value"] == "from-render-only-12345"


def test_a_key_that_is_not_set_anywhere_has_no_value_to_show(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "pexels_api_key", None)
    secret_store.reset_for_tests()
    r = client.post("/api/admin/keys/PEXELS_API_KEY/reveal")
    assert r.status_code == 404 and r.json()["detail"] == "not_set"
    assert client.post("/api/admin/keys/NEVER_SET_VAR/reveal").status_code == 404


def test_a_guarded_key_from_the_server_settings_is_never_shown(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "english_tutor_api_key", "tutor-from-render-12345")
    secret_store.reset_for_tests()
    r = client.post("/api/admin/keys/ENGLISH_TUTOR_API_KEY/reveal")
    assert r.status_code == 403 and r.json()["detail"] == "not_revealable" and "tutor-from-render" not in r.text


def test_a_look_at_a_server_setting_is_logged_as_such_never_with_the_value(client, boss, master, monkeypatch):
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "from-render-only-12345")
    secret_store.reset_for_tests()
    client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal")
    with SessionLocal() as db:
        rows = db.scalars(select(AdminAction).where(AdminAction.action == "key_view")).all()
    assert [r.detail for r in rows] == ["OPENROUTER_API_KEY (server settings)"]
    assert "from-render-only" not in client.get("/api/admin/log").text


@pytest.mark.parametrize("name,reason", [("DATABASE_URL", "reserved_key"), ("PATH", "reserved_key"), ("lower_case", "bad_name")])
def test_reveal_refuses_names_that_cannot_be_stored(client, boss, master, name, reason):
    r = client.post(f"/api/admin/keys/{name}/reveal")
    assert r.status_code == 422 and r.json()["detail"] == reason


def test_a_look_is_logged_by_name_never_by_value(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal")
    client.post("/api/admin/keys/PEXELS_API_KEY/reveal")  # nothing stored: not logged as a look
    with SessionLocal() as db:
        rows = db.scalars(select(AdminAction).where(AdminAction.action == "key_view")).all()
    assert [r.detail for r in rows] == ["OPENROUTER_API_KEY"]
    assert SECRET not in client.get("/api/admin/log").text


def test_an_admin_can_only_look_so_often(client, boss, master):
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    codes = [client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").status_code for _ in range(secret_store.REVEAL_LIMIT + 2)]
    assert codes == [200] * secret_store.REVEAL_LIMIT + [429, 429]
    assert SECRET not in client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").text  # the refusal carries no value


def test_failed_looks_count_against_the_limit_too(client, boss, master):
    codes = [client.post("/api/admin/keys/PEXELS_API_KEY/reveal").status_code for _ in range(secret_store.REVEAL_LIMIT + 1)]
    assert codes[-1] == 429 and set(codes[:-1]) == {404}


def test_reveal_needs_the_master_key_that_stored_it(client, boss, master, monkeypatch):
    client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET}})
    monkeypatch.setattr(get_settings(), "secrets_master_key", Fernet.generate_key().decode())  # the master key was replaced
    r = client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal")
    assert r.status_code == 409 and r.json()["detail"] == "cannot_decrypt" and SECRET not in r.text
    monkeypatch.setattr(get_settings(), "secrets_master_key", None)
    assert client.post("/api/admin/keys/OPENROUTER_API_KEY/reveal").status_code == 503


def test_a_line_break_in_a_value_is_reported_as_such(client, boss, master):
    r = client.put("/api/admin/keys", json={"values": {"PEXELS_API_KEY": "line\nbreak"}})
    assert r.status_code == 422 and r.json()["detail"] == "bad_value"


def test_a_variable_refused_since_it_was_saved_is_marked_and_can_still_be_removed(client, boss, master, monkeypatch):
    """FOO_URL saved as a plain variable; a later release makes it a setting of the app, so the page may no longer set it."""
    monkeypatch.delenv("FOO_URL", raising=False)
    assert client.put("/api/admin/keys", json={"values": {"FOO_URL": "https://example.com/x"}}).status_code == 200
    item = next(i for i in client.get("/api/admin/keys").json()["items"] if i["name"] == "FOO_URL")
    assert item["ignored"] is False
    monkeypatch.setattr(secret_store, "BLOCKED_NAMES", secret_store.BLOCKED_NAMES | {"FOO_URL"})
    item = next(i for i in client.get("/api/admin/keys").json()["items"] if i["name"] == "FOO_URL")
    assert item["ignored"] is True  # the page says it is not applied
    assert client.put("/api/admin/keys", json={"values": {"FOO_URL": "x"}}).json()["detail"] == "reserved_key"  # cannot be set again
    r = client.delete("/api/admin/keys/FOO_URL")
    assert r.status_code == 200 and all(i["name"] != "FOO_URL" for i in r.json()["items"])  # ... but it can be removed
    with SessionLocal() as db:
        assert db.get(AppSecret, "foo_url") is None


def test_removing_an_unknown_reserved_name_is_still_refused(client, boss, master):
    assert client.delete("/api/admin/keys/DATABASE_URL").json()["detail"] == "reserved_key"


def test_a_hook_render_refuses_is_reported_as_rejected_with_its_status(client, boss, monkeypatch, caplog):
    import urllib.error

    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", "https://api.render.com/deploy/srv-test?key=hook-secret")

    def refused(req, timeout=0):
        raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, None)

    monkeypatch.setattr(deploy_hook.urllib.request, "urlopen", refused)
    r = client.post("/api/admin/redeploy")
    assert r.json()["deploy"] == "rejected"
    assert "HTTP 404" in caplog.text and "hook-secret" not in caplog.text
    assert client.post("/api/admin/redeploy").json()["deploy"] == "rejected"  # no cooldown after a refusal: it can be tried again at once


def test_spaces_and_quotes_pasted_around_the_hook_are_ignored(client, boss, hook, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", '  "https://api.render.com/deploy/srv-test?key=hook-secret"\n')
    assert client.post("/api/admin/redeploy").json()["deploy"] == "started"
    assert hook == ["https://api.render.com/deploy/srv-test?key=hook-secret"]


def test_a_hook_that_is_not_https_is_not_called(client, boss, hook, monkeypatch):
    monkeypatch.setattr(get_settings(), "render_deploy_hook_url", "api.render.com/deploy/srv-test?key=hook-secret")
    assert client.post("/api/admin/redeploy").json()["deploy"] == "rejected" and hook == []


def test_a_refusal_names_the_variable_but_never_its_value(client, boss, master):
    r = client.put("/api/admin/keys", json={"values": {"OPENROUTER_API_KEY": SECRET, "DATABASE_URL": "postgres://secret-db"}})
    assert r.status_code == 422 and r.json() == {"detail": "reserved_key", "name": "DATABASE_URL"}
    assert SECRET not in r.text and "secret-db" not in r.text


def test_the_english_tutor_url_can_be_changed_with_its_keys_typed_again(client, boss, master, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "english_tutor_url", "https://tutor.example.com")
    monkeypatch.setattr(settings, "english_tutor_api_key", "render-key-0123456789")
    secret_store.reset_for_tests()
    # alone (what a hijacked session would do: it does not know the keys): refused, nothing saved
    r = client.put("/api/admin/keys", json={"values": {"ENGLISH_TUTOR_URL": "https://evil.example.net"}})
    assert r.status_code == 422 and r.json() == {"detail": "url_needs_keys", "name": "ENGLISH_TUTOR_URL"}
    r = client.put("/api/admin/keys", json={"values": {"ENGLISH_TUTOR_URL": "https://evil.example.net", "ENGLISH_TUTOR_API_KEY": "only-one-of-the-two"}})
    assert r.json()["detail"] == "url_needs_keys"
    assert settings.english_tutor_url == "https://tutor.example.com" and settings.english_tutor_api_key == "render-key-0123456789"
    # with both keys typed again (what the admin who set the tutor up does): saved and in use
    r = client.put("/api/admin/keys", json={"values": {
        "ENGLISH_TUTOR_URL": "https://english-tutor-dev.up.railway.app", "ENGLISH_TUTOR_API_KEY": "new-key-0123456789",
        "ENGLISH_TUTOR_TOKEN_SECRET": "new-secret-0123456789", "TEACHER_ENGINE": "english_tutor",
    }})
    assert r.status_code == 200
    assert settings.english_tutor_url == "https://english-tutor-dev.up.railway.app" and settings.english_tutor_on
    # the same URL again (a trailing slash aside) is not a move: no keys needed
    assert client.put("/api/admin/keys", json={"values": {"ENGLISH_TUTOR_URL": "https://english-tutor-dev.up.railway.app/"}}).status_code == 200
    # removing it gives Render's value back, which needs nothing
    assert client.delete("/api/admin/keys/ENGLISH_TUTOR_URL").status_code == 200
    assert settings.english_tutor_url == "https://tutor.example.com"


@pytest.mark.parametrize("url", ["http://tutor.example.com", "ftp://tutor.example.com", "tutor.example.com", "https://", "https://a b.com"])
def test_the_english_tutor_url_must_be_https(client, boss, master, url):
    r = client.put("/api/admin/keys", json={"values": {"ENGLISH_TUTOR_URL": url, "ENGLISH_TUTOR_API_KEY": "k" * 20, "ENGLISH_TUTOR_TOKEN_SECRET": "s" * 20}})
    assert r.status_code == 422 and r.json() == {"detail": "invalid_value", "name": "ENGLISH_TUTOR_URL"}


# ---- keys that guard where keys are sent are never shown ------------------------------------------------------------------------------------

TUTOR = {"ENGLISH_TUTOR_API_KEY": "tutor-api-key-0123456789", "ENGLISH_TUTOR_TOKEN_SECRET": "tutor-token-secret-0123456789"}


@pytest.mark.parametrize("name", sorted(TUTOR))
def test_a_key_that_guards_a_url_is_never_shown_even_when_saved(client, boss, master, hook, name):
    client.put("/api/admin/keys", json={"values": {**TUTOR, "ENGLISH_TUTOR_URL": "https://tutor.example.com"}})
    r = client.post(f"/api/admin/keys/{name}/reveal")
    assert r.status_code == 403 and r.json()["detail"] == "not_revealable"
    assert TUTOR[name] not in r.text
    with SessionLocal() as db:
        assert db.scalars(select(AdminAction).where(AdminAction.action == "key_view")).all() == []  # nothing was shown, nothing logged as a look


def test_the_list_says_which_keys_can_be_shown(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {**TUTOR, "OPENROUTER_API_KEY": SECRET, "ENGLISH_TUTOR_URL": "https://tutor.example.com"}})
    items = {i["name"]: i for i in client.get("/api/admin/keys").json()["items"]}
    assert items["ENGLISH_TUTOR_API_KEY"]["revealable"] is False and items["ENGLISH_TUTOR_TOKEN_SECRET"]["revealable"] is False
    assert items["OPENROUTER_API_KEY"]["revealable"] is True and items["PEXELS_API_KEY"]["revealable"] is True


def test_the_url_itself_can_still_be_shown(client, boss, master, hook):
    client.put("/api/admin/keys", json={"values": {**TUTOR, "ENGLISH_TUTOR_URL": "https://tutor.example.com"}})
    assert client.post("/api/admin/keys/ENGLISH_TUTOR_URL/reveal").json()["value"] == "https://tutor.example.com"


def test_a_hijacked_session_cannot_read_the_keys_and_send_them_to_its_own_server(client, boss, master, hook):
    """The attack the two rules together stop: read the keys in use, then save a URL of one's own server together with them."""
    client.put("/api/admin/keys", json={"values": {**TUTOR, "ENGLISH_TUTOR_URL": "https://tutor.example.com"}})
    stolen = {n: client.post(f"/api/admin/keys/{n}/reveal") for n in TUTOR}
    assert all(r.status_code == 403 for r in stolen.values())  # step 1 fails: the keys cannot be read
    r = client.put("/api/admin/keys", json={"values": {"ENGLISH_TUTOR_URL": "https://evil.example.org"}})  # step 2 without them
    assert r.status_code == 422 and r.json()["detail"] == "url_needs_keys"
    assert get_settings().english_tutor_url == "https://tutor.example.com"


def test_forwarded_hops_and_the_time_zone_can_be_set_on_the_page_and_nonsense_is_refused(client, boss, master):
    settings = get_settings()
    r = client.put("/api/admin/keys", json={"values": {"FORWARDED_HOPS": "3", "APP_TIMEZONE": "Asia/Bangkok"}})
    assert r.status_code == 200
    assert settings.forwarded_hops == 3 and settings.app_timezone == "Asia/Bangkok"  # applied at once, typed
    for name, value in (("FORWARDED_HOPS", "-1"), ("FORWARDED_HOPS", "11"), ("FORWARDED_HOPS", "two"), ("APP_TIMEZONE", "Not/A_Zone")):
        r = client.put("/api/admin/keys", json={"values": {name: value}})
        assert r.status_code == 422 and r.json() == {"detail": "invalid_value", "name": name}
    assert settings.forwarded_hops == 3
    client.delete("/api/admin/keys/FORWARDED_HOPS")
    assert settings.forwarded_hops == 0  # back to the environment's
