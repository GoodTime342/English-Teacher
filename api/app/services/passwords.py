"""Passwords for email accounts: stored only as a salted scrypt hash (Python's own hashlib, nothing to install).

A stored value reads "scrypt$<n>$<r>$<p>$<salt hex>$<hash hex>", so the cost can be raised later and old hashes still check.
"""
import hashlib
import hmac
import secrets

N, R, P = 2**14, 8, 1  # about 16 MB and 50 ms per check
MIN_LENGTH = 8
MAX_LENGTH = 128  # longer would only make a check slower for no gain


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, maxmem=128 * n * r * 2, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${N}${R}${P}${salt.hex()}${_scrypt(password, salt, N, R, P).hex()}"


def verify_password(password: str, stored: str | None) -> bool:
    """True when the password matches. A missing or malformed stored value never matches (and still costs one hash, so an
    unknown email takes as long to refuse as a wrong password)."""
    try:
        kind, n, r, p, salt, digest = (stored or "").split("$")
        if kind != "scrypt":
            raise ValueError
        want = bytes.fromhex(digest)
        got = _scrypt(password, bytes.fromhex(salt), int(n), int(r), int(p))
    except (ValueError, TypeError):
        _scrypt(password, b"\0" * 16, N, R, P)
        return False
    return hmac.compare_digest(got, want)


def password_problem(password: str, email: str = "") -> str | None:
    """Why a new password is refused (a code the page translates), or None when it is fine."""
    if len(password) < MIN_LENGTH:
        return "weak_password"
    if len(password) > MAX_LENGTH:
        return "weak_password"
    if password.lower() == email.lower() or password.strip() == "":
        return "weak_password"
    return None
