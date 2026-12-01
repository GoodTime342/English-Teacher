"""The app dictionary (shared words, searchable by everyone) versus a learner's own list."""
from app.db import SessionLocal
from app.models import VocabWord
from tests.vocab.test_custom_words import add, my_words


def make(*specs):
    """Shared words: (word, pos, level)."""
    with SessionLocal() as db:
        for word, pos, level in specs:
            db.add(VocabWord(word=word, pos=pos, level=level, definition=f"{word} means something.", example=f"A sentence with {word}."))
        db.commit()


RUN = [("run", "noun", "A1"), ("run", "verb", "A1"), ("runner", "noun", "A2"), ("running", "noun", "A2"), ("runaway", "noun", "B1"), ("runway", "noun", "B1"),
       ("rule", "noun", "A1"), ("rude", "adjective", "A1"), ("rural", "adjective", "B2"), ("sprint", "noun", "B2"), ("prune", "verb", "C1")]


def search(client, q, **kw):
    params = {"q": q, **kw}
    r = client.get("/api/vocab/dictionary", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_typing_ru_lists_the_words_that_start_with_it(client):
    make(*RUN)
    r = search(client, "ru", limit=50)
    words = [(w["word"], w["pos"]) for w in r["items"]]
    assert set(words) == {("run", "noun"), ("run", "verb"), ("runner", "noun"), ("running", "noun"), ("runaway", "noun"), ("runway", "noun"), ("rule", "noun"), ("rude", "adjective"), ("rural", "adjective")}
    assert r["total"] == 9
    assert ("sprint", "noun") not in words and ("prune", "verb") not in words  # starts with, not contains


def test_the_exact_word_comes_first_then_the_common_ones(client):
    make(*RUN)
    words = [w["word"] for w in search(client, "run", limit=50)["items"]]
    assert words[:2] == ["run", "run"]  # both parts of speech of the exact word
    assert words[2:] == ["runner", "running", "runaway", "runway"]  # then A2, A2, B1, B1; alphabetical inside a level
    assert [w["word"] for w in search(client, "ru")["items"]][:4] == ["rude", "rule", "run", "run"]  # A1 words before the rest


def test_case_and_spaces_do_not_matter_and_wildcards_are_plain_characters(client):
    make(*RUN, ("ice cream", "noun", "A1"), ("under", "adverb", "A1"))
    assert search(client, "  RUN ")["total"] == search(client, "run")["total"] == 6
    assert [w["word"] for w in search(client, "ice  c")["items"]] == ["ice cream"]
    assert search(client, "%")["total"] == 0 and search(client, "_")["total"] == 0  # not "match anything"
    assert search(client, "r_n")["total"] == 0


def test_paging_and_the_total(client):
    make(*RUN)
    first = search(client, "ru", limit=3)
    second = search(client, "ru", limit=3, offset=3)
    assert len(first["items"]) == 3 and first["total"] == second["total"] == 9
    assert not {w["id"] for w in first["items"]} & {w["id"] for w in second["items"]}
    assert search(client, "ru", offset=100)["items"] == []
    assert client.get("/api/vocab/dictionary", params={"q": "ru", "limit": 0}).status_code == 422
    assert client.get("/api/vocab/dictionary", params={"q": "ru", "limit": 51}).status_code == 422


def test_no_query_only_says_how_big_the_dictionary_is(client):
    make(*RUN)
    with SessionLocal() as db:
        shared = db.query(VocabWord).filter(VocabWord.user_id.is_(None)).count()
    assert search(client, "") == {"total": shared, "items": []}
    assert search(client, "   ")["items"] == []


def test_each_word_says_whether_it_is_in_my_list(client):
    make(*RUN)
    ids = {(w["word"], w["pos"]): w["id"] for w in search(client, "run", limit=50)["items"]}
    assert all(not w["in_my_list"] for w in search(client, "run")["items"])
    assert client.post(f"/api/vocab/dictionary/{ids[('run', 'verb')]}").status_code == 200
    got = {(w["word"], w["pos"]): w["in_my_list"] for w in search(client, "run", limit=50)["items"]}
    assert got[("run", "verb")] is True and got[("run", "noun")] is False and got[("runner", "noun")] is False
    client.headers["X-Device-Id"] = "test-device-0002"  # another learner has their own list
    assert all(not w["in_my_list"] for w in search(client, "run")["items"])


def test_adding_a_word_puts_it_in_my_list_and_not_in_the_dictionary(client):
    make(*RUN)
    run = next(w for w in search(client, "run")["items"] if w["pos"] == "verb")
    r = client.post(f"/api/vocab/dictionary/{run['id']}")
    assert r.status_code == 200
    body = r.json()
    assert body["already"] is False and body["word"]["word"] == "run" and body["word"]["custom"] is False and body["word"]["status"] == "new"
    assert body["word"]["definition"] == "run means something."
    mine = my_words(client)
    assert mine["run"]["id"] == run["id"]  # the list points at the dictionary's word: nothing was copied
    with SessionLocal() as db:
        assert db.query(VocabWord).filter(VocabWord.word == "run", VocabWord.pos == "verb").count() == 1


def test_adding_twice_is_harmless(client):
    make(*RUN)
    run = search(client, "runner")["items"][0]
    assert client.post(f"/api/vocab/dictionary/{run['id']}").json()["already"] is False
    client.post(f"/api/vocab/{run['id']}/review", json={"grade": "good"})
    again = client.post(f"/api/vocab/dictionary/{run['id']}").json()
    assert again["already"] is True and again["word"]["reps"] == 1  # progress is kept
    assert sum(1 for w in client.get("/api/vocab").json()["words"] if w["word"] == "runner") == 1


def test_a_first_word_added_from_the_dictionary_keeps_the_starter_words(client):
    make(*RUN)
    client.headers["X-Device-Id"] = "test-device-0003"
    starters = {w["word"] for w in client.get("/api/vocab").json()["words"]}
    client.headers["X-Device-Id"] = "test-device-0004"
    run = search(client, "rural")["items"][0]
    client.post(f"/api/vocab/dictionary/{run['id']}")
    assert {w for w, v in my_words(client).items() if w != "rural"} >= starters - {"rural"}


def test_learners_own_words_are_not_in_the_app_dictionary(client):
    make(*RUN)
    add(client, word="runtime", pos="noun", level="C1", definition="mine")
    assert "runtime" not in [w["word"] for w in search(client, "run", limit=50)["items"]]
    client.headers["X-Device-Id"] = "test-device-0002"
    add(client, word="runabout", pos="noun", level="C1")
    assert "runtime" not in [w["word"] for w in search(client, "run", limit=50)["items"]]
    own = my_words(client)["runabout"]
    assert client.post(f"/api/vocab/dictionary/{own['id']}").status_code == 404  # not a dictionary word
    client.headers["X-Device-Id"] = "test-device-0001"
    mine = my_words(client)["runtime"]
    client.headers["X-Device-Id"] = "test-device-0002"
    assert client.post(f"/api/vocab/dictionary/{mine['id']}").status_code == 404  # nor someone else's
    assert client.post("/api/vocab/dictionary/999999").status_code == 404


def test_a_dictionary_word_can_leave_my_list_but_stays_in_the_dictionary(client):
    make(*RUN)
    run = search(client, "runner")["items"][0]
    client.post(f"/api/vocab/dictionary/{run['id']}")
    assert "runner" in my_words(client) and search(client, "runner")["items"][0]["in_my_list"] is True
    assert client.delete(f"/api/vocab/{run['id']}").status_code == 204
    assert "runner" not in my_words(client)
    assert search(client, "runner")["total"] == 1 and search(client, "runner")["items"][0]["in_my_list"] is False  # still there to add again
    assert client.delete(f"/api/vocab/{run['id']}").status_code == 404  # no longer in the list
    assert client.post(f"/api/vocab/dictionary/{run['id']}").status_code == 200  # and it can come back, as new


def test_the_pictures_of_dictionary_words_show_in_the_search(client):
    make(("sprinter", "noun", "A1"))
    with SessionLocal() as db:
        db.query(VocabWord).filter(VocabWord.word == "sprinter").one().image_url = "https://static.arasaac.org/pictograms/1/1_300.png"
        db.commit()
    assert search(client, "sprinter")["items"][0]["image"] == "https://static.arasaac.org/pictograms/1/1_300.png"
    assert search(client, "run")["items"] == [] or all(w["image"] is None for w in search(client, "run")["items"])


def test_the_search_needs_a_learner(client):
    client.headers.pop("X-Device-Id")
    assert client.get("/api/vocab/dictionary", params={"q": "ru"}).status_code == 401
    assert client.post("/api/vocab/dictionary/1").status_code == 401
