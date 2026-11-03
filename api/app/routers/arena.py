"""The arena: friends (by invite code, the other side accepts), the friends' leaderboard, and vocabulary duels between friends.

A learner is shown to others only as their name, picture, frame, CEFR level and XP level, never their email; `board_hidden` in their
settings keeps them off their friends' leaderboards (they still see their own place). There is no search: the only way to find someone
is the code they give out.
"""

import secrets
import uuid
from datetime import timedelta

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from ..deps import CurrentUser, DbDep
from ..models import Duel, DuelPlay, Friendship, User
from ..schemas import avatar_url, iso
from ..services import activity, badges, duel as duels, packs, xp

router = APIRouter(prefix="/arena", tags=["arena"])

CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I to mistype
CODE_LEN = 6
MAX_FRIENDS = 100
OPEN_DUELS = 10  # duels a learner may have waiting at once, sent or received
BOARDS = ("week", "total", "streak", "wins")


def invite_code(db, user: User) -> str:
    if not user.invite_code:
        while True:
            code = "".join(secrets.choice(CODE_LETTERS) for _ in range(CODE_LEN))
            if db.scalar(select(User.id).where(User.invite_code == code)) is None:
                break
        user.invite_code = code
        db.commit()
    return user.invite_code


def person(u: User, xp_total: int | None = None) -> dict:
    out = {"id": str(u.id), "name": (u.name or "").strip() or "?", "avatar": avatar_url(u), "frame": (u.settings or {}).get("frame", ""), "level": u.level}
    if xp_total is not None:
        out["xp_level"] = xp.level_of(xp_total)["level"]
    return out


def _pair(db, a: uuid.UUID, b: uuid.UUID) -> Friendship | None:
    return db.scalar(select(Friendship).where(or_((Friendship.user_id == a) & (Friendship.friend_id == b), (Friendship.user_id == b) & (Friendship.friend_id == a))))


def friend_ids(db, user: User) -> list[uuid.UUID]:
    rows = db.scalars(select(Friendship).where(Friendship.accepted_at.is_not(None), or_(Friendship.user_id == user.id, Friendship.friend_id == user.id))).all()
    return [f.friend_id if f.user_id == user.id else f.user_id for f in rows]


def _record(db, uid: uuid.UUID) -> dict:
    rows = db.scalars(select(Duel).where(Duel.status == "done", or_(Duel.challenger_id == uid, Duel.opponent_id == uid))).all()
    wins = sum(1 for d in rows if d.winner_id == uid)
    draws = sum(1 for d in rows if d.winner_id is None)
    return {"wins": wins, "losses": len(rows) - wins - draws, "draws": draws}


def _duel_out(db, d: Duel, user: User, people: dict) -> dict:
    """A duel as `user` sees it: the other player, both scores once `user` has played (theirs is hidden before, so it cannot be aimed at)."""
    other_id = d.opponent_id if d.challenger_id == user.id else d.challenger_id
    plays = {p.user_id: p for p in db.scalars(select(DuelPlay).where(DuelPlay.duel_id == d.id))}
    mine, theirs = plays.get(user.id), plays.get(other_id)
    played = bool(mine and mine.finished_at)
    out = {
        "id": d.id,
        "status": d.status,
        "mine": d.challenger_id == user.id,  # I sent it
        "other": people.get(other_id) or {"id": str(other_id), "name": "?", "avatar": None, "frame": "", "level": ""},
        "source": d.source,
        "created_at": iso(d.created_at),
        "expires_at": iso(d.expires_at) if d.expires_at else None,
        "my_score": mine.score if mine else None,
        "played": played,
        "their_played": bool(theirs and theirs.finished_at),
        "their_score": theirs.score if (theirs and theirs.finished_at and (played or d.status != "waiting")) else None,
        "result": None if d.status != "done" else "draw" if d.winner_id is None else "win" if d.winner_id == user.id else "loss",
    }
    if d.status == "done" or (played and d.status in ("waiting", "expired", "declined")):
        out["questions"] = [{"kind": q["kind"], "prompt": q["prompt"], "options": q["options"], "answer": q["answer"], "word": q["word"]} for q in d.questions]
        out["my_answers"] = mine.answers if mine else []
        out["their_answers"] = theirs.answers if (theirs and d.status == "done") else []
    return out


def _people(db, ids) -> dict:
    ids = list({i for i in ids})
    totals = xp.totals(db, ids) if ids else {}
    return {u.id: person(u, totals.get(u.id, 0)) for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}


def _my_duels(db, user: User) -> list[Duel]:
    rows = db.scalars(select(Duel).where(or_(Duel.challenger_id == user.id, Duel.opponent_id == user.id)).order_by(Duel.created_at.desc()).limit(60)).all()
    changed = [d for d in rows if duels.expire_if_due(d)]
    if changed:
        db.commit()
    return [d for d in rows if not (d.status == "draft" and d.opponent_id == user.id)]  # the opponent sees it once the challenger has played


@router.get("")
def arena(user: CurrentUser, db: DbDep):
    """Everything the arena pages show at first: my code, XP level and record, friends, requests, and duels."""
    code = invite_code(db, user)
    links = db.scalars(select(Friendship).where(or_(Friendship.user_id == user.id, Friendship.friend_id == user.id))).all()
    rows = _my_duels(db, user)
    ids = [user.id] + [f.friend_id if f.user_id == user.id else f.user_id for f in links] + [d.opponent_id if d.challenger_id == user.id else d.challenger_id for d in rows]
    people = _people(db, ids)
    me_total = xp.totals(db, [user.id])[user.id]
    week = xp.totals(db, [user.id], xp.week_start(xp.today()))[user.id]
    friends = [{"friendship": f.id, **people[f.friend_id if f.user_id == user.id else f.user_id]} for f in links if f.accepted_at and (f.friend_id if f.user_id == user.id else f.user_id) in people]
    return {
        "code": code,
        "me": {**people[user.id], "xp": xp.level_of(me_total), "week_xp": week, "record": _record(db, user.id), "board_hidden": bool((user.settings or {}).get("board_hidden"))},
        "friends": sorted(friends, key=lambda p: p["name"].lower()),
        "requests_in": [{"friendship": f.id, "at": iso(f.created_at), **people[f.user_id]} for f in links if not f.accepted_at and f.friend_id == user.id and f.user_id in people],
        "requests_out": [{"friendship": f.id, "at": iso(f.created_at), **people[f.friend_id]} for f in links if not f.accepted_at and f.user_id == user.id and f.friend_id in people],
        "duels": [_duel_out(db, d, user, people) for d in rows],
        "sources": {"levels": list(duels.LEVELS), "sets": [{"id": pid, "title": p["title"], "title_vi": p.get("title_vi") or p["title"]} for pid, p in packs.definitions().items()]},
    }


@router.get("/inbox")
def inbox(user: CurrentUser, db: DbDep):
    """What the bell says about the arena: friend requests waiting, duels waiting for me to play, and duels decided this week."""
    requests = db.scalars(select(Friendship).where(Friendship.friend_id == user.id, Friendship.accepted_at.is_(None))).all()
    rows = _my_duels(db, user)
    to_play = [d for d in rows if d.status == "waiting" and d.opponent_id == user.id and not db.get(DuelPlay, (d.id, user.id))]
    since = duels.now() - timedelta(days=7)
    done = [d for d in rows if d.status == "done" and d.finished_at and duels.aware(d.finished_at) > since]
    people = _people(db, [f.user_id for f in requests] + [d.challenger_id for d in to_play] + [d.opponent_id if d.challenger_id == user.id else d.challenger_id for d in done])
    name = lambda uid: people.get(uid, {}).get("name", "?")  # noqa: E731
    return {
        "requests": [{"friendship": f.id, "name": name(f.user_id)} for f in requests],
        "to_play": [{"id": d.id, "name": name(d.challenger_id)} for d in to_play],
        "results": [{"id": d.id, "name": name(d.opponent_id if d.challenger_id == user.id else d.challenger_id), "result": "draw" if d.winner_id is None else "win" if d.winner_id == user.id else "loss"} for d in done],
    }


@router.post("/code")
def new_code(user: CurrentUser, db: DbDep):
    """A new invite code (the old one stops working): for a code that was shared too widely."""
    user.invite_code = None
    return {"code": invite_code(db, user)}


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
    if len(friend_ids(db, user)) >= MAX_FRIENDS:
        raise HTTPException(409, "too_many_friends")
    link = _pair(db, user.id, other.id)
    if link and link.accepted_at:
        raise HTTPException(409, "already_friends")
    if link and link.user_id == user.id:
        raise HTTPException(409, "already_sent")
    if link:  # they asked me first
        link.accepted_at = duels.now()
        badges.award(db, user)
        badges.award(db, other)
        db.commit()
        return {"status": "accepted", "friend": person(other)}
    db.add(Friendship(user_id=user.id, friend_id=other.id))
    db.commit()
    return {"status": "sent", "friend": person(other)}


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


def _value(db, uids: list, by: str) -> dict:
    if by == "week":
        return xp.totals(db, uids, xp.week_start(xp.today()))
    if by == "total":
        return xp.totals(db, uids)
    if by == "wins":
        return {u: _record(db, u)["wins"] for u in uids}
    out = {}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(uids)))}
    for u in uids:
        out[u] = activity.vocab_progress(db, users[u], xp.today())["streak"] if u in users else 0
    return out


@router.get("/board")
def board(user: CurrentUser, db: DbDep, by: str = "week"):
    """Me and my friends (those who did not hide themselves), ranked by this week's XP, all-time XP, the vocabulary streak or duels won.
    With the weekly board comes last week's winner among us."""
    if by not in BOARDS:
        raise HTTPException(422, "board_unknown")
    shown = [u for u in db.scalars(select(User).where(User.id.in_(friend_ids(db, user)))) if not (u.settings or {}).get("board_hidden") and u.disabled_at is None]
    uids = [user.id] + [u.id for u in shown]
    values = _value(db, uids, by)
    people = _people(db, uids)
    rows = sorted(uids, key=lambda u: (-values.get(u, 0), people[u]["name"].lower()))
    out = {"by": by, "rows": [{**people[u], "value": values.get(u, 0), "me": u == user.id, "rank": i + 1} for i, u in enumerate(rows)]}
    if by == "week":
        start = xp.week_start(xp.today())
        last = xp.totals(db, uids, start - timedelta(days=7))
        this = xp.totals(db, uids, start)
        last_week = {u: last[u] - this[u] for u in uids}
        best = max(uids, key=lambda u: last_week[u])
        out["last_week"] = {**people[best], "value": last_week[best]} if last_week[best] > 0 and len(uids) > 1 else None
    return out


class DuelIn(BaseModel):
    friend_id: uuid.UUID
    source: str = Field(default="", max_length=60)  # a level or a word set; empty: the lower level of the two


@router.post("/duels", status_code=201)
def challenge(body: DuelIn, user: CurrentUser, db: DbDep):
    """Challenge a friend. The challenger plays first; the friend sees the duel once they have, and has 48 hours to play."""
    if body.friend_id not in friend_ids(db, user):
        raise HTTPException(403, "not_friends")
    other = db.get(User, body.friend_id)
    if other is None or other.disabled_at:
        raise HTTPException(404, "not_found")
    open_ = [d for d in _my_duels(db, user) if d.status in ("draft", "waiting")]
    if len(open_) >= OPEN_DUELS:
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
    return _duel_out(db, d, user, _people(db, [other.id]))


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
    return _duel_out(db, d, user, _people(db, [d.challenger_id, d.opponent_id]))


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
            return _finish(db, d, user, p)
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
        return {**out, **_finish(db, d, user, p)}
    db.commit()
    return out


def _finish(db, d: Duel, user: User, p: DuelPlay) -> dict:
    """The player's last answer: their XP for playing, then the duel moves on (to the opponent, or to its result and the winner's XP)."""
    p.finished_at = duels.now()
    p.shown_at = None
    xp.add(db, user, "duel")
    if d.status == "draft":
        d.status = "waiting"
        d.expires_at = duels.now() + timedelta(days=duels.DAYS_TO_PLAY)
    else:
        other = db.get(DuelPlay, (d.id, d.challenger_id))
        duels.decide(d, p, other)
        if d.winner_id:
            winner = db.get(User, d.winner_id)
            if winner:
                xp.add(db, winner, "win")
        db.flush()
        for uid in (d.challenger_id, d.opponent_id):
            u = db.get(User, uid)
            if u:
                badges.award(db, u)
    db.commit()
    return {"done": True, "duel": _duel_out(db, d, user, _people(db, [d.challenger_id, d.opponent_id]))}


@router.post("/duels/{duel_id}/decline")
def decline(duel_id: int, user: CurrentUser, db: DbDep):
    d = _mine(db, duel_id, user)
    if d.opponent_id != user.id or d.status != "waiting" or db.get(DuelPlay, (d.id, user.id)):
        raise HTTPException(409, "cannot_decline")
    d.status = "declined"
    db.commit()
    return {"ok": True}
