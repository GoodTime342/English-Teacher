"""The free plan's daily limits: speaking time, pronunciation tries and assistant messages. Premium has none."""
import uuid
from datetime import timedelta

from app.db import SessionLocal
from app.models import DailyActivity, DailyUsage, User, now
from app.services import clock, limits


def me_row(client):
    with SessionLocal() as db:
        return db.get(User, uuid.UUID(client.get("/api/users/me").json()["id"]))


def set_usage(client, kind, value):
    day = clock.today()
    u = me_row(client)
    with SessionLocal() as db:
        if kind == "speak":
            row = db.get(DailyActivity, (u.id, day))
            if row is None:
                db.add(DailyActivity(user_id=u.id, day=day, seconds=value))
            else:
                row.seconds = value
        else:
            db.merge(DailyUsage(user_id=u.id, day=day, kind=kind, count=value))
        db.commit()


def make_premium(client):
    u = me_row(client)
    with SessionLocal() as db:
        db.get(User, u.id).premium_until = now() + timedelta(days=5)
        db.commit()


def first_scenario_id(client):
    return client.get("/api/scenarios").json()[0]["id"]


def test_free_learner_cannot_start_a_conversation_after_the_minutes_are_used(client):
    sid = first_scenario_id(client)
    assert client.post("/api/sessions", json={"scenario_id": sid}).status_code == 201
    set_usage(client, "speak", limits.FREE["speak"])
    r = client.post("/api/sessions", json={"scenario_id": sid})
    assert r.status_code == 402 and r.json()["detail"] == "free_limit_speak"


def test_premium_learner_has_no_limit(client):
    sid = first_scenario_id(client)
    set_usage(client, "speak", limits.FREE["speak"] * 10)
    make_premium(client)
    assert client.post("/api/sessions", json={"scenario_id": sid}).status_code == 201


def test_assistant_limit_counts_each_message(client, monkeypatch):
    from app.routers import assistant as router
    monkeypatch.setattr(router.assistant, "reply", lambda *a, **k: ("hi", "rules"))
    router._hits.clear()
    body = {"messages": [{"role": "user", "text": "hello"}]}
    set_usage(client, "assistant", limits.FREE["assistant"] - 1)
    assert client.post("/api/assistant/chat", json=body).status_code == 200  # the last one of the day
    r = client.post("/api/assistant/chat", json=body)
    assert r.status_code == 402 and r.json()["detail"] == "free_limit_assistant"


def test_overview_in_the_billing_page(client):
    client.get("/api/users/me")
    set_usage(client, "pron", 2)
    lim = client.get("/api/billing").json()["limits"]
    assert lim["pron"] == {"used": 2, "limit": limits.FREE["pron"]} and lim["speak"]["limit"] == 300
    make_premium(client)
    assert client.get("/api/billing").json()["limits"] is None


def test_pronunciation_limit_stops_the_try_before_any_ai_call(client, monkeypatch):
    from app.routers import pronunciation as router
    monkeypatch.setattr(router.pronunciation, "check_audio", lambda audio: None)

    def never(*a, **k):
        raise AssertionError("the AI must not be called past the limit")

    monkeypatch.setattr(router.pronunciation, "assess", never)
    router._hits.clear()
    set_usage(client, "pron", limits.FREE["pron"])
    r = client.post("/api/pronunciation/assess", json={"target": "hello", "audio": "AAAAAAAAAAAA"})
    assert r.status_code == 402 and r.json()["detail"] == "free_limit_pron"


def test_premium_buddies_and_frame_are_for_premium(client):
    client.get("/api/users/me")
    assert client.patch("/api/users/me", json={"settings": {"mascot": "pip", "frame": "sunny"}}).status_code == 200  # free ones
    for patch in ({"mascot": "olu"}, {"mascot": "hedgy"}, {"frame": "gold"}):
        r = client.patch("/api/users/me", json={"settings": patch})
        assert r.status_code == 402 and r.json()["detail"] == "premium_required_look"
    make_premium(client)
    me = client.patch("/api/users/me", json={"settings": {"mascot": "fenn", "frame": "gold"}}).json()
    assert me["premium"] is True and me["settings"]["mascot"] == "fenn" and me["settings"]["frame"] == "gold"
    with SessionLocal() as db:  # Premium runs out: what was picked is kept, but nothing of it is shown
        u = db.get(User, uuid.UUID(me["id"]))
        u.premium_until = now() - timedelta(days=1)
        db.commit()
    me = client.get("/api/users/me").json()
    assert me["premium"] is False and me["settings"]["mascot"] == "" and me["settings"]["frame"] == ""
    make_premium(client)
    assert client.get("/api/users/me").json()["settings"]["mascot"] == "fenn"  # and comes back on renewal


def test_free_learner_is_shown_only_the_new_words_the_day_allows(client):
    client.get("/api/users/me")
    first = client.get("/api/vocab/learn?limit=50").json()
    assert first["free_left"] == limits.FREE["newword"] and len(first["words"]) <= limits.FREE["newword"]
    learned = first["words"][:2]
    for w in learned:
        assert client.post(f"/api/vocab/{w['id']}/learn", json={}).status_code == 200
        assert client.post(f"/api/vocab/{w['id']}/learn", json={}).status_code == 200  # again: no longer new, not counted twice
    after = client.get("/api/vocab/learn?limit=50").json()
    assert after["free_left"] == limits.FREE["newword"] - len(learned)
    assert client.get("/api/billing").json()["limits"]["newword"] == {"used": len(learned), "limit": limits.FREE["newword"]}


def test_new_word_limit_is_refused_and_premium_has_none(client):
    client.get("/api/users/me")
    ids = [w["id"] for w in client.get("/api/vocab/learn?limit=50").json()["words"]]
    assert ids, "the starter words are waiting"
    set_usage(client, "newword", limits.FREE["newword"])
    r = client.post(f"/api/vocab/{ids[0]}/learn", json={})
    assert r.status_code == 402 and r.json()["detail"] == "free_limit_newword"
    assert client.get("/api/vocab/learn").status_code == 402
    make_premium(client)
    assert client.post(f"/api/vocab/{ids[0]}/learn", json={}).status_code == 200
    assert client.get("/api/vocab/learn").json()["free_left"] is None
