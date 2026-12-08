import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from .models import Scenario, Session, TeacherPersona, User, UserVocab
from .services import admin as admin_service, billing, mailer, senses, srs, word_level
from .services.levels import LEVEL_NAMES, next_level
from .services.storage import get_storage

Role = Literal["user", "assistant"]
AgeBand = Literal["under_18", "adult", "senior"]


class FixIn(BaseModel):
    wrong: str = Field(max_length=300)
    right: str = Field(max_length=300)
    why: str = Field("", max_length=300)


class MessageIn(BaseModel):
    role: Role
    text: str = Field(min_length=1, max_length=2000)
    fix: FixIn | None = None


class SessionCreate(BaseModel):
    scenario_id: str
    persona_id: str | None = Field(None, pattern=r"^[A-Za-z0-9_-]{1,40}$")  # the teacher picked for this chat; none: the last one picked


class ChatTurn(BaseModel):
    role: Role
    text: str = Field(min_length=1, max_length=500)


class SessionReply(BaseModel):
    messages: list[ChatTurn] = Field(min_length=1, max_length=200)  # the conversation so far, the learner's newest line last


class AssistantReply(SessionReply):
    chat_id: uuid.UUID | None = None  # the saved conversation this belongs to; none starts a new one


class TalkSave(BaseModel):
    messages: list[ChatTurn] = Field(min_length=1, max_length=200)  # a spoken conversation with the buddy, both sides


class AssistantSpeech(BaseModel):
    text: str = Field(min_length=1, max_length=800)


class TeacherSpeech(BaseModel):
    text: str = Field(min_length=1, max_length=800)


class SessionComplete(BaseModel):
    messages: list[MessageIn] = Field(max_length=200)
    seconds: int = Field(ge=0, le=6 * 3600)


class SessionDraft(SessionComplete):
    """A chat still going on, kept after each turn so the learner can come back to it (the messages are ignored for English Tutor, which keeps its own)."""


class UserPatch(BaseModel):
    name: str | None = Field(None, max_length=80)
    goal: str | None = Field(None, max_length=200)
    age_band: AgeBand | None = None  # how the teacher addresses the learner (em / bạn / bác)
    settings: dict | None = None


class PlacementAnswer(BaseModel):
    question_id: int
    choice: int = Field(ge=0, le=9)


class PlacementSubmit(BaseModel):
    answers: list[PlacementAnswer]


class ReviewIn(BaseModel):
    grade: Literal["again", "hard", "good", "easy"]


WORD_PATTERN = r"^[A-Za-z]+(?:[ '\-][A-Za-z]+)*$"  # English letters, with single spaces, hyphens or apostrophes inside
POS_LIST = ("noun", "verb", "adjective", "adverb", "pronoun", "preposition", "conjunction", "determiner", "interjection", "phrase")
POS_ALIASES = {"n": "noun", "v": "verb", "adj": "adjective", "adv": "adverb", "pron": "pronoun", "prep": "preposition", "conj": "conjunction", "det": "determiner", "interj": "interjection", "phr": "phrase"}
CEFR_LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
MAX_TEXT = 300  # meaning and example


class WordCreate(BaseModel):
    """A word the learner adds. pos and level are required; they are checked (and tidied) in services/vocab.py."""

    word: str = Field(min_length=1, max_length=80)
    pos: str = Field(max_length=30)
    level: str = Field(max_length=10)
    definition: str = Field("", max_length=MAX_TEXT)
    example: str = Field("", max_length=MAX_TEXT)
    image_key: str | None = Field(None, max_length=200)  # a picture the learner uploaded (see POST /vocab/images)
    image: str | None = Field(None, max_length=500)  # or a link to one


class ImageUpload(BaseModel):
    content_type: str = Field(max_length=50)
    size: int = Field(ge=1)


class PictureChoice(BaseModel):
    """A picture the learner picked from the search results: where to download it, and who it is credited to."""

    url: str = Field(max_length=1000)
    credit: str | None = Field(None, max_length=400)


class ImageAttach(BaseModel):
    image_key: str = Field(max_length=200)


class WordImport(BaseModel):
    """Rows read from a CSV or JSON file by the page: {word, pos, level, definition?, example?}. Each row is checked on its own."""

    rows: list[dict] = Field(max_length=300)


class VocabAdd(BaseModel):
    word_ids: list[int] = Field(default_factory=list, max_length=50)
    words: list[str] = Field(default_factory=list, max_length=50)


ALLOWED_SETTINGS = {
    "fix_on": bool,
    "pace": str,
    "daily_goal_min": int,
    "ui_lang": str,
    "mascot": str,
    "mascot_on": bool,
    "nudge_on": bool,  # the buddy speaks up on its own (nudges and cheers); off keeps it quiet
    "frame": str,
    "news_topics": list,
    "board_hidden": bool,  # not on friends' leaderboards (services/arena.py)
    "arena_on": bool,  # the Arena (duels, friends, leaderboards) is shown only to learners who turned it on in Settings
    # how the learner likes to review words (the Vocabulary > Review settings screen)
    "rev_new_limit": int,  # most new (never reviewed) words in one review session
    "rev_limit": int,  # most words already learned in one session
    "rev_random": bool,  # pick the new words at random instead of in the order of the list
    "rev_auto_speak": bool,  # read the word aloud when its card shows
    "rev_show_image": bool,
    "rev_show_english": bool,  # the English definition under the Vietnamese meaning
    "rev_show_example": bool,
}
REVIEW_LIMITS = {"rev_new_limit": (0, 200), "rev_limit": (1, 500)}
REVIEW_DEFAULTS = {"rev_new_limit": 20, "rev_limit": 100, "rev_random": False, "rev_auto_speak": False, "rev_show_image": True, "rev_show_english": True, "rev_show_example": True}
# The study buddies and picture frames a learner can pick ("" = none). Keep in step with web/src/profile/mascots.ts.
MASCOTS = ("pip", "olu", "fenn", "tilly", "hedgy")
DEFAULT_MASCOT = MASCOTS[0]  # a learner who has not chosen a study buddy has Pip; "No buddy" (empty) is saved as their choice
FRAMES = ("sunny", "leaf", "berry", "sky", "rainbow", "dashed", "gold")
# Premium keeps four buddies and the gold frame for itself; pip and the other frames are free. A learner whose Premium ran out keeps what they
# picked in their settings (it comes back if they renew) but is shown, and shows others, none of it (see user_out).
PREMIUM_MASCOTS = ("olu", "fenn", "tilly", "hedgy")
PREMIUM_FRAMES = ("gold",)


def avatar_url(u: User) -> str | None:
    """Where the browser can fetch the profile picture, if there is one."""
    storage = get_storage()
    return storage.view_url(u.avatar_key) if u.avatar_key and storage is not None else None


def _look_settings(u: User, premium: bool) -> dict:
    settings = {"fix_on": True, "pace": "Normal", "daily_goal_min": 10, "ui_lang": "English", "mascot": DEFAULT_MASCOT, "mascot_on": True, "nudge_on": True, "arena_on": False, "frame": "", "news_topics": [], **REVIEW_DEFAULTS, **{k: v for k, v in (u.settings or {}).items() if not k.startswith("_")}}
    if not premium:
        if settings.get("mascot") in PREMIUM_MASCOTS:
            settings["mascot"] = ""
        if settings.get("frame") in PREMIUM_FRAMES:
            settings["frame"] = ""
    return settings


def user_out(u: User) -> dict:
    premium = billing.is_premium(u)
    settings = _look_settings(u, premium)
    return {
        "id": str(u.id),
        "name": u.name,
        "goal": u.goal,
        "level": u.level,
        "level_name": LEVEL_NAMES[u.level],
        "next_level": next_level(u.level),
        "level_progress": u.level_points,  # percent toward the next level
        "onboarded": u.onboarded,
        "age_band": u.age_band,
        "persona_id": u.persona_id,  # the teacher picked last time: chosen already when the learner picks again
        "avatar": avatar_url(u),
        "account": {"provider": "google", "email": u.email, "verified": True} if u.google_sub else {"provider": "password", "email": u.email, "verified": u.email_verified_at is not None or not mailer.enabled()} if u.password_hash else None,
        "avatars_enabled": get_storage() is not None,
        "admin": admin_service.is_admin(u),
        "premium": premium,
        "settings": settings,
    }


def teacher_out(t: TeacherPersona) -> dict:
    """A teacher as the picker shows it (the prompt text and the lines English Tutor uses stay on the server)."""
    storage = get_storage()
    avatar = storage.view_url(t.avatar_key) if t.avatar_key and storage is not None else None
    return {"id": t.id, "name": t.name, "gender": t.gender, "age_band": t.age_band, "description": t.description_vi or "", "avatar": avatar}


def scenario_out(s: Scenario) -> dict:
    return {
        "id": s.id,
        "title": s.title,
        "level": s.level,
        "minutes": s.minutes,
        "description": s.description,
        "goal": s.goal,
        "opener": s.opener,
        "targets": s.targets,
        "replies": s.replies,
        # translated interface text, when there is any; the frontend falls back to the English fields
        "i18n": {"vi": {"title": s.title_vi, "description": s.description_vi or s.description, "goal": s.goal_vi or s.goal}} if s.title_vi else None,
    }


def iso(d: datetime | None) -> str | None:
    return d.isoformat() if d else None


def session_out(s: Session) -> dict:
    return {
        "id": str(s.id),
        "scenario": scenario_out(s.scenario),
        "status": s.status,
        "started_at": iso(s.started_at),
        "ended_at": iso(s.ended_at),
        "seconds": s.seconds,
        "score": s.score,
        "analysis": s.analysis,
        "messages": [{"role": m.role, "text": m.text, "fix": m.fix} for m in s.messages if m.text],  # English Tutor keeps a hidden empty note first
    }


def is_auto_image(w) -> bool:
    """A picture of a shared word that the picture filler (or a learner's search) chose: it can be replaced, unlike one from a set."""
    return bool(w.user_id is None and w.image_key and w.image_key.startswith("words/shared/"))


def word_image(w) -> str | None:
    """Where the browser can fetch the word's picture, if it has one."""
    storage = get_storage()
    if w.image_key and storage is not None:
        return storage.view_url(w.image_key)
    return w.image_url or None


def my_image(uv) -> str | None:
    """Where the browser can fetch the picture the learner gave this word, if they did."""
    storage = get_storage()
    return storage.view_url(uv.my_image_key) if uv.my_image_key and storage is not None else None


def dictionary_out(w, in_my_list: bool, mine: dict | None = None, siblings=()) -> dict:
    """A word of the app dictionary (the shared list) as the search shows it, with whether the learner already has it. A word with no
    level shows an estimated one (`level_estimated`), from its other entries or how common it is (services/word_level.py)."""
    level, source = word_level.shown(w.word, w.level, siblings, w.level_ai)
    return {
        "id": w.id,
        "word": w.word,
        "pos": w.pos,
        "level": level,
        "level_estimated": bool(source),
        "level_source": source,  # "" its own, or ai | entry | rank: where an estimate comes from
        "phonetic": w.phonetic,
        "definition": w.definition,
        "definition_vi": w.definition_vi,
        "example": w.example,
        "image": ((mine or {}).get("image") if in_my_list else None) or word_image(w),  # the learner's own picture when they gave one
        "image_credit": ((mine or {}).get("image_credit") if in_my_list and (mine or {}).get("image") else None) or w.image_credit,
        "image_auto": is_auto_image(w),
        "in_my_list": in_my_list,
        # what the learner chose when they added the word: the meanings (their numbers; null: all), and the definition and example as they wrote them
        "my_senses": (mine or {}).get("senses") if in_my_list else None,
        "my_definition": (mine or {}).get("definition") if in_my_list else None,
        "my_example": (mine or {}).get("example") if in_my_list else None,
        "my_pos": (mine or {}).get("pos") if in_my_list else None,
        "my_level": (mine or {}).get("level") if in_my_list else None,
        "my_image": (mine or {}).get("image") if in_my_list else None,
    }


def vocab_out(uv: UserVocab, learned: bool, now: datetime) -> dict:
    w = uv.word
    due = uv.due_at if uv.due_at.tzinfo else uv.due_at.replace(tzinfo=now.tzinfo)
    level, source = (uv.my_level or w.level, "") if w.user_id is not None else word_level.shown(w.word, uv.my_level or w.level, (), w.level_ai)  # a shared word with no level shows an estimate; a word the learner made keeps what they set
    return {
        "id": w.id,
        "word": w.word,
        "pos": uv.my_pos or w.pos,  # as the learner set them when they added the word, else the dictionary's
        "level": level,
        "level_estimated": bool(source),
        "level_source": source,
        "phonetic": w.phonetic,
        "definition": w.definition,
        "definition_vi": uv.my_definition or senses.chosen(w.definition_vi, uv.senses),  # the learner's own wording, else the meanings they picked
        "example": uv.my_example or w.example,
        "custom": w.user_id is not None,
        "image": my_image(uv) or word_image(w),  # the learner's own picture when they gave one
        "image_credit": uv.my_image_credit if my_image(uv) else w.image_credit,
        "image_auto": False if my_image(uv) else is_auto_image(w),
        "status": "new" if srs.is_new(uv) else "due_now" if due <= now else ("learned" if learned else "due_soon"),  # new: waiting for the learning step; a word that is due comes back whatever its level
        "due_at": iso(uv.due_at),
        "reps": uv.reps,
        "srs_level": uv.level or 0,
        "lapses": uv.lapses or 0,
    }
