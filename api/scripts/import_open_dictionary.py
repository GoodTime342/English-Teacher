"""Add the open English-Vietnamese dictionary (about 105,000 words, CC BY-SA 4.0) to the shared word list.

    uv run python -m scripts.import_open_dictionary --dry-run      # count what it would do, change nothing
    uv run python -m scripts.import_open_dictionary                # download (42 MB, once) and import
    uv run python -m scripts.import_open_dictionary --db path.db   # from a copy you already have
    uv run python -m scripts.import_open_dictionary --limit 2000   # add at most this many new words

Words the app already has only get their Vietnamese meaning (if they have none); new words are added with no CEFR level. Nothing
is deleted or overwritten, so it is safe to run again. See app/services/open_dictionary.py. Uses the same settings as the API
(DATABASE_URL): run it where that is set.
"""
import argparse
import sys

from app.db import SessionLocal
from app.services import open_dictionary

from .common import download


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Add the open English-Vietnamese dictionary to the shared word list.")
    ap.add_argument("--db", help="a copy of dictionary_en_vi.db (default: download it)")
    ap.add_argument("--limit", type=int, help="add at most this many new words")
    ap.add_argument("--dry-run", action="store_true", help="count, change nothing")
    args = ap.parse_args(argv)
    path = args.db or str(download(open_dictionary.SOURCE_URL, "dictionary_en_vi.db"))
    entries = open_dictionary.read_entries(path)
    print(f"{len(entries)} words with a part of speech and a Vietnamese meaning in the source.")
    with SessionLocal() as db:
        if args.dry_run:
            from sqlalchemy import select

            from app.models import VocabWord

            have = {(w, p) for w, p in db.execute(select(VocabWord.word, VocabWord.pos).where(VocabWord.user_id.is_(None)))}
            new = sum(1 for e in entries if (e.word, e.pos) not in have)
            print(f"{len(entries) - new} are already in the app (they would get a Vietnamese meaning if they lack one); {new} are new.")
            return 0
        print(open_dictionary.import_entries(db, entries, args.limit))
    return 0


if __name__ == "__main__":
    sys.exit(main())
