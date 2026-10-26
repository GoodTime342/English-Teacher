"""Adding an open English-Vietnamese dictionary to the shared word list.

Source: https://github.com/skypediacode/english-vietnamese-dictionary (CC BY-SA 4.0), a cleaned copy of the MinhQND dictionary, which
gathers Wiktionary and other open dictionaries: about 105,000 English headwords with Vietnamese meanings, a part of speech, an
example sentence and the IPA. The app's own list (the CEFR-tagged words with WordNet definitions) stays as it is, and so do the
learners' lists and progress that point at it:
  - a word the app already has (same word and part of speech) only gets its Vietnamese meaning, if it has none yet;
  - a word it does not have is added with level "" (not rated: the source has no CEFR levels), the Vietnamese meaning, the IPA
    and the example. It is found by the lookup, after the rated words, and is left out of the starter words, the news suggestions and
    the picture search, which all go by level.
Running it again adds nothing twice and changes nothing that is already there.
"""

import re
import sqlite3
from dataclasses import dataclass

from sqlalchemy import bindparam, insert, select, update

from ..models import VocabWord

SOURCE_URL = "https://raw.githubusercontent.com/skypediacode/english-vietnamese-dictionary/main/dictionary_en_vi.db"
POS = {"N": "noun", "noun": "noun", "V": "verb", "A": "adjective", "D": "adverb", "adv": "adverb"}  # the source's letters; the rest (idioms, names, ...) are left out
SENSES = 3  # meanings joined into one
MAX_VI = 300
WORD = re.compile(r"^[a-z][a-z'-]{0,38}[a-z]$|^[a-z]$")  # one lower-case word: no spaces, digits or symbols
CHUNK = 2000


@dataclass
class Entry:
    word: str
    pos: str
    vi: str
    example: str
    ipa: str | None


# senses that are not a meaning: a pointer to another entry ("Xem adverse") or the name of an inflected form ("Động từ chia ở ngôi thứ ba số ít của ...")
NOT_A_MEANING = re.compile(r"^(xem\b|động từ chia|dạng (phân từ|số nhiều|quá khứ|so sánh|chia)|số nhiều của|quá khứ|phân từ|ngôi thứ ba|so sánh (hơn|nhất))", re.I)


def _tidy(text: str) -> str:
    return " ".join(text.split()).strip(" ,.;")


def read_entries(path: str) -> list[Entry]:
    """The single words of the source database, one entry per word and part of speech: its first meanings joined with "; ", the example
    of the first one and the IPA (the US one when there is one)."""
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        ipa: dict[int, str] = {}
        us: set[int] = set()
        for word_id, text, region in con.execute("select word_id, ipa, region from pronunciations order by id"):
            if not text:
                continue
            if word_id not in ipa or (region == "US" and word_id not in us):  # the first one, unless a US one comes
                ipa[word_id] = text
                if region == "US":
                    us.add(word_id)
        senses: dict[tuple[int, str], list[tuple[str, str]]] = {}
        words: dict[int, str] = {}
        rows = con.execute("select w.id, w.word, d.pos, d.definition, wd.example from words w join word_definitions wd on wd.word_id = w.id join definitions d on d.id = wd.definition_id order by w.id, wd.id")
        for word_id, word, pos, definition, example in rows:
            if pos not in POS or not WORD.match(word or ""):
                continue
            words[word_id] = word
            senses.setdefault((word_id, POS[pos]), []).append((_tidy(definition or ""), _tidy(example or "")))
    finally:
        con.close()
    out = []
    for (word_id, pos), items in senses.items():
        meanings = []
        for text, _ex in items:
            if text and text not in meanings and not NOT_A_MEANING.match(text):
                meanings.append(text)
            if len(meanings) == SENSES:
                break
        vi = "; ".join(meanings)[:MAX_VI].rstrip(" ;,")
        if not vi:
            continue
        example = next((ex for _t, ex in items if ex), "")
        if example and example[-1] not in ".!?":
            example += "."
        if example and not re.search(rf"\b{re.escape(words[word_id])}\b", example, re.I):
            example = ""  # some examples have the word misspelt ("timelessli"): an example without the word itself is no use
        out.append(Entry(words[word_id], pos, vi, example, ipa.get(word_id) or None))
    return out


def import_entries(db, entries: list[Entry], limit: int | None = None) -> dict[str, int]:
    """Add the entries to the shared word list (see the module note); returns how many words got a meaning and how many were added."""
    existing = {(w, p): (i, has) for i, w, p, has in db.execute(select(VocabWord.id, VocabWord.word, VocabWord.pos, VocabWord.definition_vi.is_not(None)).where(VocabWord.user_id.is_(None)))}
    filled = added = 0
    fresh: list[dict] = []
    fill: list[dict] = []  # words the app already has: updated in batches (one by one it is thousands of round trips to a remote database)
    for e in entries:
        hit = existing.get((e.word, e.pos))
        if hit is None:
            if limit is not None and added >= limit:
                continue
            fresh.append({"word": e.word, "pos": e.pos, "level": "", "phonetic": e.ipa, "definition": "", "definition_vi": e.vi, "example": e.example, "user_id": None})
            existing[(e.word, e.pos)] = (0, True)
            added += 1
        elif not hit[1]:
            fill.append({"b_id": hit[0], "b_vi": e.vi, "b_ipa": e.ipa})
            existing[(e.word, e.pos)] = (hit[0], True)
            filled += 1
    for i in range(0, len(fresh), CHUNK):
        db.execute(insert(VocabWord), fresh[i : i + CHUNK])
    words = VocabWord.__table__  # Core, not ORM: a plain executemany
    for i in range(0, len(fill), CHUNK):
        part = fill[i : i + CHUNK]
        db.execute(update(words).where(words.c.id == bindparam("b_id")).values(definition_vi=bindparam("b_vi")), part)
        with_ipa = [x for x in part if x["b_ipa"]]
        if with_ipa:
            db.execute(update(words).where(words.c.id == bindparam("b_id"), (words.c.phonetic.is_(None)) | (words.c.phonetic == "")).values(phonetic=bindparam("b_ipa")), with_ipa)
    db.commit()
    return {"filled": filled, "added": added}
