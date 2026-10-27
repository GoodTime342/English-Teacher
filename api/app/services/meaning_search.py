"""Finding English words from a Vietnamese word or phrase: the dictionary search when what was typed is Vietnamese.

The shared dictionary keeps a Vietnamese meaning for most entries (`definition_vi`, the meanings joined with "; "). A search that matches
inside those meanings gives the English words, best match first: a word whose meaning is exactly what was typed ("xe hơi" -> car),
then one whose meaning starts with it, then one that has it as a whole word in a meaning, then any that contains it; within a kind the
easier (CEFR) and more common words come first.
"""
import re

from . import senses, vocab_test
from .word_level import ORDER

CANDIDATES = 800  # the most entries read from the database for one search; the words are ranked from these


def is_vietnamese(text: str) -> bool:
    """Does the text have a letter that English does not use (an accented Vietnamese letter, đ)?"""
    return any(c.isalpha() and not c.isascii() for c in text)


def kind(definition_vi: str | None, q: str) -> int | None:
    """How well the meanings of an entry match `q` (lower case): 0 a meaning is exactly it, 1 a meaning starts with it, 2 it is a whole
    word or phrase in a meaning, 3 it is somewhere in the text; None when it is not in it at all."""
    best = None
    whole = re.compile(rf"(?<!\w){re.escape(q)}(?!\w)")
    for sense in senses.split((definition_vi or "").lower()):
        if sense == q:
            return 0
        if sense.startswith(q):
            rank = 1
        elif whole.search(sense):
            rank = 2
        elif q in sense:
            rank = 3
        else:
            continue
        best = rank if best is None else min(best, rank)
    if best is None and q in (definition_vi or "").lower():
        best = 3  # spread over the joining of two meanings
    return best


def order(entries: list[tuple[str, str, str | None]], q: str) -> list[str]:
    """The words, best first, from (word, level, definition_vi) entries: a word counts by the best of its entries."""
    best: dict[str, tuple] = {}
    for word, level, vi in entries:
        k = kind(vi, q)
        if k is None:
            continue
        rated = ORDER.index(level) if level in ORDER else len(ORDER)  # no CEFR level sorts last
        key = (k, rated, vocab_test.rank_of(word) or 10**9, word)
        if word not in best or key < best[word]:
            best[word] = key
    return [w for w, _k in sorted(best.items(), key=lambda x: x[1])]
