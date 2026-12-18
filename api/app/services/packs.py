"""Word sets: ordered lists of headwords (data/word_packs.json, made by scripts/build_packs.py) matched to the app dictionary.

The sets are cut into packages of at most PACKAGE_MAX words (about 60) that a learner can finish in a sitting: a set of 494 words
becomes 8 packages of 61 or 62. A package is `{set id}-{part}` (toeic-500-3). A set is only a list of words; what a learner sees of each word (meaning, example, picture) is the dictionary's entry. A headword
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


PACKAGE_MAX = 65  # most words in a package; a set is cut into equal parts no longer than this


def split(ids: list[int], most: int | None = None) -> list[list[int]]:
    """Cut a list into the fewest parts of at most `most`, as equal as possible (494 -> 8 parts of 61 or 62), in order."""
    most = most or PACKAGE_MAX
    if not ids:
        return []
    n = -(-len(ids) // most)
    size, extra = divmod(len(ids), n)
    out, start = [], 0
    for i in range(n):
        end = start + size + (1 if i < extra else 0)
        out.append(ids[start:end])
        start = end
    return out


_matched: tuple[int, dict[str, list[int]]] | None = None


def matched(db) -> dict[str, list[int]]:
    """id of a set -> ids of its dictionary words, in the order of the set."""
    global _matched
    size = db.scalar(select(func.count()).select_from(VocabWord).where(VocabWord.user_id.is_(None))) or 0
    if _matched is not None and _matched[0] == size:
        return _matched[1]
    # the columns that decide, and whether there is a definition (not its text): the whole table would cross the network
    best: dict[str, tuple[tuple, int]] = {}
    rows = db.execute(select(VocabWord.id, VocabWord.word, VocabWord.pos, func.coalesce(func.length(VocabWord.definition), 0) > 0).where(VocabWord.user_id.is_(None)))
    for wid, word, pos, has in rows:
        mine = (not has, POS_ORDER.get(pos, 9), wid)
        cur = best.get(word)
        if cur is None or mine < cur[0]:
            best[word] = (mine, wid)
    out = {pid: [best[w][1] for w in p["words"] if w in best] for pid, p in definitions().items()}
    _matched = (size, out)
    return out


def packages(db) -> dict[str, dict]:
    """package id -> {"set": set id, "part": k, "parts": n, "ids": [...]}, in the order of the sets and their parts."""
    out: dict[str, dict] = {}
    for set_id, ids in matched(db).items():
        parts = split(ids)
        for k, chunk in enumerate(parts, 1):
            out[f"{set_id}-{k}"] = {"set": set_id, "part": k, "parts": len(parts), "ids": chunk}
    return out
