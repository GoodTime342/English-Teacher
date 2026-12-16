"""Give the shared words their Vietnamese meaning (Gemini), so a dictionary lookup can show it first.

    uv run python -m scripts.translate_definitions                  # up to 500 words
    uv run python -m scripts.translate_definitions --limit 2000
    uv run python -m scripts.translate_definitions --level A1       # one level
    uv run python -m scripts.translate_definitions --dry-run        # count what is left, change nothing

The app also translates the words a learner looks up, one page at a time, so this is only for doing many at once (the easy levels
first). It uses the same settings as the API (DATABASE_URL, OPENROUTER_API_KEY): run it where those are set. About 25 words go in each
call; what is done stays done, so it can be stopped and run again.
"""
import argparse
import sys

from app.config import get_settings
from app.db import SessionLocal
from app.services import translate


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Translate the shared words' meanings into Vietnamese.")
    ap.add_argument("--limit", type=int, default=500, help="most words in this run (default 500)")
    ap.add_argument("--level", help="only this CEFR level, for example A1")
    ap.add_argument("--dry-run", action="store_true", help="count the words still waiting, change nothing")
    args = ap.parse_args(argv)
    if not get_settings().openrouter_api_key and not args.dry_run:
        print("OPENROUTER_API_KEY is not set: nothing to translate with.")
        return 1
    with SessionLocal() as db:
        todo = db.scalars(translate.pending(db, args.level).limit(args.limit)).all()
        total = len(db.scalars(translate.pending(db, args.level)).all())
        print(f"{total} shared words have no Vietnamese meaning yet; this run takes {len(todo)}.")
        if args.dry_run or not todo:
            return 0
        done = 0
        for i in range(0, len(todo), translate.BATCH):
            try:
                done += translate.fill(db, todo[i : i + translate.BATCH])
            except Exception as e:  # noqa: BLE001
                print(f"stopped after {done} words: {e}")
                return 1
            print(f"{done} / {len(todo)}")
        print(f"added {done} meanings; {total - done} still to do.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
