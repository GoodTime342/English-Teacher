"""Checks on the content itself, so a typo in a question or a missing translation fails a test instead of reaching learners."""

import re
from collections import Counter

from app.seed_data import PLACEMENT_QUESTIONS, SCENARIOS
from app.services.levels import LEVELS

VIETNAMESE = re.compile(r"[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]", re.I)
BY_LEVEL = {lv: [q for q in PLACEMENT_QUESTIONS if q["level"] == lv] for lv in LEVELS}


def test_scenario_ids_are_unique_slugs():
    ids = [s["id"] for s in SCENARIOS]
    assert len(ids) == len(set(ids))
    assert all(re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", i) for i in ids)


def test_every_scenario_is_complete_and_sensible():
    for s in SCENARIOS:
        where = s["id"]
        assert s["level"] in LEVELS, where
        assert 3 <= s["minutes"] <= 30, where
        for field in ("title", "description", "goal", "opener"):
            assert s[field].strip() and s[field] == s[field].strip(), f"{where}.{field}"
        assert s["opener"][-1] in "?.!" and len(s["opener"]) < 200, where
        assert len(s["targets"]) == 4, where
        assert len({t.lower() for t in s["targets"]}) == 4, f"{where} repeats a target"
        assert all(t == t.strip() and t for t in s["targets"]), where


def test_every_scenario_has_vietnamese_text_that_is_really_vietnamese():
    for s in SCENARIOS:
        for field in ("title_vi", "description_vi", "goal_vi"):
            text = s[field]
            assert text.strip(), f"{s['id']}.{field} is empty"
            assert VIETNAMESE.search(text), f"{s['id']}.{field} does not look Vietnamese: {text!r}"
            assert text != s[field.removesuffix("_vi")], f"{s['id']}.{field} was not translated"


def test_scenarios_cover_every_level():
    count = Counter(s["level"] for s in SCENARIOS)
    assert all(count[lv] >= 2 for lv in LEVELS[:5]), count
    assert count["C2"] >= 1, count
    assert len({s["title"] for s in SCENARIOS}) == len(SCENARIOS)


def test_placement_has_five_questions_for_each_level_from_a1_to_c1():
    assert [lv for lv in LEVELS if BY_LEVEL[lv]] == LEVELS[:5]
    assert all(len(BY_LEVEL[lv]) == 5 for lv in LEVELS[:5])


def test_placement_runs_from_easiest_to_hardest_with_consecutive_positions():
    assert [q["position"] for q in PLACEMENT_QUESTIONS] == list(range(1, len(PLACEMENT_QUESTIONS) + 1))
    order = [LEVELS.index(q["level"]) for q in PLACEMENT_QUESTIONS]
    assert order == sorted(order)


def test_every_placement_question_is_well_formed():
    prompts = set()
    for q in PLACEMENT_QUESTIONS:
        where = f"#{q['position']} {q['prompt']}"
        assert len(q["options"]) == 4, where
        assert len({o.lower() for o in q["options"]}) == 4, f"{where} repeats an option"
        assert all(o.strip() for o in q["options"]), where
        assert 0 <= q["answer"] < 4, where
        assert "___" in q["prompt"] or q["prompt"].startswith("Choose"), where
        assert q["prompt"] not in prompts, f"{where} is a duplicate"
        prompts.add(q["prompt"])


def test_the_right_answer_is_not_always_in_the_same_place():
    used = Counter(q["answer"] for q in PLACEMENT_QUESTIONS)
    assert set(used) == {0, 1, 2, 3}
    assert max(used.values()) <= 9, used  # nobody can score well by always picking one position


def test_the_served_questions_match_the_seed(client):
    served = client.get("/api/placement/questions").json()
    assert [q["prompt"] for q in served] == [q["prompt"] for q in PLACEMENT_QUESTIONS]


def _score(client, right_levels: dict[str, int]) -> dict:
    """Answer correctly `n` questions at each level named, wrongly everywhere else."""
    qs = client.get("/api/placement/questions").json()
    seen: Counter = Counter()
    answers = []
    for served, key in zip(qs, PLACEMENT_QUESTIONS):
        lv = key["level"]
        seen[lv] += 1
        correct = seen[lv] <= right_levels.get(lv, 0)
        answers.append({"question_id": served["id"], "choice": key["answer"] if correct else (key["answer"] + 1) % 4})
    return client.post("/api/placement", json={"answers": answers}).json()


def test_placement_places_a_learner_at_the_last_level_they_pass(client):
    assert _score(client, {"A1": 5, "A2": 5, "B1": 5})["level"] == "B1"
    assert _score(client, {"A1": 5})["level"] == "A1"
    assert _score(client, {"A1": 2})["level"] == "A1"  # cannot go below A1
    r = _score(client, {"A1": 3, "A2": 3, "B1": 3, "B2": 3, "C1": 2})  # three of five passes, two does not
    assert r["level"] == "B2" and r["score"] == 14
    assert r["by_level"]["C1"] == {"right": 2, "asked": 5}


def test_a_lucky_guess_on_a_hard_level_does_not_raise_the_placement(client):
    # fails A2 (1 of 5) but gets everything right above it: still placed at A1
    assert _score(client, {"A1": 5, "A2": 1, "B1": 5, "B2": 5, "C1": 5})["level"] == "A1"
