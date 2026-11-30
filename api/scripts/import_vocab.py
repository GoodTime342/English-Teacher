"""Import the CEFR-tagged vocabulary list.

Sources (both CC BY-SA 4.0, https://github.com/openlanguageprofiles/olp-en-cefrj):
  - CEFR-J Vocabulary Profile 1.5   levels A1-B2
  - Octanove Vocabulary Profile 1.0 levels C1-C2

Definitions and example sentences come from WordNet (nltk). Phonetics are not in these sources and stay empty.

Run from api/:  uv run python -m scripts.import_vocab [--no-definitions]
"""

import csv
import sys
from collections import Counter

from sqlalchemy import select

from app.db import SessionLocal
from app.models import VocabWord
from app.services.levels import LEVELS

from .common import download

BASE = "https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master"
FILES = [("cefrj-vocabulary-profile-1.5.csv", "cefrj.csv"), ("octanove-vocabulary-profile-c1c2-1.0.csv", "octanove.csv")]
WN_POS = {"noun": "n", "verb": "v", "adjective": "a", "adverb": "r"}


def read_entries() -> dict[tuple[str, str], str]:
    """(word, pos) -> lowest CEFR level seen."""
    out: dict[tuple[str, str], str] = {}
    for remote, local in FILES:
        path = download(f"{BASE}/{remote}", local)
        with open(path, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                level = (row.get("CEFR") or "").strip()
                head = (row.get("headword") or "").strip()
                if level not in LEVELS or not head:
                    continue
                word = head.split("/")[0].strip().lower()  # "a.m./A.M./am/AM" -> "a.m."
                pos = (row.get("pos") or "").strip().lower()
                key = (word[:80], pos[:20])
                if key not in out or LEVELS.index(level) < LEVELS.index(out[key]):
                    out[key] = level
    return out


def wordnet_lookup(word: str, pos: str) -> tuple[str, str]:
    from nltk.corpus import wordnet as wn

    synsets = wn.synsets(word.replace(" ", "_"), pos=WN_POS.get(pos)) if pos in WN_POS else wn.synsets(word.replace(" ", "_"))
    if not synsets:
        return "", ""
    s = synsets[0]
    examples = s.examples()
    return s.definition(), (examples[0] if examples else "")


def run(definitions: bool = True) -> dict[str, int]:
    entries = read_entries()
    if definitions:
        import nltk

        nltk.download("wordnet", quiet=True)
    added = updated = 0
    with SessionLocal() as db:
        existing = {(w.word, w.pos): w for w in db.scalars(select(VocabWord).where(VocabWord.user_id.is_(None)))}
        for (word, pos), level in entries.items():
            row = existing.get((word, pos))
            if row is None:
                d, ex = wordnet_lookup(word, pos) if definitions else ("", "")
                db.add(VocabWord(word=word, pos=pos, level=level, definition=d, example=ex))
                added += 1
            elif definitions and not row.definition:
                row.definition, row.example = wordnet_lookup(word, pos)  # never overwrite hand-written text
                updated += 1
        db.commit()
    by_level = Counter(entries.values())
    return {"added": added, "updated": updated, **{lv: by_level[lv] for lv in LEVELS}}


if __name__ == "__main__":
    print(run(definitions="--no-definitions" not in sys.argv))
