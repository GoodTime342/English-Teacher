"""Confirming the address of an email account, and choosing a new password with a link sent by email."""
import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db import SessionLocal
from app.main import app
from app.models import AuthSession, EmailToken, User
from app.routers import auth as auth_router
from app.services import auth as auth_service
from app.services import email_tokens, mailer

PASSWORD = "correct horse battery"
NEW = "another long password"


class Outbox:
    def __init__(self):
        self.sent = []

    def __call__(self, mail):
        self.sent.append(mail)

    def token(self, n=-1):
        return re.search(r"token=([\w-]+)", self.sent[n].text).group(1)


@pytest.fixture()
def outbox(client):
    box = Outbox()
    mailer.set_sender(box)
    auth_router._hits.clear()
    auth_router._wrong.clear()
    auth_router._forgot.clear()
    yield box
    mailer.set_sender(False)


def post(c, path, **body):
    return c.post(f"/api/auth/{path}", json=body)


def register(c, email="lan@example.com", **extra):
    return post(c, "register", email=email, password=PASSWORD, name="Lan Anh", **extra)


def other_device(name="second-device-0002"):
    c = TestClient(app)
    c.headers["X-Device-Id"] = name
    return c


def confirm(c, box):
    assert post(c, "verify", token=box.token()).status_code == 200


def test_nothing_is_asked_when_mail_is_not_set_up(client):
    """Without a mail service the sign-up works as it always did: no confirmation, a password cannot be reset by mail."""
    assert client.get("/api/auth/config").json()["email_confirmation"] is False
    assert register(client).status_code == 200
    assert client.get("/api/users/me").json()["account"]["verified"] is True
    assert post(other_device(), "login", email="lan@example.com", password=PASSWORD).status_code == 200
    assert post(other_device("third-device-0003"), "forgot", email="lan@example.com").status_code == 404


def test_registering_sends_a_link_and_the_account_is_not_confirmed_until_it_is_opened(client, outbox):
    assert client.get("/api/auth/config").json()["email_confirmation"] is True
    body = register(client, lang="vi").json()
    assert body["user"]["account"] == {"provider": "password", "email": "lan@example.com", "verified": False}
    assert len(outbox.sent) == 1
    mail = outbox.sent[0]
    assert mail.to == "lan@example.com" and "Xác nhận" in mail.subject and "/verify?token=" in mail.text and "Lan" in mail.text
    assert post(client, "verify", token=outbox.token()).json() == {"ok": True}
    assert client.get("/api/users/me").json()["account"]["verified"] is True


def test_a_confirmation_link_works_once_and_only_for_the_address_it_was_sent_to(client, outbox):
    register(client)
    token = outbox.token()
    assert post(other_device("browser-without-login-0004"), "verify", token=token).status_code == 200  # opened anywhere: it signs nobody in
    assert post(client, "verify", token=token).json()["detail"] == "invalid_token"  # used
    assert post(client, "verify", token="x" * 40).status_code == 400  # unknown
    c2 = other_device("fifth-device-0005")
    register(c2, email="two@example.com")
    t2 = outbox.token()
    c2.post("/api/auth/change-email", json={"email": "three@example.com"})
    assert post(c2, "verify", token=t2).status_code == 400  # for the old address


def test_an_expired_link_does_not_work(client, outbox):
    register(client)
    with SessionLocal() as db:
        row = db.scalar(select(EmailToken))
        row.expires_at = row.expires_at - timedelta(days=3)
        db.commit()
    assert post(client, "verify", token=outbox.token()).json()["detail"] == "invalid_token"


def test_an_unconfirmed_address_cannot_sign_in_elsewhere_until_it_is_confirmed(client, outbox):
    register(client)
    elsewhere = other_device()
    r = post(elsewhere, "login", email="lan@example.com", password=PASSWORD)
    assert r.status_code == 403 and r.json()["detail"] == "email_unconfirmed"
    assert post(elsewhere, "login", email="lan@example.com", password="wrong password").status_code == 401  # a wrong password is still just wrong
    confirm(client, outbox)
    assert post(elsewhere, "login", email="lan@example.com", password=PASSWORD).status_code == 200


def test_the_confirmation_can_be_sent_again_from_the_session_or_from_the_sign_in_screen(client, outbox):
    register(client)
    assert post(client, "resend").json() == {"ok": True}
    assert len(outbox.sent) == 2
    assert post(client, "verify", token=outbox.token(0)).status_code == 400  # the first link stopped working when the second was made
    elsewhere = other_device()
    assert post(elsewhere, "resend", email="lan@example.com", password="wrong password").status_code == 401
    assert post(elsewhere, "resend", email="lan@example.com", password=PASSWORD).json() == {"ok": True}
    assert len(outbox.sent) == 3
    confirm(client, outbox)
    assert post(client, "resend").json() == {"ok": True, "already": True} and len(outbox.sent) == 3


def test_only_a_few_confirmation_emails_an_hour(client, outbox):
    register(client)
    for _ in range(email_tokens.PER_HOUR - 1):
        assert post(client, "resend").status_code == 200
    assert post(client, "resend").status_code == 429
    assert len(outbox.sent) == email_tokens.PER_HOUR


def test_a_wrong_address_can_be_changed_and_is_confirmed_again(client, outbox):
    register(client, email="lan@gmial.com")
    r = post(client, "change-email", email="lan@gmail.com")
    assert r.status_code == 200 and r.json()["user"]["account"] == {"provider": "password", "email": "lan@gmail.com", "verified": False}
    assert outbox.sent[-1].to == "lan@gmail.com"
    token = outbox.token()
    other = other_device()
    register(other, email="taken@example.com")
    assert post(client, "change-email", email="taken@example.com").status_code == 409
    assert post(client, "change-email", email="not an email").status_code == 422
    assert post(other_device("sixth-device-0006"), "change-email", email="x@example.com").status_code == 401  # not signed in
    assert post(client, "verify", token=token).status_code == 200
    assert post(client, "change-email", email="again@example.com").json()["detail"] == "already_confirmed"


def test_forgot_password_sends_a_link_to_the_address_and_says_the_same_to_everybody(client, outbox):
    register(client)
    confirm(client, outbox)
    anyone = other_device("seventh-device-0007")
    before = len(outbox.sent)
    for email in ("nobody@example.com", "not an email", "lan@example.com"):
        r = post(anyone, "forgot", email=email, lang="vi")
        assert r.status_code == 200 and r.json() == {"ok": True}
    assert len(outbox.sent) == before + 1 and "Đặt lại" in outbox.sent[-1].subject and "/reset?token=" in outbox.sent[-1].text


def test_forgot_password_for_a_google_account_says_to_sign_in_with_google(client, outbox):
    with SessionLocal() as db:
        db.add(User(device_id="acct-g", google_sub="s", email="G@Example.com", email_key=None, name="Gia Han"))
        db.commit()
    r = post(client, "forgot", email="g@example.com", lang="vi")
    assert r.json() == {"ok": True}  # the same answer as for any address
    assert len(outbox.sent) == 1
    mail = outbox.sent[0]
    assert mail.to == "g@example.com" and "Google" in mail.subject and "Chào Gia," in mail.text
    assert "token=" not in mail.text and mail.text.count("/login") == 1  # no password to reset: a link to the sign-in page, nothing that works as a key
    assert "Liên kết có hiệu lực" not in mail.text and "giờ" not in mail.text
    assert db_count(EmailToken) == 0
    for _ in range(auth_router.FORGOT[0] + 2):
        post(client, "forgot", email="g@example.com")
    assert len(outbox.sent) == auth_router.FORGOT[0]  # the same hourly limit as for a reset link


def test_forgot_password_for_a_guest_or_an_unknown_address_sends_nothing(client, outbox):
    assert post(client, "forgot", email="nobody@example.com").json() == {"ok": True}
    with SessionLocal() as db:
        db.add(User(device_id="plain-guest-1", email="guest@example.com", name="No account"))  # an address with no sign-in at all
        db.commit()
    assert post(client, "forgot", email="guest@example.com").json() == {"ok": True}
    assert outbox.sent == []


def db_count(model):
    with SessionLocal() as db:
        return len(db.scalars(select(model)).all())


def test_only_a_few_reset_emails_an_hour_and_the_answer_does_not_change(client, outbox):
    register(client)
    confirm(client, outbox)
    start = len(outbox.sent)
    anyone = other_device("eighth-device-0008")
    for _ in range(6):
        assert post(anyone, "forgot", email="lan@example.com").json() == {"ok": True}
    assert len(outbox.sent) - start == auth_router.FORGOT[0]


def test_a_new_password_with_the_link_ends_every_sign_in_and_works_once(client, outbox):
    register(client)
    confirm(client, outbox)
    phone = other_device("phone-device-0009")
    assert post(phone, "login", email="lan@example.com", password=PASSWORD).status_code == 200
    anyone = other_device("tenth-device-0010")
    post(anyone, "forgot", email="lan@example.com")
    token = outbox.token()
    assert post(anyone, "reset/check", token=token).json() == {"valid": True}
    assert post(anyone, "reset", token=token, password="short").json()["detail"] == "weak_password"
    assert post(anyone, "reset/check", token=token).json() == {"valid": True}  # a weak password does not use the link up
    assert post(anyone, "reset", token=token, password=NEW).json() == {"ok": True}
    assert post(anyone, "reset", token=token, password="yet another password").json()["detail"] == "invalid_token"
    assert post(anyone, "reset/check", token=token).json() == {"valid": False}
    assert client.get("/api/users/me").json()["account"] is None  # the browser that had signed in is signed out
    assert phone.get("/api/users/me").json()["account"] is None
    assert post(anyone, "login", email="lan@example.com", password=PASSWORD).status_code == 401
    assert post(anyone, "login", email="lan@example.com", password=NEW).status_code == 200


def test_a_reset_link_does_not_work_as_a_confirmation_link_or_the_other_way(client, outbox):
    register(client)
    confirm(client, outbox)
    post(other_device(), "forgot", email="lan@example.com")
    reset_token = outbox.token()
    assert post(client, "verify", token=reset_token).status_code == 400
    register(other_device("eleventh-device-0011"), email="b@example.com")
    confirm_token = outbox.token()
    assert post(client, "reset", token=confirm_token, password=NEW).status_code == 400
    assert post(client, "reset", token=reset_token, password=NEW).status_code == 200


def test_a_link_for_a_changed_address_does_not_reset_the_password(client, outbox):
    register(client)
    confirm(client, outbox)
    post(other_device(), "forgot", email="lan@example.com")
    token = outbox.token()
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.email_key == "lan@example.com"))
        u.email = u.email_key = "moved@example.com"
        db.commit()
    assert post(client, "reset", token=token, password=NEW).json()["detail"] == "invalid_token"


def test_the_links_are_built_from_the_public_address_not_from_the_request(client, outbox, monkeypatch):
    from types import SimpleNamespace

    from app.services import mailer as m

    real = m.get_settings
    monkeypatch.setattr(m, "get_settings", lambda: SimpleNamespace(**{**real().__dict__, "public_url": "https://talkwise.example/"}))
    register(client)
    assert outbox.sent[0].text.count("https://talkwise.example/verify?token=") == 1
    client.headers["Host"] = "evil.example"
    other_device()
    assert "evil.example" not in outbox.sent[0].text


def test_only_the_hash_of_a_token_is_kept(client, outbox):
    register(client)
    token = outbox.token()
    with SessionLocal() as db:
        row = db.scalar(select(EmailToken))
        assert token not in (row.token_hash, row.email) and row.token_hash == auth_service.hash_token(token) and row.purpose == "verify"


def test_a_failing_mail_service_does_not_break_registering(client):
    def broken(mail):
        raise mailer.MailError("brevo 401")

    mailer.set_sender(broken)
    try:
        assert register(client).status_code == 200
        assert client.get("/api/users/me").json()["account"]["verified"] is False  # they can ask for it to be sent again later
    finally:
        mailer.set_sender(False)


def test_compose_has_both_languages_and_escapes_the_link():
    en = mailer.compose("reset", "a@b.co", "https://x.example/reset?token=abc&x=<1>", "Lan Anh", "en")
    vi = mailer.compose("verify", "a@b.co", "https://x.example/verify?token=abc", "", "vi")
    assert "Hi Lan," in en.text and "reset" in en.subject.lower() and "&lt;1&gt;" in en.html and "<1>" not in en.html
    assert vi.text.startswith("Chào,") and "Xác nhận" in vi.subject


def test_brevo_gets_the_request_its_documentation_asks_for_and_a_refusal_says_why(monkeypatch):
    from types import SimpleNamespace

    import httpx

    sent = {}

    def post(url, **kw):
        sent.update(url=url, **kw)
        return sent["answer"]

    real = mailer.get_settings
    monkeypatch.setattr(mailer, "get_settings", lambda: SimpleNamespace(**{**real().__dict__, "brevo_api_key": "key-for-test", "email_from": "from@example.com", "email_from_name": "Parlavo", "public_url": "https://talkwise.example"}))
    monkeypatch.setattr(mailer.httpx, "post", post)
    mail = mailer.compose("verify", "to@example.com", "https://x.example/verify?token=abc", "Lan", "en")
    sent["answer"] = httpx.Response(201, json={"messageId": "m"})
    mailer._brevo(mail)
    assert sent["url"] == "https://api.brevo.com/v3/smtp/email" and sent["headers"]["api-key"] == "key-for-test"
    assert sent["json"]["sender"] == {"name": "Parlavo", "email": "from@example.com"} and sent["json"]["to"] == [{"email": "to@example.com"}]
    assert "htmlContent" in sent["json"] and "textContent" not in sent["json"]  # one kind of content per request
    sent["answer"] = httpx.Response(401, json={"code": "unauthorized", "message": "Key not found"})
    with pytest.raises(mailer.MailError) as e:
        mailer._brevo(mail)
    assert str(e.value) == "brevo 401: Key not found" and "key-for-test" not in str(e.value)
    sent["answer"] = httpx.Response(502, text="<html>bad gateway</html>")
    with pytest.raises(mailer.MailError) as e:
        mailer._brevo(mail)
    assert str(e.value) == "brevo 502: "


def test_the_confirmation_link_lasts_a_day_and_the_mail_says_so(client, outbox):
    register(client, lang="vi")
    assert email_tokens.LIFETIME["verify"].total_seconds() == 24 * 3600 and email_tokens.LIFETIME["reset"].total_seconds() == 3600
    assert "24 giờ" in outbox.sent[0].text and "24 giờ" in outbox.sent[0].html
    with SessionLocal() as db:
        row = db.scalar(select(EmailToken))
        assert 23.9 * 3600 < (row.expires_at.replace(tzinfo=row.created_at.tzinfo) - row.created_at).total_seconds() <= 24 * 3600 + 1
    assert "1 hour" in mailer.compose("reset", "a@b.co", "https://x.example/reset?token=abc").html and "24 hours" in mailer.compose("verify", "a@b.co", "https://x.example/verify?token=abc").html


def test_the_html_mail_has_a_logo_one_button_and_the_link_as_text(monkeypatch):
    from types import SimpleNamespace

    real = mailer.get_settings
    monkeypatch.setattr(mailer, "get_settings", lambda: SimpleNamespace(**{**real().__dict__, "public_url": "https://talkwise.example"}))
    m = mailer.compose("verify", "a@b.co", "https://talkwise.example/verify?token=abc", "Lan Anh", "en")
    assert 'src="https://talkwise.example/apple-touch-icon.png"' in m.html
    assert m.html.count('href="https://talkwise.example/verify?token=abc"') == 2  # the button, and the link written out for a mail program that hides buttons
    assert "Confirm my email" in m.html and "Hi Lan," in m.html and "<script" not in m.html.lower()
    assert m.text.count("https://talkwise.example/verify?token=abc") == 1


def test_an_address_taken_by_an_account_that_never_confirmed_it_goes_back_to_its_owner(client, outbox):
    """Somebody signs up with Lan's address (by mistake, or to keep her out). Lan cannot sign up, but "forgot password" mails her a link: opening it
    gives HER a new confirmed account with the address. The other account keeps its progress and its sign-in, never Lan's address."""
    squatter = client
    assert register(squatter).status_code == 200
    squatter_id = squatter.get("/api/users/me").json()["id"]
    lan = other_device("lan-device-0011")
    assert register(lan).json()["detail"] == "email_taken"
    post(lan, "forgot", email="lan@example.com")
    assert "/reset?token=" in outbox.sent[-1].text and outbox.sent[-1].to == "lan@example.com"
    assert post(lan, "reset", token=outbox.token(), password=NEW).json() == {"ok": True}

    r = post(lan, "login", email="lan@example.com", password=NEW)
    assert r.status_code == 200 and r.json()["user"]["id"] != squatter_id and r.json()["user"]["account"]["verified"] is True
    assert post(other_device("x-device-0012"), "login", email="lan@example.com", password=PASSWORD).status_code == 401
    me = squatter.get("/api/users/me").json()
    assert me["id"] == squatter_id and me["account"] == {"provider": "password", "email": None, "verified": False}  # still signed in, without the address
    assert post(squatter, "change-email", email="lan@example.com").json()["detail"] == "email_taken"  # and cannot take it back


def test_an_old_confirmation_link_does_nothing_once_the_address_has_gone_to_its_owner(client, outbox):
    register(client)
    first_link = outbox.token()
    lan = other_device("lan-device-0013")
    post(lan, "forgot", email="lan@example.com")
    post(lan, "reset", token=outbox.token(), password=NEW)
    assert post(client, "verify", token=first_link).json()["detail"] == "invalid_token"
