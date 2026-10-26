"""Spaced repetition over the API: the four grades, the six levels, the schedule overview."""
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.routers import vocab


@pytest.fixture()
def clock(monkeypatch):
    now = {"t": datetime(2026, 10, 30, 9, 0, tzinfo=timezone.utc)}
    monkeypatch.setattr(vocab, "_now", lambda: now["t"])
    return now


def card(client):
    return client.get("/api/vocab/review").json()[0]


def enough_words(client, count=6):
    """The seed has few words: add some at the learner's level, as their starter list."""
    level = client.get("/api/users/me").json()["level"]
    with SessionLocal() as db:
        for i in range(count):
            db.add(VocabWord(word=f"srsword{chr(97 + i)}", pos="noun", level=level, definition="d", example="e"))
        db.commit()
    return client.get("/api/vocab").json()["words"]


def review(client, wid, grade):
    return client.post(f"/api/vocab/{wid}/review", json={"grade": grade})


def due(w):
    return datetime.fromisoformat(w["due_at"])


def test_a_new_word_starts_at_level_zero_and_each_success_moves_it_up_with_a_longer_wait(client, clock):
    w = card(client)
    assert w["srs_level"] == 0 and w["lapses"] == 0
    steps = [(1, timedelta(hours=2)), (2, timedelta(days=1)), (3, timedelta(days=2)), (4, timedelta(days=3)), (5, timedelta(days=5)), (6, timedelta(days=8))]
    for level, wait in steps:
        r = review(client, w["id"], "good").json()
        assert r["srs_level"] == level and due(r) - clock["t"] == wait
        assert r["status"] == ("learned" if level >= 3 else "due_soon")  # basic recall counts as learned
        clock["t"] = due(r)  # the day it comes due, it is remembered again
    assert review(client, w["id"], "good").json()["srs_level"] == 6  # the top level stays


def test_forgetting_drops_two_levels_and_brings_the_word_back_in_ten_minutes(client, clock):
    w = card(client)
    for _ in range(5):
        review(client, w["id"], "good")
    r = review(client, w["id"], "again").json()
    assert r["srs_level"] == 3 and r["lapses"] == 1 and due(r) - clock["t"] == timedelta(minutes=10)
    assert client.get("/api/vocab").json()["words"][0]["status"] in ("due_now", "learned", "due_soon")
    clock["t"] += timedelta(minutes=11)
    assert w["id"] in [x["id"] for x in client.get("/api/vocab/review").json()]  # due again
    assert review(client, w["id"], "good").json()["srs_level"] == 4


def test_hard_stays_and_easy_skips_a_level(client, clock):
    w = card(client)
    assert review(client, w["id"], "hard").json()["srs_level"] == 1
    assert review(client, w["id"], "easy").json()["srs_level"] == 3
    assert review(client, w["id"], "hard").json()["srs_level"] == 3
    assert review(client, w["id"], "bogus").status_code == 422


def test_a_word_often_forgotten_waits_less(client, clock):
    w = card(client)
    for _ in range(4):
        review(client, w["id"], "good")
    review(client, w["id"], "again")  # level 2, one lapse
    review(client, w["id"], "good")  # level 3 with a lapse: 2 days cut by 10%
    r = review(client, w["id"], "good").json()  # level 4: 3 days cut by 10%
    assert r["srs_level"] == 4 and due(r) - clock["t"] == timedelta(days=3) * 0.9


def test_the_schedule_counts_the_words_by_level_and_forecasts_the_week(client, clock):
    me = enough_words(client)
    ids = [w["id"] for w in me][:4]
    review(client, ids[0], "good")  # level 1, due in 2 hours (today)
    review(client, ids[1], "easy")  # level 2, due tomorrow
    for _ in range(3):
        review(client, ids[2], "good")  # level 3, due in 2 days
    s = client.get("/api/vocab/schedule").json()
    by = {x["level"]: x["count"] for x in s["levels"]}
    assert (by[1], by[2], by[3]) == (1, 1, 1) and sum(by.values()) + s["new"] == s["total"] == len(me)
    assert [x["wait_hours"] for x in s["levels"]] == [2, 24, 48, 72, 120, 192]
    assert s["new"] == len(me) - 3 and s["due_now"] == len(me) - 3 and s["learned"] == 1
    f = {x["date"]: x["count"] for x in s["forecast"]}
    today = clock["t"].date()
    assert len(f) == 7 and f[today.isoformat()] == 1 and f[(today + timedelta(days=1)).isoformat()] == 1 and f[(today + timedelta(days=2)).isoformat()] == 1
    assert datetime.fromisoformat(s["next_due_at"]) == clock["t"] + timedelta(hours=2)


def test_the_schedule_of_an_empty_list_and_of_each_learner(client, clock):
    client.headers["X-Device-Id"] = "second-learner-0002"
    s = client.get("/api/vocab/schedule").json()
    assert s["levels"][0]["count"] == 0 and s["learned"] == 0 and all(x["count"] == 0 for x in s["levels"])
    first = card(client)
    review(client, first["id"], "good")
    client.headers["X-Device-Id"] = "test-device-0001"
    assert all(x["count"] == 0 for x in client.get("/api/vocab/schedule").json()["levels"])  # the other learner's review is theirs


def test_a_word_that_is_due_comes_back_whatever_its_level(client, clock):
    w = card(client)
    for _ in range(4):
        review(client, w["id"], "good")
    now = client.get("/api/vocab").json()
    mine = next(x for x in now["words"] if x["id"] == w["id"])
    assert mine["srs_level"] == 4 and mine["status"] == "learned"  # remembered, waiting
    clock["t"] += timedelta(days=4)
    later = client.get("/api/vocab").json()
    mine = next(x for x in later["words"] if x["id"] == w["id"])
    assert mine["status"] == "due_now" and later["due_now"] >= now["due_now"] + 1  # its turn: it is in the flashcards again
    assert later["learned"] == now["learned"]  # and it still counts as learned
