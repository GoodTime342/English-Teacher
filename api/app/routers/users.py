from fastapi import APIRouter, HTTPException

from ..deps import CurrentUser, DbDep
from ..schemas import ALLOWED_SETTINGS, UserPatch, user_out

router = APIRouter(prefix="/users", tags=["users"])

UI_LANGS = ("English", "Vietnamese")
PACES = ("Slow", "Normal", "Fast")


@router.get("/me")
def me(user: CurrentUser):
    return user_out(user)


@router.patch("/me")
def patch_me(body: UserPatch, user: CurrentUser, db: DbDep):
    if body.name is not None:
        user.name = body.name.strip()
    if body.goal is not None:
        user.goal = body.goal
    if body.settings:
        merged = dict(user.settings or {})
        for key, value in body.settings.items():
            kind = ALLOWED_SETTINGS.get(key)
            if kind is None or not isinstance(value, kind) or (kind is int and isinstance(value, bool)):
                raise HTTPException(422, f"Unknown or invalid setting: {key}")
            if key == "ui_lang" and value not in UI_LANGS:
                raise HTTPException(422, f"ui_lang must be one of {UI_LANGS}")
            if key == "pace" and value not in PACES:
                raise HTTPException(422, f"pace must be one of {PACES}")
            if key == "daily_goal_min" and not 1 <= value <= 240:
                raise HTTPException(422, "daily_goal_min must be 1-240")
            merged[key] = value
        user.settings = merged
    db.add(user)
    db.commit()
    return user_out(user)
