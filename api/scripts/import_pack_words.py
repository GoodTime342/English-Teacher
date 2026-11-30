"""Add the words of the word sets that the app dictionary does not have yet, so a set can be worked through in full.

The dictionary (import_vocab.py) is the CEFR-J and Octanove lists, which leave out many of the TOEIC and business words. For each
such headword this takes the most common sense from WordNet (nltk): the part of speech, a meaning and an example. A level is not
known for these words, so it is estimated: B1 for the 500 TOEIC words and the thousand commonest everyday ones, B2 for the rest.
Words WordNet does not know are left out. Words already in the dictionary are never touched, so it can be run again.

Run from api/ after import_vocab and build_packs:  uv run python -m scripts.import_pack_words
"""

import re

from sqlalchemy import select

from app.db import SessionLocal
from app.models import VocabWord
from app.services import packs

WN_POS = {"n": "noun", "v": "verb", "a": "adjective", "s": "adjective", "r": "adverb"}
EASY = ("toeic-500", "general-1")
SHAPE = re.compile(r"[a-z][a-z' -]{0,78}")


def run() -> dict[str, int]:
    import nltk

    nltk.download("wordnet", quiet=True)
    from nltk.corpus import wordnet as wn

    defs = packs.definitions()
    easy = {w for pid in EASY for w in defs[pid]["words"]}
    added = unknown = 0
    with SessionLocal() as db:
        have = set(db.scalars(select(VocabWord.word).where(VocabWord.user_id.is_(None))))
        for p in defs.values():
            for word in p["words"]:
                if word in have:
                    continue
                have.add(word)  # one entry per headword, whichever set reaches it first
                synsets = wn.synsets(word.replace(" ", "_")) if SHAPE.fullmatch(word) else []
                if not synsets:
                    unknown += 1
                    continue
                s = synsets[0]
                examples = s.examples()
                db.add(VocabWord(word=word, pos=WN_POS[s.pos()], level="B1" if word in easy else "B2", definition=s.definition(), example=examples[0] if examples else ""))
                added += 1
        db.commit()
    return {"added": added, "not_in_wordnet": unknown}


if __name__ == "__main__":
    print(run())
