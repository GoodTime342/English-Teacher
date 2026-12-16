"""Sort the dictionary's levelled words (CEFR-J and Octanove, see import_vocab.py) into the topics of scripts/topics.py, with Gemini,
and write data/word_topics.json ({word: topic id}). build_packs.py makes the themed word sets from that file, so this only needs to
run again when the topics or the word lists change.

The model sees each headword with its parts of speech, its level and, when CEFR-J has one, the topic CEFR-J gives it (a hint). It
answers "none" for words that are too general for a themed lesson (thing, make, good) or fit no topic. Answers are kept in
data/cache/word_topics_raw.json as they come, so a run that stops can go on where it stopped.

Run from api/:  uv run python -m scripts.classify_topics      (needs OPENROUTER_API_KEY, like the API; commit data/word_topics.json)
"""

import csv
import json
import re
import sys
from pathlib import Path

from app.config import get_settings
from app.services.openrouter import OpenRouter
from app.services.levels import LEVELS

from .import_vocab import read_entries
from .topics import BY_ID, TOPICS

DATA = Path(__file__).resolve().parent.parent / "data"
RAW = DATA / "cache" / "word_topics_raw.json"
OUT = DATA / "word_topics.json"
BATCH = 150
SKIP_POS = {"determiner", "preposition", "pronoun", "conjunction", "auxiliary verb", "modal verb", "be-verb", "do-verb", "have-verb", "interjection", "number", "infinitive-to", "article"}
SHAPE = re.compile(r"^[a-z][a-z' -]{1,40}$")

SYSTEM = (
    "You sort English words into the topics of a vocabulary course for Vietnamese learners, the way a teacher builds themed lessons "
    "(Food and cooking, Travel, Jobs...). Topics, as id: what belongs there:\n"
    + "\n".join(f"- {t['id']}: {t['about']}" for t in TOPICS)
    + "\n\nYou get JSON {\"words\": [{\"w\": word, \"pos\": parts of speech, \"level\": CEFR level, \"hint\": a topic from another list or \"\"}]}. "
    "Answer JSON {\"items\": [{\"w\": word, \"t\": topic id}]} with one item for every word, in the same order. Use the topic a learner "
    "would expect to meet the word in, by its most common meaning. Use \"none\" when the word is too general for any themed lesson "
    "(thing, make, good, very, way, get) or fits no topic well; it is better to say none than to force a word into a topic."
)


def cefrj_hints() -> dict[str, str]:
    path = DATA / "cache" / "cefrj.csv"
    out: dict[str, str] = {}
    if not path.exists():
        return out
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            word = (row.get("headword") or "").split("/")[0].strip().lower()
            tag = next((row.get(k, "").strip() for k in ("CoreInventory 1", "Threshold", "CoreInventory 2") if row.get(k, "").strip()), "")
            if word and tag and word not in out:
                out[word] = tag
    return out


def candidates() -> list[dict]:
    """The headwords to sort: one per word, with all its parts of speech and its lowest level; function words left out."""
    heads: dict[str, dict] = {}
    for (word, pos), level in read_entries().items():
        if pos in SKIP_POS or not SHAPE.match(word):
            continue
        h = heads.setdefault(word, {"w": word, "pos": [], "level": level})
        if pos and pos not in h["pos"]:
            h["pos"].append(pos)
        if LEVELS.index(level) < LEVELS.index(h["level"]):
            h["level"] = level
    hints = cefrj_hints()
    out = []
    for h in sorted(heads.values(), key=lambda h: (LEVELS.index(h["level"]), h["w"])):
        out.append({"w": h["w"], "pos": ", ".join(h["pos"]), "level": h["level"], "hint": hints.get(h["w"], "")})
    return out


def main() -> int:
    s = get_settings()
    if not s.openrouter_api_key:
        print("OPENROUTER_API_KEY is not set", file=sys.stderr)
        return 1
    raw: dict[str, str] = json.loads(RAW.read_text(encoding="utf-8")) if RAW.exists() else {}
    todo = [c for c in candidates() if c["w"] not in raw]
    print(f"{len(raw)} sorted before, {len(todo)} to go")
    g = OpenRouter(s.openrouter_api_key)
    for i in range(0, len(todo), BATCH):
        chunk = todo[i : i + BATCH]
        try:
            answer = json.loads(g.generate(s.analysis_model, SYSTEM, json.dumps({"words": chunk}, ensure_ascii=False), 12000))
        except Exception as e:  # a bad batch is tried again on the next run
            print(f"batch {i // BATCH + 1}: {type(e).__name__}", file=sys.stderr)
            continue
        asked = {c["w"] for c in chunk}
        for item in answer.get("items", []) if isinstance(answer, dict) else []:
            w, t = str(item.get("w", "")).strip().lower(), str(item.get("t", "")).strip()
            if w in asked:
                raw[w] = t if t in BY_ID else "none"
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(raw, ensure_ascii=False, indent=0), encoding="utf-8")
        print(f"batch {i // BATCH + 1}/{-(-len(todo) // BATCH)}: {len(raw)} sorted")
    kept = {w: t for w, t in sorted(raw.items()) if t != "none"}
    OUT.write_text(json.dumps(kept, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(kept)} words in topics, {len(raw) - len(kept)} none -> {OUT.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
