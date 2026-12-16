from app.db import SessionLocal
from app.seed_data import PLACEMENT_QUESTIONS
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


def test_several_goals_fit_in_the_goal(client):
    goal = "Work and career; Travel; Study or exams; Everyday conversation; Films, music and books; " + "x" * 60
    assert client.patch("/api/users/me", json={"goal": goal}).json()["goal"] == goal
    assert client.patch("/api/users/me", json={"goal": "x" * 201}).status_code == 422


def test_placement_hides_answers_and_scores(client):
    qs = client.get("/api/placement/questions").json()
    assert len(qs) == 25 and all(set(q) == {"id", "prompt", "options"} for q in qs)  # no answer and no level leak out
    right = [{"question_id": q["id"], "choice": k["answer"]} for q, k in zip(qs, PLACEMENT_QUESTIONS)]
    r = client.post("/api/placement", json={"answers": right}).json()
    assert r["score"] == 25 and r["total"] == 25 and r["level"] == "C1" and r["user"]["onboarded"] is True
    assert r["by_level"]["A1"] == {"right": 5, "asked": 5}
    wrong = [{"question_id": q["id"], "choice": (k["answer"] + 1) % 4} for q, k in zip(qs, PLACEMENT_QUESTIONS)]
    r = client.post("/api/placement", json={"answers": wrong}).json()
    assert r["score"] == 0 and r["level"] == "A1"
    assert client.post("/api/placement", json={"answers": []}).json()["level"] == "A1"  # nothing answered: the lowest level
    assert client.post("/api/placement", json={"answers": [{"question_id": 9999, "choice": 0}]}).status_code == 422


def test_placement_stopped_early_counts_only_what_was_answered(client):
    qs = client.get("/api/placement/questions").json()
    keys = PLACEMENT_QUESTIONS
    levels = [k["level"] for k in keys]
    upto = levels.index("B1")  # every A1 and A2 question right, then the learner skips
    right = [{"question_id": q["id"], "choice": k["answer"]} for q, k in zip(qs[:upto], keys[:upto])]
    r = client.post("/api/placement", json={"answers": right}).json()
    assert r["level"] == "A2" and r["answered"] == upto and r["score"] == upto and r["total"] == 25
    assert set(r["by_level"]) == {"A1", "A2"}
    # a question passed over before the last answer counts as wrong
    gap = right[:2] + right[3:]
    assert client.post("/api/placement", json={"answers": gap}).json()["answered"] == upto
    full = [{"question_id": q["id"], "choice": k["answer"]} for q, k in zip(qs, keys)]
    assert client.post("/api/placement", json={"answers": full}).json()["answered"] == 25


def test_scenarios(client):
    assert len(client.get("/api/scenarios").json()) == 20
    assert {x["id"] for x in client.get("/api/scenarios?level=A1").json()} == {"intro", "family", "routine"}
    assert client.get("/api/scenarios?level=Z9").status_code == 422
    cafe = client.get("/api/scenarios/cafe").json()
    assert cafe["targets"][0] == "would like"
    assert cafe["i18n"]["vi"] == {"title": "Gọi đồ ở quán cà phê", "description": "Cách nhờ lịch sự và trò chuyện ngắn với nhân viên pha chế.", "goal": "Gọi một đồ uống và một món ăn nhẹ, rồi xin thêm một lượt nước."}
    assert client.get("/api/scenarios/nope").status_code == 404


def test_a_scenario_without_a_translation_has_no_i18n(client):
    from app.models import Scenario

    with SessionLocal() as db:
        db.add(Scenario(id="plain", title="Plain", level="B1", minutes=5, description="d", goal="g", opener="Hi?", targets=["a", "b", "c", "d"], source="import"))
        db.commit()
    assert client.get("/api/scenarios/plain").json()["i18n"] is None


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
    assert before["due_now"] == 0 and client.get("/api/vocab/review").json() == []  # new words wait for the learning step
    card = client.get("/api/vocab/learn").json()["words"][0]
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
    assert levels.points_for(40) == 0 and levels.points_for(100) == 10
    assert levels.placement_level({}) == "A1"
    assert levels.placement_level({"A1": (5, 5), "A2": (3, 5), "B1": (2, 5)}) == "A2"  # 3 of 5 is a pass, 2 of 5 is not
    assert levels.placement_level({"A1": (2, 5), "A2": (5, 5)}) == "A1"  # stops at the first level failed
    assert levels.placement_level({"B1": (5, 5)}) == "B1"  # levels with no questions are skipped


def test_srs_levels_and_waits():
    from datetime import datetime, timedelta, timezone

    from app.models import UserVocab

    uv = UserVocab(ease=2.5, interval_days=0, reps=0, level=0, lapses=0)
    at = datetime(2026, 10, 30, 9, 0, tzinfo=timezone.utc)
    expected = [(1, timedelta(hours=2)), (2, timedelta(days=1)), (3, timedelta(days=2)), (4, timedelta(days=3)), (5, timedelta(days=5)), (6, timedelta(days=8)), (6, timedelta(days=8))]
    for level, wait in expected:  # remembering moves up a level at a time and the wait grows; level 6 stays
        srs.review(uv, "good", at)
        assert (uv.level, uv.due_at - at) == (level, wait)
    assert uv.reps == 7 and uv.interval_days == 8 and uv.last_reviewed == at
    srs.review(uv, "again", at)  # forgotten: two levels down, back in 10 minutes
    assert (uv.level, uv.reps, uv.lapses, uv.due_at - at) == (4, 0, 1, timedelta(minutes=10)) and uv.ease == 2.3


def test_srs_grades():
    from datetime import datetime, timedelta, timezone

    from app.models import UserVocab

    at = datetime(2026, 10, 30, 9, 0, tzinfo=timezone.utc)
    new = lambda level=0, lapses=0: UserVocab(ease=2.5, interval_days=0, reps=0, level=level, lapses=lapses)
    uv = new()
    srs.review(uv, "hard", at)  # a new word remembered with effort starts on level 1 and no higher
    assert (uv.level, uv.due_at - at) == (1, timedelta(hours=2))
    uv = new(3)
    srs.review(uv, "hard", at)  # stays on its level and waits that level's time
    assert (uv.level, uv.due_at - at) == (3, timedelta(days=2))
    srs.review(uv, "easy", at)  # up two
    assert (uv.level, uv.due_at - at) == (5, timedelta(days=5))
    srs.review(uv, "easy", at)  # never above 6
    assert (uv.level, uv.due_at - at) == (6, timedelta(days=8))
    uv = new()
    srs.review(uv, "again", at)  # a word never remembered stays at 0 and is not a lapse
    assert (uv.level, uv.lapses, uv.due_at - at) == (0, 0, timedelta(minutes=10))
    uv = new(2)
    srs.review(uv, "again", at)
    assert (uv.level, uv.lapses) == (1, 1)  # but never below 1 once it was remembered
    assert [srs.next_level(5, g) for g in ("again", "hard", "good", "easy")] == [3, 5, 6, 6]


def test_a_word_often_forgotten_comes_back_sooner_but_not_below_sixty_percent():
    from datetime import timedelta

    assert srs.wait(4, 0) == timedelta(days=3) and srs.wait(4, 2) == timedelta(days=3) * 0.8 and srs.wait(4, 9) == timedelta(days=3) * 0.6
    assert srs.wait(1, 9) == timedelta(hours=2)  # the first wait is the same for every word


def test_learned_from_the_third_level():
    from app.models import UserVocab

    assert [srs.is_learned(UserVocab(level=n)) for n in range(7)] == [False, False, False, True, True, True, True]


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

    class FakeOpenRouter:
        def __init__(self, key):
            seen["key"] = key

        def generate(self, model, system, prompt, max_tokens=1200):
            seen.update(model=model, system=system, prompt=prompt)
            return '{"score": 80, "title": "Tốt lắm", "corrections": [], "used_targets": [], "new_words": [], "notes": ""}'

    monkeypatch.setattr(analysis, "OpenRouter", FakeOpenRouter)
    monkeypatch.setattr(analysis, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", analysis_model="m"))
    scenario = {"title": "Café", "goal": "Order", "targets": ["refill"]}
    msgs = [{"role": "user", "text": "hello"}]
    assert analysis.analyze(scenario, "B1", msgs, 30, "Vietnamese").source == "llm"
    assert seen["key"] == "k" and seen["model"] == "m"
    assert "natural Vietnamese" in seen["system"] and "{language_rule}" not in seen["system"]
    analysis.analyze(scenario, "B1", msgs, 30, "English")
    assert "plain English" in seen["system"] and "Vietnamese" not in seen["system"]


def test_a_failing_gemini_call_falls_back_to_the_heuristics(monkeypatch):
    from types import SimpleNamespace

    from app.services import analysis
    from app.services.openrouter import OpenRouterError

    class Broken:
        def __init__(self, key):
            pass

        def generate(self, *a, **kw):
            raise OpenRouterError("OpenRouter answered 429")

    monkeypatch.setattr(analysis, "OpenRouter", Broken)
    monkeypatch.setattr(analysis, "get_settings", lambda: SimpleNamespace(openrouter_api_key="k", analysis_model="m"))
    out = analysis.analyze({"title": "Café", "goal": "Order", "targets": ["refill"]}, "B1", [{"role": "user", "text": "hello"}], 30, "English")
    assert out.source != "llm"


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


def test_review_settings_have_defaults_are_saved_and_checked(client):
    s = client.get("/api/users/me").json()["settings"]
    assert (s["rev_new_limit"], s["rev_limit"], s["rev_random"], s["rev_auto_speak"], s["rev_show_image"], s["rev_show_english"], s["rev_show_example"]) == (20, 100, False, False, True, True, True)
    r = client.patch("/api/users/me", json={"settings": {"rev_new_limit": 5, "rev_limit": 40, "rev_random": True, "rev_show_image": False}})
    got = r.json()["settings"]
    assert (got["rev_new_limit"], got["rev_limit"], got["rev_random"], got["rev_show_image"]) == (5, 40, True, False)
    assert client.get("/api/users/me").json()["settings"]["rev_limit"] == 40  # kept on the account
    assert client.patch("/api/users/me", json={"settings": {"rev_limit": 0}}).status_code == 422
    assert client.patch("/api/users/me", json={"settings": {"rev_new_limit": 201}}).status_code == 422
    assert client.patch("/api/users/me", json={"settings": {"rev_random": 1}}).status_code == 422  # a yes or no, not a number
    assert client.patch("/api/users/me", json={"settings": {"rev_new_limit": True}}).status_code == 422
    assert client.get("/api/users/me").json()["settings"]["rev_limit"] == 40  # the bad values changed nothing
