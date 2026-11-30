"""A level to show for a word that has none.

Most of the dictionary (the open English-Vietnamese dictionary) is not rated: the source has no CEFR levels, and the features that go
by level (the quiz, the starter words, the news suggestions, the picture search) leave those words out on purpose, so the stored
level stays empty. But a learner who looks one up should still see a level. It is estimated here, only for showing, never stored:
  - the level Gemini gave it, when `scripts/fill_levels.py` has been run (`vocab_words.level_ai`);
  - else another entry of the same word that has a level gives its level (the commonest meaning, so the lowest);
  - else from how common the word is: its rank in data/word_rank.txt (the dictionary's words by frequency) against cuts halfway
    between the median ranks of the CEFR-tagged words of each level (A1 910, A2 2,274, B1 4,018, B2 6,788, C1 10,275, C2 13,803);
  - a word rarer than the list (about 20,000 words) is C2.
Checked on the 7,600 tagged words in the list: the estimate is the tagged level for 35% and within one level for 76%, so the page
shows it as an estimate ("≈B1").
"""
from . import vocab_test

CUTS = ((1600, "A1"), (3150, "A2"), (5400, "B1"), (8500, "B2"), (12000, "C1"))  # a rank below the number is that level
ORDER = ("A1", "A2", "B1", "B2", "C1", "C2")


def level_for_rank(rank: int | None) -> str:
    if rank is None:
        return "C2"
    for cut, level in CUTS:
        if rank < cut:
            return level
    return "C2"


def lowest(levels) -> str:
    """The lowest of some levels ("" ones ignored), or ""."""
    rated = [lv for lv in levels if lv in ORDER]
    return min(rated, key=ORDER.index) if rated else ""


def shown(word: str, level: str, siblings=(), ai: str | None = None) -> tuple[str, str]:
    """(the level to show, where it comes from): "" its own CEFR level, "ai" the level Gemini gave it (scripts/fill_levels.py), "entry"
    another entry of the same word (`siblings` are their levels), "rank" how common the word is."""
    if level:
        return level, ""
    if ai in ORDER:
        return ai, "ai"
    other = lowest(siblings)
    if other:
        return other, "entry"
    return level_for_rank(vocab_test.rank_of(word)), "rank"
