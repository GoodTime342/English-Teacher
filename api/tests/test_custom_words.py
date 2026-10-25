"""Words a learner adds for themselves, one at a time or from a file."""
from app.db import SessionLocal
from app.models import VocabWord


def add(client, **body):
    body.setdefault("pos", "noun")
    body.setdefault("level", "B1")
    return client.post("/api/vocab/words", json=body)


def bulk(client, rows):
    return client.post("/api/vocab/words/import", json={"rows": rows})


def my_words(client):
    return {w["word"]: w for w in client.get("/api/vocab").json()["words"]}


def test_add_a_word_with_pos_level_meaning_and_example(client):
    client.get("/api/vocab")  # starter words
    r = add(client, word="  Serendipity ", pos="noun", level="C1", definition="finding good things by chance", example="It was pure serendipity.")
    assert r.status_code == 200
    body = r.json()
    assert body["existing"] is False
    w = body["word"]
    assert w["word"] == "serendipity" and w["custom"] is True and w["status"] == "due_now"
    assert (w["pos"], w["level"]) == ("noun", "C1")
    assert w["definition"] == "finding good things by chance" and w["example"] == "It was pure serendipity."
    assert my_words(client)["serendipity"]["custom"] is True
    assert client.get("/api/vocab/review").json()  # reviewable straight away


def test_pos_and_level_are_required_and_checked(client):
    assert client.post("/api/vocab/words", json={"word": "nolevel", "pos": "noun"}).status_code == 422
    assert client.post("/api/vocab/words", json={"word": "nopos", "level": "B1"}).status_code == 422
    assert add(client, word="badpos", pos="thing").json()["detail"] == "pos_invalid"
    assert add(client, word="blankpos", pos="  ").json()["detail"] == "pos_invalid"
    assert add(client, word="badlevel", level="Z9").json()["detail"] == "level_invalid"
    assert "badpos" not in my_words(client) and "badlevel" not in my_words(client)


def test_pos_and_level_are_tidied(client):
    w = add(client, word="quickly", pos=" Adv. ", level="b2").json()["word"]
    assert (w["pos"], w["level"]) == ("adverb", "B2")
    assert add(client, word="swim", pos="V", level="a1").json()["word"]["pos"] == "verb"


def test_spelling_rules(client):
    for ok in ["well-known", "o'clock", "ice cream", "A"]:
        assert add(client, word=ok).status_code == 200, ok
    for bad in ["", "   ", "two  --  dashes", "-lead", "trail-", "x2", "café", "hello!", "a" * 81, "<b>x</b>"]:
        assert add(client, word=bad).status_code in (409, 422), bad
    assert add(client, word="hello!").json()["detail"] == "word_invalid"


def test_the_same_word_and_pos_is_refused_but_another_pos_is_fine(client):
    assert add(client, word="Zephyr", pos="noun").status_code == 200
    r = add(client, word="zephyr", pos="noun", level="C2")
    assert r.status_code == 409 and r.json()["detail"] == "already_in_list"
    assert add(client, word="zephyr", pos="verb").status_code == 200  # "book" the noun and "book" the verb are different words
    # a word already in the learner's list from the shared one counts too
    shared = next(w for w in client.get("/api/vocab").json()["words"] if not w["custom"])
    again = add(client, word=shared["word"].upper(), pos=shared["pos"], level=shared["level"])
    assert again.json()["detail"] == "already_in_list"


def test_a_shared_word_is_enrolled_not_copied(client):
    mine = {(w["word"], w["pos"]) for w in client.get("/api/vocab").json()["words"]}
    with SessionLocal() as db:
        row = next(w for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None)) if (w.word, w.pos) not in mine)
        wid, spelling, pos, before = row.id, row.word, row.pos, db.query(VocabWord).count()
    r = add(client, word=spelling.upper(), pos=pos, level="C2", definition="my own meaning").json()
    assert r["existing"] is True and r["word"]["id"] == wid and r["word"]["custom"] is False
    assert r["word"]["definition"] != "my own meaning"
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


def test_first_word_added_does_not_replace_the_starter_words(client):
    client.headers["X-Device-Id"] = "test-device-0003"
    starters = {w["word"] for w in client.get("/api/vocab").json()["words"]}  # a learner who just looked
    assert starters
    client.headers["X-Device-Id"] = "test-device-0004"
    add(client, word="firstofall")  # a learner whose first move is adding a word
    words = my_words(client)
    assert words["firstofall"]["custom"] is True
    assert {w for w, v in words.items() if not v["custom"]} == starters


# ---- from a file ----

def test_import_adds_the_good_rows_and_reports_the_rest(client):
    client.get("/api/vocab")
    shared = next(w for w in client.get("/api/vocab").json()["words"] if not w["custom"])
    with SessionLocal() as db:
        other = next(w for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None), VocabWord.id.not_in([shared["id"]])))
        other = (other.word, other.pos, other.level)
    r = bulk(client, [
        {"word": "Alpha", "pos": "noun", "level": "A1", "definition": "the first", "example": "Alpha comes first."},
        {"word": "beta", "pos": "adj.", "level": "b2"},                       # tidied
        {"word": "alpha", "pos": "noun", "level": "A2"},                      # same word twice in one file
        {"word": "gamma!", "pos": "noun", "level": "A1"},                     # bad spelling
        {"word": "delta", "pos": "thing", "level": "A1"},                     # bad pos
        {"word": "epsilon", "pos": "noun", "level": "D9"},                    # bad level
        {"word": "zeta", "pos": "noun"},                                      # no level
        {"word": "eta", "pos": "noun", "level": "A1", "definition": "x" * 301},
        {"word": shared["word"], "pos": shared["pos"], "level": shared["level"]},  # already in the list
        {"word": other[0], "pos": other[1], "level": other[2]},               # in the shared list: enrolled
        {"pos": "noun", "level": "A1"},                                       # no word
        {"word": 123, "pos": "noun", "level": "A1"},                          # not a word
    ])
    assert r.status_code == 200
    body = r.json()
    assert (body["added"], body["existing"]) == (2, 1)
    assert [(s["row"], s["reason"]) for s in body["skipped"]] == [
        (3, "already_in_list"), (4, "word_invalid"), (5, "pos_invalid"), (6, "level_invalid"), (7, "level_invalid"),
        (8, "text_too_long"), (9, "already_in_list"), (11, "word_invalid"), (12, "word_invalid"),
    ]
    words = my_words(client)
    assert words["alpha"]["custom"] and words["alpha"]["definition"] == "the first" and words["alpha"]["level"] == "A1"
    assert words["beta"]["pos"] == "adjective" and words["beta"]["level"] == "B2"
    assert other[0] in words and not words[other[0]]["custom"]


def test_import_respects_the_limit_and_the_size_of_a_file(client, monkeypatch):
    from app.routers import vocab
    monkeypatch.setattr(vocab, "MAX_OWN_WORDS", 2)
    r = bulk(client, [{"word": w, "pos": "noun", "level": "A1"} for w in ["one", "two", "three", "four"]]).json()
    assert r["added"] == 2 and [s["reason"] for s in r["skipped"]] == ["too_many_words", "too_many_words"]
    assert bulk(client, [{"word": "x", "pos": "noun", "level": "A1"}] * 301).status_code == 422
    assert bulk(client, ["not an object"]).status_code == 422
    assert bulk(client, []).json() == {"added": 0, "existing": 0, "skipped": []}


def test_imported_words_are_private_too(client):
    bulk(client, [{"word": "privateone", "pos": "noun", "level": "A1"}])
    client.headers["X-Device-Id"] = "test-device-0002"
    assert "privateone" not in my_words(client)
    assert bulk(client, [{"word": "privateone", "pos": "noun", "level": "C1"}]).json()["added"] == 1
