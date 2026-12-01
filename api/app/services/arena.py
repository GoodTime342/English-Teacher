"""The arena's rules and what its pages show: invite codes, friends, the friends' leaderboard, and the duels as each player sees them.
The HTTP side is routers/arena.py; the questions and the scoring of a duel are in services/duel.py.

A learner is shown to others only as their name, picture, frame, CEFR level and XP level, never their email; `board_hidden` in their
settings keeps them off their friends' leaderboards (they still see their own place).
"""
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import or_, select

from ..models import Duel, DuelPlay, Friendship, User
from ..schemas import avatar_url, iso
from . import activity, badges, duel as duels, packs, xp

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


def pair(db, a: uuid.UUID, b: uuid.UUID) -> Friendship | None:
    return db.scalar(select(Friendship).where(or_((Friendship.user_id == a) & (Friendship.friend_id == b), (Friendship.user_id == b) & (Friendship.friend_id == a))))


def friend_ids(db, user: User) -> list[uuid.UUID]:
    rows = db.scalars(select(Friendship).where(Friendship.accepted_at.is_not(None), or_(Friendship.user_id == user.id, Friendship.friend_id == user.id))).all()
    return [f.friend_id if f.user_id == user.id else f.user_id for f in rows]


def record(db, uid: uuid.UUID) -> dict:
    rows = db.scalars(select(Duel).where(Duel.status == "done", or_(Duel.challenger_id == uid, Duel.opponent_id == uid))).all()
    wins = sum(1 for d in rows if d.winner_id == uid)
    draws = sum(1 for d in rows if d.winner_id is None)
    return {"wins": wins, "losses": len(rows) - wins - draws, "draws": draws}


def duel_out(db, d: Duel, user: User, people: dict) -> dict:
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


def people_by_id(db, ids) -> dict:
    ids = list({i for i in ids})
    totals = xp.totals(db, ids) if ids else {}
    return {u.id: person(u, totals.get(u.id, 0)) for u in db.scalars(select(User).where(User.id.in_(ids)))} if ids else {}


def my_duels(db, user: User) -> list[Duel]:
    rows = db.scalars(select(Duel).where(or_(Duel.challenger_id == user.id, Duel.opponent_id == user.id)).order_by(Duel.created_at.desc()).limit(60)).all()
    changed = [d for d in rows if duels.expire_if_due(d)]
    if changed:
        db.commit()
    return [d for d in rows if not (d.status == "draft" and d.opponent_id == user.id)]  # the opponent sees it once the challenger has played


def overview(db, user: User) -> dict:
    """Everything the arena pages show at first: my code, XP level and record, friends, requests, and duels."""
    code = invite_code(db, user)
    links = db.scalars(select(Friendship).where(or_(Friendship.user_id == user.id, Friendship.friend_id == user.id))).all()
    rows = my_duels(db, user)
    ids = [user.id] + [f.friend_id if f.user_id == user.id else f.user_id for f in links] + [d.opponent_id if d.challenger_id == user.id else d.challenger_id for d in rows]
    people = people_by_id(db, ids)
    me_total = xp.totals(db, [user.id])[user.id]
    week = xp.totals(db, [user.id], xp.week_start(xp.today()))[user.id]
    friends = [{"friendship": f.id, **people[f.friend_id if f.user_id == user.id else f.user_id]} for f in links if f.accepted_at and (f.friend_id if f.user_id == user.id else f.user_id) in people]
    return {
        "code": code,
        "me": {**people[user.id], "xp": xp.level_of(me_total), "week_xp": week, "record": record(db, user.id), "board_hidden": bool((user.settings or {}).get("board_hidden"))},
        "friends": sorted(friends, key=lambda p: p["name"].lower()),
        "requests_in": [{"friendship": f.id, "at": iso(f.created_at), **people[f.user_id]} for f in links if not f.accepted_at and f.friend_id == user.id and f.user_id in people],
        "requests_out": [{"friendship": f.id, "at": iso(f.created_at), **people[f.friend_id]} for f in links if not f.accepted_at and f.user_id == user.id and f.friend_id in people],
        "duels": [duel_out(db, d, user, people) for d in rows],
        "sources": {"levels": list(duels.LEVELS), "sets": [{"id": pid, "title": p["title"], "title_vi": p.get("title_vi") or p["title"]} for pid, p in packs.definitions().items()]},
    }


def inbox(db, user: User) -> dict:
    """What the bell says about the arena: friend requests waiting, duels waiting for me to play, and duels decided this week."""
    requests = db.scalars(select(Friendship).where(Friendship.friend_id == user.id, Friendship.accepted_at.is_(None))).all()
    rows = my_duels(db, user)
    to_play = [d for d in rows if d.status == "waiting" and d.opponent_id == user.id and not db.get(DuelPlay, (d.id, user.id))]
    since = duels.now() - timedelta(days=7)
    done = [d for d in rows if d.status == "done" and d.finished_at and duels.aware(d.finished_at) > since]
    people = people_by_id(db, [f.user_id for f in requests] + [d.challenger_id for d in to_play] + [d.opponent_id if d.challenger_id == user.id else d.challenger_id for d in done])
    name = lambda uid: people.get(uid, {}).get("name", "?")  # noqa: E731
    return {
        "requests": [{"friendship": f.id, "name": name(f.user_id)} for f in requests],
        "to_play": [{"id": d.id, "name": name(d.challenger_id)} for d in to_play],
        "results": [{"id": d.id, "name": name(d.opponent_id if d.challenger_id == user.id else d.challenger_id), "result": "draw" if d.winner_id is None else "win" if d.winner_id == user.id else "loss"} for d in done],
    }


def _value(db, uids: list, by: str) -> dict:
    if by == "week":
        return xp.totals(db, uids, xp.week_start(xp.today()))
    if by == "total":
        return xp.totals(db, uids)
    if by == "wins":
        return {u: record(db, u)["wins"] for u in uids}
    out = {}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(uids)))}
    for u in uids:
        out[u] = activity.vocab_progress(db, users[u], xp.today())["streak"] if u in users else 0
    return out


def board(db, user: User, by: str) -> dict:
    """Me and my friends (those who did not hide themselves), ranked by this week's XP, all-time XP, the vocabulary streak or duels won.
    With the weekly board comes last week's winner among us."""
    shown = [u for u in db.scalars(select(User).where(User.id.in_(friend_ids(db, user)))) if not (u.settings or {}).get("board_hidden") and u.disabled_at is None]
    uids = [user.id] + [u.id for u in shown]
    values = _value(db, uids, by)
    people = people_by_id(db, uids)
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


def finish(db, d: Duel, user: User, p: DuelPlay) -> dict:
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
    return {"done": True, "duel": duel_out(db, d, user, people_by_id(db, [d.challenger_id, d.opponent_id]))}
