"""Work out which picture each shared word gets, and write it to data/word_images.csv.

Two open picture sets are matched against the CEFR word list (the one import_vocab reads):

  arasaac   ARASAAC pictograms (https://arasaac.org), about 13,900 of them. Author Sergio Palao, owner Government of
            Aragon, licence CC BY-NC-SA 4.0: they may NOT be used commercially, and must be credited.
  openmoji  OpenMoji emoji (https://openmoji.org), licence CC BY-SA 4.0 (commercial use is fine, credit required).
            Only an exact match with an emoji's own name is used (the loose tags match far too much: "rich" is not a
            monocle), and only for nouns.

A word is matched on its spelling AND its part of speech, so "light" the adjective and "light" the noun are separate.
Words in data/word_images_exclude.txt ("word|pos", checked by eye) are left out. The result is a plain CSV that the
app reads (scripts/import_images.py); this builder needs the network and is only run when the sets or the word list
change:  uv run python -m scripts.build_word_images
"""

import csv
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

from .common import download
from .import_vocab import read_entries

DATA = Path(__file__).resolve().parent.parent / "data"
OUT = DATA / "word_images.csv"
EXCLUDE = DATA / "word_images_exclude.txt"

ARASAAC_ALL = "https://api.arasaac.org/v1/pictograms/all/en"
ARASAAC_URL = "https://static.arasaac.org/pictograms/{id}/{id}_300.png"
OPENMOJI_DATA = "https://raw.githubusercontent.com/hfg-gmuend/openmoji/master/data/openmoji.json"
OPENMOJI_VERSION = "17.0.0"
OPENMOJI_URL = "https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@{version}/color/svg/{hexcode}.svg"

WORDNET_POS = {"noun": "n", "verb": "v", "adjective": "a", "adverb": "r"}
OPENMOJI_SKIP_GROUPS = {"flags", "extras-openmoji", "extras-unicode", "component"}


def read_excluded(path: Path = EXCLUDE) -> set[tuple[str, str]]:
    out = set()
    if path.exists():
        for line in path.read_text().splitlines():
            line = line.split("#")[0].strip()
            if "|" in line:
                word, pos = line.split("|", 1)
                out.add((word.strip().lower(), pos.strip().lower()))
    return out


def pick_arasaac(entries, pictograms, excluded=frozenset()) -> dict[tuple[str, str], int]:
    """(word, pos) -> pictogram id. The pictogram must carry the word as a keyword and be tagged with the same part of
    speech (its WordNet sense, the letter after the dash). Where several fit, one whose first keyword is the word wins,
    then the most downloaded. Adverbs are only taken when the word is the pictogram's main keyword."""
    by_keyword: dict[str, list[tuple[dict, set[str], bool]]] = {}
    for p in pictograms:
        if p.get("sex") or p.get("violence"):
            continue
        letters = {s[-1] for s in p.get("synsets", []) if s}
        for i, k in enumerate(p["keywords"]):
            by_keyword.setdefault(k["keyword"].strip().lower(), []).append((p, letters, i == 0))
    picked = {}
    for (word, pos), _level in entries.items():
        want = WORDNET_POS.get(pos)
        if not want or (word, pos) in excluded:
            continue
        fits = [c for c in by_keyword.get(word, []) if want in c[1] or (want == "a" and "s" in c[1])]
        if pos == "adverb":
            fits = [c for c in fits if c[2]]
        if fits:
            best = max(fits, key=lambda c: (c[2], c[0].get("downloads", 0), -c[0]["_id"]))
            picked[(word, pos)] = best[0]["_id"]
    return picked


def pick_openmoji(entries, emojis, excluded=frozenset()) -> dict[tuple[str, str], str]:
    """(word, 'noun') -> emoji hexcode, only where the word is exactly the emoji's name."""
    by_name: dict[str, list[dict]] = {}
    for e in emojis:
        if e.get("skintone") or e.get("group") in OPENMOJI_SKIP_GROUPS:
            continue
        by_name.setdefault(e["annotation"].strip().lower(), []).append(e)
    picked = {}
    for (word, pos), _level in entries.items():
        if pos != "noun" or (word, pos) in excluded:
            continue
        found = by_name.get(word)
        if found:
            picked[(word, pos)] = min(found, key=lambda e: e.get("order") or 10**9)["hexcode"]
    return picked


def exists(url: str) -> bool:
    try:
        return httpx.head(url, follow_redirects=True, timeout=30).status_code == 200
    except httpx.HTTPError:
        return False


def rows_for(arasaac, openmoji) -> list[tuple[str, str, str, str]]:
    rows = [("arasaac", w, p, ARASAAC_URL.format(id=i)) for (w, p), i in arasaac.items()]
    rows += [("openmoji", w, p, OPENMOJI_URL.format(version=OPENMOJI_VERSION, hexcode=h)) for (w, p), h in openmoji.items()]
    return sorted(rows, key=lambda r: (r[1], r[2], r[0]))


def run(check: bool = True) -> dict[str, int]:
    entries = read_entries()
    excluded = read_excluded()
    pictograms = json.loads(download(ARASAAC_ALL, "arasaac.json").read_text())
    emojis = json.loads(download(OPENMOJI_DATA, "openmoji.json").read_text())
    rows = rows_for(pick_arasaac(entries, pictograms, excluded), pick_openmoji(entries, emojis, excluded))
    if check:  # drop emoji links that do not resolve (an emoji newer than the pinned release); pictogram ids come from ARASAAC's own list
        with ThreadPoolExecutor(16) as pool:
            alive = list(pool.map(lambda r: r[0] != "openmoji" or exists(r[3]), rows))
        rows = [r for r, ok in zip(rows, alive) if ok]
    with open(OUT, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["set", "word", "pos", "url"])
        w.writerows(rows)
    counts = {s: sum(1 for r in rows if r[0] == s) for s in ("arasaac", "openmoji")}
    counts["words"] = len({(r[1], r[2]) for r in rows})
    return counts


if __name__ == "__main__":
    print(run())
