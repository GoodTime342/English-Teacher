"""The vocabulary-size test, in two phases like the ones on Preply and testyourvocab.com.

Phase 1 shows a short list (PHASE1 words spread from the commonest to the rarest, a few made-up words among them) and the learner
ticks the words they know at least one meaning of. From the ticks we estimate where their knowledge fades out; phase 2 shows
PHASE2 words packed around that point, so the second estimate is much finer. The size is the rank of the word where the
knowledge fades (the number of unticked words before it equals the number of ticked words after it: the "midpoint" rule), lowered by
the share of made-up words they ticked. The server keeps nothing between the phases: the browser sends back which words were shown
and which were ticked, and the estimate is made again from that.
"""
import math
import random
from functools import lru_cache
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent.parent / "data"
PHASE1 = 40  # real words in phase 1 ...
FAKE1 = 5  # ... and made-up ones
PHASE2 = 105
FAKE2 = 15
FIRST_RANK = 100  # phase 1 starts after the very commonest words: everyone knows "the"
SPAN = (0.4, 2.6)  # phase 2 covers from 0.4 to 2.6 times the phase 1 estimate (in rank)
MIN_WINDOW = 1500  # but at least this many ranks wide, from the start of the list, for someone who knows very few words
TOO_MANY_FAKE = 0.4  # the share of made-up words ticked above which the answers say little
# The size (words known) where each CEFR level starts. Taken from the app's own CEFR-tagged words (CEFR-J for A1-B2, Octanove for C1-C2):
# a learner is placed at a level once they know about the commonest quarter of that level's words, that is the 25th percentile of those
# words' frequency ranks in word_rank.txt (A2 1,133, B1 2,410, B2 4,283, C1 7,101, C2 10,636), rounded. Compared with the sizes in the
# literature (Milton & Alexiou 2009; Nation's CEFR ranges: C1 about 5,000-6,000 and C2 7,000-9,000 word families) it is a middle road:
# those sources disagree with each other by up to a factor of two, and count words differently. See README, "Vocabulary-size test".
LEVEL_STARTS = (("A1", 0), ("A2", 1000), ("B1", 2500), ("B2", 4500), ("C1", 7000), ("C2", 10500))


@lru_cache(maxsize=1)
def ranked() -> tuple[str, ...]:
    """The headwords from the most to the least common; the rank of a word is its place here plus one."""
    path = DATA / "word_rank.txt"
    return tuple(w for w in path.read_text(encoding="utf-8").split() if w) if path.exists() else ()


@lru_cache(maxsize=1)
def _rank_of() -> dict[str, int]:
    return {w: i + 1 for i, w in enumerate(ranked())}


@lru_cache(maxsize=1)
def made_up() -> tuple[str, ...]:
    path = DATA / "fake_words.txt"
    return tuple(w for w in path.read_text(encoding="utf-8").split() if w) if path.exists() else ()


def rank_of(word: str) -> int | None:
    return _rank_of().get(word)


def level_of(size: int) -> str:
    level = LEVEL_STARTS[0][0]
    for name, start in LEVEL_STARTS:
        if size >= start:
            level = name
    return level


def _log_ranks(count: int, lo: int, hi: int, rng: random.Random) -> list[int]:
    """`count` ranks, one from each of `count` equal slices of [lo, hi] on a log scale."""
    a, b = math.log(lo), math.log(hi + 1)
    out = []
    for i in range(count):
        x = rng.uniform(a + (b - a) * i / count, a + (b - a) * (i + 1) / count)
        out.append(min(hi, max(lo, int(math.exp(x)))))
    return out


def _linear_ranks(count: int, lo: int, hi: int, rng: random.Random) -> list[int]:
    width = (hi - lo + 1) / count
    return [min(hi, int(lo + rng.uniform(i * width, (i + 1) * width))) for i in range(count)]


def _distinct_words(ranks: list[int], exclude: set[str]) -> list[str]:
    words = ranked()
    out: list[str] = []
    for r in ranks:
        i = min(r, len(words)) - 1
        # the word at the rank, or the nearest one not already taken
        for step in range(0, 50):
            for j in (i - step, i + step):
                if 0 <= j < len(words) and words[j] not in exclude and words[j] not in out:
                    out.append(words[j])
                    break
            else:
                continue
            break
    return out


def _mix(real: list[str], fake: int, rng: random.Random, taken: set[str]) -> list[dict]:
    """The real words in rank order with `fake` made-up ones slipped in at random places (the learner is not told which)."""
    pool = [w for w in made_up() if w not in taken]
    rng.shuffle(pool)
    items = [{"word": w, "fake": False} for w in real]
    for w in pool[:fake]:
        items.insert(rng.randint(0, len(items)), {"word": w, "fake": True})
    return items


def phase1(rng: random.Random | None = None) -> list[dict]:
    rng = rng or random.Random()
    n = len(ranked())
    real = _distinct_words(_log_ranks(PHASE1, FIRST_RANK, max(FIRST_RANK + PHASE1, n), rng), set())
    return _mix(real, FAKE1, rng, set())


def phase2(estimate: int, seen: set[str], rng: random.Random | None = None) -> list[dict]:
    """Words around `estimate`, none of those already shown. Sorted by rank, so the learner reads easy to hard in each column."""
    rng = rng or random.Random()
    n = len(ranked())
    lo, hi = max(1, int(estimate * SPAN[0])), min(n, int(estimate * SPAN[1]))
    if hi - lo < MIN_WINDOW:
        lo, hi = 1, min(n, MIN_WINDOW)
    lo = max(1, min(lo, hi - PHASE2))
    real = _distinct_words(_linear_ranks(PHASE2, lo, hi, rng), seen)
    return _mix(real, FAKE2, rng, seen)


def threshold(known: list[tuple[int, bool]]) -> tuple[int, int, int]:
    """(estimate, low, high) from (rank, ticked) pairs: the rank where the unticked words before it and the ticked words after it are
    fewest, and the range of ranks that fit nearly as well (a couple of answers worse)."""
    pts = sorted(known)
    if not pts:
        return 0, 0, 0
    miss = [0] * (len(pts) + 1)  # miss[k]: unticked among the first k, plus ticked among the rest
    after = sum(1 for _, ok in pts if ok)
    before = 0
    for k in range(len(pts) + 1):
        miss[k] = before + after
        if k < len(pts):
            if pts[k][1]:
                after -= 1
            else:
                before += 1
    best = min(miss)
    fits = [k for k, m in enumerate(miss) if m == best]
    near = [k for k, m in enumerate(miss) if m <= best + 2]

    def at(k: int) -> int:  # the rank the cut at k stands for: halfway between the words either side of it
        left = pts[k - 1][0] if k > 0 else 0
        right = pts[k][0] if k < len(pts) else pts[-1][0]
        return (left + right) // 2 if k < len(pts) else left

    mid = fits[len(fits) // 2]
    return at(mid), at(min(near)), at(max(near))


def estimate(answers: list[tuple[str, bool, bool]]) -> dict:
    """From (word, was it made up, was it ticked) for everything shown so far."""
    real = [(rank_of(w), ok) for w, fake, ok in answers if not fake and rank_of(w) is not None]
    fakes = [ok for _w, fake, ok in answers if fake]
    false_alarms = sum(1 for ok in fakes if ok) / len(fakes) if fakes else 0.0
    mid, lo, hi = threshold([(r, ok) for r, ok in real if r is not None])
    keep = max(0.0, 1 - false_alarms)  # ticking words that do not exist means some of the other ticks were guesses
    n = len(ranked())
    size, low, high = (min(round(v * keep), n) for v in (mid, lo, hi))
    low, high = min(low, size), max(high, size)
    # the middle of the range is not always the estimate: never let the range be narrower than +-8%
    low, high = min(low, int(size * 0.92)), max(high, min(n, int(size * 1.08)))
    return {
        "size": size,
        "low": low,
        "high": high,
        "level": level_of(size),
        "false_alarms": round(false_alarms, 2),
        "reliable": false_alarms <= TOO_MANY_FAKE and len(real) >= PHASE1,
        "capped": size >= n,
    }
