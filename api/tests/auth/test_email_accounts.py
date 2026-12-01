"""Accounts made with an email and a password: a guest registering keeps their progress, signing in, passwords stored safely."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.main import app
from app.models import AuthSession, User
from app.routers import auth as auth_router
from app.services import auth as auth_service
from app.services.passwords import hash_password, verify_password

PASSWORD = "correct horse battery"


@pytest.fixture(autouse=True)
def _fresh_limits(client):
    auth_router._hits.clear()
    auth_router._wrong.clear()


def register(c, email="Lan@Example.com", password=PASSWORD, **extra):
    return c.post("/api/auth/register", json={"email": email, "password": password, **extra})


def login(c, email="lan@example.com", password=PASSWORD):
    return c.post("/api/auth/login", json={"email": email, "password": password})


def me(c):
    return c.get("/api/users/me").json()


def other_device(name="second-device-0002"):
    c = TestClient(app)
    c.headers["X-Device-Id"] = name
    return c


def words(c):
    return {w["word"] for w in c.get("/api/vocab").json()["words"]}


def user_row(**where):
    with SessionLocal() as db:
        return db.scalar(select(User).filter_by(**where))


# ---- registering from a guest profile ----

def test_signing_up_without_asking_for_the_guest_makes_a_new_empty_account(client):
    guest = me(client)
    client.post("/api/vocab/words", json={"word": "stayhere", "pos": "noun", "level": "B1", "definition": "mine"})
    r = register(client)  # the login screen: no claim_guest
    assert r.status_code == 200 and r.json()["how"] == "created"
    assert r.json()["user"]["id"] != guest["id"]
    assert "stayhere" not in words(client)  # the guest's words stay with the guest


def test_a_guest_keeps_everything_when_they_register(client):
    guest = me(client)
    client.patch("/api/users/me", json={"name": "Minh", "goal": "Travel"})
    client.post("/api/vocab/words", json={"word": "keepme", "pos": "noun", "level": "B1", "definition": "mine"})
    before = words(client)
    r = register(client, claim_guest=True)
    assert r.status_code == 200 and r.json()["how"] == "claimed"
    user = r.json()["user"]
    assert user["id"] == guest["id"] and user["name"] == "Minh" and user["goal"] == "Travel"  # the same profile, not a new one
    assert user["account"] == {"provider": "password", "email": "lan@example.com", "verified": True}  # the email is kept trimmed and lower case
    assert words(client) == before and "keepme" in before


def test_a_guest_without_a_name_takes_the_name_given(client):
    assert me(client)["name"] == ""
    assert register(client, name="  Lan   Anh ").json()["user"]["name"] == "Lan Anh"


def test_the_browsers_old_device_id_no_longer_opens_the_account(client):
    guest = me(client)
    register(client, claim_guest=True)
    other = other_device("test-device-0001")  # the id the guest used to have
    assert me(other)["id"] != guest["id"] and me(other)["account"] is None


def test_a_brand_new_visitor_registering_gets_a_new_account(client):
    c = other_device("never-seen-device-1")
    r = register(c)
    assert r.json()["how"] == "created"  # nothing to keep: no profile had been made on this device yet
    assert r.json()["user"]["account"]["email"] == "lan@example.com"


def test_the_session_cookie_is_httponly_lax_and_signs_the_browser_in(client):
    r = register(client)
    header = r.headers["set-cookie"].lower()
    assert "tw_session=" in header and "httponly" in header and "samesite=lax" in header
    assert me(client)["account"]["provider"] == "password"


def test_registering_works_like_any_profile_afterwards(client):
    register(client)
    assert client.post("/api/vocab/words", json={"word": "later", "pos": "noun", "level": "B1", "definition": "after"}).status_code in (200, 201)
    assert "later" in words(client)
    assert client.patch("/api/users/me", json={"name": "New name"}).json()["name"] == "New name"


# ---- passwords are stored safely and never given back ----

def test_the_password_is_kept_only_as_a_salted_hash_and_never_returned(client):
    r = register(client)
    assert PASSWORD not in r.text and "scrypt" not in r.text and "password_hash" not in r.text
    assert "scrypt" not in client.get("/api/users/me").text
    row = user_row(email_key="lan@example.com")
    assert row.password_hash.startswith("scrypt$") and PASSWORD not in row.password_hash
    assert verify_password(PASSWORD, row.password_hash) and not verify_password(PASSWORD + "x", row.password_hash)


def test_two_accounts_with_the_same_password_have_different_hashes():
    assert hash_password(PASSWORD) != hash_password(PASSWORD)


@pytest.mark.parametrize("stored", [None, "", "plain", "scrypt$1$2", "bcrypt$a$b$c$d$e", "scrypt$16384$8$1$zz$zz", "scrypt$16384$8$1$00$00$extra"])
def test_a_missing_or_damaged_stored_value_never_matches(stored):
    assert verify_password(PASSWORD, stored) is False


def test_a_hash_made_with_other_costs_still_checks():
    import hashlib
    salt = bytes(range(16))
    digest = hashlib.scrypt(b"abc12345", salt=salt, n=2**10, r=8, p=1, dklen=32)
    assert verify_password("abc12345", f"scrypt${2**10}$8$1${salt.hex()}${digest.hex()}")


# ---- what is refused ----

@pytest.mark.parametrize("email", ["", "plain", "a@b", "@example.com", "a b@example.com", "a@@example.com", "x" * 101 + "@example.com"])
def test_a_bad_email_is_refused_and_nothing_changes(client, email):
    r = register(client, email=email)
    assert r.status_code == 422 and r.json()["detail"] == "invalid_email"
    assert me(client)["account"] is None


@pytest.mark.parametrize("password", ["", "short", "1234567", " " * 10, "x" * 129, "lan@example.com", "LAN@EXAMPLE.COM"])
def test_a_weak_password_is_refused_and_nothing_changes(client, password):
    r = register(client, password=password)
    assert r.status_code == 422 and r.json()["detail"] == "weak_password"
    assert me(client)["account"] is None and user_row(email_key="lan@example.com") is None


def test_eight_characters_is_enough_and_so_is_the_longest_allowed(client):
    assert register(client, email="a1@example.com", password="12345678").status_code == 200
    assert register(other_device("device-number-3"), email="a2@example.com", password="x" * 128).status_code == 200


def test_an_oversized_request_is_refused(client):
    assert register(client, password="x" * 300).status_code == 422
    assert register(client, email="a" * 300 + "@example.com").status_code == 422


def test_an_address_can_only_be_registered_once_whatever_its_case(client):
    register(client)
    r = register(other_device(), email="LAN@example.COM", password="another password")
    assert r.status_code == 409 and r.json()["detail"] == "email_taken"
    assert login(other_device("third-device-0003")).status_code == 200  # the first account is untouched


def test_an_address_used_by_a_google_account_is_taken_too(client):
    with SessionLocal() as db:
        db.add(User(device_id="acct-x", google_sub="g-1", email="Lan@Example.com", name="G"))
        db.commit()
    guest = me(client)
    client.post("/api/vocab/words", json={"word": "mine", "pos": "noun", "level": "B1", "definition": "x"})
    r = register(client)
    assert r.status_code == 409 and r.json()["detail"] == "email_taken"
    assert me(client)["id"] == guest["id"] and me(client)["account"] is None and "mine" in words(client)  # the guest is left alone
    assert user_row(email_key="lan@example.com") is None


def test_a_race_for_the_same_address_ends_in_taken_not_in_a_crash(client, monkeypatch):
    other = register(other_device("racer-device-0001"))
    assert other.status_code == 200
    monkeypatch.setattr(auth_service, "email_in_use", lambda db, email: False)  # both passed the check
    guest = me(client)
    r = register(client)
    assert r.status_code == 409 and r.json()["detail"] == "email_taken"
    assert me(client)["id"] == guest["id"] and me(client)["account"] is None


def test_someone_already_signed_in_cannot_register_another_account(client):
    register(client)
    r = register(client, email="other@example.com")
    assert r.status_code == 409 and r.json()["detail"] == "already_signed_in"
    assert user_row(email_key="other@example.com") is None


def test_registering_needs_the_device_header(client):
    del client.headers["X-Device-Id"]
    assert register(client).status_code == 401
    client.headers["X-Device-Id"] = "short"
    assert register(client).status_code == 401
    assert user_row(email_key="lan@example.com") is None


def test_a_google_guest_state_cannot_be_registered_over(client):
    """A profile that is already an account is never turned into another one."""
    register(client)
    other = other_device("test-device-0001")  # the old guest id: now a fresh guest, not the account
    assert register(other, email="two@example.com").status_code == 200
    assert user_row(email_key="lan@example.com").id != user_row(email_key="two@example.com").id


# ---- signing in ----

def test_signing_in_on_another_device_opens_the_same_account(client):
    first = register(client).json()["user"]
    client.post("/api/vocab/words", json={"word": "keepme", "pos": "noun", "level": "B1", "definition": "mine"})
    second = other_device()
    r = login(second, email=" LAN@example.com ")
    assert r.status_code == 200 and r.json()["how"] == "login"
    assert r.json()["user"]["id"] == first["id"] and "keepme" in words(second)
    assert "httponly" in r.headers["set-cookie"].lower()


def test_signing_in_leaves_the_browsers_guest_profile_as_it_was(client):
    register(other_device("account-device-001"))
    client.post("/api/vocab/words", json={"word": "guestword", "pos": "noun", "level": "B1", "definition": "x"})
    guest = me(client)
    assert login(client).status_code == 200
    assert me(client)["id"] != guest["id"] and "guestword" not in words(client)  # not merged
    client.post("/api/auth/logout")
    assert me(client)["id"] == guest["id"] and "guestword" in words(client)  # and still there after signing out


def test_a_wrong_password_and_an_unknown_email_get_the_same_answer(client):
    register(client)
    other = other_device()
    wrong = login(other, password="not the password")
    unknown = login(other, email="nobody@example.com")
    bad = login(other, email="not an email")
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json()) == (bad.status_code, bad.json()) == (401, {"detail": "invalid_credentials"})
    assert "set-cookie" not in wrong.headers and me(other)["account"] is None


def test_a_google_account_has_no_password_to_sign_in_with(client):
    with SessionLocal() as db:
        db.add(User(device_id="acct-y", google_sub="g-2", email="lan@example.com", name="G"))
        db.commit()
    for password in ("", PASSWORD, "None", "null"):
        assert login(other_device(), password=password).status_code == 401


def test_the_password_is_case_sensitive(client):
    register(client)
    assert login(other_device(), password=PASSWORD.upper()).status_code == 401


def test_signing_in_needs_the_device_header(client):
    register(client)
    c = TestClient(app)
    assert login(c).status_code == 401
    c.headers["X-Device-Id"] = "long-enough-device"
    assert login(c).status_code == 200


def test_signing_in_again_replaces_the_session(client):
    register(client)
    with SessionLocal() as db:
        assert len(db.scalars(select(AuthSession)).all()) == 1
    assert login(client).status_code == 200
    with SessionLocal() as db:
        assert len(db.scalars(select(AuthSession)).all()) == 1


def test_signing_out_ends_the_session_and_the_account_can_sign_back_in(client):
    register(client)
    assert me(client)["account"] is not None
    assert client.post("/api/auth/logout").status_code == 204
    assert me(client)["account"] is None
    assert login(client).status_code == 200 and me(client)["account"]["provider"] == "password"


# ---- guessing ----

def test_too_many_wrong_passwords_for_one_address_make_it_wait(client):
    register(client)
    other = other_device()
    codes = [login(other, password=f"wrong guess {i}").status_code for i in range(8)]
    assert codes == [401] * 8
    assert login(other).status_code == 429  # even the right password waits
    assert login(other, email="someone-else@example.com").status_code == 401  # another address is not affected


def test_a_right_password_clears_the_count(client, monkeypatch):
    monkeypatch.setattr(auth_router, "WRONG_PASSWORDS", (3, 900))
    register(client)
    other = other_device()
    for _ in range(2):
        assert login(other, password="wrong guess").status_code == 401
    assert login(other).status_code == 200
    for _ in range(2):
        assert login(other, password="wrong guess").status_code == 401
    assert login(other).status_code == 200


def test_old_wrong_guesses_are_forgotten(client, monkeypatch):
    register(client)
    other = other_device()
    monkeypatch.setattr(auth_router, "WRONG_PASSWORDS", (2, 0.05))
    for _ in range(2):
        assert login(other, password="nope nope nope").status_code == 401
    import time
    time.sleep(0.1)
    assert login(other).status_code == 200


def test_sign_in_and_registration_attempts_share_the_per_address_limit(client, monkeypatch):
    monkeypatch.setattr(auth_router, "ATTEMPTS", (3, 60))
    auth_router._hits.clear()
    codes = [login(client, email=f"x{i}@example.com").status_code for i in range(5)]
    assert codes == [401, 401, 401, 429, 429]
    assert register(client, email="y@example.com").status_code == 429


# ---- the switch ----

def test_email_accounts_can_be_switched_off(client, monkeypatch):
    s = get_settings()
    assert client.get("/api/auth/config").json()["password_login"] is True
    monkeypatch.setattr(s, "email_signup", False)
    assert client.get("/api/auth/config").json()["password_login"] is False
    assert register(client).status_code == 404 and login(client).status_code == 404
    assert user_row(email_key="lan@example.com") is None
