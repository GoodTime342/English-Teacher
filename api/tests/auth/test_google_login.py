"""Signing in with Google: the credential's checks, guest profiles becoming accounts, sessions and cookies."""
import datetime as dt
import hashlib
import json
import time

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi.testclient import TestClient
from google.auth import jwt as google_jwt
from google.auth.crypt import RSASigner
from google.auth.exceptions import TransportError

from app.config import get_settings
from app.db import SessionLocal
from app.main import app, refuse_fake_tokens_on_render
from app.models import AuthNonce, AuthSession, User
from app.routers import auth as auth_router
from app.services import auth as auth_service

CLIENT_ID = "123-test.apps.googleusercontent.com"


# ---- a pretend Google: our own keys, published the way Google publishes its certificates ----

def make_key(kid="key-1"):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "pretend google")])
    now = dt.datetime.now(dt.timezone.utc)
    cert = x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now - dt.timedelta(days=1)).not_valid_after(now + dt.timedelta(days=30)).sign(key, hashes.SHA256())
    private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    return {"kid": kid, "private": private, "cert": cert.public_bytes(serialization.Encoding.PEM).decode()}


class Published:
    def __init__(self, certs: dict[str, str]):
        self.certs, self.calls = certs, 0

    def __call__(self, url, method="GET", body=None, headers=None, timeout=10, **kw):
        self.calls += 1
        return type("Resp", (), {"status": 200, "data": json.dumps(self.certs).encode(), "headers": {}})()


KEY = make_key()


def claims(**over):
    base = {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "sub": "1100", "email": "lan@example.com", "email_verified": True, "name": "Lan Anh", "iat": int(time.time()), "exp": int(time.time()) + 3600}
    base.update(over)
    return {k: v for k, v in base.items() if v is not None}


def sign(payload, key=KEY):
    return google_jwt.encode(RSASigner.from_string(key["private"], key["kid"]), payload, key_id=key["kid"]).decode()


@pytest.fixture()
def google(client, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "google_client_id", CLIENT_ID)
    published = Published({KEY["kid"]: KEY["cert"]})
    auth_service.set_google_request(published)
    auth_router._hits.clear()
    yield published
    auth_service.set_google_request(None)


def nonce(client):
    r = client.get("/api/auth/nonce")
    assert r.status_code == 200, r.text
    return r.json()["nonce"]


def sign_in(c, token=None, **over):
    """Sign in on client `c` with a correctly signed token (claims can be changed), carrying a fresh nonce unless nonce=None/str."""
    n = over.pop("nonce", "fresh")
    n = nonce(c) if n == "fresh" else n
    claim = over.pop("claim_guest", None)
    extra = {} if claim is None else {"claim_guest": claim}
    return c.post("/api/auth/google", json={"credential": token or sign(claims(nonce=n, **over)), **extra})


def device(c, name):
    c.headers["X-Device-Id"] = name
    return c


def second_device(name="second-device-0002"):
    c = TestClient(app)
    c.headers["X-Device-Id"] = name
    return c


def me(c):
    return c.get("/api/users/me").json()


# ---- config and nonces ----

def test_the_sign_in_screen_is_told_the_client_id_only_when_google_is_set_up(client, monkeypatch):
    assert client.get("/api/auth/config").json() == {"google_client_id": None, "password_login": True, "email_confirmation": False}
    monkeypatch.setattr(get_settings(), "google_client_id", CLIENT_ID)
    assert client.get("/api/auth/config").json() == {"google_client_id": CLIENT_ID, "password_login": True, "email_confirmation": False}


def test_nonces_are_random_and_kept_briefly(client):
    a, b = nonce(client), nonce(client)
    assert a != b and len(a) >= 24
    with SessionLocal() as db:
        assert {n.nonce for n in db.query(AuthNonce)} == {a, b}


def test_old_nonces_are_cleared_when_new_ones_are_made(client):
    n = nonce(client)
    with SessionLocal() as db:
        db.get(AuthNonce, n).expires_at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)
        db.commit()
    nonce(client)
    with SessionLocal() as db:
        assert db.get(AuthNonce, n) is None


# ---- the credential ----

def test_a_good_credential_signs_in(client, google):
    r = sign_in(client)
    assert r.status_code == 200
    body = r.json()
    assert body["how"] == "created" and body["user"]["account"] == {"provider": "google", "email": "lan@example.com", "verified": True} and body["user"]["name"] == "Lan Anh"
    assert google.calls == 1


def test_the_signing_keys_are_fetched_once_not_at_every_sign_in(client, google, monkeypatch):
    cached = auth_service._CachedCerts.__new__(auth_service._CachedCerts)
    cached.inner, cached.cache = google, {}
    auth_service.set_google_request(cached)
    sign_in(client)
    sign_in(second_device())
    assert google.calls == 1


@pytest.mark.parametrize("what,over,status,code", [
    ("another app's credential (wrong audience)", {"aud": "someone-else.apps.googleusercontent.com"}, 401, "invalid_google_token"),
    ("an expired credential", {"exp": int(time.time()) - 3600, "iat": int(time.time()) - 7200}, 401, "invalid_google_token"),
    ("one from another issuer", {"iss": "https://evil.example.com"}, 401, "invalid_google_token"),
    ("an unverified email", {"email_verified": False}, 403, "email_not_verified"),
    ("no email", {"email": None}, 403, "email_not_verified"),
    ("no subject", {"sub": None}, 401, "invalid_google_token"),
])
def test_a_credential_that_does_not_check_out_is_refused(client, google, what, over, status, code):
    r = sign_in(client, **over)
    assert (r.status_code, r.json()["detail"]) == (status, code), what
    assert not client.cookies.get(auth_service.SESSION_COOKIE)
    with SessionLocal() as db:
        assert db.query(User).filter(User.google_sub.is_not(None)).count() == 0 and db.query(AuthSession).count() == 0


def test_a_forged_credential_is_refused(client, google):
    other = make_key("key-1")  # the same key id as Google's, but not Google's key
    assert sign_in(client, token=sign(claims(nonce=nonce(client)), key=other)).json()["detail"] == "invalid_google_token"
    unknown = make_key("never-published")
    assert sign_in(client, token=sign(claims(nonce=nonce(client)), key=unknown)).json()["detail"] == "invalid_google_token"
    good = sign(claims(nonce=nonce(client)))
    head, body, sig = good.split(".")
    assert sign_in(client, token=f"{head}.{body}.{sig[:-4]}AAAA").json()["detail"] == "invalid_google_token"  # signature changed
    tampered = json.loads(__import__("base64").urlsafe_b64decode(body + "=="))
    tampered["email"] = "boss@example.com"
    forged_body = __import__("base64").urlsafe_b64encode(json.dumps(tampered).encode()).decode().rstrip("=")
    assert sign_in(client, token=f"{head}.{forged_body}.{sig}").json()["detail"] == "invalid_google_token"  # claims changed, signature not
    unsigned = __import__("base64").urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').decode().rstrip("=") + "." + body + "."
    assert sign_in(client, token=unsigned).json()["detail"] == "invalid_google_token"  # "alg: none"
    assert sign_in(client, token="not a token at all, just some text here").json()["detail"] == "invalid_google_token"
    with SessionLocal() as db:
        assert db.query(User).filter(User.google_sub.is_not(None)).count() == 0


def test_google_not_set_up_or_not_reachable(client, monkeypatch):
    token = sign(claims(nonce="x" * 24))
    assert client.post("/api/auth/google", json={"credential": token}).json()["detail"] == "google_off"  # no client id
    monkeypatch.setattr(get_settings(), "google_client_id", CLIENT_ID)

    def down(*a, **k):
        raise TransportError("no network")

    auth_service.set_google_request(down)
    try:
        r = sign_in(client)
        assert r.status_code == 503 and r.json()["detail"] == "google_unavailable"
    finally:
        auth_service.set_google_request(None)


def test_the_credential_must_have_a_sensible_size(client, google):
    assert client.post("/api/auth/google", json={"credential": "short"}).status_code == 422
    assert client.post("/api/auth/google", json={"credential": "x" * 5000}).status_code == 422
    assert client.post("/api/auth/google", json={}).status_code == 422


# ---- nonces ----

def test_the_credential_must_carry_a_nonce_this_server_issued_once(client, google):
    assert sign_in(client, nonce=None).json()["detail"] == "invalid_nonce"
    assert sign_in(client, nonce="never-issued-by-this-server").json()["detail"] == "invalid_nonce"
    n = nonce(client)
    assert sign_in(client, nonce=n).status_code == 200
    replay = sign_in(second_device(), nonce=n)  # the same credential again, from anywhere
    assert replay.status_code == 401 and replay.json()["detail"] == "invalid_nonce"
    with SessionLocal() as db:
        assert db.get(AuthNonce, n) is None


def test_an_expired_nonce_is_refused(client, google):
    n = nonce(client)
    with SessionLocal() as db:
        db.get(AuthNonce, n).expires_at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)
        db.commit()
    assert sign_in(client, nonce=n).json()["detail"] == "invalid_nonce"


# ---- a guest becomes the account ----

def test_signing_in_without_asking_for_the_guest_makes_a_new_account(client, google):
    guest = me(client)
    r = sign_in(client)  # the login screen: no claim_guest
    assert r.json()["how"] == "created" and r.json()["user"]["id"] != guest["id"]


def test_a_guest_keeps_everything_when_they_sign_in_for_the_first_time(client, google):
    guest = me(client)
    client.patch("/api/users/me", json={"name": "Minh", "goal": "Travel"})
    client.post("/api/vocab/words", json={"word": "keepme", "pos": "noun", "level": "B1", "definition": "mine"})
    words_before = {w["word"] for w in client.get("/api/vocab").json()["words"]}
    r = sign_in(client, claim_guest=True)
    assert r.json()["how"] == "claimed"
    user = r.json()["user"]
    assert user["id"] == guest["id"] and user["name"] == "Minh" and user["goal"] == "Travel"  # the same profile, not a new one
    assert user["account"]["email"] == "lan@example.com"
    assert {w["word"] for w in client.get("/api/vocab").json()["words"]} == words_before and "keepme" in words_before


def test_a_guest_without_a_name_takes_the_google_name(client, google):
    client.get("/api/users/me")
    assert sign_in(client).json()["user"]["name"] == "Lan Anh"


def test_the_browsers_old_device_id_no_longer_opens_the_account(client, google):
    client.post("/api/vocab/words", json={"word": "secretword", "pos": "noun", "level": "B1"})
    account_id = me(client)["id"]
    sign_in(client, claim_guest=True)
    with SessionLocal() as db:
        assert db.get(User, __import__("uuid").UUID(account_id)).device_id.startswith("acct-")
    stranger = device(TestClient(app), "test-device-0001")  # someone with the old id, but no session
    other = me(stranger)
    assert other["id"] != account_id and other["account"] is None and other["name"] == ""
    assert "secretword" not in {w["word"] for w in stranger.get("/api/vocab").json()["words"]}


def test_signing_in_on_another_device_opens_the_same_account(client, google):
    client.post("/api/vocab/words", json={"word": "followme", "pos": "noun", "level": "B1"})
    client.patch("/api/users/me", json={"name": "Minh"})
    first = sign_in(client, claim_guest=True).json()["user"]
    phone = second_device()
    phone_guest = me(phone)  # the phone had its own guest profile
    r = sign_in(phone)
    assert r.json()["how"] == "login" and r.json()["user"]["id"] == first["id"]
    assert me(phone)["name"] == "Minh" and "followme" in {w["word"] for w in phone.get("/api/vocab").json()["words"]}
    with SessionLocal() as db:
        assert db.get(User, __import__("uuid").UUID(phone_guest["id"])) is not None  # the phone's guest profile is left alone


def test_a_brand_new_learner_gets_a_new_account(client, google):
    r = sign_in(client)  # this browser has never called the API: no guest to keep
    assert r.json()["how"] == "created"
    assert me(client)["account"]["email"] == "lan@example.com"


def test_different_google_accounts_are_different_learners(client, google):
    a = sign_in(client, sub="A", email="a@example.com").json()["user"]
    b = sign_in(second_device(), sub="B", email="b@example.com").json()["user"]
    assert a["id"] != b["id"] and a["account"]["email"] == "a@example.com" and b["account"]["email"] == "b@example.com"


def test_signing_in_as_someone_else_from_a_signed_in_browser_does_not_hijack_the_first_account(client, google):
    a = sign_in(client, sub="A", email="a@example.com").json()["user"]
    r = sign_in(client, sub="B", email="b@example.com")  # same browser, still signed in as A
    assert r.json()["how"] == "created" and r.json()["user"]["id"] != a["id"]
    assert me(client)["account"]["email"] == "b@example.com"
    with SessionLocal() as db:
        assert db.query(User).filter(User.google_sub == "A").one().email == "a@example.com"


def test_a_changed_email_is_kept_up_to_date(client, google):
    sign_in(client, email="old@example.com")
    sign_in(second_device(), email="new@example.com")
    with SessionLocal() as db:
        assert db.query(User).filter(User.google_sub == "1100").one().email == "new@example.com"


# ---- the session cookie ----

def test_the_session_cookie_is_httponly_lax_and_lasts_the_configured_time(client, google):
    r = sign_in(client)
    header = r.headers["set-cookie"]
    assert header.startswith(f"{auth_service.SESSION_COOKIE}=") and "HttpOnly" in header and "SameSite=lax" in header and "Path=/" in header
    assert f"Max-Age={get_settings().session_days * 86400}" in header and "Secure" not in header  # plain http here


def test_the_cookie_is_secure_behind_an_https_proxy_or_when_asked(client, google, monkeypatch):
    r = client.post("/api/auth/google", json={"credential": sign(claims(nonce=nonce(client)))}, headers={"X-Forwarded-Proto": "https"})
    assert "Secure" in r.headers["set-cookie"]
    monkeypatch.setattr(get_settings(), "cookie_secure", "true")
    assert "Secure" in sign_in(second_device()).headers["set-cookie"]
    monkeypatch.setattr(get_settings(), "cookie_secure", "false")
    r = second_device().post("/api/auth/google", json={"credential": sign(claims(nonce=nonce(client)))}, headers={"X-Forwarded-Proto": "https"})
    assert "Secure" not in r.headers["set-cookie"]


def test_only_a_hash_of_the_session_token_is_kept(client, google):
    sign_in(client)
    token = client.cookies.get(auth_service.SESSION_COOKIE)
    assert len(token) >= 40
    with SessionLocal() as db:
        rows = db.query(AuthSession).all()
        assert len(rows) == 1 and rows[0].token_hash == hashlib.sha256(token.encode()).hexdigest() and token not in rows[0].token_hash


def test_signed_in_requests_use_the_account_whatever_device_id_they_carry(client, google):
    sign_in(client)
    account = me(client)
    client.headers["X-Device-Id"] = "some-other-device-id"
    assert me(client)["id"] == account["id"]  # the session decides, not the device id


def test_a_session_without_the_device_header_is_refused(client, google):
    sign_in(client)
    del client.headers["X-Device-Id"]
    assert client.get("/api/users/me").status_code == 401
    assert client.patch("/api/users/me", json={"name": "x"}).status_code == 401
    client.headers["X-Device-Id"] = "bad id!"
    assert client.get("/api/users/me").status_code == 401


def test_an_unknown_or_expired_session_falls_back_to_the_guest_of_the_device(client, google):
    sign_in(client)
    real = client.cookies.get(auth_service.SESSION_COOKIE)
    control = device(TestClient(app), "test-device-0098")
    control.cookies.set(auth_service.SESSION_COOKIE, real, domain="testserver.local")
    assert me(control)["account"] is not None  # the same cookie does work while the session is alive, so the checks below are real
    stranger = device(TestClient(app), "test-device-0001")
    stranger.cookies.set(auth_service.SESSION_COOKIE, "not-a-real-session-token-at-all-just-text", domain="testserver.local")
    assert me(stranger)["account"] is None
    with SessionLocal() as db:
        db.query(AuthSession).update({AuthSession.expires_at: dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=1)})
        db.commit()
    expired = device(TestClient(app), "test-device-0099")
    expired.cookies.set(auth_service.SESSION_COOKIE, real, domain="testserver.local")
    assert me(expired)["account"] is None  # the session has run out


def test_a_session_belongs_to_one_account(client, google):
    sign_in(client, sub="A", email="a@example.com")
    b = second_device()
    sign_in(b, sub="B", email="b@example.com")
    assert me(client)["account"]["email"] == "a@example.com" and me(b)["account"]["email"] == "b@example.com"
    assert me(client)["id"] != me(b)["id"]


def test_the_account_works_like_any_profile_with_the_session(client, google):
    sign_in(client)
    assert client.patch("/api/users/me", json={"name": "Lan"}).json()["name"] == "Lan"
    assert client.get("/api/vocab").status_code == 200 and client.get("/api/dashboard").status_code == 200
    r = client.post("/api/vocab/words", json={"word": "accountword", "pos": "noun", "level": "A1"})
    assert r.status_code == 200 and r.json()["word"]["custom"] is True


# ---- signing out ----

def test_signing_out_ends_the_session_and_clears_the_cookie(client, google):
    sign_in(client)
    token = client.cookies.get(auth_service.SESSION_COOKIE)
    control = device(TestClient(app), "test-device-0001")
    control.cookies.set(auth_service.SESSION_COOKIE, token, domain="testserver.local")
    assert me(control)["account"] is not None  # a copy of the cookie works before signing out
    r = client.post("/api/auth/logout")
    assert r.status_code == 204 and "Max-Age=0" in r.headers["set-cookie"].replace("max-age", "Max-Age")
    with SessionLocal() as db:
        assert db.query(AuthSession).count() == 0
    replay = device(TestClient(app), "test-device-0001")
    replay.cookies.set(auth_service.SESSION_COOKIE, token, domain="testserver.local")
    assert me(replay)["account"] is None  # the old cookie no longer works, even if someone kept it
    assert me(client)["account"] is None  # and this browser is a guest again


def test_after_signing_out_the_browser_is_a_fresh_guest_and_signing_in_again_brings_the_account_back(client, google):
    client.post("/api/vocab/words", json={"word": "stillhere", "pos": "noun", "level": "B1"})
    sign_in(client, claim_guest=True)
    client.post("/api/auth/logout")
    assert "stillhere" not in {w["word"] for w in client.get("/api/vocab").json()["words"]}  # a new guest has nothing
    sign_in(client)
    assert "stillhere" in {w["word"] for w in client.get("/api/vocab").json()["words"]}


def test_signing_out_needs_the_device_header_and_is_harmless_when_not_signed_in(client, google):
    assert client.post("/api/auth/logout").status_code == 204  # not signed in: nothing to do
    del client.headers["X-Device-Id"]
    assert client.post("/api/auth/logout").status_code == 401


# ---- attempts ----

def test_sign_in_attempts_are_limited(client, google, monkeypatch):
    monkeypatch.setattr(auth_router, "ATTEMPTS", (3, 60))
    auth_router._hits.clear()
    codes = [client.get("/api/auth/nonce").status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]


def test_signing_in_needs_the_device_header(client, google):
    n = nonce(client)
    del client.headers["X-Device-Id"]
    assert client.post("/api/auth/google", json={"credential": sign(claims(nonce=n))}).status_code == 401


# ---- the testing switch ----

def fake(**c):
    return "fake:" + json.dumps({"sub": "7", "email": "t@example.com", "email_verified": True, "name": "T", **c})


def test_fake_credentials_are_refused_unless_testing_is_switched_on(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "google_client_id", CLIENT_ID)
    assert sign_in(client, token=fake(nonce=nonce(client))).json()["detail"] == "invalid_google_token"  # off by default, and not a real token
    monkeypatch.setattr(get_settings(), "google_fake_tokens", True)
    monkeypatch.setenv("RENDER", "true")
    assert sign_in(client, token=fake(nonce=nonce(client))).json()["detail"] == "invalid_google_token"  # never on Render
    monkeypatch.delenv("RENDER")
    r = sign_in(client, token=fake(nonce=nonce(client)))
    assert r.status_code == 200 and r.json()["user"]["account"]["email"] == "t@example.com"
    assert sign_in(second_device(), token=fake(nonce="never-issued-0000000000")).json()["detail"] == "invalid_nonce"  # the nonce still counts
    assert sign_in(second_device(), token=fake(nonce=nonce(client), email_verified=False)).json()["detail"] == "email_not_verified"


def test_the_app_will_not_start_with_the_testing_switch_on_render():
    refuse_fake_tokens_on_render(False, {"RENDER": "true"})
    refuse_fake_tokens_on_render(True, {})
    with pytest.raises(RuntimeError):
        refuse_fake_tokens_on_render(True, {"RENDER": "true"})
