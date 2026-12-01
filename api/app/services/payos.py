"""PayOS (payos.vn): a payment link a learner pays by bank transfer / QR, and the signed webhook that says it was paid.

Only what billing needs, over plain HTTP (no SDK). Every request we send and every webhook we get carries an HMAC-SHA256 signature made with
the channel's checksum key; a webhook is believed only when its signature matches (verify_webhook), never because of what it says.
"""
import hashlib
import hmac
from collections.abc import Mapping
from typing import Any

import httpx

from ..config import get_settings

API = "https://api-merchant.payos.vn"
TIMEOUT = 15


class PayosError(Exception):
    """PayOS refused, did not answer, or is not set up."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def configured() -> bool:
    s = get_settings()
    return bool(s.payos_client_id and s.payos_api_key and s.payos_checksum_key)


def sign(fields: Mapping[str, Any], checksum_key: str) -> str:
    """HMAC-SHA256 (hex) over `key=value` pairs sorted by key and joined with &; None counts as an empty value."""
    text = "&".join(f"{k}={'' if fields[k] is None else fields[k]}" for k in sorted(fields))
    return hmac.new(checksum_key.encode(), text.encode(), hashlib.sha256).hexdigest()


def verify_webhook(body: Mapping[str, Any]) -> bool:
    """Whether a webhook body really comes from PayOS: its `signature` is the signature of its `data` made with our checksum key."""
    key = get_settings().payos_checksum_key
    data, signature = body.get("data"), body.get("signature")
    if not key or not isinstance(data, dict) or not isinstance(signature, str):
        return False
    return hmac.compare_digest(sign(data, key), signature)


def _headers() -> dict[str, str]:
    s = get_settings()
    if not configured():
        raise PayosError("payments_not_set_up")
    return {"x-client-id": s.payos_client_id or "", "x-api-key": s.payos_api_key or ""}


def _data(r: httpx.Response) -> dict:
    try:
        body = r.json()
    except ValueError:
        raise PayosError("payos_failed") from None
    if r.status_code >= 400 or body.get("code") != "00" or not isinstance(body.get("data"), dict):
        raise PayosError("payos_failed")
    return body["data"]


def create_link(order_code: int, amount: int, description: str, return_url: str, cancel_url: str, item_name: str) -> dict:
    """Make a payment link: {checkoutUrl, paymentLinkId, qrCode, ...}. `description` is what the bank transfer says (25 characters at most)."""
    headers = _headers()
    fields = {"orderCode": order_code, "amount": amount, "description": description[:25], "returnUrl": return_url, "cancelUrl": cancel_url}
    body = {**fields, "items": [{"name": item_name[:50], "quantity": 1, "price": amount}], "signature": sign(fields, get_settings().payos_checksum_key or "")}
    try:
        r = httpx.post(f"{API}/v2/payment-requests", json=body, headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError:
        raise PayosError("payos_unreachable") from None
    return _data(r)


def get_status(order_code: int) -> str:
    """What PayOS says about a payment: PENDING, PAID, CANCELLED, EXPIRED (or PROCESSING, FAILED, UNDERPAID)."""
    try:
        r = httpx.get(f"{API}/v2/payment-requests/{order_code}", headers=_headers(), timeout=TIMEOUT)
    except httpx.HTTPError:
        raise PayosError("payos_unreachable") from None
    return str(_data(r).get("status", "")).upper()


def cancel(order_code: int) -> None:
    try:
        httpx.post(f"{API}/v2/payment-requests/{order_code}/cancel", json={}, headers=_headers(), timeout=TIMEOUT)
    except (httpx.HTTPError, PayosError):
        pass  # the link expires by itself
