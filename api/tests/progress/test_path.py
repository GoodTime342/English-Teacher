"""The personal learning path: stages by rules, the plan texts from Gemini (or templates), and today's tasks."""

import json
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import User
from app.services import openrouter as openrouter_mod, path
from tests.general.test_api import CAFE_MESSAGES


def put(client, target="C1", minutes=20):
    return client.put("/api/path", json={"target_level": target, "minutes": minutes})


def set_level(level, points=0):
    with SessionLocal() as db:
        u = db.query(User).filter_by(device_id="test-device-0001").one()
        u.level, u.level_points = level, points
        db.commit()


def test_no_path_until_one_is_made(client):
    assert client.get("/api/path").json() == {"path": None}


def test_a_path_has_one_stage_per_level_with_weeks_scenarios_and_template_texts(client):
    r = put(client, "C1", 20)  # the learner starts at B1
    assert r.status_code == 200
    p = r.json()["path"]
    assert [s["level"] for s in p["stages"]] == ["B1", "B2"]
    assert p["target_level"] == "C1" and p["start_level"] == "B1" and p["minutes"] == 20 and p["source"] == "rules"
    assert p["weeks"] == sum(s["weeks"] for s in p["stages"]) and all(s["weeks"] >= 1 for s in p["stages"])
    assert [s["state"] for s in p["stages"]] == ["current", "upcoming"]
    first = p["stages"][0]
    assert first["title"] and first["focus"] and len(first["tips"]) == 3
    assert first["scenarios"] and all(s["id"] and s["title"] and s["done"] is False for s in first["scenarios"])
    assert "B1" in p["summary"] and "C1" in p["summary"]
    assert client.get("/api/path").json()["path"]["target_level"] == "C1"  # kept


def test_more_minutes_a_day_means_fewer_weeks(client):
    slow = put(client, "C1", 10).json()["path"]["weeks"]
    fast = put(client, "C1", 60).json()["path"]["weeks"]
    assert fast < slow


def test_the_summary_follows_the_interface_language(client):
    client.patch("/api/users/me", json={"settings": {"ui_lang": "Vietnamese"}})
    p = put(client).json()["path"]
    assert "Bạn đang ở B1" in p["summary"] and p["stages"][0]["title"] == "Tự tin khi nói"


def test_the_target_must_be_higher_and_the_minutes_sensible(client):
    assert put(client, "B1").status_code == 422  # the level they are at
    assert put(client, "A1").status_code == 422
    assert put(client, "Z9").status_code == 422
    assert put(client, "C1", 4).status_code == 422
    assert put(client, "C1", 181).status_code == 422
    assert put(client, "B2", 5).status_code == 200


def test_the_path_can_be_removed(client):
    put(client)
    assert client.delete("/api/path").status_code == 204
    assert client.get("/api/path").json() == {"path": None}
    assert client.delete("/api/path").status_code == 204  # nothing to remove is fine


def test_making_a_path_is_limited_per_hour(client):
    path_router = __import__("app.routers.path", fromlist=["x"])
    path_router._hits.clear()
    for _ in range(10):
        assert put(client, "B2").status_code == 200
    assert put(client, "B2").status_code == 429


# ---- Gemini writes it ----

class FakeOpenRouter:
    last = {}
    reply = None

    def __init__(self, key):
        pass

    def generate(self, model, system, prompt, max_tokens=1200):
        FakeOpenRouter.last = {"model": model, "system": system, "prompt": json.loads(prompt), "max": max_tokens}
        return FakeOpenRouter.reply() if callable(FakeOpenRouter.reply) else FakeOpenRouter.reply


@pytest.fixture()
def with_openrouter(monkeypatch):
    monkeypatch.setattr(path, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(path, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", text_model="m"))
    FakeOpenRouter.reply = None


def ask(client):
    return put(client, "C1", 25).json()["path"]


def test_the_model_writes_the_texts_from_the_profile_and_its_scenarios_are_used(client, with_openrouter):
    FakeOpenRouter.reply = lambda: json.dumps({
        "summary": "You are at B1 and aim for C1: start with fluency.",
        "coach_note": "Keep going!",
        "stages": [
            {"level": "B1", "title": "Fluency first", "focus": "Longer answers.", "tips": ["a", "b", "c"], "scenario_ids": ["hotel", "cafe"]},
            {"level": "B2", "title": "Sharper", "focus": "Precision.", "tips": ["d"], "scenario_ids": ["interview"]},
        ],
    })
    p = ask(client)
    assert p["source"] == "llm" and p["summary"].startswith("You are at B1 and aim for C1")
    assert p["coach_note"] == "Keep going!"
    b1, b2 = p["stages"]
    assert b1["title"] == "Fluency first" and b1["tips"] == ["a", "b", "c"]
    assert [s["id"] for s in b1["scenarios"]][:2] == ["hotel", "cafe"] and len(b1["scenarios"]) == 4  # topped up to four
    assert [s["id"] for s in b2["scenarios"]][0] == "interview"
    sent = FakeOpenRouter.last
    assert sent["prompt"]["profile"]["level"] == "B1" and sent["prompt"]["minutes_a_day"] == 25 and sent["prompt"]["target_level"] == "C1"
    assert {st["level"] for st in sent["prompt"]["stages"]} == {"B1", "B2"} and sent["model"] == "m"
    assert "Never invent an id" in sent["system"] and "simple English" in sent["system"]


def test_invented_scenarios_and_other_levels_are_dropped(client, with_openrouter):
    FakeOpenRouter.reply = json.dumps({
        "summary": "s",
        "stages": [{"level": "B1", "title": "t", "focus": "f", "tips": [], "scenario_ids": ["nope", "remote", "cafe", "cafe"]}],  # remote is C1; B2 stage missing
    })
    p = ask(client)
    assert [st["level"] for st in p["stages"]] == ["B1", "B2"]  # the stages always follow the rules
    ids = [s["id"] for s in p["stages"][0]["scenarios"]]
    assert ids[0] == "cafe" and "nope" not in ids and "remote" not in ids and len(set(ids)) == len(ids)
    assert p["stages"][1]["title"] and p["stages"][1]["tips"]  # the missing stage came from the templates
    assert p["stages"][0]["tips"]  # no tips: templates


@pytest.mark.parametrize("bad", ["not json at all", "{}", '{"summary": 5, "stages": "x"}'])
def test_a_bad_answer_falls_back_to_the_templates(client, with_openrouter, bad):
    FakeOpenRouter.reply = bad
    p = ask(client)
    assert p["source"] == "rules" and len(p["stages"]) == 2 and p["stages"][0]["scenarios"]


def test_a_failing_model_falls_back_to_the_templates(client, with_openrouter):
    def boom():
        raise openrouter_mod.OpenRouterError("busy")

    FakeOpenRouter.reply = boom
    assert ask(client)["source"] == "rules"


def test_the_profile_sent_to_the_model_knows_the_learners_weak_spots(client, with_openrouter):
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CAFE_MESSAGES, "seconds": 125})
    FakeOpenRouter.reply = "{}"
    ask(client)
    prof = FakeOpenRouter.last["prompt"]["profile"]
    assert prof["conversations_done"] == 1 and len(prof["recent_scores"]) == 1 and prof["words_on_list"] >= 0


# ---- today ----

def test_today_offers_speaking_pronunciation_and_reading_within_the_minutes(client):
    p = put(client, "C1", 30).json()["path"]
    kinds = [t["kind"] for t in p["today"]]
    assert "speak" in kinds and "pronounce" in kinds and "read" in kinds
    speak = next(t for t in p["today"] if t["kind"] == "speak")
    assert speak["scenario_id"] in [s["id"] for s in p["stages"][0]["scenarios"]] and speak["done"] is False
    assert next(t for t in p["today"] if t["kind"] == "read")["done"] is None
    assert next(t for t in p["today"] if t["kind"] == "pronounce")["target"]


def test_a_short_day_keeps_only_the_first_two_tasks_that_fit(client):
    p = put(client, "C1", 5).json()["path"]
    assert [t["kind"] for t in p["today"]] == ["speak", "pronounce"]  # nothing is due: the first two that exist


def test_a_finished_conversation_ticks_the_speaking_task(client):
    put(client, "C1", 30)
    speak = next(t for t in client.get("/api/path").json()["path"]["today"] if t["kind"] == "speak")
    s = client.post("/api/sessions", json={"scenario_id": speak["scenario_id"]}).json()
    client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CAFE_MESSAGES, "seconds": 125})
    again = next(t for t in client.get("/api/path").json()["path"]["today"] if t["kind"] == "speak")
    assert again["done"] is True and again["scenario_id"] == speak["scenario_id"]
    done = [sc for st in client.get("/api/path").json()["path"]["stages"] for sc in st["scenarios"] if sc["id"] == speak["scenario_id"]]
    assert done and done[0]["done"] is True


def test_the_next_conversation_is_one_not_done_yet(client):
    put(client, "C1", 30)
    first = next(t for t in client.get("/api/path").json()["path"]["today"] if t["kind"] == "speak")["scenario_id"]
    with SessionLocal() as db:
        from datetime import datetime, timedelta, timezone
        from app.models import Session

        u = db.query(User).filter_by(device_id="test-device-0001").one()
        db.add(Session(user_id=u.id, scenario_id=first, status="done", score=80, ended_at=datetime.now(timezone.utc) - timedelta(days=2)))
        db.commit()
    nxt = next(t for t in client.get("/api/path").json()["path"]["today"] if t["kind"] == "speak")
    assert nxt["scenario_id"] != first and nxt["done"] is False


def test_pronunciation_task_is_the_weakest_target_when_there_is_one(client):
    from app.models import PronunciationAttempt

    put(client, "C1", 30)
    with SessionLocal() as db:
        u = db.query(User).filter_by(device_id="test-device-0001").one()
        for target, score in (("think", 40), ("ship", 95)):
            db.add(PronunciationAttempt(user_id=u.id, target=target, kind="word", score=score, detail={}))
        db.commit()
    t = next(t for t in client.get("/api/path").json()["path"]["today"] if t["kind"] == "pronounce")
    assert t["target"] == "think" and t["done"] is True  # an attempt today


def test_review_task_appears_when_words_are_due(client):
    client.get("/api/users/me")  # the learner exists from the first request
    with SessionLocal() as db:
        from app.models import UserVocab, VocabWord

        u = db.query(User).filter_by(device_id="test-device-0001").one()
        words = db.query(VocabWord).filter(VocabWord.user_id.is_(None)).limit(3).all()
        for w in words:
            db.add(UserVocab(user_id=u.id, word_id=w.id, level=1, reps=1))  # already through the learning step
        db.commit()
    p = put(client, "C1", 30).json()["path"]
    review = next(t for t in p["today"] if t["kind"] == "review")
    assert review["target"] >= 1 and review["count"] >= 1 and review["done"] is False and p["today"][0]["kind"] == "review"


def test_stages_follow_the_learners_level_and_the_goal_can_be_reached(client):
    put(client, "C1", 30)
    set_level("B2", 40)
    p = client.get("/api/path").json()["path"]
    assert [(s["level"], s["state"], s["percent"]) for s in p["stages"]] == [("B1", "done", 100), ("B2", "current", 40)]
    assert p["reached"] is False and p["today"]
    set_level("C1", 0)
    p = client.get("/api/path").json()["path"]
    assert p["reached"] is True and p["today"] == [] and all(s["state"] == "done" for s in p["stages"])


def test_a_new_path_replaces_the_old_one(client):
    put(client, "C1", 30)
    p = put(client, "B2", 15).json()["path"]
    assert p["target_level"] == "B2" and p["minutes"] == 15 and [s["level"] for s in p["stages"]] == ["B1"]


def test_weeks_rule_handles_a_learner_who_scores_badly(client):
    client.get("/api/users/me")
    with SessionLocal() as db:
        u = db.query(User).filter_by(device_id="test-device-0001").one()
        rows = path.weeks_for_levels(u, "B2", 10, [10, 20])  # points_for would be 0: at least a little is assumed
        assert rows == [{"level": "B1", "weeks": rows[0]["weeks"]}] and 1 <= rows[0]["weeks"] <= path.MAX_WEEKS
