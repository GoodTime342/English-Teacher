"""Sending email: one function, `send`, and the way it is sent is picked from the settings (Brevo or Resend over HTTPS, plain SMTP, or a log line for
local work). Nothing is sent when none is set up, and the sign-up flow then works as it did before (no confirmation is asked for).

The text of each message is here too, in English and Vietnamese. A link is built from PUBLIC_URL, never from the request.
"""
import logging
import os
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from html import escape
from typing import Protocol

import httpx

from ..config import get_settings

log = logging.getLogger("talkwise.mail")


class MailError(Exception):
    """The provider did not take the message."""


@dataclass
class Mail:
    to: str
    subject: str
    text: str
    html: str


class Sender(Protocol):
    def __call__(self, mail: Mail) -> None: ...


_override: Sender | None | bool = False  # tests put a fake here (or None for "not set up")


def set_sender(sender: Sender | None | bool) -> None:
    global _override
    _override = sender


def provider_name() -> str:
    """Which way mail goes, or "" when none is set up (all the values it needs have to be there)."""
    s = get_settings()
    want = s.email_provider.strip().lower()
    have = {
        "brevo": bool(s.brevo_api_key and s.email_from),
        "resend": bool(s.resend_api_key and s.email_from),
        "smtp": bool(s.smtp_host and s.email_from),
        "log": bool(s.email_from) and not os.environ.get("RENDER"),  # a log line is never a way to reach a learner
    }
    if want:
        return want if have.get(want) else ""
    return next((k for k in ("brevo", "resend", "smtp") if have[k]), "")


def enabled() -> bool:
    """Can mail be sent? (Then new email accounts must confirm their address, and a password can be reset.)"""
    return _override not in (False, None) or (_override is False and bool(provider_name()))


def public_url() -> str:
    s = get_settings()
    base = s.public_url.strip() or os.environ.get("RENDER_EXTERNAL_URL", "").strip() or (s.origins[0] if s.origins else "")
    return base.rstrip("/")


def _from() -> str:
    s = get_settings()
    return f"{s.email_from_name} <{s.email_from}>" if s.email_from_name else s.email_from


def _brevo(mail: Mail) -> None:
    """Brevo's transactional API (https://developers.brevo.com/docs/send-a-transactional-email): the key in the `api-key` header, and one kind of
    content per request (html, text or a template), so the html it is; the link is in it as text as well."""
    s = get_settings()
    r = httpx.post("https://api.brevo.com/v3/smtp/email", timeout=15, headers={"api-key": s.brevo_api_key or "", "accept": "application/json"}, json={
        "sender": {"name": s.email_from_name or "Talkwise", "email": s.email_from}, "to": [{"email": mail.to}], "subject": mail.subject, "htmlContent": mail.html})
    if r.status_code >= 300:
        raise MailError(f"brevo {r.status_code}: {_why(r)}")


def _why(r: httpx.Response) -> str:
    """What the provider says went wrong (its `message`, short): "Key not found", "Sender not valid"... It never holds the key or a token."""
    try:
        return str(r.json().get("message", ""))[:120]
    except ValueError:
        return ""


def _resend(mail: Mail) -> None:
    s = get_settings()
    r = httpx.post("https://api.resend.com/emails", timeout=15, headers={"Authorization": f"Bearer {s.resend_api_key}"}, json={"from": _from(), "to": [mail.to], "subject": mail.subject, "html": mail.html, "text": mail.text})
    if r.status_code >= 300:
        raise MailError(f"resend {r.status_code}: {_why(r)}")


def _smtp(mail: Mail) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = _from(), mail.to, mail.subject
    msg.set_content(mail.text)
    msg.add_alternative(mail.html, subtype="html")
    with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
        smtp.starttls()
        if s.smtp_user:
            smtp.login(s.smtp_user, s.smtp_password or "")
        smtp.send_message(msg)


def _log(mail: Mail) -> None:
    log.warning("EMAIL to %s: %s\n%s", mail.to, mail.subject, mail.text)


def send(mail: Mail) -> None:
    """Send it. Raises MailError when the provider refuses; does nothing when mail is not set up. Never put a token in an exception message."""
    if _override is not False:
        if _override is not None:
            _override(mail)
        return
    name = provider_name()
    try:
        {"brevo": _brevo, "resend": _resend, "smtp": _smtp, "log": _log}[name](mail)
    except KeyError:
        return
    except httpx.HTTPError as e:
        raise MailError(type(e).__name__) from None
    except (smtplib.SMTPException, OSError) as e:
        raise MailError(type(e).__name__) from None


# ---- the messages ----

TEXT = {
    "en": {
        "verify": ("Confirm your email for Talkwise", "Hi{name},\n\nPlease confirm that this is your email address by opening this link (it works for 2 days):\n\n{link}\n\nIf you did not make a Talkwise account, ignore this email.", "Confirm my email", "Please confirm that this is your email address. The link works for 2 days."),
        "reset": ("Reset your Talkwise password", "Hi{name},\n\nSomeone asked to reset the password of your Talkwise account. To choose a new one, open this link (it works for 1 hour):\n\n{link}\n\nIf it was not you, ignore this email: your password stays as it is.", "Choose a new password", "Someone asked to reset the password of your Talkwise account. The link works for 1 hour. If it was not you, ignore this email: your password stays as it is."),
    },
    "vi": {
        "verify": ("Xác nhận email của bạn cho Talkwise", "Chào{name},\n\nHãy xác nhận đây là địa chỉ email của bạn bằng cách mở liên kết này (có hiệu lực trong 2 ngày):\n\n{link}\n\nNếu bạn không tạo tài khoản Talkwise, hãy bỏ qua email này.", "Xác nhận email", "Hãy xác nhận đây là địa chỉ email của bạn. Liên kết có hiệu lực trong 2 ngày."),
        "reset": ("Đặt lại mật khẩu Talkwise", "Chào{name},\n\nCó người yêu cầu đặt lại mật khẩu cho tài khoản Talkwise của bạn. Để chọn mật khẩu mới, hãy mở liên kết này (có hiệu lực trong 1 giờ):\n\n{link}\n\nNếu không phải bạn, hãy bỏ qua email này: mật khẩu của bạn vẫn giữ nguyên.", "Chọn mật khẩu mới", "Có người yêu cầu đặt lại mật khẩu cho tài khoản Talkwise của bạn. Liên kết có hiệu lực trong 1 giờ. Nếu không phải bạn, hãy bỏ qua email này: mật khẩu của bạn vẫn giữ nguyên."),
    },
}


def compose(kind: str, to: str, link: str, name: str = "", lang: str = "en") -> Mail:
    """The message for `kind` ('verify' or 'reset') in `lang` ('en' or 'vi'), with the link."""
    subject, body, button, intro = TEXT.get(lang, TEXT["en"])[kind]
    first = (name or "").strip().split(" ")[0]
    greeting = f" {first}" if first else ""
    html = (f'<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#2b2220"><h2 style="color:#c4703a">Talkwise</h2><p>{escape(intro)}</p>'
            f'<p><a href="{escape(link)}" style="display:inline-block;padding:12px 22px;background:#c4703a;color:#fff;text-decoration:none;border-radius:999px;font-weight:bold">{escape(button)}</a></p>'
            f'<p style="font-size:13px;color:#6b5d57">{escape(link)}</p></div>')
    return Mail(to=to, subject=subject, text=body.format(name=greeting, link=link), html=html)
