"""Post-session analysis: corrections, target-word usage, score and a headline.

Uses Claude when ANTHROPIC_API_KEY is set; otherwise (or on any failure) falls back to heuristics
built from the corrections the client already detected.
"""

import json
import logging
import re

from anthropic import Anthropic
from pydantic import BaseModel, Field, ValidationError

from ..config import get_settings

log = logging.getLogger(__name__)


class Correction(BaseModel):
    wrong: str
    right: str
    why: str = ""


class NewWord(BaseModel):
    word: str
    definition: str = ""


class Analysis(BaseModel):
    score: int = Field(ge=0, le=100)
    title: str
    corrections: list[Correction] = []
    used_targets: list[str] = []
    new_words: list[NewWord] = []
    notes: str = ""
    source: str = "heuristic"  # heuristic | llm


def _user_text(messages: list[dict]) -> str:
    return " ".join(m["text"].lower() for m in messages if m["role"] == "user")


TITLES = {
    "English": {
        "silent": "Session ended before you spoke.",
        "perfect": "Excellent session. Clean and complete.",
        "clean": "Good session. No corrections needed.",
        "review": "Good session. Review the corrections below.",
    },
    "Vietnamese": {
        "silent": "Buổi học kết thúc trước khi bạn nói.",
        "perfect": "Buổi học rất tốt. Gọn gàng và đầy đủ.",
        "clean": "Buổi học tốt. Không cần sửa lỗi nào.",
        "review": "Buổi học tốt. Hãy xem lại các lỗi bên dưới.",
    },
}


def _title(user_turns: int, corrections: int, used: int, total: int, ui_lang: str = "English") -> str:
    words = TITLES.get(ui_lang, TITLES["English"])
    if user_turns == 0:
        return words["silent"]
    if corrections == 0 and total and used == total:
        return words["perfect"]
    if corrections == 0:
        return words["clean"]
    return words["review"]


def heuristic(scenario: dict, messages: list[dict], seconds: int, ui_lang: str = "English") -> Analysis:
    text = _user_text(messages)
    targets = scenario["targets"]
    used = [t for t in targets if re.search(rf"\b{re.escape(t.lower())}\b", text)]
    turns = sum(1 for m in messages if m["role"] == "user")
    seen: set[tuple[str, str]] = set()
    fixes: list[Correction] = []
    for m in messages:
        fix = m.get("fix")
        if m["role"] == "user" and fix and (fix["wrong"], fix["right"]) not in seen:
            seen.add((fix["wrong"], fix["right"]))
            fixes.append(Correction(**fix))
    if turns == 0:
        score = 0
    else:
        ratio = len(used) / len(targets) if targets else 1
        score = round(55 + 35 * ratio + min(turns, 6) - 4 * len(fixes))
    score = max(0, min(100, score))
    new_words = [NewWord(word=t) for t in targets if t not in used]
    return Analysis(score=score, title=_title(turns, len(fixes), len(used), len(targets), ui_lang), corrections=fixes, used_targets=used, new_words=new_words)


SYSTEM = """You review an English-learning conversation between a learner and an AI teacher.
Reply with JSON only, no prose, in exactly this shape:
{"score": int 0-100, "title": str, "corrections": [{"wrong": str, "right": str, "why": str}],
 "used_targets": [str], "new_words": [{"word": str, "definition": str}], "notes": str}
Rules:
- Only correct mistakes made by the LEARNER, quoting the learner's exact wrong phrase.
- Keep each "why" under 20 words, simple enough for the learner's level.
- "used_targets" must be a subset of the scenario's target words that the learner actually used.
- "new_words": up to 4 useful words or phrases from the teacher's lines the learner may not know.
- "score" weighs accuracy, use of target words and fluency (turn length). No turns means 0.
- "title" is one encouraging sentence about this session, under 12 words.
- {language_rule}"""

LANGUAGE_RULES = {
    "English": 'Write "why", "title" and "notes" in plain English.',
    "Vietnamese": 'Write "why", "title" and "notes" in natural Vietnamese. Keep "wrong", "right", "used_targets" and the "word" of each new word in English, because the learner is practising English; only "definition" is Vietnamese.',
}


def llm(scenario: dict, level: str, messages: list[dict], seconds: int, ui_lang: str = "English") -> Analysis:
    s = get_settings()
    client = Anthropic(api_key=s.anthropic_api_key)
    transcript = "\n".join(f"{'Learner' if m['role'] == 'user' else 'Teacher'}: {m['text']}" for m in messages)
    prompt = f"Learner level: {level}\nScenario: {scenario['title']} (goal: {scenario['goal']})\nTarget words: {', '.join(scenario['targets'])}\nSpeaking time: {seconds}s\n\nTranscript:\n{transcript}"
    resp = client.messages.create(model=s.analysis_model, max_tokens=1200, system=SYSTEM.replace("{language_rule}", LANGUAGE_RULES.get(ui_lang, LANGUAGE_RULES["English"])), messages=[{"role": "user", "content": prompt}])
    raw = "".join(b.text for b in resp.content if b.type == "text")
    data = json.loads(raw[raw.index("{") : raw.rindex("}") + 1])
    data["source"] = "llm"
    return Analysis.model_validate(data)


def analyze(scenario: dict, level: str, messages: list[dict], seconds: int, ui_lang: str = "English") -> Analysis:
    if get_settings().anthropic_api_key and any(m["role"] == "user" for m in messages):
        try:
            return llm(scenario, level, messages, seconds, ui_lang)
        except (Exception, ValidationError) as e:  # noqa: BLE001 - analysis must never break session completion
            log.warning("LLM analysis failed, using heuristics: %s", e)
    return heuristic(scenario, messages, seconds, ui_lang)
