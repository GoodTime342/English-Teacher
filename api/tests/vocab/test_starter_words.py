"""The 20 starter words (app/starter_words.py): a written list, A2 to B1, one clear meaning each, given to a new learner up to B1."""
from app.starter_words import STARTER_LIST
from app.schemas import POS_LIST


def test_the_list_is_twenty_distinct_words_at_a2_or_b1_with_everything_filled_in():
    assert len(STARTER_LIST) == 20
    assert len({(w["word"], w["pos"]) for w in STARTER_LIST}) == 20
    for w in STARTER_LIST:
        assert w["level"] in ("A2", "B1") and w["pos"] in POS_LIST
        assert w["definition"] and w["definition_vi"] and w["example"] and w["phonetic"].startswith("/")
        assert w["word"] in w["example"].lower() or w["word"][:-1] in w["example"].lower()  # the example uses the word
        assert ";" not in w["definition"]


def test_a_new_beginner_gets_those_twenty_with_the_written_meanings(client):
    words = client.get("/api/vocab").json()["words"]
    assert sorted(w["word"] for w in words) == sorted(w["word"] for w in STARTER_LIST)
    by = {w["word"]: w for w in words}
    assert by["decide"]["level"] == "A2" and by["decide"]["definition_vi"] == "quyết định"
