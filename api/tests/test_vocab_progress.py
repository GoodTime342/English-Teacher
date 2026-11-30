"""Today's word reviews against the daily goal, and the streak of days that reached it."""
from datetime import date, datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import DailyActivity, User, VocabWord
from app.routers import vocab
from app.services import activity

GOAL = activity.REVIEW_TARGET
TODAY = date(2026, 10, 25)


def user_with(db, days: dict[date, int]) -> User:
    u = User(device_id="progress-test-1", name="n")
    db.add(u)
    db.commit()
    for d, n in days.items():
        db.add(DailyActivity(user_id=u.id, day=d, seconds=0, reviews=n))
    db.commit()
    return u


def progress(days, today=TODAY):
    with SessionLocal() as db:
        return activity.vocab_progress(db, user_with(db, days), today)


def test_a_learner_with_no_reviews_has_nothing(client):
    p = progress({})
    assert (p["goal"], p["today"], p["done"], p["streak"], p["longest"], p["at_risk"]) == (GOAL, 0, False, 0, 0, False)
    assert [d["reviews"] for d in p["week"]] == [0] * 7 and not any(d["met"] for d in p["week"])


def test_the_streak_counts_days_that_reached_the_goal_including_today(client):
    d = lambda n: TODAY - timedelta(days=n)
    p = progress({TODAY: GOAL, d(1): GOAL + 3, d(2): GOAL})
    assert p["streak"] == 3 and p["done"] is True and p["at_risk"] is False and p["today"] == GOAL


def test_a_day_that_falls_short_does_not_count(client):
    d = lambda n: TODAY - timedelta(days=n)
    p = progress({TODAY: GOAL, d(1): GOAL - 1, d(2): GOAL, d(3): GOAL})
    assert p["streak"] == 1 and p["longest"] == 2  # yesterday fell one short: the run before it is the longest


def test_today_not_finished_keeps_the_streak_alive_until_tonight(client):
    d = lambda n: TODAY - timedelta(days=n)
    p = progress({d(1): GOAL, d(2): GOAL, TODAY: 2})
    assert p["streak"] == 2 and p["done"] is False and p["at_risk"] is True and p["today"] == 2


def test_a_missed_day_ends_the_streak(client):
    d = lambda n: TODAY - timedelta(days=n)
    p = progress({d(2): GOAL, d(3): GOAL, d(4): GOAL})  # nothing yesterday or today
    assert p["streak"] == 0 and p["at_risk"] is False and p["longest"] == 3


def test_the_week_lists_seven_days_ending_today(client):
    d = lambda n: TODAY - timedelta(days=n)
    p = progress({TODAY: 7, d(1): 1, d(6): GOAL, d(7): GOAL})
    week = p["week"]
    assert [x["date"] for x in week] == [d(i).isoformat() for i in range(6, -1, -1)]
    assert [x["reviews"] for x in week] == [GOAL, 0, 0, 0, 0, 1, 7]
    assert [x["met"] for x in week] == [True, False, False, False, False, False, True]  # a day with 1 review is not met
    assert week[-1]["day"] == TODAY.strftime("%a")


# ---- through the API ----

@pytest.fixture()
def clock(monkeypatch):
    """Control what time the API thinks it is."""
    # today (09:00 UTC), not a fixed date: the dashboard reads the real date, so a fixed one stops agreeing with it the next day
    now = {"t": datetime.now(timezone.utc).replace(hour=9, minute=0, second=0, microsecond=0)}
    monkeypatch.setattr(vocab, "_now", lambda: now["t"])
    return now


def words_to_review(client, count=8):
    """Enough shared words at the learner's level to reach the goal (the seed has only a few), enrolled as the starter list."""
    level = client.get("/api/users/me").json()["level"]
    with SessionLocal() as db:
        for i in range(count):
            db.add(VocabWord(word=f"reviewword{chr(97 + i)}", pos="noun", level=level, definition="d", example="e"))
        db.commit()
    return sorted(w["id"] for w in client.get("/api/vocab").json()["words"])


def review(client, ids, n, start=0):
    for wid in ids[start:start + n]:
        assert client.post(f"/api/vocab/{wid}/review", json={"grade": "good"}).status_code == 200


def prog(client):
    r = client.get("/api/vocab/progress")
    assert r.status_code == 200
    return r.json()


def test_reviewing_words_counts_toward_today_and_reaching_the_goal_starts_a_streak(client, clock):
    ids = words_to_review(client)
    assert prog(client)["today"] == 0
    review(client, ids, GOAL - 1)
    p = prog(client)
    assert (p["today"], p["done"], p["streak"]) == (GOAL - 1, False, 0)
    review(client, ids, 1, start=GOAL - 1)
    p = prog(client)
    assert (p["today"], p["done"], p["streak"], p["longest"]) == (GOAL, True, 1, 1)


def test_a_word_counts_once_a_day_however_often_it_is_reviewed(client, clock):
    first = words_to_review(client)[0]
    for _ in range(4):
        client.post(f"/api/vocab/{first}/review", json={"grade": "again"})
    assert prog(client)["today"] == 1


def test_the_streak_builds_over_days_and_a_missed_day_breaks_it(client, clock):
    ids = words_to_review(client)
    review(client, ids, GOAL)
    clock["t"] += timedelta(days=1)
    review(client, ids, GOAL)  # the same words again on day two: each counts again, being a new day
    p = prog(client)
    assert (p["streak"], p["today"], p["done"]) == (2, GOAL, True)
    clock["t"] += timedelta(days=1)  # day three, nothing yet
    p = prog(client)
    assert (p["streak"], p["today"], p["at_risk"]) == (2, 0, True)
    clock["t"] += timedelta(days=1)  # day four: day three was missed
    p = prog(client)
    assert (p["streak"], p["at_risk"], p["longest"]) == (0, False, 2)


def test_the_home_pages_review_goal_agrees_with_the_streak(client, clock):
    ids = words_to_review(client)
    review(client, ids, 3)
    daily = {d["key"]: d for d in client.get("/api/dashboard").json()["daily"]}
    assert daily["review"]["value"] == prog(client)["today"] == 3 and daily["review"]["target"] == prog(client)["goal"]


def test_each_learner_has_their_own_streak(client, clock):
    ids = words_to_review(client)
    review(client, ids, GOAL)
    client.headers["X-Device-Id"] = "test-device-0002"
    assert prog(client)["today"] == 0 and prog(client)["streak"] == 0


def test_progress_needs_a_learner(client):
    client.headers.pop("X-Device-Id")
    assert client.get("/api/vocab/progress").status_code == 401
