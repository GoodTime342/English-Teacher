import random
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.models import Duel, VocabWord, XpEvent
from app.services import duel as duels, xp


def device(name: str) -> TestClient:
    c = TestClient(app)
    c.headers["X-Device-Id"] = name
    c.patch("/api/users/me", json={"name": name.split("-")[0].title()})
    return c


def words(n=30, level="A2"):
    with SessionLocal() as db:
        db.add_all([VocabWord(word=f"zz{level.lower()}word{i}", pos="noun", level=level, definition=f"meaning {i}", definition_vi=f"nghĩa {i}", example="e") for i in range(n)])
        db.commit()


def befriend(a: TestClient, b: TestClient):
    code = b.get("/api/arena").json()["code"]
    assert a.post("/api/arena/friends", json={"code": code}).json()["status"] == "sent"
    req = b.get("/api/arena").json()["requests_in"][0]
    assert b.post(f"/api/arena/friends/{req['friendship']}/accept").json()["ok"]


class Clock:
    def __init__(self, monkeypatch):
        self.t = datetime(2026, 11, 3, 9, 0, tzinfo=timezone.utc)
        monkeypatch.setattr(duels, "now", lambda: self.t)

    def tick(self, seconds: float):
        self.t += timedelta(seconds=seconds)


def answers_of(duel_id: int) -> list[int]:
    with SessionLocal() as db:
        return [q["answer"] for q in db.get(Duel, duel_id).questions]


def play(c: TestClient, duel_id: int, clock: Clock, right: int, seconds: float = 3) -> dict:
    """Answer the ten questions: the first `right` correctly, each after `seconds`."""
    key = answers_of(duel_id)
    last = {}
    for i in range(len(key)):
        q = c.post(f"/api/arena/duels/{duel_id}/next").json()["question"]
        assert q["index"] == i and "answer" not in q and len(q["options"]) == 4
        assert ("say" in q) == (q["kind"] == "listen") and ("prompt" in q) != (q["kind"] == "listen")
        clock.tick(seconds)
        last = c.post(f"/api/arena/duels/{duel_id}/answer", json={"index": i, "choice": key[i] if i < right else (key[i] + 1) % 4}).json()
    return last


@pytest.fixture()
def two(client):
    words()
    a, b = device("an-device-0001"), device("binh-device-0002")
    return a, b


def test_friend_requests_by_code(two):
    a, b = two
    code = b.get("/api/arena").json()["code"]
    assert len(code) == 6 and code == b.get("/api/arena").json()["code"]  # made once, then kept
    assert a.post("/api/arena/friends", json={"code": "NOPE99"}).json()["detail"] == "code_unknown"
    assert a.post("/api/arena/friends", json={"code": a.get("/api/arena").json()["code"]}).json()["detail"] == "own_code"
    assert a.post("/api/arena/friends", json={"code": code.lower()}).json()["status"] == "sent"  # the case does not matter
    assert a.post("/api/arena/friends", json={"code": code}).json()["detail"] == "already_sent"
    assert a.get("/api/arena").json()["requests_out"][0]["name"] == "Binh"
    assert b.get("/api/arena/inbox").json()["requests"][0]["name"] == "An"
    inbox = b.get("/api/arena").json()
    assert inbox["requests_in"][0]["name"] == "An" and inbox["friends"] == []
    assert "email" not in inbox["requests_in"][0]
    # the other side typing my code accepts my request
    assert b.post("/api/arena/friends", json={"code": a.get("/api/arena").json()["code"]}).json()["status"] == "accepted"
    assert [f["name"] for f in a.get("/api/arena").json()["friends"]] == ["Binh"]
    assert b.post("/api/arena/friends", json={"code": a.get("/api/arena").json()["code"]}).json()["detail"] == "already_friends"
    # a new code: the old one stops working
    old = b.get("/api/arena").json()["code"]
    new = b.post("/api/arena/code").json()["code"]
    assert new != old and device("chi-device-0003").post("/api/arena/friends", json={"code": old}).status_code == 404
    # unfriend
    fid = a.get("/api/arena").json()["friends"][0]["friendship"]
    assert a.delete(f"/api/arena/friends/{fid}").json()["ok"] and b.get("/api/arena").json()["friends"] == []


def test_a_duel_from_challenge_to_result(two, monkeypatch):
    a, b = two
    clock = Clock(monkeypatch)
    befriend(a, b)
    friend = a.get("/api/arena").json()["friends"][0]["id"]
    d = a.post("/api/arena/duels", json={"friend_id": friend, "source": "A2"}).json()
    assert d["status"] == "draft" and d["mine"]
    assert b.get("/api/arena").json()["duels"] == []  # not shown to the opponent before the challenger has played
    assert b.post(f"/api/arena/duels/{d['id']}/next").status_code == 404
    last = play(a, d["id"], clock, right=7, seconds=3)
    assert last["done"] and last["duel"]["status"] == "waiting" and last["duel"]["my_score"] == last["score"]
    assert last["score"] == 7 * (100 + round(50 * (1 - 3 / 15)))
    assert b.get("/api/arena/inbox").json()["to_play"] == [{"id": d["id"], "name": "An"}]
    seen = b.get("/api/arena").json()["duels"][0]
    assert seen["status"] == "waiting" and not seen["mine"] and seen["their_score"] is None  # not before I have played
    assert a.post(f"/api/arena/duels/{d['id']}/next").json()["detail"] == "not_your_turn"
    last = play(b, d["id"], clock, right=9, seconds=6)
    assert last["duel"]["status"] == "done" and last["duel"]["result"] == "win"
    assert last["duel"]["their_score"] == 7 * 140 and len(last["duel"]["questions"]) == 10 and "answer" in last["duel"]["questions"][0]
    assert a.get("/api/arena/inbox").json()["results"] == [{"id": d["id"], "name": "Binh", "result": "loss"}]
    mine = a.get(f"/api/arena/duels/{d['id']}").json()
    assert mine["result"] == "loss" and len(mine["their_answers"]) == 10
    assert a.get("/api/arena").json()["me"]["record"] == {"wins": 0, "losses": 1, "draws": 0}
    with SessionLocal() as db:
        kinds = sorted((e.kind, e.amount) for e in db.query(XpEvent).all())
    assert kinds == [("duel", 10), ("duel", 10), ("win", 15)]
    badges = {x["id"]: x["earned"] for x in b.get("/api/achievements").json()["badges"]}
    assert badges["duel_first_win"] and not badges["duel_perfect"]


def test_the_server_keeps_time(two, monkeypatch):
    a, b = two
    clock = Clock(monkeypatch)
    words(level="B1")
    befriend(a, b)
    d = a.post("/api/arena/duels", json={"friend_id": a.get("/api/arena").json()["friends"][0]["id"]}).json()
    assert d["source"] == "B1"  # neither took the placement test: the lower of the two levels (both B1)
    key = answers_of(d["id"])
    a.post(f"/api/arena/duels/{d['id']}/next")
    clock.tick(10)
    again = a.post(f"/api/arena/duels/{d['id']}/next").json()["question"]  # a reload: the same question, the clock still running
    assert again["index"] == 0 and 4000 <= again["ms_left"] <= 5000
    clock.tick(4)
    r = a.post(f"/api/arena/duels/{d['id']}/answer", json={"index": 0, "choice": key[0]}).json()
    assert r["correct"] and r["points"] == 100 + round(50 * (1 / 15))
    a.post(f"/api/arena/duels/{d['id']}/next")
    clock.tick(17)  # past the time and the grace
    r = a.post(f"/api/arena/duels/{d['id']}/answer", json={"index": 1, "choice": key[1]}).json()
    assert not r["correct"] and r["points"] == 0
    assert a.post(f"/api/arena/duels/{d['id']}/answer", json={"index": 5, "choice": 0}).json()["detail"] == "wrong_question"
    # a question left open past its time is counted as unanswered when the next is asked for
    a.post(f"/api/arena/duels/{d['id']}/next")
    clock.tick(20)
    assert a.post(f"/api/arena/duels/{d['id']}/next").json()["question"]["index"] == 3


def test_duels_need_friends_and_words_and_expire(two, monkeypatch):
    a, b = two
    clock = Clock(monkeypatch)
    bid = b.get("/api/users/me").json()["id"]
    assert a.post("/api/arena/duels", json={"friend_id": bid}).json()["detail"] == "not_friends"
    befriend(a, b)
    assert a.post("/api/arena/duels", json={"friend_id": bid, "source": "C2"}).json()["detail"] == "source_too_small"
    assert a.post("/api/arena/duels", json={"friend_id": bid, "source": "nope"}).json()["detail"] == "source_unknown"
    d = a.post("/api/arena/duels", json={"friend_id": bid, "source": "A2"}).json()
    play(a, d["id"], clock, right=5)
    clock.tick(49 * 3600)
    assert b.get("/api/arena").json()["duels"][0]["status"] == "expired"
    assert b.post(f"/api/arena/duels/{d['id']}/next").json()["detail"] == "not_your_turn"
    d2 = a.post("/api/arena/duels", json={"friend_id": bid, "source": "A2"}).json()
    play(a, d2["id"], clock, right=5)
    assert b.post(f"/api/arena/duels/{d2['id']}/decline").json()["ok"]
    assert a.get(f"/api/arena/duels/{d2['id']}").json()["status"] == "declined"


def test_the_board_ranks_friends_and_hides_who_asked(two):
    a, b = two
    befriend(a, b)
    c = device("chi-device-0003")
    befriend(a, c)
    with SessionLocal() as db:
        from app.models import User

        users = {u.name: u for u in db.query(User).all()}
        xp.add(db, users["Binh"], "pron")
        xp.add(db, users["Chi"], "review")
        old = xp.week_start(xp.today()) - timedelta(days=3)  # last week
        db.add(XpEvent(user_id=users["Chi"].id, kind="review", amount=40, day=old))
        db.commit()
    board = a.get("/api/arena/board").json()
    assert [(r["name"], r["value"], r["rank"]) for r in board["rows"]] == [("Binh", 5, 1), ("Chi", 2, 2), ("An", 0, 3)]
    assert board["last_week"]["name"] == "Chi" and board["last_week"]["value"] == 40
    assert [r["name"] for r in a.get("/api/arena/board?by=total").json()["rows"]][0] == "Chi"
    assert a.get("/api/arena/board?by=nope").status_code == 422
    b.patch("/api/users/me", json={"settings": {"board_hidden": True}})
    assert [r["name"] for r in a.get("/api/arena/board").json()["rows"]] == ["Chi", "An"]
    assert [r["name"] for r in b.get("/api/arena/board").json()["rows"]][0] == "Binh"  # a hidden learner still sees their own place
    assert [r["name"] for r in c.get("/api/arena/board").json()["rows"]] == ["Chi", "An"]  # only friends: Chi and Binh are not


def test_xp_from_every_kind_of_practice_with_daily_caps(client):
    with SessionLocal() as db:
        from app.models import User

        client.get("/api/users/me")
        u = db.query(User).first()
        assert sum(xp.add(db, u, "review") for _ in range(150)) == 200  # 2 each, at most 200 a day
        assert xp.add(db, u, "learn") == 3 and xp.add(db, u, "pron") == 5
        db.commit()
        assert xp.total(db, u) == 208
    assert client.get("/api/achievements").json()["xp"] == 208
    assert client.get("/api/achievements").json()["xp_level"] == {"level": 2, "xp": 208, "into": 108, "need": 150}


def test_reviewing_and_learning_a_word_give_xp(client):
    wid = client.get("/api/vocab").json()["words"][0]["id"]
    client.post(f"/api/vocab/{wid}/learn", json={})
    client.post(f"/api/vocab/{wid}/review", json={"grade": "good"})
    client.post(f"/api/vocab/{wid}/review", json={"grade": "good"})  # the same word again today: no more XP
    assert client.get("/api/achievements").json()["xp"] == 3


def test_xp_levels():
    assert [xp.level_of(n)["level"] for n in (0, 99, 100, 249, 250, 449, 450)] == [1, 1, 2, 2, 3, 3, 4]
    assert xp.level_of(130) == {"level": 2, "xp": 130, "into": 30, "need": 150}


def test_questions_have_one_right_answer_in_the_same_language():
    class W:
        def __init__(self, i, vi=True):
            self.word, self.definition, self.definition_vi, self.level = f"w{i}", f"m{i}", f"n{i}" if vi else None, "A1"

    import app.services.duel as d

    pool = [W(i) for i in range(20)] + [W(i, vi=False) for i in range(20, 30)]
    orig = d._pool
    d._pool = lambda db, source: pool
    try:
        qs = d.make_questions(None, "A1", random.Random(4))
    finally:
        d._pool = orig
    assert len(qs) == 10 and {q["kind"] for q in qs} == {"meaning", "word", "listen"}
    for q in qs:
        assert len(set(q["options"])) == 4 and 0 <= q["answer"] < 4
        if q["kind"] != "word":
            langs = {o.startswith("n") for o in q["options"]}
            assert len(langs) == 1  # all Vietnamese or all English


def test_points():
    assert duels.points(True, 0) == 150 and duels.points(True, 15000) == 100 and duels.points(True, 16400) == 100
    assert duels.points(True, 16600) == 0 and duels.points(False, 1000) == 0
