from sqlalchemy import select
import uuid
from datetime import date, timedelta

from app.db import SessionLocal
from app.models import DailyActivity, VocabWord
from app.services import clock
from app.services.activity import current_streak, longest_streak
from app.services.badges import BADGES

CLEAN = [
    {"role": "assistant", "text": "Welcome! What can I get you?"},
    {"role": "user", "text": "I would like a coffee to go."},
    {"role": "assistant", "text": "Sure."},
    {"role": "user", "text": "Could I have a refill and a receipt please?"},
]  # all four cafe target words, no corrections: scores 92


def today() -> date:
    return clock.today()  # the app's day, as the streak counts it


def add_days(client, offsets_seconds: dict[int, int]) -> None:
    """Give the current learner practice time `offset` days ago (0 = today)."""
    uid = uuid.UUID(client.get("/api/users/me").json()["id"])
    with SessionLocal() as db:
        for offset, seconds in offsets_seconds.items():
            db.add(DailyActivity(user_id=uid, day=today() - timedelta(days=offset), seconds=seconds))
        db.commit()


def badges(client) -> dict:
    return {b["id"]: b for b in client.get("/api/achievements").json()["badges"]}


def test_streak_maths():
    d = date(2026, 10, 25)
    run = {d - timedelta(days=i) for i in range(3)}  # 23rd, 24th, 25th
    assert current_streak(run, d) == 3
    assert current_streak(run, d + timedelta(days=1)) == 3  # nothing yet today: the streak ends yesterday
    assert current_streak(run, d + timedelta(days=2)) == 0  # a missed day breaks it
    assert current_streak(set(), d) == 0
    assert longest_streak(set()) == 0
    assert longest_streak({d}) == 1
    gap = run | {d - timedelta(days=10 + i) for i in range(5)}
    assert longest_streak(gap) == 5 and current_streak(gap, d) == 3


def test_a_new_learner_has_nothing_yet(client):
    r = client.get("/api/achievements").json()
    assert r["xp"] == 0 and r["streak"] == {"current": 0, "longest": 0} and r["new_badges"] == []
    assert len(r["calendar"]) == 84
    assert r["calendar"][-1]["date"] == today().isoformat()
    assert r["calendar"][0]["date"] == (today() - timedelta(days=83)).isoformat()
    assert all(c["minutes"] == 0 for c in r["calendar"])
    assert len(r["badges"]) == len(BADGES) and not any(b["earned"] for b in r["badges"])
    assert all(b["progress"] == 0 for b in r["badges"])


def test_a_session_earns_xp_a_first_badge_and_shows_in_the_calendar(client):
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    done = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CLEAN, "seconds": 125}).json()
    assert "first_session" in done["new_badges"]

    r = client.get("/api/achievements").json()
    assert r["xp"] == 2 * 2 + 20  # two whole minutes spoken, one session
    assert r["totals"]["sessions"] == 1 and r["totals"]["minutes"] == 2
    assert r["calendar"][-1]["minutes"] == 2.1  # 125 seconds
    assert r["streak"] == {"current": 1, "longest": 1}  # more than one minute counts as a practice day
    b = {x["id"]: x for x in r["badges"]}
    assert b["first_session"]["earned"] and b["first_session"]["earned_at"]
    assert b["sessions_10"]["progress"] == 1 and not b["sessions_10"]["earned"]
    assert r["new_badges"] == []  # already shown with the session

    # retrying the same request does not award anything twice
    again = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": [], "seconds": 1}).json()
    assert again["new_badges"] == []
    assert client.get("/api/achievements").json()["xp"] == 24


def test_a_high_scoring_session_earns_the_score_badge_and_a_weak_one_does_not(client):
    weak = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    client.post(f"/api/sessions/{weak['id']}/complete", json={"messages": [{"role": "user", "text": "hello"}], "seconds": 10})
    assert not badges(client)["high_score"]["earned"]
    strong = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    done = client.post(f"/api/sessions/{strong['id']}/complete", json={"messages": CLEAN, "seconds": 60}).json()
    assert done["score"] >= 90 and "high_score" in done["new_badges"]


def test_streak_badges_are_earned_once_and_survive_a_broken_streak(client):
    add_days(client, {i: 90 for i in range(7)})  # the last seven days, a minute and a half each
    r = client.get("/api/achievements").json()
    assert r["streak"] == {"current": 7, "longest": 7}
    assert set(r["new_badges"]) >= {"streak_3", "streak_7"} and "streak_30" not in r["new_badges"]
    assert client.get("/api/achievements").json()["new_badges"] == []  # not announced a second time
    assert badges(client)["streak_30"]["progress"] == 7

    # a different learner with a gap in the past still has the longest streak, but not a current one
    client.headers["X-Device-Id"] = "another-device-02"
    add_days(client, {0: 120, 12: 90, 13: 90, 14: 90, 15: 90, 16: 90, 17: 90, 18: 90})
    r2 = client.get("/api/achievements").json()
    assert r2["streak"] == {"current": 1, "longest": 7}
    assert "streak_7" in r2["new_badges"]
    # and each learner's badges are their own
    client.headers["X-Device-Id"] = "test-device-0001"
    assert badges(client)["streak_7"]["earned"]


def test_a_day_under_a_minute_does_not_count_toward_a_streak(client):
    add_days(client, {0: 59, 1: 59, 2: 59})
    r = client.get("/api/achievements").json()
    assert r["streak"] == {"current": 0, "longest": 0}
    assert r["calendar"][-1]["minutes"] == 1.0  # the time still shows in the calendar


def test_minutes_badge_counts_all_the_time_spoken(client):
    add_days(client, {5: 20 * 60, 4: 12 * 60})  # 32 minutes over two days
    r = client.get("/api/achievements").json()
    assert "minutes_30" in r["new_badges"] and "minutes_120" not in r["new_badges"]
    assert r["xp"] == 32 * 2


def test_words_badge_counts_learned_words_and_is_kept(client):
    with SessionLocal() as db:
        db.add_all([VocabWord(word=f"testword{i}", pos="noun", level="B1", definition="d", example="e") for i in range(12)])
        db.commit()
    with SessionLocal() as db:
        ids = [i for (i,) in db.execute(select(VocabWord.id).where(VocabWord.word.like("testword%")).order_by(VocabWord.id)).all()][:10]
    assert len(ids) == 10
    for wid in ids:  # the learner puts them on their list (the starter words are a written list, not these)
        assert client.post(f"/api/vocab/dictionary/{wid}").status_code == 200
    for wid in ids:
        for _ in range(3):  # three good reviews in a row counts as learned
            client.post(f"/api/vocab/{wid}/review", json={"grade": "good"})
    r = client.get("/api/achievements").json()
    assert "words_10" in r["new_badges"] and r["totals"]["words_learned"] == 10

    for wid in ids:  # forgetting every word does not take the badge away
        client.post(f"/api/vocab/{wid}/review", json={"grade": "again"})
    after = client.get("/api/achievements").json()
    assert after["totals"]["words_learned"] == 0
    assert {b["id"]: b for b in after["badges"]}["words_10"]["earned"] is True


def test_every_badge_has_a_positive_target_and_a_known_metric(client):
    stats = client.get("/api/achievements").json()["totals"]
    assert len({b.id for b in BADGES}) == len(BADGES)
    for b in BADGES:
        assert b.target > 0
        assert b.metric in {"sessions", "best_score", "minutes", "longest_streak", "current_streak", "words_learned", "xp", "duel_wins", "duel_win_streak", "duel_best_right", "friends"}
    assert set(stats) == {"sessions", "minutes", "words_learned", "best_score"}
