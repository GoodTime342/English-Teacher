"""The separate meanings of a word's Vietnamese meaning (the dictionary joins them with "; ") and the learner's choice among them.

A learner can add a whole entry (a word in one part of speech) or only the meanings they do not know yet; `UserVocab.senses` holds the
numbers of the meanings they kept (None: all of them). What they review is only what they added.
"""


def split(vi: str | None) -> list[str]:
    """The meanings, in order."""
    return [p.strip() for p in (vi or "").split(";") if p.strip()]


def chosen(vi: str | None, picked: list | None) -> str | None:
    """The Vietnamese meaning as the learner added it: all of it, or only the meanings they picked (joined again)."""
    if not vi or picked is None:
        return vi
    parts = split(vi)
    keep = [parts[i] for i in sorted({i for i in picked if isinstance(i, int)}) if 0 <= i < len(parts)]
    return "; ".join(keep) if keep else vi  # a choice that matches nothing (the text changed) shows it all


def pick(wanted: list | None, total: int) -> list | None:
    """The meanings to keep as a stored choice: None (all) when none were named, when the word has one meaning or fewer, or when all
    of them were; else the numbers, in order and without repeats."""
    if wanted is None or total <= 1:
        return None
    chosen_ = sorted({i for i in wanted if isinstance(i, int) and 0 <= i < total})
    return None if not chosen_ or len(chosen_) >= total else chosen_
