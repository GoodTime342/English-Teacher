"""Choosing among the pictures a search found for a word.

A search by keyword is noisy: "sprint" finds a phone company and a software method before it finds a race, and an abstract
word like "reluctant" finds anything that happens to be called that. So each result is scored on how well its title and tags
say the word (and the telling words of its meaning), and a picture is only taken automatically when it scores well. Words
with no good match are left without a picture rather than given a wrong one.
"""
import re

from .image_search import Candidate, auto_query

# licences that allow keeping and shrinking a copy, also if the app one day stops being private (no NC, no ND)
GOOD_LICENSES = {"by", "by-sa", "cc0", "pdm", "pixabay", "pexels"}  # the last two: the free licences of those stock photo sites (copies may be kept, also commercially)
MIN_AUTO_SCORE = 5
HINT_WORDS = 3  # telling words of the meaning that raise a result's score
MEANING_WORDS = 8  # telling words of the meaning that one of which a picture must show (when the word has a meaning to check)
# a picture whose title or tags carry any of these is never used automatically (the search's own "mature" filter lets some through)
ADULT_WORDS = {"sex", "sexy", "sexual", "nude", "nudes", "naked", "nsfw", "xxx", "tits", "boob", "boobs", "porn", "porno", "pornography", "erotic", "erotica", "lingerie", "topless", "bikini", "slut", "whore", "cock", "pussy", "dick"}
ADULT_PREFIXES = ("fuck",)  # whole words only, so "Sussex" and "cocktail" are fine
BAD_TITLE = ("logo", "screenshot", "poster", "album", "cover", "wallpaper", "stamp", "coin", "patent", "diagram", "flag of", "map of", "advert", "icon")


# WordNet groups every noun meaning into a kind. These are the kinds of thing you can photograph.
CONCRETE_KINDS = {"noun.animal", "noun.food", "noun.plant", "noun.artifact", "noun.body", "noun.object", "noun.substance"}


_wordnet: bool | None = None  # whether WordNet's data could be loaded (checked once)


def wordnet_ready() -> bool:
    """Whether WordNet can be used. Its data does not come with the nltk package: it is downloaded the first time (to ~/nltk_data, as
    scripts/import_vocab does). False when it is missing and cannot be downloaded (no network): without it every noun would look like an
    idea, so the picture filler must stop and say so instead of passing every word over."""
    global _wordnet
    if _wordnet is None:
        _wordnet = _load_wordnet() or (_download_wordnet() and _load_wordnet())
    return _wordnet


def _load_wordnet() -> bool:
    try:
        from nltk.corpus import wordnet as wn

        wn.ensure_loaded()
        return True
    except (ImportError, LookupError, OSError):
        return False


def _download_wordnet() -> bool:
    try:
        import nltk

        return bool(nltk.download("wordnet", quiet=True))
    except Exception:  # noqa: BLE001 - no network, a read-only home folder: WordNet is simply not there
        return False


def is_concrete(word: str, pos: str) -> bool:
    """A noun for a thing you can photograph (an animal, food, a plant, an object, a part of the body), going by the kind of its
    first (commonest) meaning in WordNet. Anything else (verbs, adjectives, ideas, acts, people) gets no automatic picture: a
    photo search for those finds anything that happens to carry the word. False too when WordNet is not available (see wordnet_ready)."""
    if pos != "noun":
        return False
    try:
        from nltk.corpus import wordnet as wn

        senses = wn.synsets(word.replace(" ", "_"), pos="n")
        return bool(senses) and senses[0].lexname() in CONCRETE_KINDS
    except Exception:
        return False


def stem(w: str) -> str:
    """A rough stem so that "running" meets "run" and "birds" meets "bird" (good enough for matching tags, not for language)."""
    w = w.lower()
    for suffix in ("ing", "ies", "ed", "es", "s"):
        if w.endswith(suffix) and len(w) - len(suffix) >= 3:
            w = w[: -len(suffix)] + ("y" if suffix == "ies" else "")
            break
    if len(w) > 3 and w.endswith("e"):
        w = w[:-1]  # "race" and "races" and "racing" all become "rac"
    return w[:-1] if len(w) > 3 and w[-1] == w[-2] and w[-1] not in "aeiouls" else w  # "runn" -> "run"


def _stems(words: set[str]) -> set[str]:
    return {stem(x) for x in words}


def meaning_words(word: str, definition: str, n: int = MEANING_WORDS) -> list[str]:
    """The telling words of the meaning ("a quick run" -> quick, run), without the word itself and the common little words."""
    return auto_query(word, definition, n).split()[len(word.split()):]


def _text_words(c: Candidate) -> set[str]:
    return {t.lower() for t in c.tags} | set(re.findall(r"[a-z]+", c.title.lower()))


def word_matches(c: Candidate, word: str) -> tuple[bool, bool]:
    """(in the tags, in the title): whether the result says the word, singular or plural."""
    parts = word.split()
    tags = _stems({t.lower() for t in c.tags})
    in_tags = all(stem(p) in tags for p in parts) or word.replace(" ", "") in {t.lower() for t in c.tags}
    in_title = bool(re.search(r"\b" + r"\W+".join(re.escape(p) for p in parts) + r"(s|es)?\b", c.title.lower()))
    return in_tags, in_title


def is_adult(c: Candidate) -> bool:
    tokens = re.findall(r"[a-z]+", " ".join([c.title, *c.tags]).lower())
    return any(t in ADULT_WORDS or t.startswith(ADULT_PREFIXES) for t in tokens)


def score(c: Candidate, word: str, hint: list[str]) -> int:
    in_tags, in_title = word_matches(c, word)
    s = 4 * in_tags + 3 * in_title
    have = _stems(_text_words(c))
    s += 2 * min(2, sum(1 for h in hint if stem(h) in have))
    if c.width and c.height:
        s += (min(c.width, c.height) >= 500) + (0.6 <= c.width / c.height <= 1.8)
    lic = c.license.lower()
    s += 1 if lic in GOOD_LICENSES else 0
    s -= 3 if "nd" in lic.split("-") else 0
    s -= 4 if any(b in c.title.lower() for b in BAD_TITLE) else 0
    s -= 20 if is_adult(c) else 0
    return s


def rank(cands: list[Candidate], word: str, definition: str = "") -> list[tuple[int, Candidate]]:
    """The results best first (the search's own order breaks ties)."""
    hint = meaning_words(word, definition, HINT_WORDS)
    scored = [(score(c, word, hint), i, c) for i, c in enumerate(cands)]
    return [(s, c) for s, _i, c in sorted(scored, key=lambda t: (-t[0], t[1]))]


def eligible_loose(c: Candidate) -> bool:
    """For a word the learner asked a picture for by pressing the button: any picture with a licence that allows keeping a copy and nothing
    adult about it. The word need not be in its tags and the meaning need not show, since an abstract word has no such picture and the
    learner would rather have a near one (which they can replace) than none."""
    return c.license.lower() in GOOD_LICENSES and not is_adult(c)


def eligible(c: Candidate, s: int, word: str, definition: str = "") -> bool:
    """Good enough to be used without anybody looking: the word is in the picture's title or tags, its licence allows keeping a
    copy, its score is high, and (when the word has a meaning to check) the picture's title or tags also show a telling word of
    that meaning. The last one is what gives the race to "sprint" and not the phone company."""
    in_tags, in_title = word_matches(c, word)
    if s < MIN_AUTO_SCORE or not (in_tags or in_title) or c.license.lower() not in GOOD_LICENSES or is_adult(c):
        return False
    drift = meaning_words(word, definition)
    return not drift or any(stem(h) in _stems(_text_words(c)) for h in drift)
