"""Write data/word_rank.txt: the dictionary's headwords from the most to the least common, which the vocabulary-size test samples.

    uv run --with wordfreq python -m scripts.build_word_rank            # from the database DATABASE_URL points at
    uv run --with wordfreq python -m scripts.build_word_rank --size 20000

A word counts once however many parts of speech it has, and only a word that is in the app's dictionary can be in the list, so a
form like "years" or "made" (the dictionary has "year" and "make") is left out: the rank of a word is then about the number of
words a learner knows. wordfreq is only needed to build the file, not to run the API. Commit the file it writes.
"""
import argparse
import re
from pathlib import Path

from sqlalchemy import select

from app.db import SessionLocal
from app.models import VocabWord

OUT = Path(__file__).resolve().parent.parent / "data" / "word_rank.txt"
WORD = re.compile(r"[a-z]{2,}")
NOT_WORDS = {"http", "https", "www", "html", "url", "pdf", "com", "org", "net", "jpg", "png", "gif", "exe", "faq", "xxx", "lol"}  # in the frequency list, in the dictionary, but not words to ask about


def dict_words(name: str) -> set[str]:
    path = Path("/usr/share/dict") / name
    return set(path.read_text(encoding="utf-8", errors="ignore").split()) if path.exists() else set()


def names_only(web2: set[str]) -> set[str]:
    """Words the system word list has only with a capital (Israel, Manila): places and people, not words to know. Empty when the
    machine has no such list."""
    return {w.lower() for w in web2 if w[:1].isupper() and w.lower() not in web2}


def main(argv: list[str] | None = None) -> int:
    from wordfreq import top_n_list

    ap = argparse.ArgumentParser(description="Write the ranked headword list for the vocabulary-size test.")
    ap.add_argument("--size", type=int, default=20000, help="how many words to keep")
    args = ap.parse_args(argv)
    with SessionLocal() as db:
        rows = db.execute(select(VocabWord.word, VocabWord.definition_vi).where(VocabWord.user_id.is_(None))).all()
    have = {w for w, _vi in rows}
    short = {w for w, vi in rows if (vi or "").startswith("Từ viết tắt")}  # "abbreviation of ..."
    abbreviations = short - {w for w, vi in rows if not (vi or "").startswith("Từ viết tắt")}  # unless the word has another meaning
    skip = NOT_WORDS | abbreviations | names_only(dict_words("web2"))
    ranked = [w for w in top_n_list("en", 120000) if WORD.fullmatch(w) and w in have and w not in skip][: args.size]
    OUT.write_text("\n".join(ranked) + "\n", encoding="utf-8")
    print(f"{len(ranked)} words written to {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
