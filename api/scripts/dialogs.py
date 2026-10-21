"""Turn DailyDialog conversations into level-tagged scenarios, with a human review step.

DailyDialog is CC BY-NC-SA 4.0 (non-commercial). Generated scenarios are tagged source="dailydialog".

  uv run python -m scripts.dialogs draft --count 12     # needs ANTHROPIC_API_KEY; writes data/scenarios_review.json
  (open the file, set "approved": true on the ones you want, edit any text)
  uv run python -m scripts.dialogs approve              # loads approved drafts into the database
  uv run python -m scripts.dialogs approve --all        # loads every draft
"""

import argparse
import json
import random
import re
import zipfile

from pydantic import BaseModel, Field, field_validator

from app.config import get_settings
from app.db import SessionLocal
from app.models import Scenario
from app.services.levels import LEVELS

from .common import CACHE, download

ZIP_URL = "https://huggingface.co/datasets/roskoN/dailydialog/resolve/main/train.zip"
REVIEW_FILE = CACHE.parent / "scenarios_review.json"


class Draft(BaseModel):
    id: str = Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=60)
    title: str = Field(min_length=3, max_length=120)
    level: str
    minutes: int = Field(ge=3, le=30)
    description: str
    goal: str
    opener: str
    targets: list[str] = Field(min_length=3, max_length=6)

    @field_validator("level")
    @classmethod
    def _level(cls, v: str) -> str:
        if v not in LEVELS:
            raise ValueError(f"level must be one of {LEVELS}")
        return v


def detokenize(text: str) -> str:
    """DailyDialog is whitespace-tokenised: 'I don ' t think so .' -> readable text."""
    text = re.sub(r"\s+([.,!?;:%)])", r"\1", text)
    text = re.sub(r"([(])\s+", r"\1", text)
    text = re.sub(r"\s+(['’])\s*(s|t|m|re|ve|ll|d)\b", r"\1\2", text)
    return re.sub(r"\s+", " ", text).strip()


def load_dialogs() -> list[list[str]]:
    path = download(ZIP_URL, "dailydialog_train.zip")
    with zipfile.ZipFile(path) as z:
        raw = z.read("train/dialogues_train.txt").decode("utf-8")
    dialogs = []
    for line in raw.splitlines():
        turns = [detokenize(t) for t in line.split("__eou__") if t.strip()]
        if 6 <= len(turns) <= 14 and all(len(t) < 280 for t in turns):
            dialogs.append(turns)
    return dialogs


SYSTEM = """You design speaking-practice scenarios for an English learning app where the learner talks to an AI teacher.
Given a sample human conversation, write ONE new scenario about the same everyday situation (do not copy the sample).
Reply with JSON only:
{"id": kebab-case slug, "title": str, "level": CEFR A1|A2|B1|B2|C1|C2, "minutes": int 4-15,
 "description": one sentence, "goal": what the learner should achieve, "opener": the teacher's first line (1-2 sentences, ends with a question),
 "targets": 4 useful words or short phrases for the learner to use}
Choose the level from the vocabulary and grammar the situation naturally needs."""


def draft_one(client, model: str, dialog: list[str]) -> Draft:
    sample = "\n".join(f"{'A' if i % 2 == 0 else 'B'}: {t}" for i, t in enumerate(dialog))
    resp = client.messages.create(model=model, max_tokens=600, system=SYSTEM, messages=[{"role": "user", "content": sample}])
    raw = "".join(b.text for b in resp.content if b.type == "text")
    return Draft.model_validate(json.loads(raw[raw.index("{") : raw.rindex("}") + 1]))


def cmd_draft(count: int, seed: int) -> None:
    from anthropic import Anthropic

    s = get_settings()
    if not s.anthropic_api_key:
        raise SystemExit("ANTHROPIC_API_KEY is not set (put it in api/.env). Drafting needs the LLM.")
    client = Anthropic(api_key=s.anthropic_api_key)
    dialogs = load_dialogs()
    random.Random(seed).shuffle(dialogs)
    existing = json.loads(REVIEW_FILE.read_text()) if REVIEW_FILE.exists() else []
    seen_ids = {d["id"] for d in existing}
    out = list(existing)
    for dialog in dialogs[: count * 2]:  # headroom for drafts that fail validation
        if len(out) - len(existing) >= count:
            break
        try:
            d = draft_one(client, s.analysis_model, dialog)
        except Exception as e:  # noqa: BLE001 - skip bad drafts, keep going
            print("skipped a draft:", e)
            continue
        if d.id in seen_ids:
            continue
        seen_ids.add(d.id)
        out.append({**d.model_dump(), "approved": False, "sample": dialog[:4]})
        print(f"drafted {d.level} {d.id}")
    REVIEW_FILE.parent.mkdir(parents=True, exist_ok=True)
    REVIEW_FILE.write_text(json.dumps(out, indent=2, ensure_ascii=False))
    print(f"wrote {REVIEW_FILE}. Review it, set \"approved\": true, then run: approve")


def cmd_approve(all_: bool) -> dict[str, int]:
    if not REVIEW_FILE.exists():
        raise SystemExit(f"{REVIEW_FILE} not found. Run draft first.")
    items = json.loads(REVIEW_FILE.read_text())
    added = skipped = 0
    with SessionLocal() as db:
        for item in items:
            if not (all_ or item.get("approved")):
                continue
            d = Draft.model_validate({k: v for k, v in item.items() if k in Draft.model_fields})
            row = db.get(Scenario, d.id)
            if row is not None and row.source != "dailydialog":
                skipped += 1  # never overwrite hand-written or seed scenarios
                continue
            if row is None:
                db.add(Scenario(**d.model_dump(), source="dailydialog"))
                added += 1
            else:
                for k, v in d.model_dump().items():
                    setattr(row, k, v)
        db.commit()
    return {"added": added, "skipped": skipped}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("draft")
    d.add_argument("--count", type=int, default=12)
    d.add_argument("--seed", type=int, default=7)
    a = sub.add_parser("approve")
    a.add_argument("--all", action="store_true")
    args = p.parse_args()
    if args.cmd == "draft":
        cmd_draft(args.count, args.seed)
    else:
        print(cmd_approve(args.all))
