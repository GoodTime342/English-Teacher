"""Give the shared words a picture from Openverse, without anybody choosing, and keep it in the image bucket.

    uv run python -m scripts.fill_images                 # up to 150 words
    uv run python -m scripts.fill_images --limit 40
    uv run python -m scripts.fill_images --listed-only   # only words some learner has on their list
    uv run python -m scripts.fill_images --word penguin
    uv run python -m scripts.fill_images --dry-run       # show what it would pick, change nothing

For each word without a picture it searches (the word plus the first telling words of its meaning), scores the results by how
well their titles and tags say the word, and keeps the best one that is good enough: shrunk to a small WebP, stored in the R2
bucket as words/shared/<name>.webp, with its author and licence saved (the page shows them). Only licences that allow keeping a
copy are used (CC0, public domain, BY, BY-SA). A word with no good match is left alone and not tried again for 90 days: no
picture is better than a wrong one. Only nouns for things you can photograph (animals, food, plants, objects, parts of the body, going by
WordNet): for a verb or an idea a photo search finds anything that happens to carry the word. Checked by eye on 40 random
things, about 9 in 10 of the pictures it chose were right and about half the words got one.

It uses the same settings as the API (DATABASE_URL, the R2 values, IMAGE_SEARCH), so run it where those are set: on your own
computer, with the values in api's local settings file. It stops cleanly when the search allowance is used up and the next run
carries on where it left off. Anonymous Openverse allows 200 searches a day and 20 a minute, so 150 words a day is about right;
with a registered Openverse application (OPENVERSE_CLIENT_ID and OPENVERSE_CLIENT_SECRET) the allowance is larger.
"""
import argparse
import sys

from app.config import get_settings
from app.db import SessionLocal
from app.services import autofill
from app.services.image_search import get_provider
from app.services.storage import get_storage


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Fill pictures for the shared words from Openverse.")
    ap.add_argument("--limit", type=int, default=150, help="most words to search for in this run (default 150)")
    ap.add_argument("--pause", type=float, default=3.2, help="seconds between searches (default 3.2: under 20 a minute)")
    ap.add_argument("--listed-only", action="store_true", help="only words some learner has on their list")
    ap.add_argument("--word", help="only this word")
    ap.add_argument("--dry-run", action="store_true", help="show what would be picked, change nothing")
    args = ap.parse_args(argv)

    storage, provider = get_storage(), get_provider()
    if storage is None:
        print("The image bucket is not set up (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET), so there is nowhere to keep pictures.")
        return 2
    if provider is None:
        print("Picture search is off (IMAGE_SEARCH=off).")
        return 2
    print(f"searching with {provider.name}, keeping pictures in the bucket; up to {args.limit} words")
    try:
        with SessionLocal() as db:
            report = autofill.fill(db, provider, storage, limit=args.limit, pause=args.pause, listed_only=args.listed_only, word=args.word, dry_run=args.dry_run, allow_private=get_settings().image_fetch_allow_private)
    except autofill.WordNetMissing:
        print("WordNet is not installed and could not be downloaded (it tells which words are things you can photograph). "
              "Connect to the internet, or run: uv run python -c \"import nltk; nltk.download('wordnet')\"")
        return 2
    print(f"{report.abstract} words passed over (not things you can photograph)")
    print(f"done: {len(report.filled)} {'would be ' if args.dry_run else ''}filled, {len(report.no_match)} with no good match, {len(report.unusable)} that would not download; {report.remaining} words still wait" + (f" (stopped: {report.stopped})" if report.stopped else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
