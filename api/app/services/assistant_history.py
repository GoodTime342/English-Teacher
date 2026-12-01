"""The chat assistant's saved conversations: each learner keeps their latest MAX_CHATS, and the oldest goes when a sixth is started."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session as Db

from ..models import AssistantChat, User, now

MAX_CHATS = 5
MAX_MESSAGES = 100  # in one conversation: the oldest go first
TITLE_LENGTH = 40


def title_of(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= TITLE_LENGTH else text[: TITLE_LENGTH - 1] + "…"


def listing(db: Db, user: User) -> list[AssistantChat]:
    """The learner's saved conversations, the one used last first."""
    return list(db.scalars(select(AssistantChat).where(AssistantChat.user_id == user.id).order_by(AssistantChat.updated_at.desc(), AssistantChat.created_at.desc())))


def get(db: Db, user: User, chat_id: uuid.UUID) -> AssistantChat | None:
    chat = db.get(AssistantChat, chat_id)
    return chat if chat is not None and chat.user_id == user.id else None  # somebody else's is the same as none


def save_talk(db: Db, user: User, turns: list[dict]) -> AssistantChat:
    """Keep a spoken conversation (both sides) as a new saved conversation, marked with a microphone in its title."""
    first = next((t["text"] for t in turns if t["role"] == "user"), turns[0]["text"])
    chat = AssistantChat(user_id=user.id, title="🎙 " + title_of(first), messages=list(turns)[-MAX_MESSAGES:], created_at=now(), updated_at=now())
    db.add(chat)
    db.flush()
    for old in listing(db, user)[MAX_CHATS:]:
        db.delete(old)
    db.commit()
    return chat


def save(db: Db, user: User, chat_id: uuid.UUID | None, turns: list[dict], reply: str) -> AssistantChat:
    """Keep this exchange. With the id of one of the learner's conversations the learner's newest line and the reply are added to it;
    without one (or with an id that is not theirs) a new conversation is started from `turns` and the reply, and the oldest saved
    conversation goes if that makes more than MAX_CHATS."""
    chat = get(db, user, chat_id) if chat_id else None
    if chat is not None:
        messages = list(chat.messages) + [turns[-1], {"role": "assistant", "text": reply}]
    else:
        first = next((t["text"] for t in turns if t["role"] == "user"), "")
        chat = AssistantChat(user_id=user.id, title=title_of(first), messages=[], created_at=now())
        db.add(chat)
        messages = list(turns) + [{"role": "assistant", "text": reply}]
    chat.messages = messages[-MAX_MESSAGES:]
    chat.updated_at = now()
    db.flush()
    for old in listing(db, user)[MAX_CHATS:]:
        db.delete(old)
    db.commit()
    return chat
