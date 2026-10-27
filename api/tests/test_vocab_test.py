import random

import pytest

from app.services import vocab_test as vt


def learner(known: int, noise: float = 0.0, fakes: float = 0.0, seed: int = 0):
    """A learner who knows the `known` commonest words (and ticks a made-up word with chance `fakes`)."""
    rng = random.Random(seed)

    def tick(item: dict) -> bool:
        if item["fake"]:
            return rng.random() < fakes
        r = vt.rank_of(item["word"])
        return r <= known if rng.random() >= noise else r > known

    return tick


def take(known: int, **kw) -> dict:
    rng = random.Random(kw.get("seed", 0))
    tick = learner(known, **kw)
    first = vt.phase1(rng)
    answers = [(i["word"], i["fake"], tick(i)) for i in first]
    rough = vt.estimate(answers)["size"]
    second = vt.phase2(max(rough, 1), {w for w, _f, _t in answers}, rng)
    answers += [(i["word"], i["fake"], tick(i)) for i in second]
    return vt.estimate(answers)


def test_the_lists_are_there():
    assert len(vt.ranked()) >= 15000 and len(vt.made_up()) >= 40
    assert not set(vt.made_up()) & set(vt.ranked())


def test_phase_one_spans_easy_to_hard():
    items = vt.phase1(random.Random(1))
    real = [i["word"] for i in items if not i["fake"]]
    ranks = [vt.rank_of(w) for w in real]
    assert len(real) == vt.PHASE1 and sum(i["fake"] for i in items) == vt.FAKE1
    assert ranks == sorted(ranks) and ranks[0] < 300 and ranks[-1] > 10000


def test_phase_two_is_around_the_estimate_and_new():
    seen = {i["word"] for i in vt.phase1(random.Random(2))}
    items = vt.phase2(5000, seen, random.Random(2))
    real = [i["word"] for i in items if not i["fake"]]
    assert not set(real) & seen and len(real) >= vt.PHASE2 - 3
    ranks = [vt.rank_of(w) for w in real]
    assert ranks == sorted(ranks) and 1500 < min(ranks) and max(ranks) > 8000
    assert sum(i["fake"] for i in items) == vt.FAKE2


def test_phase_two_for_a_small_vocabulary_starts_at_the_commonest_words():
    items = vt.phase2(50, set(), random.Random(3))
    assert min(vt.rank_of(i["word"]) for i in items if not i["fake"]) < 60


@pytest.mark.parametrize("known", [400, 1500, 3000, 6000, 12000])
def test_the_estimate_is_near_what_the_learner_knows(known):
    est = take(known, seed=known)
    assert abs(est["size"] - known) <= 0.2 * known + 150
    assert est["low"] <= est["size"] <= est["high"] and est["reliable"]


def test_a_forgetful_learner_still_lands_close():
    est = take(5000, noise=0.08, seed=4)
    assert abs(est["size"] - 5000) <= 1500


def test_ticking_made_up_words_lowers_the_size_and_the_trust():
    honest = take(6000, seed=5)
    boaster = take(6000, fakes=0.6, seed=5)
    assert boaster["size"] < honest["size"] * 0.6 and not boaster["reliable"]


def test_nothing_ticked_and_everything_ticked():
    none = vt.estimate([(w, False, False) for w in vt.ranked()[:50]])
    assert none["size"] <= 5 and none["level"] == "A1"
    everything = vt.estimate([(w, False, True) for w in vt.ranked()[::300]])
    assert everything["size"] >= len(vt.ranked()) - 400 and everything["level"] == "C2"


def test_levels():
    assert [vt.level_of(n) for n in (0, 999, 1000, 2499, 2500, 4499, 4500, 6999, 7000, 8700, 10499, 10500, 20000)] == ["A1", "A1", "A2", "A2", "B1", "B1", "B2", "B2", "C1", "C1", "C1", "C2", "C2"]


def test_api_round_trip(client):
    start = client.post("/api/vocab-test/start").json()["words"]
    answers = [{"word": i["word"], "fake": i["fake"], "ticked": not i["fake"] and vt.rank_of(i["word"]) <= 3000} for i in start]
    nxt = client.post("/api/vocab-test/next", json={"answers": answers}).json()
    assert 1000 < nxt["rough"] < 6000 and len(nxt["words"]) == vt.PHASE2 + vt.FAKE2
    answers += [{"word": i["word"], "fake": i["fake"], "ticked": not i["fake"] and vt.rank_of(i["word"]) <= 3000} for i in nxt["words"]]
    done = client.post("/api/vocab-test/finish", json={"answers": answers}).json()
    assert abs(done["result"]["size"] - 3000) < 700 and done["result"]["level"] in ("B1", "B2")
    assert all(not w["in_my_list"] for w in done["learn"])
    assert client.get("/api/vocab-test").json()["results"][0]["size"] == done["result"]["size"]


def test_api_refuses_unknown_words(client):
    start = client.post("/api/vocab-test/start").json()["words"]
    answers = [{"word": i["word"], "fake": i["fake"], "ticked": True} for i in start]
    answers[0] = {"word": "zzzqx", "fake": False, "ticked": True}
    assert client.post("/api/vocab-test/finish", json={"answers": answers}).status_code == 422
    answers[0] = {"word": start[0]["word"], "fake": not start[0]["fake"], "ticked": True}
    assert client.post("/api/vocab-test/finish", json={"answers": answers}).status_code == 422


def test_the_progress_page_shows_the_same_level_sizes_as_the_vocabulary_test(client):
    shown = {l["level"]: l["words_from"] for l in client.get("/api/progress").json()["levels"]}
    assert shown == dict(vt.LEVEL_STARTS)
