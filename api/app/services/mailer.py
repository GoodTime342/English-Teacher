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

# per language and kind: subject, title, intro, button, how long the link works ({n} hours: see `_hours`), what to do if it was not the learner
TEXT = {
    "en": {
        "verify": ("Confirm your email for Talkwise", "Confirm your email address", "Please confirm that this is your email address, so we can keep your account safe and help you get back in if you forget your password.", "Confirm my email", "This link works for {n}.", "If you did not make a Talkwise account, you can ignore this email."),
        "reset": ("Reset your Talkwise password", "Choose a new password", "Someone asked to reset the password of your Talkwise account. To choose a new one, use the link below.", "Choose a new password", "This link works for {n} and only once.", "If it was not you, ignore this email: your password stays as it is."),
        # for an address whose account signs in with Google: there is no password to reset (no link that expires)
        "google": ("Sign in to Talkwise with Google", "Use Google to sign in", "Someone asked to reset a password for this address, but your Talkwise account signs in with Google, so it has no Talkwise password. To get in, open the sign-in page and choose Sign in with Google.", "Open Talkwise", "", "If it was not you, ignore this email: nothing changes."),
    },
    "vi": {
        "verify": ("Xác nhận email của bạn cho Talkwise", "Xác nhận địa chỉ email của bạn", "Hãy xác nhận đây là địa chỉ email của bạn, để chúng tôi giữ tài khoản an toàn và giúp bạn vào lại nếu quên mật khẩu.", "Xác nhận email", "Liên kết có hiệu lực trong {n}.", "Nếu bạn không tạo tài khoản Talkwise, hãy bỏ qua email này."),
        "reset": ("Đặt lại mật khẩu Talkwise", "Chọn mật khẩu mới", "Có người yêu cầu đặt lại mật khẩu cho tài khoản Talkwise của bạn. Để chọn mật khẩu mới, hãy dùng liên kết bên dưới.", "Chọn mật khẩu mới", "Liên kết có hiệu lực trong {n} và chỉ dùng được một lần.", "Nếu không phải bạn, hãy bỏ qua email này: mật khẩu của bạn vẫn giữ nguyên."),
        "google": ("Đăng nhập Talkwise bằng Google", "Hãy đăng nhập bằng Google", "Có người yêu cầu đặt lại mật khẩu cho địa chỉ này, nhưng tài khoản Talkwise của bạn đăng nhập bằng Google nên không có mật khẩu Talkwise. Để vào, hãy mở trang đăng nhập và chọn Đăng nhập bằng Google.", "Mở Talkwise", "", "Nếu không phải bạn, hãy bỏ qua email này: không có gì thay đổi."),
    },
}
TAGLINE = {"en": "Speak English with an AI teacher", "vi": "Luyện nói tiếng Anh với giáo viên AI"}
HELLO = {"en": "Hi{name},", "vi": "Chào{name},"}
COPY = {"en": "If the button does not work, copy this link into your browser:", "vi": "Nếu nút không bấm được, hãy sao chép liên kết này vào trình duyệt:"}
SIGNED = {"en": "Emma, your AI English teacher", "vi": "Emma, giáo viên tiếng Anh AI của bạn"}
WHY = {"en": "You are receiving this email because it was used for a Talkwise account.", "vi": "Bạn nhận email này vì địa chỉ này được dùng cho một tài khoản Talkwise."}


def _hours(kind: str, lang: str) -> str:
    """How long a link works, in words: "24 hours", "1 hour", "24 giờ" (from the lifetime the token is made with, so the two cannot differ)."""
    from .email_tokens import LIFETIME

    n = max(1, round(LIFETIME[kind].total_seconds() / 3600))
    return f"{n} giờ" if lang == "vi" else f"{n} hour{'s' if n != 1 else ''}"


def compose(kind: str, to: str, link: str, name: str = "", lang: str = "en") -> Mail:
    """The message for `kind` ('verify' or 'reset') in `lang` ('en' or 'vi'), with the link: a plain text part and an html one (a white card on a soft
    background: the logo, a coloured banner with the title, the greeting, one big button, the link written out, a sign-off and a footer; laid out with
    tables and inline styles because mail programs ignore the rest, and with no picture the message depends on besides the logo)."""
    lang = lang if lang in TEXT else "en"
    subject, title, intro, button, lasts, ignore = TEXT[lang][kind]
    first = (name or "").strip().split(" ")[0]
    hello = HELLO[lang].format(name=f" {first}" if first else "")
    lasts = lasts.format(n=_hours(kind, lang)) if lasts else ""  # a message with no link that expires says nothing about time
    base = public_url()
    text = f"{hello}\n\n{intro}\n\n{link}\n\n{(lasts + ' ' + ignore).strip()}\n\n{SIGNED[lang]}\n\nTalkwise · {TAGLINE[lang]}\n{WHY[lang]}"
    font = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
    html = (
        f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(subject)}</title></head>'
        f'<body style="margin:0;padding:0;background:#f1ece4"><span style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f1ece4">{escape(intro)}</span>'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1ece4"><tr><td align="center" style="padding:32px 12px">'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;{font}">'
        # the card: a banner with the logo and the title, then the message
        f'<tr><td style="background:#ffffff;border-radius:24px;overflow:hidden">'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
        f'<tr><td style="background:#c4703a;padding:20px 28px 22px;border-radius:24px 24px 0 0">'
        f'<table role="presentation" cellpadding="0" cellspacing="0"><tr>'
        f'<td style="padding-right:10px"><img src="{escape(base)}/apple-touch-icon.png" width="32" height="32" alt="" style="display:block;border-radius:9px;border:0"></td>'
        f'<td style="color:#ffffff;font-size:18px;font-weight:700">Talkwise</td></tr></table>'
        f'<h1 style="margin:14px 0 4px;font-size:22px;line-height:1.25;color:#ffffff">{escape(title)}</h1>'
        f'<p style="margin:0;font-size:13px;line-height:1.4;color:#fbe6d4">{escape(TAGLINE[lang])}</p></td></tr>'
        f'<tr><td style="padding:32px 32px 8px;color:#2b2220">'
        f'<p style="margin:0 0 12px;font-size:16px;line-height:1.6">{escape(hello)}</p>'
        f'<p style="margin:0 0 28px;font-size:16px;line-height:1.6">{escape(intro)}</p>'
        f'<p style="margin:0 0 28px" align="center"><a href="{escape(link)}" style="display:inline-block;padding:16px 36px;background:#2b2220;color:#ffffff;text-decoration:none;border-radius:999px;font-size:16px;font-weight:700">{escape(button)}</a></p>'
        f'<p style="margin:0 0 6px;font-size:13px;line-height:1.5;color:#6b5d57">{escape(COPY[lang])}</p>'
        f'<p style="margin:0 0 24px;font-size:12px;line-height:1.5;word-break:break-all"><a href="{escape(link)}" style="color:#8c491a">{escape(link)}</a></p>'
        f'<p style="margin:0 0 4px;font-size:14px;line-height:1.55;color:#6b5d57">{escape((lasts + ' ' + ignore).strip())}</p></td></tr>'
        f'<tr><td style="padding:16px 32px 32px;color:#2b2220"><p style="margin:0 0 2px;font-size:15px;line-height:1.5">{escape(SIGNED[lang])}</p>'
        f'<p style="margin:0;font-size:15px;font-weight:700">Talkwise</p></td></tr>'
        f'</table></td></tr>'
        # the footer, outside the card
        f'<tr><td align="center" style="padding:22px 12px 0;font-size:12px;line-height:1.6;color:#8a7d73">{escape(WHY[lang])}<br>© 2026 Talkwise</td></tr>'
        f'</table></td></tr></table></body></html>'
    )
    return Mail(to=to, subject=subject, text=text, html=html)
