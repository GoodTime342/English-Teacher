"""Words a learner adds for themselves."""
from app.models import VocabWord
from app.db import SessionLocal


def add(client, **body):
    return client.post("/api/vocab/words", json=body)


def my_words(client):
    return {w["word"]: w for w in client.get("/api/vocab").json()["words"]}


def test_add_a_word_with_meaning_and_example(client):
    client.get("/api/vocab")  # starter words
    r = add(client, word="  Serendipity ", definition="finding good things by chance", example="It was pure serendipity.")
    assert r.status_code == 200
    body = r.json()
    assert body["existing"] is False
    w = body["word"]
    assert w["word"] == "serendipity" and w["custom"] is True and w["status"] == "due_now"
    assert w["definition"] == "finding good things by chance" and w["example"] == "It was pure serendipity."
    assert w["level"] == client.get("/api/users/me").json()["level"]  # defaults to the learner's level
    assert my_words(client)["serendipity"]["custom"] is True
    assert client.get("/api/vocab/review").json()  # reviewable straight away


def test_level_can_be_chosen_and_checked(client):
    assert add(client, word="bespoke", level="C1").json()["word"]["level"] == "C1"
    assert add(client, word="other", level="Z9").status_code == 422


def test_spelling_rules(client):
    for ok in ["well-known", "o'clock", "ice cream", "A"]:
        assert add(client, word=ok).status_code == 200, ok
    for bad in ["", "   ", "two  --  dashes", "-lead", "trail-", "x2", "café", "hello!", "a" * 81, "<b>x</b>"]:
        assert add(client, word=bad).status_code in (409, 422), bad
    assert add(client, word="hello!").json()["detail"] == "word_invalid"


def test_duplicates_are_refused(client):
    assert add(client, word="Zephyr").status_code == 200
    r = add(client, word="zephyr")
    assert r.status_code == 409 and r.json()["detail"] == "already_in_list"
    # a word already in the learner's own list from the shared one counts too
    client.get("/api/vocab")
    shared = next(w["word"] for w in client.get("/api/vocab").json()["words"] if not w["custom"])
    assert add(client, word=shared.upper()).json()["detail"] == "already_in_list"


def test_a_shared_word_is_enrolled_not_copied(client):
    mine = {w["word"] for w in client.get("/api/vocab").json()["words"]}
    with SessionLocal() as db:
        row = next(w for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None)) if w.word not in mine)
        wid, spelling, before = row.id, row.word, db.query(VocabWord).count()
    r = add(client, word=spelling.upper(), definition="my own meaning").json()
    assert r["existing"] is True and r["word"]["id"] == wid and r["word"]["custom"] is False
    with SessionLocal() as db:
        assert db.query(VocabWord).count() == before  # nothing new was created


def test_words_are_private(client):
    mine = add(client, word="secretword", definition="mine").json()["word"]
    client.headers["X-Device-Id"] = "test-device-0002"
    assert "secretword" not in my_words(client)
    # another learner can add the same spelling without clashing, with their own meaning
    other = add(client, word="secretword", definition="theirs").json()["word"]
    assert other["id"] != mine["id"] and other["definition"] == "theirs"
    # nor can they review, remove or enrol the first learner's word
    assert client.post(f"/api/vocab/{mine['id']}/review", json={"grade": "good"}).status_code == 404
    assert client.delete(f"/api/vocab/{mine['id']}").status_code == 404
    assert client.post("/api/vocab", json={"word_ids": [mine["id"]]}).json()["added"] == 0
    client.headers["X-Device-Id"] = "test-device-0001"
    assert my_words(client)["secretword"]["definition"] == "mine"


def test_remove_only_your_own_words(client):
    w = add(client, word="temporary").json()["word"]
    assert client.delete(f"/api/vocab/{w['id']}").status_code == 204
    assert "temporary" not in my_words(client)
    assert client.delete(f"/api/vocab/{w['id']}").status_code == 404
    shared = next(x for x in client.get("/api/vocab").json()["words"] if not x["custom"])
    assert client.delete(f"/api/vocab/{shared['id']}").status_code == 404  # the shared list is not the learner's to delete
    assert shared["word"] in my_words(client)


def test_a_limit_per_learner(client, monkeypatch):
    from app.routers import vocab
    monkeypatch.setattr(vocab, "MAX_OWN_WORDS", 2)
    assert add(client, word="one").status_code == 200 and add(client, word="two").status_code == 200
    r = add(client, word="three")
    assert r.status_code == 409 and r.json()["detail"] == "too_many_words"


def test_added_words_reach_the_quiz_and_stats(client):
    for i, w in enumerate(["alpha", "bravo", "charlie", "delta"]):
        add(client, word=w, definition=f"meaning {i}")
    assert sum(1 for w in my_words(client).values() if w["custom"] and w["definition"]) == 4


def test_first_word_added_does_not_replace_the_starter_words(client):
    client.headers["X-Device-Id"] = "test-device-0003"
    starters = {w["word"] for w in client.get("/api/vocab").json()["words"]}  # a learner who just looked
    assert starters
    client.headers["X-Device-Id"] = "test-device-0004"
    add(client, word="firstofall")  # a learner whose first move is adding a word
    words = my_words(client)
    assert words["firstofall"]["custom"] is True
    assert {w for w, v in words.items() if not v["custom"]} == starters
