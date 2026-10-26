"""Adding a word from the dictionary after looking at its meanings: keep the ones wanted, and word the meaning and the example."""

from app.db import SessionLocal
from app.models import VocabWord
from app.services import senses

BASE = {"pos": None, "level": None, "image": None, "image_credit": None}  # what a learner who left the rest alone has


def word(vi="đánh giá cao; quý trọng; coi là, cho là", example="She is held in great esteem."):
    with SessionLocal() as db:
        w = VocabWord(word="zzesteem", pos="verb", level="B2", definition="To respect.", definition_vi=vi, example=example)
        db.add(w)
        db.commit()
        return w.id


def entry(client, wid):
    items = client.get("/api/vocab/dictionary", params={"q": "zzesteem"}).json()["items"]
    return next(w for w in items if w["id"] == wid)


def mine(client, wid):
    return next(w for w in client.get("/api/vocab").json()["words"] if w["id"] == wid)


def test_the_meanings_are_split_and_a_choice_is_stored_in_order(client):
    assert senses.split("a; b ;; c") == ["a", "b", "c"] and senses.split(None) == []
    assert senses.pick([2, 0, 2], 3) == [0, 2]
    assert senses.pick(None, 3) is None and senses.pick([0, 1, 2], 3) is None and senses.pick([1], 1) is None and senses.pick([], 3) is None
    assert senses.chosen("a; b; c", [0, 2]) == "a; c" and senses.chosen("a; b", None) == "a; b" and senses.chosen("a; b", [9]) == "a; b"


def test_adding_without_a_choice_adds_all_the_meanings_as_before(client):
    wid = word()
    r = client.post(f"/api/vocab/dictionary/{wid}").json()
    assert r["already"] is False and r["mine"] == {**BASE, "senses": None, "definition": None, "example": None}
    assert mine(client, wid)["definition_vi"] == "đánh giá cao; quý trọng; coi là, cho là"
    e = entry(client, wid)
    assert e["in_my_list"] and e["my_senses"] is None and e["my_definition"] is None
    assert client.post(f"/api/vocab/dictionary/{wid}").json()["already"] is True


def test_the_learner_keeps_only_the_meanings_they_did_not_know_and_reviews_only_those(client):
    wid = word()
    r = client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [2], "definition": "coi là, cho là"}).json()
    assert r["mine"] == {**BASE, "senses": [2], "definition": None, "example": None}  # the text is what the dictionary shows for that choice: no override
    assert mine(client, wid)["definition_vi"] == "coi là, cho là"
    e = entry(client, wid)
    assert e["my_senses"] == [2] and e["in_my_list"]


def test_the_learner_can_word_the_meaning_and_the_example_themselves(client):
    wid = word()
    r = client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0], "definition": "rất kính trọng ai đó", "example": "I esteem my teacher."}).json()
    assert r["mine"] == {**BASE, "senses": [0], "definition": "rất kính trọng ai đó", "example": "I esteem my teacher."}
    w = mine(client, wid)
    assert w["definition_vi"] == "rất kính trọng ai đó" and w["example"] == "I esteem my teacher."
    e = entry(client, wid)
    assert e["my_definition"] == "rất kính trọng ai đó" and e["my_example"] == "I esteem my teacher."
    assert e["definition_vi"] == "đánh giá cao; quý trọng; coi là, cho là" and e["example"] == "She is held in great esteem."  # the dictionary's own is not changed


def test_sending_the_choice_again_changes_it_and_clearing_the_text_goes_back_to_the_dictionarys(client):
    wid = word()
    client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0], "definition": "my own"})
    r = client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0, 1], "definition": "đánh giá cao; quý trọng"}).json()
    assert r["already"] is False and r["mine"]["senses"] == [0, 1] and r["mine"]["definition"] is None
    assert mine(client, wid)["definition_vi"] == "đánh giá cao; quý trọng"
    assert client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0, 1], "definition": "đánh giá cao; quý trọng"}).json()["already"] is True


def test_all_meanings_chosen_is_the_same_as_all(client):
    wid = word()
    r = client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0, 1, 2]}).json()
    assert r["mine"]["senses"] is None


def test_a_meaning_that_is_not_there_is_refused_and_texts_are_limited(client):
    wid = word()
    assert client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [3]}).status_code == 422
    assert client.post(f"/api/vocab/dictionary/{wid}", json={"definition": "x" * 501}).status_code == 422
    assert client.post(f"/api/vocab/dictionary/{wid}", json={"example": "x" * 301}).status_code == 422
    assert client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [-1]}).status_code == 422
    assert client.get("/api/vocab").json()["words"] == [] or all(w["id"] != wid for w in client.get("/api/vocab").json()["words"])


def test_an_add_without_a_body_keeps_what_the_learner_chose_before(client):
    wid = word()
    client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [1], "definition": "tôn trọng"})
    r = client.post(f"/api/vocab/dictionary/{wid}").json()
    assert r["already"] is True and r["mine"]["definition"] == "tôn trọng" and r["mine"]["senses"] == [1]


def test_a_word_with_one_meaning_ignores_the_choice_of_meanings(client):
    wid = word(vi="một nghĩa")
    r = client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0], "definition": "nghĩa của tôi"}).json()
    assert r["mine"] == {**BASE, "senses": None, "definition": "nghĩa của tôi", "example": None}


def test_the_choice_is_private_to_the_learner(client):
    wid = word()
    client.post(f"/api/vocab/dictionary/{wid}", json={"senses": [0], "definition": "private text"})
    client.headers["X-Device-Id"] = "another-device-02"
    e = entry(client, wid)
    assert not e["in_my_list"] and e["my_definition"] is None and e["my_senses"] is None
    client.post(f"/api/vocab/dictionary/{wid}")
    assert mine(client, wid)["definition_vi"] == "đánh giá cao; quý trọng; coi là, cho là"
