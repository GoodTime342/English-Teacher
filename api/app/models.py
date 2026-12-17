import uuid
from datetime import date, datetime, timezone

from sqlalchemy import BigInteger, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, JSON, String, Text, Uuid, false, text, true
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    # Anonymous identity until real auth exists: the browser's device id.
    device_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80), default="")
    goal: Mapped[str] = mapped_column(String(200), default="")  # the reasons for learning, "; " between them (see GOALS in web/src/data.ts)
    level: Mapped[str] = mapped_column(String(2), default="B1")
    level_points: Mapped[int] = mapped_column(Integer, default=0)
    placement_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    onboarded: Mapped[bool] = mapped_column(Boolean, default=False)
    settings: Mapped[dict] = mapped_column(JSON, default=dict)
    avatar_key: Mapped[str | None] = mapped_column(String(200), nullable=True)  # the profile picture's name in the image bucket
    google_sub: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)  # Google's id for the account signed in with
    email: Mapped[str | None] = mapped_column(String(200), nullable=True)  # that account's verified email
    # An account made with an email and password (not verified: there is no way to send email yet, and no password reset)
    email_key: Mapped[str | None] = mapped_column(String(200), unique=True, index=True, nullable=True)  # the email, lower case: one account per address
    password_hash: Mapped[str | None] = mapped_column(String(200), nullable=True)
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # an admin suspended the account: it cannot sign in or be used (see routers/admin.py)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # when the owner of the address of a password account opened the link we sent
    invite_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)  # what a friend types (or opens as a link) to send a friend request; made the first time it is asked for
    # For how the teacher addresses the learner in Vietnamese. Both optional: a neutral form is used when they are empty.
    age_band: Mapped[str | None] = mapped_column(String(10), nullable=True)  # under_18 | adult | senior
    gender: Mapped[str | None] = mapped_column(String(10), nullable=True)  # female | male | other
    persona_id: Mapped[str | None] = mapped_column(ForeignKey("teacher_personas.id", ondelete="SET NULL"), nullable=True)  # the teacher this learner chose
    credits: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # what the learner bought and has not used (see services/billing.py)
    premium_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # the monthly plan is on until then
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PlacementQuestion(Base):
    __tablename__ = "placement_questions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    position: Mapped[int] = mapped_column(Integer, index=True)
    level: Mapped[str] = mapped_column(String(2), default="A1", server_default="A1")  # the CEFR level this question tests
    prompt: Mapped[str] = mapped_column(Text)
    options: Mapped[list] = mapped_column(JSON)
    answer: Mapped[int] = mapped_column(Integer)
    source: Mapped[str] = mapped_column(String(10), default="seed", server_default="seed")  # "admin" once an admin wrote or edited it: the seed leaves it alone
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())  # hidden ones are not asked


class Scenario(Base):
    __tablename__ = "scenarios"

    id: Mapped[str] = mapped_column(String(60), primary_key=True)  # slug
    title: Mapped[str] = mapped_column(String(120))
    level: Mapped[str] = mapped_column(String(2), index=True)
    minutes: Mapped[int] = mapped_column(Integer)
    description: Mapped[str] = mapped_column(Text)
    goal: Mapped[str] = mapped_column(Text)
    opener: Mapped[str] = mapped_column(Text)
    targets: Mapped[list] = mapped_column(JSON)
    replies: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # Vietnamese text for the interface; the practice lines (opener, targets) stay English. Null falls back to English.
    title_vi: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description_vi: Mapped[str | None] = mapped_column(Text, nullable=True)
    goal_vi: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(30), default="seed")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class VocabWord(Base):
    """A word in the shared list (user_id is null) or one a learner added for themselves (only they can see it)."""

    __tablename__ = "vocab_words"
    __table_args__ = (
        Index("uq_vocab_shared", "word", "pos", unique=True, postgresql_where=text("user_id IS NULL"), sqlite_where=text("user_id IS NULL")),
        Index("uq_vocab_own", "user_id", "word", "pos", unique=True, postgresql_where=text("user_id IS NOT NULL"), sqlite_where=text("user_id IS NOT NULL")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    word: Mapped[str] = mapped_column(String(80), index=True)
    pos: Mapped[str] = mapped_column(String(20), default="")
    level: Mapped[str] = mapped_column(String(2), index=True)
    phonetic: Mapped[str | None] = mapped_column(String(80), nullable=True)
    definition: Mapped[str] = mapped_column(Text, default="")
    definition_vi: Mapped[str | None] = mapped_column(Text, nullable=True)  # the meaning in Vietnamese, made by the language model the first time a shared word is looked up (services/translate.py)
    level_ai: Mapped[str | None] = mapped_column(String(2), nullable=True)  # the CEFR level Gemini gave a word that has none (scripts/fill_levels.py); only shown, never used to pick words
    example: Mapped[str] = mapped_column(Text, default="")
    edited: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # an admin wrote or changed it: the starter list does not overwrite it
    # a picture for the word: either one the learner uploaded (a key in the image bucket) or a link from an imported file
    image_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    image_credit: Mapped[str | None] = mapped_column(String(400), nullable=True)  # who made a picture found on the web, and where
    image_tried_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # when the picture filler last looked for this word's picture and found none


class UserVocab(Base):
    __tablename__ = "user_vocab"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("vocab_words.id", ondelete="CASCADE"), primary_key=True)
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    interval_days: Mapped[int] = mapped_column(Integer, default=0)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)
    last_reviewed: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    level: Mapped[int] = mapped_column(Integer, default=0)  # memory level 0 (not reviewed) to 6: see services/srs.py
    lapses: Mapped[int] = mapped_column(Integer, default=0)  # how many times it was forgotten after being remembered
    senses: Mapped[list | None] = mapped_column(JSON, nullable=True)  # which of the word's meanings the learner added (their numbers); None: all (services/senses.py)
    my_definition: Mapped[str | None] = mapped_column(Text, nullable=True)  # the meaning as the learner wrote or edited it when adding the word; None: the dictionary's
    my_example: Mapped[str | None] = mapped_column(Text, nullable=True)  # likewise the example sentence
    my_pos: Mapped[str | None] = mapped_column(String(20), nullable=True)  # the part of speech and level the learner gave the word, when not the dictionary's
    my_level: Mapped[str | None] = mapped_column(String(2), nullable=True)
    my_image_key: Mapped[str | None] = mapped_column(String(200), nullable=True)  # the learner's own picture of the word (in their folder of the image bucket)
    my_image_credit: Mapped[str | None] = mapped_column(String(400), nullable=True)
    added_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # when it joined the list (not known for words that were there before this was kept)

    word: Mapped[VocabWord] = relationship(lazy="joined")


class KnownWord(Base):
    """A word of the app dictionary a learner said they already know, in a word set: it is not offered again."""

    __tablename__ = "known_words"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    word_id: Mapped[int] = mapped_column(ForeignKey("vocab_words.id", ondelete="CASCADE"), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Session(Base):
    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    scenario_id: Mapped[str | None] = mapped_column(ForeignKey("scenarios.id"), nullable=True)  # null for a free chat or a lesson
    status: Mapped[str] = mapped_column(String(10), default="active")  # active | done
    channel: Mapped[str] = mapped_column(String(10), default="text", server_default="text")  # text | voice
    mode: Mapped[str] = mapped_column(String(12), default="scenario", server_default="scenario")  # scenario | free_chat | lesson
    persona_id: Mapped[str | None] = mapped_column(ForeignKey("teacher_personas.id", ondelete="SET NULL"), nullable=True)
    prompt_version: Mapped[str | None] = mapped_column(String(160), nullable=True)
    snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # learner profile and teacher, frozen when the session opens so the prompt stays the same
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    seconds: Mapped[int] = mapped_column(Integer, default=0)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    analysis: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    scenario: Mapped[Scenario | None] = relationship(lazy="joined")
    messages: Mapped[list["Message"]] = relationship(order_by="Message.idx", cascade="all, delete-orphan")


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("sessions.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(10))  # user | assistant
    text: Mapped[str] = mapped_column(Text)
    fix: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # The full turn for the LLM, with tool calls; `text` stays as what the learner sees.
    content: Mapped[list | None] = mapped_column(JSON, nullable=True)
    turn_id: Mapped[str | None] = mapped_column(String(40), index=True, nullable=True)
    guard_flags: Mapped[list | None] = mapped_column(JSON, nullable=True)
    tool_statuses: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # tool_use_id -> result, sent back as tool_result next turn
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=now, nullable=True)
    persona_id: Mapped[str | None] = mapped_column(ForeignKey("teacher_personas.id", ondelete="SET NULL"), nullable=True)  # the teacher who said this; a learner can change teacher during a session


class PronunciationAttempt(Base):
    """One go at saying a word or a sentence to the pronunciation coach, with its score (and the whole assessment, to look at again)."""

    __tablename__ = "pronunciation_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    target: Mapped[str] = mapped_column(String(200), index=True)  # what was to be said, as typed (trimmed)
    kind: Mapped[str] = mapped_column(String(10))  # word | sentence
    score: Mapped[int] = mapped_column(Integer)
    detail: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class NewsArticle(Base):
    """A news article (or, for the big papers, only its headline and short summary) gathered from a feed, with its level and length.

    `body` is the text as paragraphs for the sources whose licence allows the full text (Global Voices, NASA); `kind` brief ones
    have only the `summary` and a link to the paper. `vocab` is [[dictionary word id, times it occurs], ...] and `translation` is
    the Vietnamese ({"title", "summary", "paragraphs"}), made once when somebody first asks for it and then shared."""

    __tablename__ = "news_articles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    url: Mapped[str] = mapped_column(String(500), unique=True)
    source: Mapped[str] = mapped_column(String(20), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # full | brief
    topic: Mapped[str] = mapped_column(String(20), index=True)
    title: Mapped[str] = mapped_column(Text)
    author: Mapped[str | None] = mapped_column(String(200), nullable=True)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    body: Mapped[list | None] = mapped_column(JSON, nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    words: Mapped[int] = mapped_column(Integer, default=0)
    minutes: Mapped[int] = mapped_column(Integer, default=1)
    level: Mapped[str] = mapped_column(String(2), index=True)
    vocab: Mapped[list] = mapped_column(JSON, default=list)
    translation: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())  # an admin took it away from learners
    full_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # when the whole text of a brief article was read from its page (dropped again after a few days)


class DailyActivity(Base):
    __tablename__ = "daily_activity"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    seconds: Mapped[int] = mapped_column(Integer, default=0)
    reviews: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # words reviewed for the first time that day


class DailyUsage(Base):
    """How many times a learner used a costly AI feature on a day (kind: pron | assistant), to hold the free plan to its daily limit
    (services/limits.py). Speaking time is not here: it is DailyActivity.seconds."""

    __tablename__ = "daily_usage"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), primary_key=True)
    count: Mapped[int] = mapped_column(Integer, default=0)


class LearningPath(Base):
    """A learner's personal path: the level they want, the minutes a day they give, and the plan written for them (stages with the
    scenarios to do). What is done and what is due today is worked out from their activity each time, so it is not stored."""

    __tablename__ = "learning_paths"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    target_level: Mapped[str] = mapped_column(String(2))
    minutes: Mapped[int] = mapped_column(Integer)
    start_level: Mapped[str] = mapped_column(String(2))  # the learner's level when the plan was made
    plan: Mapped[dict] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(10), default="rules")  # rules | llm: who wrote the texts
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AssistantChat(Base):
    """One conversation with the chat assistant, kept so the learner can come back to it. A learner keeps their latest few
    (services/assistant_history.py); the messages are [{"role": "user" | "assistant", "text": ...}], oldest first."""

    __tablename__ = "assistant_chats"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(80), default="")
    messages: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class UserBadge(Base):
    """A badge the learner has earned. Rows are never removed, so a badge cannot be lost later."""

    __tablename__ = "user_badges"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    badge_id: Mapped[str] = mapped_column(String(40), primary_key=True)
    earned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AuthSession(Base):
    """A sign-in. The browser holds a random token in a cookie; only its hash is kept here."""

    __tablename__ = "auth_sessions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    user_agent: Mapped[str] = mapped_column(String(200), default="")


class AuthNonce(Base):
    """A one-time value a Google sign-in must carry (so a stolen credential cannot be replayed)."""

    __tablename__ = "auth_nonces"

    nonce: Mapped[str] = mapped_column(String(64), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class VocabTest(Base):
    """One time a learner took the vocabulary-size test: about how many words they know (and the range it is likely to be in)."""

    __tablename__ = "vocab_tests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    size: Mapped[int] = mapped_column(Integer)
    low: Mapped[int] = mapped_column(Integer)
    high: Mapped[int] = mapped_column(Integer)
    level: Mapped[str] = mapped_column(String(2))  # the CEFR level the size stands for
    false_alarms: Mapped[float] = mapped_column(Float, default=0.0)  # the share of made-up words ticked, from when the test had them (now always 0)
    reliable: Mapped[bool] = mapped_column(Boolean, default=True)
    quick: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))  # the short test
    taken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class NewsInterest(Base):
    """How often a learner opened an article of a topic, and when last: what the news page uses to suggest topics they seem to like."""

    __tablename__ = "news_interest"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    topic: Mapped[str] = mapped_column(String(20), primary_key=True)
    opens: Mapped[int] = mapped_column(Integer, default=0)
    last_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Feedback(Base):
    """What a learner sent from the flag button: a note, up to three screenshots, and where in the app they were."""

    __tablename__ = "feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)  # the note stays if the account goes
    category: Mapped[str] = mapped_column(String(10), default="other")  # bug, idea or other
    message: Mapped[str] = mapped_column(Text)
    image_keys: Mapped[list] = mapped_column(JSON, default=list)  # names in the image bucket (feedback/<learner id>/...)
    page: Mapped[str] = mapped_column(String(120), default="")  # the address of the page they were on
    app_version: Mapped[str] = mapped_column(String(20), default="")
    status: Mapped[str] = mapped_column(String(10), default="new", index=True)  # new, read or done
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class EmailToken(Base):
    """A link sent by email: to confirm an address ('verify') or to choose a new password ('reset'). Only the hash of the token is kept, it
    works once, and it is for the address it was sent to (a changed address makes it useless)."""

    __tablename__ = "email_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(10))  # verify or reset
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str] = mapped_column(String(200))  # the address it was sent to
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AdminAction(Base):
    """What an admin did to a learner's account (renamed, changed the level, suspended, deleted): kept so nothing is done unseen. Holds no email."""

    __tablename__ = "admin_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    admin_ref: Mapped[str] = mapped_column(String(8))  # the first 8 characters of the admin's id
    action: Mapped[str] = mapped_column(String(20))  # rename, level, suspend, restore, delete, premium_grant, premium_revoke, order_check, ...
    target_ref: Mapped[str] = mapped_column(String(8))
    detail: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, index=True)


class AppSecret(Base):
    """An API key an admin set from the keys page (/env), encrypted with SECRETS_MASTER_KEY. It overrides the environment variable of the same name.
    The value never leaves the server: the page only learns that it is set and its last four characters."""

    __tablename__ = "app_secrets"

    name: Mapped[str] = mapped_column(String(64), primary_key=True)  # a Settings field, e.g. openrouter_api_key
    ciphertext: Mapped[str] = mapped_column(Text)
    last4: Mapped[str] = mapped_column(String(4), default="")  # "" when the value is too short to show any of it
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_by: Mapped[str] = mapped_column(String(8), default="")  # the first 8 characters of the admin's id


class XpEvent(Base):
    """XP earned by one thing the learner did (a review, a word learned, a pronunciation try, a duel). Speaking and finished conversations
    are not here: their XP is worked out from the sessions and the daily speaking time, as before (services/xp.py adds the two)."""

    __tablename__ = "xp_events"
    __table_args__ = (Index("ix_xp_events_user_day", "user_id", "day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(12))  # review | learn | pron | duel | win
    amount: Mapped[int] = mapped_column(Integer)
    day: Mapped[date] = mapped_column(Date)  # UTC, like daily_activity
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Friendship(Base):
    """A friend request (`accepted_at` empty) or a friendship, from the one who sent it to the one who received it. One row per pair."""

    __tablename__ = "friendships"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)  # who sent the request
    friend_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Duel(Base):
    """A vocabulary duel between two friends: the same ten questions (with their answers, never sent before they are answered), played
    one after the other. `status`: draft (the challenger is playing), waiting (for the opponent), done, declined or expired."""

    __tablename__ = "duels"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    challenger_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    opponent_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(60))  # a CEFR level (B1) or a word set id (toeic-500)
    questions: Mapped[list] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(10), default="draft")
    winner_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)  # empty on a draw
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # set when the challenger has played
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class DuelPlay(Base):
    """One player's go at a duel. The server times every question: `shown_at` is when the current one was sent, and the answer is
    scored from it, so a slow network costs a little but a client cannot claim to have been fast."""

    __tablename__ = "duel_plays"

    duel_id: Mapped[int] = mapped_column(ForeignKey("duels.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    answers: Mapped[list] = mapped_column(JSON, default=list)  # [{"choice": 2 or null, "ms": 4120, "correct": true, "points": 136}]
    shown_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # when the next question was sent
    score: Mapped[int] = mapped_column(Integer, default=0)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TeacherPersona(Base):
    """A teacher a learner can choose. Only rows with status "published" are offered."""

    __tablename__ = "teacher_personas"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # slug
    version: Mapped[int] = mapped_column(Integer, default=1)
    name: Mapped[str] = mapped_column(String(80))
    gender: Mapped[str] = mapped_column(String(10))
    age_band: Mapped[str] = mapped_column(String(10))
    personality: Mapped[str] = mapped_column(Text)
    description_vi: Mapped[str | None] = mapped_column(Text, nullable=True)  # shown to the learner when picking a teacher (personality is the English prompt text)
    address: Mapped[dict] = mapped_column(JSON)  # how the teacher and the learner are called, by the learner's age band
    switch_greeting: Mapped[str] = mapped_column(Text)  # fixed Vietnamese line said when a learner switches to this teacher
    fillers: Mapped[dict] = mapped_column(JSON)  # short spoken lines by situation
    voice: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # TTS voices, by language
    avatar_key: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(12), default="draft", index=True)  # draft | review | published
    reviewed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class AiUsageLog(Base):
    """One call to an LLM. Kept when the user is deleted, so that costs still add up."""

    __tablename__ = "ai_usage_logs"
    __table_args__ = (Index("ix_ai_usage_logs_user_created", "user_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("sessions.id", ondelete="SET NULL"), index=True, nullable=True)
    turn_id: Mapped[str | None] = mapped_column(String(40), nullable=True)
    role: Mapped[str] = mapped_column(String(12))  # teacher | examiner | reporter | writer
    provider: Mapped[str] = mapped_column(String(40))
    model: Mapped[str] = mapped_column(String(80))
    prompt_version: Mapped[str | None] = mapped_column(String(160), nullable=True)
    channel: Mapped[str | None] = mapped_column(String(10), nullable=True)
    mode: Mapped[str | None] = mapped_column(String(12), nullable=True)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_read_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_write_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[float | None] = mapped_column(Float, nullable=True)  # null: the provider did not report a cost
    ttft_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stop_reason: Mapped[str | None] = mapped_column(String(20), nullable=True)
    fallback_used: Mapped[bool] = mapped_column(Boolean, default=False)
    cancelled: Mapped[bool] = mapped_column(Boolean, default=False)
    guard_flags: Mapped[list | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class LanguageFeedback(Base):
    """What the examiner found in one thing the learner said or wrote."""

    __tablename__ = "language_feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    message_id: Mapped[int] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    edits: Mapped[list] = mapped_column(JSON)
    scores: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    better_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_structure_used: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    transcript_suspect: Mapped[bool] = mapped_column(Boolean, default=False)
    prompt_version: Mapped[str | None] = mapped_column(String(160), nullable=True)
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class MistakeCard(Base):
    """A confirmed mistake of one learner. The same mistake again adds to `seen_count`."""

    __tablename__ = "mistake_cards"
    __table_args__ = (Index("uq_mistake_card", "user_id", "subtype", "corrected_key", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(20))  # grammar | vocabulary | pronunciation | spelling
    subtype: Mapped[str] = mapped_column(String(60))
    original: Mapped[str] = mapped_column(Text)
    corrected: Mapped[str] = mapped_column(Text)
    corrected_key: Mapped[str] = mapped_column(String(200))  # the normalized correct form
    explanation_vi: Mapped[str] = mapped_column(Text)
    explanation_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seen_count: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(12), default="open")  # open | fixed
    first_message_id: Mapped[int | None] = mapped_column(ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class LearnerMemory(Base):
    """One thing learned about a learner, with where it came from. The learner can see and delete each row."""

    __tablename__ = "learner_memory"
    __table_args__ = (Index("uq_learner_memory", "user_id", "key", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(40))
    value: Mapped[dict | list | str] = mapped_column(JSON)
    kind: Mapped[str] = mapped_column(String(10))  # observed | inferred | stated
    evidence: Mapped[list] = mapped_column(JSON)
    confidence: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class LlmJob(Base):
    """A background job of the LLM module. `key` stops the same job being queued twice."""

    __tablename__ = "llm_jobs"
    __table_args__ = (Index("ix_llm_jobs_pending", "status", "run_after"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_name: Mapped[str] = mapped_column(String(40))
    key: Mapped[str] = mapped_column(String(120), unique=True)
    payload: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | running | done | failed
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    run_after: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class PaymentOrder(Base):
    """One thing a learner is buying through PayOS. Kept when the user is deleted (the money moved all the same)."""

    __tablename__ = "payment_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True)
    order_code: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)  # PayOS's number for the payment (we choose it)
    product: Mapped[str] = mapped_column(String(30))  # a key of billing.PRODUCTS
    credits: Mapped[int] = mapped_column(Integer, default=0)  # credits it gives
    premium_days: Mapped[int] = mapped_column(Integer, default=0)  # days of the monthly plan it gives
    amount: Mapped[int] = mapped_column(Integer)  # VND; what the webhook must say was paid
    status: Mapped[str] = mapped_column(String(10), default="pending")  # pending | paid | cancelled | expired
    payment_link_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    checkout_url: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CreditEntry(Base):
    """A line in a learner's credit book: + for credits bought, - for credits used. The sum of a learner's lines is User.credits."""

    __tablename__ = "credit_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    delta: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(60))  # purchase:<product> | use:<what for> | admin
    order_id: Mapped[int | None] = mapped_column(ForeignKey("payment_orders.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
