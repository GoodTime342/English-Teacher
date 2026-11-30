"""Giving the shared words a picture without anybody choosing: search, score, download, shrink, keep.

For each word of the shared list that has no picture (most useful ones first) it searches for the word, scores the results
(services/picture_pick.py) and uses the best one that is good enough and that downloads. A word with no good match is left without a picture and not tried again for 90 days. Run by hand or on a
schedule with `python -m scripts.fill_images`.
"""
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, select

from ..models import UserVocab, VocabWord
from . import image_fetch
from .image_search import SearchError
from .picture_pick import MIN_AUTO_SCORE, eligible, eligible_loose, is_concrete, rank, wordnet_ready
from .storage import new_shared_key

PARTS_OF_SPEECH = ("noun",)  # only nouns for things (see picture_pick.is_concrete): a photo search for a verb or an idea finds anything
RETRY_AFTER = timedelta(days=90)
LENIENT_RETRY_AFTER = timedelta(minutes=10)  # a learner's own run tries again what an earlier run left, but not what it has just tried
TRIES_PER_WORD = 4  # how many of the good results to try downloading
SEARCH_SIZE = 20
MAX_SEARCH_FAILURES = 5  # in a row: something is wrong (no network, the service is down), so stop


class WordNetMissing(Exception):
    """Only things you can photograph were asked for, and WordNet (which tells them apart) could not be loaded or downloaded."""


@dataclass
class Report:
    filled: list[str] = field(default_factory=list)
    no_match: list[str] = field(default_factory=list)
    unusable: list[str] = field(default_factory=list)  # good results, but none could be downloaded
    stopped: str = ""  # why it stopped early: quota, failures or limit
    remaining: int = 0  # words still waiting for a picture
    abstract: int = 0  # words passed over because they are not things you can photograph


def pending(db, now: datetime, listed_only: bool = False, word: str | None = None, user_id=None, lenient: bool = False):
    """The shared words to give a picture, in the order to do them: words some learner has first, then the easy levels. `lenient` (a learner
    pressing the button) takes every part of speech and tries again what an earlier run left without a picture."""
    q = select(VocabWord).where(
        VocabWord.user_id.is_(None), VocabWord.level != "", VocabWord.image_key.is_(None), VocabWord.image_url.is_(None),
        (VocabWord.image_tried_at.is_(None)) | (VocabWord.image_tried_at < now - (LENIENT_RETRY_AFTER if lenient else RETRY_AFTER)),
    )
    if not lenient:
        q = q.where(VocabWord.pos.in_(PARTS_OF_SPEECH))
    listed = exists().where(UserVocab.word_id == VocabWord.id)
    if user_id is not None:  # only the words on this learner's own list
        q = q.where(exists().where(UserVocab.word_id == VocabWord.id, UserVocab.user_id == user_id))
    elif listed_only:
        q = q.where(listed)
    if word:
        q = q.where(VocabWord.word == word.lower())
    return q.order_by(listed.desc(), VocabWord.level, VocabWord.word, VocabWord.id)


def fill(db, provider, storage, *, limit: int, pause: float = 3.2, listed_only: bool = False, word: str | None = None, dry_run: bool = False, user_id=None, concrete_only: bool = True, on_progress=None,
         allow_private: bool = False, lenient: bool = False, log=print, sleep=time.sleep, now: datetime | None = None) -> Report:
    """Fill up to `limit` words. `pause` seconds between searches keeps under Openverse's 20 a minute."""
    if concrete_only and not wordnet_ready():
        raise WordNetMissing()
    now = now or datetime.now(timezone.utc)
    report = Report()
    todo = db.scalars(pending(db, now, listed_only, word, user_id, lenient)).all()
    words = [w for w in todo if not concrete_only or is_concrete(w.word, w.pos)]
    report.abstract = len(todo) - len(words)
    failures = 0
    searched = 0
    for row in words:
        if on_progress:
            on_progress(report, searched)  # the words dealt with so far
        if searched >= limit:
            report.stopped = "limit"
            break
        if searched:
            sleep(pause)
        label = f"{row.word} ({row.pos})"
        try:
            try:
                found = provider.search(row.word, SEARCH_SIZE, safe_licenses=True)  # the word alone: adding its meaning leaves almost nothing
            except SearchError as e:
                if e.code != "search_failed":
                    raise
                sleep(pause)
                found = provider.search(row.word, SEARCH_SIZE, safe_licenses=True)  # a slow or dropped answer: once more before giving up on it
        except SearchError as e:
            if e.code == "search_quota":
                report.stopped = "quota"
                log(f"stop: the search allowance is used up for now ({label} and the rest wait for the next run)")
                break
            failures += 1
            log(f"search failed for {label} ({e.code})")
            if failures >= MAX_SEARCH_FAILURES:
                report.stopped = "failures"
                log(f"stop: {failures} searches in a row failed")
                break
            continue
        failures = 0
        searched += 1
        ranked = rank(found, row.word, row.definition)
        good = [(s, c) for s, c in ranked if (eligible_loose(c) if lenient else eligible(c, s, row.word, row.definition))]
        if not good:
            best = ranked[0][0] if ranked else None
            log(f"no good match: {label} (best score {best}, needs {MIN_AUTO_SCORE})")
            report.no_match.append(label)
            if not dry_run:
                row.image_tried_at = now
                db.commit()
            continue
        if dry_run:
            s, c = good[0]
            log(f"would use: {label} <- {c.credit} (score {s})")
            report.filled.append(label)
            continue
        done = False
        for s, c in good[:TRIES_PER_WORD]:
            try:
                webp = image_fetch.to_webp(image_fetch.download(c.url, allow_private=allow_private))
            except image_fetch.FetchError:
                continue
            key = new_shared_key()
            storage.put(key, webp, "image/webp")
            row.image_key, row.image_credit, row.image_tried_at = key, c.credit[:400], None
            db.commit()
            log(f"filled: {label} <- {c.credit} (score {s})")
            report.filled.append(label)
            done = True
            break
        if not done:
            log(f"could not download any good result for {label}")
            report.unusable.append(label)
            row.image_tried_at = now
            db.commit()
    if on_progress:
        on_progress(report, searched)
    report.remaining = len([w for w in db.scalars(pending(db, now, listed_only, word, user_id, lenient)).all() if not concrete_only or is_concrete(w.word, w.pos)])
    return report
