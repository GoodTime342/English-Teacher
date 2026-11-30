"""Give the shared words a picture from the open sets named in WORD_IMAGE_SETS (comma separated, first = preferred).

    WORD_IMAGE_SETS=arasaac,openmoji

Off by default: with nothing set, no word gets a picture (and any picture this script gave before is removed). The pictures
are links, not files, kept in vocab_words.image_url; which word gets which comes from data/word_images.csv
(scripts/build_word_images.py). Read the licences before turning a set on:

  arasaac   CC BY-NC-SA 4.0, NON-COMMERCIAL use only, credit required (Sergio Palao, ARASAAC, Government of Aragon)
  openmoji  CC BY-SA 4.0, credit required

Safe to run on every start: it only ever touches shared words' image_url when it is empty or already one of these links, so
a picture someone uploaded (image_key) or any other link is never replaced. Run from api/:  uv run python -m scripts.import_images
"""

import csv
import os
from pathlib import Path

from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import VocabWord
from app.services import secret_store

CSV_PATH = Path(__file__).resolve().parent.parent / "data" / "word_images.csv"
# every link this script can have written starts with one of these
SETS = {"arasaac": "https://static.arasaac.org/", "openmoji": "https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@"}


def parse_sets(value: str) -> list[str]:
    names = [n.strip().lower() for n in value.split(",") if n.strip()]
    unknown = [n for n in names if n not in SETS]
    if unknown:
        print(f"import_images: ignoring unknown picture sets {unknown} (known: {sorted(SETS)})")
    return [n for n in dict.fromkeys(names) if n in SETS]


def read_rows(path: Path) -> dict[tuple[str, str], dict[str, str]]:
    """(word, pos) -> {set name: url}."""
    out: dict[tuple[str, str], dict[str, str]] = {}
    if path.exists():
        with open(path, newline="") as f:
            for r in csv.DictReader(f):
                out.setdefault((r["word"], r["pos"]), {})[r["set"]] = r["url"]
    return out


def run(sets: list[str] | None = None, csv_path: Path | None = None) -> dict[str, int]:
    if sets is None:
        with SessionLocal() as db:  # this runs before the app starts: a WORD_IMAGE_SETS saved on the keys page (/env) must count too
            secret_store.apply_overrides(db)
        sets = parse_sets(get_settings().word_image_sets)
    rows = read_rows(csv_path or Path(os.environ.get("WORD_IMAGES_CSV") or CSV_PATH))
    ours = tuple(SETS.values())
    changed = cleared = 0
    with SessionLocal() as db:
        for w in db.scalars(select(VocabWord).where(VocabWord.user_id.is_(None))):
            if w.image_key or (w.image_url and not w.image_url.startswith(ours)):
                continue  # a picture of its own: not ours to touch
            options = rows.get((w.word, w.pos), {})
            want = next((options[s] for s in sets if s in options), None)
            if want == w.image_url:
                continue
            if want is None:
                cleared += 1
            else:
                changed += 1
            w.image_url = want
        db.commit()
    return {"words with a picture added or changed": changed, "pictures removed": cleared, "sets": len(sets)}


if __name__ == "__main__":
    print("import_images:", run())
