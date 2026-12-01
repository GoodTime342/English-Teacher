from fastapi import APIRouter, HTTPException

from ..deps import CurrentUser, DbDep
from ..services.news_feeds import TOPIC_IDS
from ..services import billing
from ..schemas import ALLOWED_SETTINGS, FRAMES, MASCOTS, PREMIUM_FRAMES, PREMIUM_MASCOTS, REVIEW_LIMITS, ImageAttach, ImageUpload, UserPatch, user_out
from ..services.storage import ALLOWED_TYPES, MAX_AVATAR_BYTES, get_storage, new_key, verify_upload

router = APIRouter(prefix="/users", tags=["users"])

UI_LANGS = ("English", "Vietnamese")
PACES = ("Slow", "Normal", "Fast")


@router.get("/me")
def me(user: CurrentUser):
    return user_out(user)


@router.patch("/me")
def patch_me(body: UserPatch, user: CurrentUser, db: DbDep):
    if body.name is not None:
        user.name = " ".join(body.name.split())  # no stray or doubled spaces
    if body.goal is not None:
        user.goal = body.goal
    if body.age_band is not None:
        user.age_band = body.age_band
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
            if key == "mascot" and value and value not in MASCOTS:
                raise HTTPException(422, f"mascot must be empty or one of {MASCOTS}")
            if key == "frame" and value and value not in FRAMES:
                raise HTTPException(422, f"frame must be empty or one of {FRAMES}")
            if (key == "mascot" and value in PREMIUM_MASCOTS or key == "frame" and value in PREMIUM_FRAMES) and not billing.is_premium(user):
                raise HTTPException(402, "premium_required_look")
            if key == "news_topics":
                if len(value) > len(TOPIC_IDS) or any(not isinstance(x, str) or x not in TOPIC_IDS for x in value):
                    raise HTTPException(422, f"news_topics must be topics of {TOPIC_IDS}")
                value = list(dict.fromkeys(value))
            if key == "daily_goal_min" and not 1 <= value <= 240:
                raise HTTPException(422, "daily_goal_min must be 1-240")
            if key in REVIEW_LIMITS and not REVIEW_LIMITS[key][0] <= value <= REVIEW_LIMITS[key][1]:
                raise HTTPException(422, f"{key} must be {REVIEW_LIMITS[key][0]}-{REVIEW_LIMITS[key][1]}")
            merged[key] = value
        user.settings = merged
    db.add(user)
    db.commit()
    return user_out(user)


@router.post("/me/avatar/upload")
def start_avatar_upload(body: ImageUpload, user: CurrentUser):
    """Step 1 of changing the profile picture: a short lived link to upload the file to, and the name it will have."""
    storage = get_storage()
    if storage is None:
        raise HTTPException(503, "images_disabled")
    if body.content_type not in ALLOWED_TYPES:
        raise HTTPException(422, "image_invalid")
    if body.size > MAX_AVATAR_BYTES:
        raise HTTPException(422, "image_too_big")
    name = new_key(user.id, body.content_type, "avatars")
    return {"image_key": name, **storage.upload(name, body.content_type)}


@router.put("/me/avatar")
def set_avatar(body: ImageAttach, user: CurrentUser, db: DbDep):
    """Step 2: use the uploaded picture as the profile picture (the old file is deleted)."""
    storage = get_storage()
    if storage is None:
        raise HTTPException(503, "images_disabled")
    problem = verify_upload(storage, user.id, body.image_key, "avatars")
    if problem:
        raise HTTPException(422, problem)
    old, user.avatar_key = user.avatar_key, body.image_key
    db.commit()
    if old and old != body.image_key:
        storage.delete(old)
    return user_out(user)


@router.delete("/me/avatar")
def remove_avatar(user: CurrentUser, db: DbDep):
    old, user.avatar_key = user.avatar_key, None
    db.commit()
    storage = get_storage()
    if old and storage is not None:
        storage.delete(old)
    return user_out(user)
