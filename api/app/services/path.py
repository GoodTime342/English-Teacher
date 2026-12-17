"""The personal learning path: from the level you are at to the level you want, in stages, and what to do today.

The learner says the level they want and the minutes a day they can give. The server then:
  1. works out the stages and how long each takes (rules: one stage per CEFR level, weeks from the points a level needs, the
     learner's recent scores and the minutes they give),
  2. asks Gemini to write the plan (the summary, the focus and tips of each stage, which scenarios to do) from what is known about
     the learner: level, goal, weak words, pronunciation, recent conversations. Without a key, or when the call fails, the same
     plan is written from templates (`source` says which),
  3. each time the path is read, works out today's tasks and what is done from the learner's own activity (not stored).
"""

import json
import logging
import math
from datetime import date, datetime, timedelta, timezone

from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session as Db

from ..config import get_settings
from ..models import DailyActivity, LearningPath, PronunciationAttempt, Scenario, Session, User, UserVocab, now
from . import activity, clock, learner, levels, srs
from .openrouter import OpenRouter
from .pronunciation import BASIC_WORDS

log = logging.getLogger(__name__)

MIN_MINUTES, MAX_MINUTES = 5, 180
CONVERSATION_SHARE = 0.5  # of the time given, how much goes to speaking with the teacher
CONVERSATION_MINUTES = 8  # a typical conversation
DEFAULT_SCORE = 70  # what a learner who has not spoken yet is expected to score
MAX_WEEKS = 26  # a stage never promises more than half a year
PER_STAGE = 4  # scenarios in a stage
REVIEW_CAP = 15  # words in one day's review task
WEAK_PRONUNCIATION = 80  # below this average a target is worth practising again


# ---- the stages, by rules ----

def recent_scores(db: Db, user: User, limit: int = 10) -> list[int]:
    rows = db.scalars(select(Session.score).where(Session.user_id == user.id, Session.status == "done", Session.score.is_not(None)).order_by(Session.ended_at.desc()).limit(limit)).all()
    return [int(x) for x in rows]


def weeks_for_levels(user: User, target: str, minutes: int, scores: list[int]) -> list[dict]:
    """[{level, weeks}] for every level from the learner's own up to (not including) the target: the level they are at, then each
    one after it until the one they want. A level needs 100 points; a finished conversation adds points from its score."""
    avg = sum(scores) / len(scores) if scores else DEFAULT_SCORE
    per_session = max(2, levels.points_for(round(avg)))  # a poor score would never get there: assume at least a little
    sessions_a_week = max(1, round(minutes * 7 * CONVERSATION_SHARE / CONVERSATION_MINUTES))
    per_week = sessions_a_week * per_session
    out = []
    start = levels.LEVELS.index(user.level)
    for i in range(start, levels.LEVELS.index(target)):
        needed = levels.POINTS_TO_LEVEL_UP - (user.level_points if i == start else 0)
        out.append({"level": levels.LEVELS[i], "weeks": max(1, min(MAX_WEEKS, math.ceil(needed / per_week)))})
    return out


def candidates(db: Db, level: str) -> list[Scenario]:
    return sorted(db.scalars(select(Scenario).where(Scenario.active.is_(True), Scenario.level == level)).all(), key=lambda s: (s.minutes, s.title))


# ---- what is known about the learner (given to the model; also shown back to them) ----

def profile(db: Db, user: User, today: date) -> dict:
    scores = recent_scores(db, user)
    words = db.scalars(select(UserVocab).where(UserVocab.user_id == user.id)).unique().all()
    weak_words = [uv.word.word for uv in sorted(words, key=lambda u: -(u.lapses or 0))[:5] if (uv.lapses or 0) > 0]
    pron = db.execute(select(PronunciationAttempt.target, func.avg(PronunciationAttempt.score), func.count()).where(PronunciationAttempt.user_id == user.id).group_by(PronunciationAttempt.target)).all()
    weak_sounds = [t for t, avg, _ in sorted(pron, key=lambda r: r[1]) if avg < WEAK_PRONUNCIATION][:4]
    done = db.scalar(select(func.count()).select_from(Session).where(Session.user_id == user.id, Session.status == "done")) or 0
    week_start = today - timedelta(days=13)
    secs = db.scalar(select(func.coalesce(func.sum(DailyActivity.seconds), 0)).where(DailyActivity.user_id == user.id, DailyActivity.day >= week_start)) or 0
    return {
        "level": user.level,
        "level_points": user.level_points,
        "goal": user.goal or "",
        "conversations_done": done,
        "recent_scores": scores[:5],
        "words_on_list": len(words),
        "words_learned": sum(1 for uv in words if srs.is_learned(uv)),
        "words_forgotten_often": weak_words,
        "pronunciation_to_practise": weak_sounds,
        "streak_days": activity.streak(db, user, today),
        "minutes_a_day_last_14_days": round(secs / 60 / 14),
        "words_due_now": learner.vocabulary(db, user, datetime.now(timezone.utc))["due_now"],
        "mistakes_that_come_back": [f"{m['said']} -> {m['better']}" for m in learner.conversations(db, user)["mistakes_to_fix"]],
    }


# ---- the plan: the model writes it, or templates do ----

FOCUS = {
    "en": {
        "A1": ("First steps", "Say who you are and handle the simplest everyday situations.", ["Learn the 500 most common words first.", "Say each new word aloud, not only read it.", "Do one short conversation every day."]),
        "A2": ("Everyday English", "Cope with shops, travel and short chats about your day.", ["Review your words every day: little and often beats a long session.", "Turn on corrections in conversations and re-read them.", "Practise the sounds you find hard, such as th and final consonants."]),
        "B1": ("Talking with confidence", "Keep a conversation going and say what you think, in longer sentences.", ["Answer in two or three sentences, not one.", "Read one short article a week and add the words you meet.", "Record yourself and compare with the model pronunciation."]),
        "B2": ("Fluent and precise", "Explain, argue and negotiate with fewer pauses and clearer word choice.", ["Use linking words (however, as a result) on purpose.", "Aim for the exact word, not the first word.", "Read longer articles and note useful phrases."]),
        "C1": ("Natural and flexible", "Sound natural in work and social talk, and handle abstract topics.", ["Practise tone and tact, not only grammar.", "Learn phrases and collocations, not single words.", "Debate topics you have a view on."]),
        "C2": ("Mastery", "Fine shades of meaning, humour and register.", ["Read widely and note what native writers choose.", "Teach a concept back in your own words.", "Polish stress and rhythm."]),
    },
    "vi": {
        "A1": ("Những bước đầu", "Nói được bạn là ai và xử lý các tình huống đời thường đơn giản nhất.", ["Học trước 500 từ thông dụng nhất.", "Đọc to mỗi từ mới, đừng chỉ nhìn.", "Làm một hội thoại ngắn mỗi ngày."]),
        "A2": ("Tiếng Anh hằng ngày", "Mua sắm, đi lại và trò chuyện ngắn về một ngày của bạn.", ["Ôn từ mỗi ngày: ít mà đều hơn một buổi dài.", "Bật sửa lỗi trong hội thoại và đọc lại các lỗi.", "Luyện những âm khó như th và phụ âm cuối."]),
        "B1": ("Tự tin khi nói", "Duy trì cuộc trò chuyện và nói điều bạn nghĩ bằng câu dài hơn.", ["Trả lời bằng hai ba câu thay vì một.", "Mỗi tuần đọc một bài báo ngắn và thêm các từ mới gặp.", "Tự ghi âm và so với phát âm mẫu."]),
        "B2": ("Trôi chảy và chính xác", "Giải thích, tranh luận và thương lượng ít ngập ngừng, chọn từ rõ hơn.", ["Chủ động dùng từ nối (however, as a result).", "Tìm từ chính xác thay vì từ đầu tiên nghĩ ra.", "Đọc bài dài hơn và ghi lại các cụm từ hay."]),
        "C1": ("Tự nhiên và linh hoạt", "Nói tự nhiên trong công việc và giao tiếp, xử lý chủ đề trừu tượng.", ["Luyện giọng điệu và sự tế nhị, không chỉ ngữ pháp.", "Học cụm từ và cách kết hợp từ, không học từ lẻ.", "Tranh luận về những chủ đề bạn có quan điểm."]),
        "C2": ("Làm chủ", "Sắc thái nghĩa, hài hước và văn phong.", ["Đọc rộng và để ý người bản xứ chọn từ thế nào.", "Giảng lại một khái niệm bằng lời của bạn.", "Trau chuốt trọng âm và nhịp điệu."]),
    },
}
SUMMARY = {
    "en": "You are at {start} and want {target}. At {minutes} minutes a day that is about {weeks} weeks, in {stages} stage(s). Each day mixes word review, a conversation, and pronunciation practice.",
    "vi": "Bạn đang ở {start} và muốn đạt {target}. Với {minutes} phút mỗi ngày, mất khoảng {weeks} tuần, chia làm {stages} chặng. Mỗi ngày trộn ôn từ, một hội thoại và luyện phát âm.",
}
NOTE = {
    "en": "Little every day beats a lot once a week. Keep the streak.",
    "vi": "Mỗi ngày một ít tốt hơn một tuần một lần thật nhiều. Giữ chuỗi ngày học nhé.",
}


class StageText(BaseModel):
    level: str
    title: str = Field(max_length=80)
    focus: str = Field(max_length=300)
    tips: list[str] = Field(default_factory=list, max_length=5)
    scenario_ids: list[str] = Field(default_factory=list)


class PlanText(BaseModel):
    summary: str = Field(max_length=500)
    coach_note: str = Field(default="", max_length=300)
    stages: list[StageText]


SYSTEM = """You are the learning coach inside Parlavo, an app where people practise spoken English.
You write a personal learning path from the learner's CEFR level to the level they want. You are given their profile (level, goal,
recent scores, words they forget, sounds to practise), the minutes a day they give, and the stages (one per level, with the weeks each
takes and the scenarios you may choose from).
Reply with JSON only: {"summary": str, "coach_note": str, "stages": [{"level": str, "title": str, "focus": str, "tips": [str, str, str], "scenario_ids": [str]}]}
- One entry in "stages" for each stage given, in the same order, with the same "level".
- "summary": two or three sentences saying where they are, where they are going, and what the first stage works on. Mention their goal and their weak spots when the profile has them.
- "title": two to four words. "focus": one sentence on what this stage trains. "tips": three short, concrete things to do, made for THIS learner (use their weak words and sounds in the first stage).
- "scenario_ids": choose {per} ids from that stage's scenario list, easiest first, preferring ones that fit the learner's goal. Never invent an id.
- "coach_note": one encouraging sentence.
- Do not promise the learner will reach the level: say "about", "if you keep it up".
- {language_rule}
- Plain text only: no markdown, no emoji."""
LANGUAGE_RULES = {
    "English": 'Write "summary", "title", "focus", "tips" and "coach_note" in simple English.',
    "Vietnamese": 'Write "summary", "title", "focus", "tips" and "coach_note" in natural Vietnamese. Keep English words, phrases and scenario ids in English.',
}


def template_text(skeleton: list[dict], start: str, target: str, minutes: int, ui_lang: str) -> PlanText:
    lg = "vi" if ui_lang == "Vietnamese" else "en"
    stages = []
    for st in skeleton:
        title, focus, tips = FOCUS[lg][st["level"]]
        stages.append(StageText(level=st["level"], title=title, focus=focus, tips=tips, scenario_ids=[c["id"] for c in st["candidates"][:PER_STAGE]]))
    weeks = sum(st["weeks"] for st in skeleton)
    return PlanText(summary=SUMMARY[lg].format(start=start, target=target, minutes=minutes, weeks=weeks, stages=len(skeleton)), coach_note=NOTE[lg], stages=stages)


def llm_text(skeleton: list[dict], prof: dict, target: str, minutes: int, ui_lang: str) -> PlanText:
    s = get_settings()
    system = SYSTEM.replace("{per}", str(PER_STAGE)).replace("{language_rule}", LANGUAGE_RULES.get(ui_lang, LANGUAGE_RULES["English"]))
    prompt = json.dumps({"profile": prof, "target_level": target, "minutes_a_day": minutes, "stages": [{"level": st["level"], "weeks": st["weeks"], "scenarios": st["candidates"]} for st in skeleton]}, ensure_ascii=False)
    raw = OpenRouter(s.openrouter_api_key).generate(s.text_model, system, prompt, 2500)
    data = json.loads(raw[raw.index("{") : raw.rindex("}") + 1])
    return PlanText.model_validate(data)


def build(db: Db, user: User, target: str, minutes: int, today: date | None = None) -> tuple[dict, str]:
    """The plan for this learner and who wrote its texts. The stages' levels, weeks and scenarios are always valid: whatever the model
    writes is checked against them, and anything missing is filled from the templates."""
    today = today or clock.today()
    ui_lang = (user.settings or {}).get("ui_lang", "English")
    weeks = weeks_for_levels(user, target, minutes, recent_scores(db, user))
    skeleton = [{**w, "candidates": [{"id": s.id, "title": s.title} for s in candidates(db, w["level"])]} for w in weeks]
    fallback = template_text(skeleton, user.level, target, minutes, ui_lang)
    text, source = fallback, "rules"
    if get_settings().openrouter_api_key:
        try:
            text, source = llm_text(skeleton, profile(db, user, today), target, minutes, ui_lang), "llm"
        except (Exception, ValidationError) as e:  # noqa: BLE001 - a plan must never fail because the model had a bad moment
            log.warning("learning path text from the model failed, using templates: %s", e)
    written = {st.level: st for st in text.stages}
    stages = []
    for sk, fb in zip(skeleton, fallback.stages):
        got = written.get(sk["level"])
        valid = {c["id"] for c in sk["candidates"]}
        ids = [i for i in dict.fromkeys(got.scenario_ids if got else []) if i in valid][:PER_STAGE]
        ids += [i for i in fb.scenario_ids if i not in ids][: max(0, PER_STAGE - len(ids))]  # fewer than the model should have chosen: top up
        stages.append({"level": sk["level"], "title": (got.title if got and got.title.strip() else fb.title), "focus": (got.focus if got and got.focus.strip() else fb.focus), "tips": [t for t in (got.tips if got else []) if t.strip()][:5] or fb.tips, "weeks": sk["weeks"], "scenario_ids": ids})
    plan = {"summary": text.summary if source == "llm" else fallback.summary, "coach_note": text.coach_note or fallback.coach_note, "stages": stages, "weeks": sum(s["weeks"] for s in stages)}
    return plan, source


def save(db: Db, user: User, target: str, minutes: int) -> LearningPath:
    plan, source = build(db, user, target, minutes)
    row = db.get(LearningPath, user.id)
    if row is None:
        row = LearningPath(user_id=user.id, created_at=now())
        db.add(row)
    row.target_level, row.minutes, row.start_level, row.plan, row.source, row.updated_at = target, minutes, user.level, plan, source, now()
    db.commit()
    return row


# ---- reading it: stages with their state, and today's tasks ----

def stage_views(db: Db, user: User, row: LearningPath) -> list[dict]:
    done_ids = set(db.scalars(select(Session.scenario_id).where(Session.user_id == user.id, Session.status == "done")).all())
    titles = {s.id: s.title for s in db.scalars(select(Scenario).where(Scenario.active.is_(True), Scenario.id.in_({i for st in row.plan["stages"] for i in st["scenario_ids"]}))).all()}
    cur = levels.LEVELS.index(user.level)
    out = []
    for st in row.plan["stages"]:
        i = levels.LEVELS.index(st["level"])
        out.append({**{k: st[k] for k in ("level", "title", "focus", "tips", "weeks")}, "state": "done" if i < cur else "current" if i == cur else "upcoming", "percent": 100 if i < cur else user.level_points if i == cur else 0, "scenarios": [{"id": sid, "title": titles.get(sid, sid), "done": sid in done_ids} for sid in st["scenario_ids"] if sid in titles]})
    return out


def pronunciation_task(db: Db, user: User) -> str:
    """What to say today: the target the learner scores lowest on (if below WEAK_PRONUNCIATION), else a basic word they have not tried."""
    rows = db.execute(select(PronunciationAttempt.target, func.avg(PronunciationAttempt.score)).where(PronunciationAttempt.user_id == user.id).group_by(PronunciationAttempt.target)).all()
    weak = sorted((r for r in rows if r[1] < WEAK_PRONUNCIATION), key=lambda r: r[1])
    if weak:
        return weak[0][0]
    tried = {r[0].lower() for r in rows}
    return next((w for w, _ in BASIC_WORDS if w.lower() not in tried), BASIC_WORDS[0][0])


def today_tasks(db: Db, user: User, row: LearningPath, today: date | None = None) -> list[dict]:
    """What to do today, in the order to do it, within the minutes given (the first two are always offered). `done` comes from the
    day's activity; reading has no way of being counted, so it is never marked."""
    today = today or clock.today()
    start = clock.day_start(today)
    moment = datetime.now(timezone.utc)
    tasks: list[dict] = []

    due = db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id, UserVocab.level > 0, UserVocab.due_at <= moment)) or 0
    reviewed = db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.user_id == user.id, UserVocab.last_reviewed >= start)) or 0
    target = min(REVIEW_CAP, due + reviewed)
    if target > 0:
        tasks.append({"kind": "review", "count": max(0, target - reviewed), "target": target, "minutes": max(2, math.ceil(target * 0.4)), "done": reviewed >= target})

    today_session = db.scalars(select(Session).where(Session.user_id == user.id, Session.status == "done", Session.ended_at >= start).order_by(Session.ended_at.desc())).unique().first()
    stage = next((st for st in row.plan["stages"] if st["level"] == user.level), None)
    if today_session is not None:
        scenario = today_session.scenario
    else:
        done_ids = set(db.scalars(select(Session.scenario_id).where(Session.user_id == user.id, Session.status == "done")).all())
        ordered = [db.get(Scenario, i) for i in (stage["scenario_ids"] if stage else [])]
        scenario = next((s for s in ordered if s and s.active and s.id not in done_ids), None)
        if scenario is None:  # the stage's list is done (or the learner is past it): the closest one they have not done at their level
            scenario = next((s for s in candidates(db, user.level) if s.id not in done_ids), None) or next(iter([s for s in ordered if s and s.active] or candidates(db, user.level)), None)
    if scenario is not None:
        tasks.append({"kind": "speak", "scenario_id": scenario.id, "title": scenario.title, "minutes": scenario.minutes, "done": today_session is not None})

    word = pronunciation_task(db, user)
    tried = db.scalar(select(func.count()).select_from(PronunciationAttempt).where(PronunciationAttempt.user_id == user.id, PronunciationAttempt.created_at >= start)) or 0
    tasks.append({"kind": "pronounce", "target": word, "minutes": 3, "done": tried > 0})
    tasks.append({"kind": "read", "minutes": 5, "done": None})

    picked, used = [], 0
    for i, t in enumerate(tasks):
        if i < 2 or used + t["minutes"] <= row.minutes:
            picked.append(t)
            used += t["minutes"]
    return picked


def view(db: Db, user: User) -> dict:
    row = db.get(LearningPath, user.id)
    if row is None:
        return {"path": None}
    reached = levels.LEVELS.index(user.level) >= levels.LEVELS.index(row.target_level)
    return {
        "path": {
            "target_level": row.target_level,
            "start_level": row.start_level,
            "minutes": row.minutes,
            "source": row.source,
            "summary": row.plan["summary"],
            "coach_note": row.plan.get("coach_note", ""),
            "weeks": row.plan["weeks"],
            "stages": stage_views(db, user, row),
            "reached": reached,
            "updated_at": row.updated_at.isoformat(),
            "today": [] if reached else today_tasks(db, user, row),
        }
    }
