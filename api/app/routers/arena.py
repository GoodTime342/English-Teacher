"""The arena: friends (by invite code, the other side accepts), the friends' leaderboard, and vocabulary duels between friends.

A learner is shown to others only as their name, picture, frame, CEFR level and XP level, never their email; `board_hidden` in their
settings keeps them off their friends' leaderboards (they still see their own place). There is no search: the only way to find someone
is the code they give out. This file checks the requests; what the pages show and the friends and duel rules are in services/arena.py.
"""

import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from ..deps import CurrentUser, DbDep
from ..models import Duel, DuelPlay, Friendship, User
from ..services import arena, badges, duel as duels

router = APIRouter(prefix="/arena", tags=["arena"])


@router.get("")
def arena_page(user: CurrentUser, db: DbDep):
    """Everything the arena pages show at first: my code, XP level and record, friends, requests, and duels."""
    return arena.overview(db, user)


@router.get("/inbox")
def inbox(user: CurrentUser, db: DbDep):
    """What the bell says about the arena: friend requests waiting, duels waiting for me to play, and duels decided this week."""
    return arena.inbox(db, user)


@router.post("/code")
def new_code(user: CurrentUser, db: DbDep):
    """A new invite code (the old one stops working): for a code that was shared too widely."""
    user.invite_code = None
    return {"code": arena.invite_code(db, user)}


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=12)


@router.post("/friends", status_code=201)
def add_friend(body: CodeIn, user: CurrentUser, db: DbDep):
    """Send a friend request to the owner of a code. When they had already sent one to me, this accepts it."""
    code = body.code.strip().upper()
    other = db.scalar(select(User).where(User.invite_code == code, User.disabled_at.is_(None)))
    if other is None:
        raise HTTPException(404, "code_unknown")
    if other.id == user.id:
        raise HTTPException(422, "own_code")
    if len(arena.friend_ids(db, user)) >= arena.MAX_FRIENDS:
        raise HTTPException(409, "too_many_friends")
    link = arena.pair(db, user.id, other.id)
    if link and link.accepted_at:
        raise HTTPException(409, "already_friends")
    if link and link.user_id == user.id:
        raise HTTPException(409, "already_sent")
    if link:  # they asked me first
        link.accepted_at = duels.now()
        badges.award(db, user)
        badges.award(db, other)
        db.commit()
        return {"status": "accepted", "friend": arena.person(other)}
    db.add(Friendship(user_id=user.id, friend_id=other.id))
    db.commit()
    return {"status": "sent", "friend": arena.person(other)}


@router.post("/friends/{friendship_id}/accept")
def accept(friendship_id: int, user: CurrentUser, db: DbDep):
    link = db.get(Friendship, friendship_id)
    if link is None or link.friend_id != user.id:
        raise HTTPException(404, "not_found")
    if not link.accepted_at:
        link.accepted_at = duels.now()
        badges.award(db, user)
        other = db.get(User, link.user_id)
        if other:
            badges.award(db, other)
        db.commit()
    return {"ok": True}


@router.delete("/friends/{friendship_id}")
def remove(friendship_id: int, user: CurrentUser, db: DbDep):
    """Decline a request, take back one I sent, or stop being friends. Duels already played stay in both histories."""
    link = db.get(Friendship, friendship_id)
    if link is None or user.id not in (link.user_id, link.friend_id):
        raise HTTPException(404, "not_found")
    db.delete(link)
    db.commit()
    return {"ok": True}


@router.get("/board")
def board(user: CurrentUser, db: DbDep, by: str = "week"):
    """Me and my friends (those who did not hide themselves), ranked by this week's XP, all-time XP, the vocabulary streak or duels won.
    With the weekly board comes last week's winner among us."""
    if by not in arena.BOARDS:
        raise HTTPException(422, "board_unknown")
    return arena.board(db, user, by)


class DuelIn(BaseModel):
    friend_id: uuid.UUID
    source: str = Field(default="", max_length=60)  # a level or a word set; empty: the lower level of the two


@router.post("/duels", status_code=201)
def challenge(body: DuelIn, user: CurrentUser, db: DbDep):
    """Challenge a friend. The challenger plays first; the friend sees the duel once they have, and has 48 hours to play."""
    if body.friend_id not in arena.friend_ids(db, user):
        raise HTTPException(403, "not_friends")
    other = db.get(User, body.friend_id)
    if other is None or other.disabled_at:
        raise HTTPException(404, "not_found")
    open_ = [d for d in arena.my_duels(db, user) if d.status in ("draft", "waiting")]
    if len(open_) >= arena.OPEN_DUELS:
        raise HTTPException(429, "too_many_duels")
    source = body.source or min(user.level, other.level, key=duels.LEVELS.index)
    if not duels.source_ok(source):
        raise HTTPException(422, "source_unknown")
    questions = duels.make_questions(db, source)
    if not questions:
        raise HTTPException(422, "source_too_small")
    d = Duel(challenger_id=user.id, opponent_id=other.id, source=source, questions=questions, created_at=duels.now())
    db.add(d)
    db.commit()
    return arena.duel_out(db, d, user, arena.people_by_id(db, [other.id]))


def _mine(db, duel_id: int, user: User) -> Duel:
    d = db.get(Duel, duel_id)
    if d is None or user.id not in (d.challenger_id, d.opponent_id) or (d.status == "draft" and d.opponent_id == user.id):
        raise HTTPException(404, "not_found")
    if duels.expire_if_due(d):
        db.commit()
    return d


@router.get("/duels/{duel_id}")
def read_duel(duel_id: int, user: CurrentUser, db: DbDep):
    d = _mine(db, duel_id, user)
    return arena.duel_out(db, d, user, arena.people_by_id(db, [d.challenger_id, d.opponent_id]))


def _play(db, d: Duel, user: User) -> DuelPlay:
    turn = (d.status == "draft" and d.challenger_id == user.id) or (d.status == "waiting" and d.opponent_id == user.id)
    p = db.get(DuelPlay, (d.id, user.id))
    if not turn or (p and p.finished_at):
        raise HTTPException(409, "not_your_turn")
    if p is None:
        p = DuelPlay(duel_id=d.id, user_id=user.id, answers=[], score=0)
        db.add(p)
        db.flush()
    return p


@router.post("/duels/{duel_id}/next")
def next_question(duel_id: int, user: CurrentUser, db: DbDep):
    """The next question, timed from now. Asking again before answering sends the same one and the clock keeps running (a reload does
    not buy time); a question left past its time is counted as unanswered first."""
    d = _mine(db, duel_id, user)
    p = _play(db, d, user)
    at = duels.now()
    i = len(p.answers)
    if p.shown_at and (at - duels.aware(p.shown_at)).total_seconds() * 1000 > duels.SECONDS * 1000 + duels.GRACE_MS:
        p.answers = [*p.answers, {"choice": None, "ms": duels.SECONDS * 1000, "correct": False, "points": 0}]
        p.shown_at = None
        i += 1
        if i >= len(d.questions):
            return arena.finish(db, d, user, p)
    if p.shown_at is None:
        p.shown_at = at
    db.commit()
    left = duels.SECONDS * 1000 - int((at - duels.aware(p.shown_at)).total_seconds() * 1000)
    return {"done": False, "question": {**duels.public(d.questions[i], i), "ms_left": max(0, left)}, "score": p.score, "total": len(d.questions)}


class AnswerIn(BaseModel):
    index: int = Field(ge=0, le=20)
    choice: int | None = Field(default=None, ge=0, le=3)  # None: the time ran out


@router.post("/duels/{duel_id}/answer")
def answer(duel_id: int, body: AnswerIn, user: CurrentUser, db: DbDep):
    """Score the answer to the question last sent, by the server's clock: right or not, the right answer, the points."""
    d = _mine(db, duel_id, user)
    p = _play(db, d, user)
    i = len(p.answers)
    if body.index != i or p.shown_at is None:
        raise HTTPException(409, "wrong_question")
    q = d.questions[i]
    ms = int((duels.now() - duels.aware(p.shown_at)).total_seconds() * 1000)
    correct = body.choice is not None and body.choice == q["answer"]
    got = duels.points(correct, ms)
    correct = correct and got > 0  # too late counts as wrong
    p.answers = [*p.answers, {"choice": body.choice, "ms": min(ms, duels.SECONDS * 1000), "correct": correct, "points": got}]
    p.score += got
    p.shown_at = None
    out = {"correct": correct, "answer": q["answer"], "points": got, "score": p.score, "done": len(p.answers) >= len(d.questions)}
    if out["done"]:
        return {**out, **arena.finish(db, d, user, p)}
    db.commit()
    return out


@router.post("/duels/{duel_id}/decline")
def decline(duel_id: int, user: CurrentUser, db: DbDep):
    d = _mine(db, duel_id, user)
    if d.opponent_id != user.id or d.status != "waiting" or db.get(DuelPlay, (d.id, user.id)):
        raise HTTPException(409, "cannot_decline")
    d.status = "declined"
    db.commit()
    return {"ok": True}
