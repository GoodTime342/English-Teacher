"""Give the words that have no CEFR level one by Gemini, so a lookup shows a better guess than the frequency estimate.

    uv run python -m scripts.fill_levels                  # up to 1000 words, the commonest first
    uv run python -m scripts.fill_levels --limit 5000
    uv run python -m scripts.fill_levels --limit 100000 --batch 200    # everything that is left, as few calls as possible
    uv run python -m scripts.fill_levels --part 1/4                    # one quarter of the words: run 4 of them at once, each with its own model
    uv run python -m scripts.fill_levels --dry-run        # count what is left, change nothing

The level goes in its own column (`level_ai`) and is only shown, as an estimate: the stored level stays empty, so these words stay out of
the quiz, the starter words, the news suggestions and the picture search. It uses the same settings as the API (DATABASE_URL,
GEMINI_API_KEY): run it where those are set. 200 words go in each call (--batch; Gemini's free allowance counts calls, 500 a day for 3.1 Flash-Lite,
shared with the app); what is done stays done, so it can be stopped and run again.
"""
import argparse
import sys

from app.config import get_settings
from app.db import SessionLocal
from app.services import ai_level


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Give the unrated shared words a CEFR level with Gemini.")
    ap.add_argument("--limit", type=int, default=1000, help="most words in this run (default 1000)")
    ap.add_argument("--batch", type=int, default=ai_level.BATCH, help=f"words in one call (default {ai_level.BATCH}, at most {ai_level.MAX_BATCH}; fewer calls use less of the daily allowance)")
    ap.add_argument("--part", help="K/N: only every Nth word from the Kth (1/4, 2/4, 3/4, 4/4), so that N runs at once never rate the same word twice")
    ap.add_argument("--dry-run", action="store_true", help="count the words still waiting, change nothing")
    args = ap.parse_args(argv)
    if not get_settings().gemini_api_key and not args.dry_run:
        print("GEMINI_API_KEY is not set: nothing to rate with.")
        return 1
    with SessionLocal() as db:
        waiting = ai_level.pending(db)
        try:
            waiting = ai_level.part_of(waiting, args.part)
        except ValueError as e:
            print(e)
            return 1
        todo = waiting[: args.limit]
        print(f"{len(waiting)} shared words have no level yet; this run takes {len(todo)}.")
        if args.dry_run or not todo:
            return 0
        done = 0
        size = max(1, min(args.batch, ai_level.MAX_BATCH))
        calls = -(-len(todo) // size)
        print(f"{size} words to a call, about {calls} calls.")
        for i in range(0, len(todo), size):
            try:
                done += ai_level.fill(db, todo[i : i + size], size)
            except Exception as e:  # noqa: BLE001
                print(f"stopped after {done} words: {e}")
                return 1
            print(f"{done} / {len(todo)}")
        print(f"rated {done} words; {len(waiting) - done} still to do.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
