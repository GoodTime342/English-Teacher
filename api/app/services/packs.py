"""Word sets: ordered lists of headwords (data/word_packs.json, made by scripts/build_packs.py) matched to the app dictionary.

A set is only a list of words; what a learner sees of each word (meaning, example, picture) is the dictionary's entry. A headword
the dictionary does not have is left out, and when it has the word in several parts of speech the first of noun, verb,
adjective, adverb that has a meaning is used. The matching is done once per process and redone if the dictionary changes size.
"""

import json
from functools import lru_cache
from pathlib import Path

from sqlalchemy import func, select

from ..models import VocabWord

DATA = Path(__file__).resolve().parent.parent.parent / "data" / "word_packs.json"
POS_ORDER = {"noun": 0, "verb": 1, "adjective": 2, "adverb": 3}


@lru_cache(maxsize=1)
def definitions() -> dict[str, dict]:
    """Every set as in the file: id -> {title, title_vi, description, description_vi, source, license, url, words}."""
    return {p["id"]: p for p in json.loads(DATA.read_text(encoding="utf-8"))["packs"]}


_matched: tuple[int, dict[str, list[int]]] | None = None


def matched(db) -> dict[str, list[int]]:
    """id of a set -> ids of its dictionary words, in the order of the set."""
    global _matched
    size = db.scalar(select(func.count()).select_from(VocabWord).where(VocabWord.user_id.is_(None))) or 0
    if _matched is not None and _matched[0] == size:
        return _matched[1]
    best: dict[str, VocabWord] = {}
    for w in db.scalars(select(VocabWord).where(VocabWord.user_id.is_(None))):
        mine = (not w.definition, POS_ORDER.get(w.pos, 9), w.id)
        cur = best.get(w.word)
        if cur is None or mine < (not cur.definition, POS_ORDER.get(cur.pos, 9), cur.id):
            best[w.word] = w
    out = {pid: [best[w].id for w in p["words"] if w in best] for pid, p in definitions().items()}
    _matched = (size, out)
    return out
