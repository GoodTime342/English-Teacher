"""Who is an admin, and what an admin may see of a learner.

An admin is a user signed in with Google whose verified email is in ADMIN_EMAILS. Admin pages show a learner as a first name, the email of the
account, a level, a kind of account, their Premium and orders, and some counts, so that accounts can be found and looked after. They never show a password, a device id, a
session, the learner's settings, the words they added or anything they wrote to the teacher.
"""
from ..config import get_settings
from ..models import User


def admin_emails() -> set[str]:
    return {e.strip().lower() for e in get_settings().admin_emails.split(",") if e.strip()}


def is_admin(user: User) -> bool:
    return bool(user.google_sub and user.email and user.email.strip().lower() in admin_emails())


def account_kind(user: User) -> str:
    return "google" if user.google_sub else "password" if user.password_hash else "guest"


def first_name(user: User) -> str:
    """Only the first word of the name: enough to tell learners apart, not enough to identify one."""
    return (user.name or "").strip().split(" ")[0][:30]


def person(user: User | None) -> dict:
    """The learner as an admin sees them."""
    if user is None:
        return {"ref": "", "name": "", "email": "", "level": "", "kind": "deleted"}
    return {"ref": str(user.id)[:8], "name": first_name(user), "email": user.email or "", "level": user.level, "kind": account_kind(user)}
