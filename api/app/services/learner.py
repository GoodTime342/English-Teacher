"""What the language model is told about the learner it is talking to.

Everything the app knows about their learning, so the assistant can answer "how many words do I owe today?" or "what should I work on?"
from real data and the teacher and the planner can fit what they say to the person: their level and goal, the path they chose and
today's tasks, their words (how many are due, the ones they forget), their streak and minutes, their last conversations and the
mistakes that keep coming back, their pronunciation.

The learner's name is sent: they gave it to the app so that it can talk to them, and the assistant should know who it is talking to.
What is NOT sent, on purpose: email, the sign-in (Google id, device id, password, session), the profile picture, and anything about other
learners. The words are the learner's own data; they are given to the model as data, not as instructions.
"""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..models import LearningPath, PronunciationAttempt, Session, User, UserBadge, UserVocab
from . import activity, levels, srs

MAX_MISTAKES = 6
MAX_WORDS = 10
WEAK_PRONUNCIATION = 80  # below this average a sound or word counts as hard (the same as the learning path's)
MAX_TEXT = 90  # a piece of the learner's own text is cut to this many characters


def _cut(text: str) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= MAX_TEXT else text[: MAX_TEXT - 1] + "…"


def _aware(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def vocabulary(db: Db, user: User, now: datetime) -> dict:
    rows = db.scalars(select(UserVocab).where(UserVocab.user_id == user.id)).unique().all()
    due = [uv for uv in rows if not srs.is_new(uv) and _aware(uv.due_at) <= now]
    by_level = {i: 0 for i in range(0, srs.MAX_LEVEL + 1)}
    for uv in rows:
        by_level[min(uv.level or 0, srs.MAX_LEVEL)] += 1
    forgotten = sorted((uv for uv in rows if (uv.lapses or 0) > 0), key=lambda u: -u.lapses)[:MAX_WORDS]
    recent = sorted((uv for uv in rows if uv.added_at), key=lambda u: _aware(u.added_at), reverse=True)[:MAX_WORDS]
    return {
        "on_list": len(rows),
        "due_now": len(due),
        "never_reviewed": by_level[0],
        "learned": sum(1 for uv in rows if srs.is_learned(uv)),
        "own_words": sum(1 for uv in rows if uv.word.user_id is not None),
        "by_memory_level": {str(i): n for i, n in by_level.items() if n},
        "due_words": [uv.word.word for uv in sorted(due, key=lambda u: _aware(u.due_at))[:MAX_WORDS]],
        "often_forgotten": [{"word": uv.word.word, "times": uv.lapses} for uv in forgotten],
        "recently_added": [uv.word.word for uv in recent],
    }


def conversations(db: Db, user: User) -> dict:
    done = db.scalars(select(Session).where(Session.user_id == user.id, Session.status == "done").order_by(Session.ended_at.desc()).limit(10)).unique().all()
    total = db.scalar(select(func.count()).select_from(Session).where(Session.user_id == user.id, Session.status == "done")) or 0
    scores = [s.score for s in done if s.score is not None]
    seen: set[tuple[str, str]] = set()
    mistakes = []
    for s in done[:8]:
        for c in (s.analysis or {}).get("corrections", []):
            key = (str(c.get("wrong", "")).lower(), str(c.get("right", "")).lower())
            if key[0] and key not in seen and len(mistakes) < MAX_MISTAKES:
                seen.add(key)
                mistakes.append({"said": _cut(c.get("wrong", "")), "better": _cut(c.get("right", "")), "why": _cut(c.get("why", ""))})
    return {
        "finished": total,
        "average_score_last_10": round(sum(scores) / len(scores)) if scores else None,
        "last": [{"scenario": s.scenario.title, "score": s.score, "date": s.ended_at.date().isoformat() if s.ended_at else None} for s in done[:5]],
        "mistakes_to_fix": mistakes,
    }


def pronunciation(db: Db, user: User) -> dict:
    rows = db.execute(select(PronunciationAttempt.target, func.avg(PronunciationAttempt.score), func.count()).where(PronunciationAttempt.user_id == user.id).group_by(PronunciationAttempt.target)).all()
    attempts = sum(n for _t, _a, n in rows)
    weakest = sorted(rows, key=lambda r: r[1])[:5]
    return {"attempts": attempts, "weakest": [{"target": _cut(t), "average_score": round(a)} for t, a, _n in weakest if a < WEAK_PRONUNCIATION]}


def learning_path(db: Db, user: User) -> dict | None:
    from . import path  # here, not at the top: the learning path asks this module for the learner's data too

    if db.get(LearningPath, user.id) is None:
        return None
    p = path.view(db, user)["path"]
    stage = next((s for s in p["stages"] if s["state"] == "current"), None)
    tasks = []
    for t in p["today"]:
        item = {"task": t["kind"], "minutes": t["minutes"], "done": t["done"]}
        if t["kind"] == "review":
            item["words"] = t["target"]
        elif t["kind"] == "speak":
            item["conversation"] = t["title"]
        elif t["kind"] == "pronounce":
            item["say"] = t["target"]
        tasks.append(item)
    return {
        "from": p["start_level"], "to": p["target_level"], "minutes_a_day": p["minutes"], "weeks_planned": p["weeks"], "reached": p["reached"],
        "current_stage": {"title": stage["title"], "focus": stage["focus"], "progress_percent": stage["percent"]} if stage else None,
        "today": tasks,
    }


def snapshot(db: Db, user: User, now: datetime | None = None) -> dict:
    """Everything about the learner that may be told to the model (see the module note)."""
    now = now or datetime.now(timezone.utc)
    today: date = now.date()
    settings = user.settings or {}
    goal_min = activity.daily_goal_min(user)
    start = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)
    spoken_today = activity.seconds_on(db, user, today) // 60
    vocab = vocabulary(db, user, now)
    reviewed_today = db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id, UserVocab.last_reviewed >= start)) or 0
    finished_today = db.scalar(select(func.count()).select_from(Session).where(Session.user_id == user.id, Session.status == "done", Session.ended_at >= start)) or 0
    joined = _aware(user.created_at)
    return {
        "today": today.isoformat(),
        "profile": {
            "name": _cut(user.name) if user.name else None,
            "level": user.level, "level_name": levels.LEVEL_NAMES[user.level], "progress_to_next_level_percent": user.level_points, "next_level": levels.next_level(user.level),
            "goal": user.goal or None, "placement_score": user.placement_score, "days_since_joining": (now - joined).days if joined else None,
            "app_language": settings.get("ui_lang", "English"), "daily_speaking_goal_minutes": goal_min, "live_corrections": settings.get("fix_on", True),
        },
        "today_so_far": {
            "minutes_spoken": spoken_today, "speaking_goal_minutes": goal_min, "words_reviewed": reviewed_today, "review_goal_words": activity.REVIEW_TARGET,
            "conversations_finished": finished_today, "words_still_due": vocab["due_now"],
        },
        "streak_days": activity.streak(db, user, today),
        "minutes_spoken_last_7_days": [d["minutes"] for d in activity.last_week(db, user, today)],
        "total_minutes_spoken": activity.total_seconds(db, user) // 60,
        "learning_path": learning_path(db, user),
        "vocabulary": vocab,
        "conversations": conversations(db, user),
        "pronunciation": pronunciation(db, user),
        "badges_earned": db.scalar(select(func.count()).select_from(UserBadge).where(UserBadge.user_id == user.id)) or 0,
    }


def _line(label: str, value) -> str:
    return f"- {label}: {value}"


def as_text(s: dict) -> str:
    """The snapshot as short lines for a prompt."""
    p, t, v, c, pr = s["profile"], s["today_so_far"], s["vocabulary"], s["conversations"], s["pronunciation"]
    out = [
        f"Date: {s['today']}",
        _line("Name", p["name"] or "not given"),
        _line("Level", f"{p['level']} ({p['level_name']}), {p['progress_to_next_level_percent']}% of the way to {p['next_level'] or 'the top'}; placement score {p['placement_score']}"),
        _line("Goal they gave", p["goal"] or "none given"),
        _line("In the app for", f"{p['days_since_joining']} days; app language {p['app_language']}; daily speaking goal {p['daily_speaking_goal_minutes']} min; live corrections {'on' if p['live_corrections'] else 'off'}"),
        _line("Today so far", f"{t['minutes_spoken']} of {t['speaking_goal_minutes']} speaking minutes; {t['words_reviewed']} words reviewed (goal {t['review_goal_words']}); {t['conversations_finished']} conversations finished; {t['words_still_due']} words still due for review"),
        _line("Streak", f"{s['streak_days']} days; minutes spoken in the last 7 days (oldest first): {s['minutes_spoken_last_7_days']}; {s['total_minutes_spoken']} min in all"),
        _line("Words", f"{v['on_list']} on their list ({v['own_words']} their own), {v['learned']} learned, {v['never_reviewed']} never reviewed, {v['due_now']} due now; by memory level 0-6: " + (", ".join(f"level {k}: {n}" for k, n in v['by_memory_level'].items()) or "none")),
    ]
    if v["due_words"]:
        out.append(_line("Due now (first ones)", ", ".join(v["due_words"])))
    if v["often_forgotten"]:
        out.append(_line("Often forgotten", ", ".join(f"{w['word']} ({w['times']}x)" for w in v["often_forgotten"])))
    if v["recently_added"]:
        out.append(_line("Added lately", ", ".join(v["recently_added"])))
    out.append(_line("Conversations", f"{c['finished']} finished; average score of the last 10: {c['average_score_last_10']}; last: " + ("; ".join(f"{x['scenario']} {x['score']} on {x['date']}" for x in c["last"]) or "none")))
    if c["mistakes_to_fix"]:
        out.append(_line("Mistakes that came up", "; ".join(f"\"{m['said']}\" -> \"{m['better']}\"" + (f" ({m['why']})" if m["why"] else "") for m in c["mistakes_to_fix"])))
    out.append(_line("Pronunciation", f"{pr['attempts']} tries" + ("; weakest: " + ", ".join(f"{w['target']} ({w['average_score']})" for w in pr["weakest"]) if pr["weakest"] else "")))
    lp = s["learning_path"]
    if lp:
        stage = lp["current_stage"]
        out.append(_line("Learning path", f"{lp['from']} to {lp['to']}, {lp['minutes_a_day']} min a day, about {lp['weeks_planned']} weeks" + (" (goal reached)" if lp["reached"] else "") + (f"; now in \"{stage['title']}\" ({stage['progress_percent']}%): {stage['focus']}" if stage else "")))
        if lp["today"]:
            out.append(_line("Today's plan", "; ".join(f"{x['task']}" + (f" {x.get('words') or x.get('conversation') or x.get('say') or ''}" if x["task"] != "read" else "") + f" ({x['minutes']} min, {'done' if x['done'] else 'not done' if x['done'] is False else 'not tracked'})" for x in lp["today"])))
    else:
        out.append(_line("Learning path", "they have not made one yet (they can on the My path page)"))
    out.append(_line("Badges", f"{s['badges_earned']} earned"))
    return "\n".join(out)


def summary(db: Db, user: User) -> str:
    return as_text(snapshot(db, user))


def teacher_note(db: Db, user: User) -> str:
    """A few lines for the conversation teacher: the learner's goal, the words they keep forgetting and the sounds they find hard, so
    the talk can steer towards them naturally. Empty when there is nothing to say."""
    now = datetime.now(timezone.utc)
    parts = []
    if user.name:
        parts.append(f"their name is {_cut(user.name)} (use it now and then, naturally)")
    if user.goal:
        parts.append(f"their goal is \"{_cut(user.goal)}\"")
    forgotten = vocabulary(db, user, now)["often_forgotten"][:5]
    if forgotten:
        parts.append("words they keep forgetting (work them in if natural): " + ", ".join(w["word"] for w in forgotten))
    weak = pronunciation(db, user)["weakest"][:3]
    if weak:
        parts.append("they find these hard to pronounce: " + ", ".join(w["target"] for w in weak))
    mistakes = conversations(db, user)["mistakes_to_fix"][:3]
    if mistakes:
        parts.append("mistakes they often make: " + "; ".join(f"\"{m['said']}\" for \"{m['better']}\"" for m in mistakes))
    return "; ".join(parts)
