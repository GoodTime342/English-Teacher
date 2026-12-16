"""Give the words that have no example sentence one by Gemini.

    uv run python -m scripts.fill_examples                  # up to 1000 words, those with a CEFR level first, then the commonest
    uv run python -m scripts.fill_examples --limit 10000    # everything that is left (about 9,000 words, 90 calls)
    uv run python -m scripts.fill_examples --part 1/2       # half of the words: run 2 at once, each with its own model
    uv run python -m scripts.fill_examples --dry-run        # count what is left, change nothing

Only an empty `example` is filled, never one that is there. It uses the same settings as the API (DATABASE_URL, OPENROUTER_API_KEY, and
TEXT_MODEL to choose the model): run it where those are set. 100 words go in each call (--batch; every call is paid for with OpenRouter
credits); what is done stays done, so it can be stopped and run again.
"""
import argparse
import sys

from app.config import get_settings
from app.db import SessionLocal
from app.services import ai_example, ai_level


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Give the shared words with no example sentence one with Gemini.")
    ap.add_argument("--limit", type=int, default=1000, help="most words in this run (default 1000)")
    ap.add_argument("--batch", type=int, default=ai_example.BATCH, help=f"words in one call (default {ai_example.BATCH}, at most {ai_example.MAX_BATCH})")
    ap.add_argument("--part", help="K/N: only every Nth word from the Kth (1/2, 2/2), so that N runs at once never write for the same word twice")
    ap.add_argument("--dry-run", action="store_true", help="count the words still waiting, change nothing")
    args = ap.parse_args(argv)
    if not get_settings().openrouter_api_key and not args.dry_run:
        print("OPENROUTER_API_KEY is not set: nothing to write with.")
        return 1
    with SessionLocal() as db:
        waiting = ai_example.pending(db)
        try:
            waiting = ai_level.part_of(waiting, args.part)
        except ValueError as e:
            print(e)
            return 1
        todo = waiting[: args.limit]
        print(f"{len(waiting)} shared words have no example yet; this run takes {len(todo)}.")
        if args.dry_run or not todo:
            return 0
        done = 0
        size = max(1, min(args.batch, ai_example.MAX_BATCH))
        print(f"{size} words to a call, about {-(-len(todo) // size)} calls.")
        for i in range(0, len(todo), size):
            try:
                done += ai_example.fill(db, todo[i : i + size], size)
            except Exception as e:  # noqa: BLE001
                print(f"stopped after {done} words: {e}")
                return 1
            print(f"{done} / {len(todo)}")
        print(f"wrote {done} examples; {len(waiting) - done} still to do.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
