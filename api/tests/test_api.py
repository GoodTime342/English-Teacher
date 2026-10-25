from app.services import levels, srs


def test_health(client):
    assert client.get("/health").json() == {"ok": True}


def test_device_header_required(client):
    del client.headers["X-Device-Id"]
    assert client.get("/api/users/me").status_code == 401
    client.headers["X-Device-Id"] = "short"
    assert client.get("/api/users/me").status_code == 401


def test_user_created_on_first_use(client):
    a = client.get("/api/users/me").json()
    assert a["level"] == "B1" and a["onboarded"] is False
    assert client.get("/api/users/me").json()["id"] == a["id"]
    client.headers["X-Device-Id"] = "another-device-02"
    assert client.get("/api/users/me").json()["id"] != a["id"]


def test_patch_settings_validated(client):
    r = client.patch("/api/users/me", json={"name": "Minh", "settings": {"fix_on": False, "daily_goal_min": 15}})
    assert r.json()["name"] == "Minh" and r.json()["settings"]["fix_on"] is False
    assert client.patch("/api/users/me", json={"settings": {"nope": 1}}).status_code == 422
    assert client.patch("/api/users/me", json={"settings": {"daily_goal_min": 0}}).status_code == 422


def test_placement_hides_answers_and_scores(client):
    qs = client.get("/api/placement/questions").json()
    assert len(qs) == 4 and all("answer" not in q for q in qs)
    perfect = [{"question_id": q["id"], "choice": a} for q, a in zip(qs, [1, 1, 1, 2])]
    r = client.post("/api/placement", json={"answers": perfect}).json()
    assert r["score"] == 4 and r["level"] == "B2" and r["user"]["onboarded"] is True
    bad = [{"question_id": q["id"], "choice": 0} for q in qs]
    assert client.post("/api/placement", json={"answers": bad}).json()["level"] == "A2"
    assert client.post("/api/placement", json={"answers": [{"question_id": 9999, "choice": 0}]}).status_code == 422


def test_scenarios(client):
    assert len(client.get("/api/scenarios").json()) == 6
    assert [s["id"] for s in client.get("/api/scenarios?level=A1").json()] == ["intro"]
    assert client.get("/api/scenarios?level=Z9").status_code == 422
    assert client.get("/api/scenarios/cafe").json()["targets"][0] == "would like"
    assert client.get("/api/scenarios/nope").status_code == 404


CAFE_MESSAGES = [
    {"role": "assistant", "text": "Welcome! What can I get you?"},
    {"role": "user", "text": "I want a coffee, I would like it to go.", "fix": {"wrong": "I want", "right": "I'd like", "why": "Be polite."}},
    {"role": "assistant", "text": "Sure."},
    {"role": "user", "text": "Could I have a refill and a receipt?"},
]


def test_session_flow_updates_everything(client):
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    done = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CAFE_MESSAGES, "seconds": 125})
    body = done.json()
    assert done.status_code == 200 and body["status"] == "done"
    a = body["analysis"]
    assert set(a["used_targets"]) == {"would like", "to go", "refill", "receipt"}
    assert len(a["corrections"]) == 1 and a["source"] == "heuristic"
    assert body["score"] == a["score"] > 50
    assert len(body["messages"]) == 4

    # retry is idempotent
    again = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": [], "seconds": 1}).json()
    assert again["score"] == body["score"] and len(again["messages"]) == 4

    dash = client.get("/api/dashboard").json()
    assert dash["streak"] == 1
    speak = next(d for d in dash["daily"] if d["key"] == "speak")
    assert speak["value"] == 2
    assert next(d for d in dash["daily"] if d["key"] == "scenario")["done"] is True

    prog = client.get("/api/progress").json()
    assert prog["history"][0]["title"] == "Ordering at a café"
    assert prog["week"][-1]["minutes"] == 2.1
    assert next(lv for lv in prog["levels"] if lv["state"] == "current")["level"] == "B1"
    assert client.get("/api/sessions").json()[0]["id"] == s["id"]


def test_session_ownership_and_empty_session(client):
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    client.headers["X-Device-Id"] = "another-device-02"
    assert client.get(f"/api/sessions/{s['id']}").status_code == 404
    client.headers["X-Device-Id"] = "test-device-0001"
    r = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": [], "seconds": 5}).json()
    assert r["score"] == 0 and r["level_change"] is None


def test_vocab_review_cycle(client):
    before = client.get("/api/vocab").json()
    assert before["due_now"] >= 1
    card = client.get("/api/vocab/review").json()[0]
    for _ in range(3):
        r = client.post(f"/api/vocab/{card['id']}/review", json={"grade": "good"}).json()
    assert r["status"] == "learned" and r["reps"] == 3
    assert client.get("/api/dashboard").json()["words_learned"] == 1
    again = client.post(f"/api/vocab/{card['id']}/review", json={"grade": "again"}).json()
    assert again["reps"] == 0
    assert client.post("/api/vocab/99999/review", json={"grade": "good"}).status_code == 404


def test_add_words(client):
    r = client.post("/api/vocab", json={"words": ["deadline", "notaword"]}).json()
    assert r["unknown"] == ["notaword"]


def test_level_rules():
    assert levels.placement_level(4, 4) == "B2" and levels.placement_level(2, 4) == "B1" and levels.placement_level(1, 4) == "A2"
    assert levels.points_for(40) == 0 and levels.points_for(100) == 10


def test_srs_intervals():
    from datetime import datetime, timezone

    from app.models import UserVocab

    uv = UserVocab(ease=2.5, interval_days=0, reps=0)
    at = datetime.now(timezone.utc)
    for expected in (1, 3, 8):
        srs.review(uv, "good", at)
        assert uv.interval_days == expected
    srs.review(uv, "again", at)
    assert uv.reps == 0 and uv.ease == 2.3


def test_ui_lang_setting_is_validated(client):
    assert client.patch("/api/users/me", json={"settings": {"ui_lang": "Vietnamese"}}).json()["settings"]["ui_lang"] == "Vietnamese"
    assert client.patch("/api/users/me", json={"settings": {"ui_lang": "Klingon"}}).status_code == 422
    assert client.get("/api/users/me").json()["settings"]["ui_lang"] == "Vietnamese"  # the bad value changed nothing


def test_vietnamese_user_gets_a_vietnamese_headline(client):
    client.patch("/api/users/me", json={"settings": {"ui_lang": "Vietnamese"}})
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    done = client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CAFE_MESSAGES, "seconds": 60}).json()
    assert done["analysis"]["title"] == "Buổi học tốt. Hãy xem lại các lỗi bên dưới."
    # the learner's English phrases are never translated
    assert done["analysis"]["corrections"][0]["wrong"] == "I want"


def test_llm_prompt_asks_for_the_learners_language(monkeypatch):
    from types import SimpleNamespace

    from app.services import analysis

    seen = {}

    def create(**kw):
        seen.update(kw)
        reply = '{"score": 80, "title": "Tốt lắm", "corrections": [], "used_targets": [], "new_words": [], "notes": ""}'
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=reply)])

    monkeypatch.setattr(analysis, "Anthropic", lambda **kw: SimpleNamespace(messages=SimpleNamespace(create=create)))
    monkeypatch.setattr(analysis, "get_settings", lambda: SimpleNamespace(anthropic_api_key="k", analysis_model="m"))
    scenario = {"title": "Café", "goal": "Order", "targets": ["refill"]}
    msgs = [{"role": "user", "text": "hello"}]
    assert analysis.analyze(scenario, "B1", msgs, 30, "Vietnamese").source == "llm"
    assert "natural Vietnamese" in seen["system"] and "{language_rule}" not in seen["system"]
    analysis.analyze(scenario, "B1", msgs, 30, "English")
    assert "plain English" in seen["system"] and "Vietnamese" not in seen["system"]


def test_pace_setting_is_validated_and_saved(client):
    assert client.get("/api/users/me").json()["settings"]["pace"] == "Normal"
    for pace in ("Slow", "Fast", "Normal"):
        assert client.patch("/api/users/me", json={"settings": {"pace": pace}}).json()["settings"]["pace"] == pace
    assert client.patch("/api/users/me", json={"settings": {"pace": "Warp"}}).status_code == 422
    assert client.get("/api/users/me").json()["settings"]["pace"] == "Normal"  # the bad value changed nothing


def test_daily_goal_drives_the_dashboard(client):
    speak = lambda: next(d for d in client.get("/api/dashboard").json()["daily"] if d["key"] == "speak")  # noqa: E731
    assert speak()["target"] == 10 and speak()["done"] is False
    client.patch("/api/users/me", json={"settings": {"daily_goal_min": 1}})
    s = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()
    client.post(f"/api/sessions/{s['id']}/complete", json={"messages": CAFE_MESSAGES, "seconds": 75})
    assert speak()["target"] == 1 and speak()["value"] == 1 and speak()["done"] is True  # one minute spoken meets a 1 minute goal
    client.patch("/api/users/me", json={"settings": {"daily_goal_min": 30}})
    assert speak()["target"] == 30 and speak()["done"] is False
