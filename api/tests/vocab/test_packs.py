"""Word sets: open one, put the word in your list or say you know it, and the next word comes."""
import json
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import KnownWord, UserVocab, VocabWord
from app.services import packs

WORDS = ["zebra", "yacht", "xylophone", "walrus", "vortex", "missingword"]  # the last one is not in the dictionary


@pytest.fixture()
def sets(client, monkeypatch):
    with SessionLocal() as db:
        for i, w in enumerate(WORDS[:-1]):
            db.add(VocabWord(word=w, pos="noun", level="B2", definition=f"def {w}", example=f"ex {w}"))
        db.add(VocabWord(word="zebra", pos="verb", level="B2", definition="", example=""))  # a second entry: the one with a meaning is used
        db.commit()
    fake = {"demo": {"id": "demo", "title": "Demo", "title_vi": "Mẫu", "description": "d", "description_vi": "m", "source": "s", "license": "CC BY-SA 4.0", "url": "https://example.org", "words": WORDS},
            "empty": {"id": "empty", "title": "Empty", "title_vi": "Trống", "description": "", "description_vi": "", "source": "", "license": "", "url": "", "words": ["nothere"]}}
    monkeypatch.setattr(packs, "definitions", lambda: fake)
    monkeypatch.setattr(packs, "_matched", None)
    yield fake
    monkeypatch.setattr(packs, "_matched", None)


def test_the_list_counts_only_words_the_dictionary_has_and_hides_empty_sets(client, sets):
    r = client.get("/api/packs").json()
    assert [p["id"] for p in r] == ["demo-1"]
    assert r[0]["set"] == "demo" and (r[0]["part"], r[0]["parts"]) == (1, 1)
    assert r[0]["total"] == 5 and r[0]["left"] == 5 and r[0]["added"] == 0 and r[0]["known"] == 0
    assert r[0]["source"] == "s" and r[0]["license"] == "CC BY-SA 4.0"


def test_the_first_word_is_offered_with_its_meaning_and_the_set_is_walked_in_order(client, sets):
    c = client.get("/api/packs/demo-1").json()
    assert c["word"]["word"] == "zebra" and c["word"]["definition"] == "def zebra" and c["word"]["pos"] == "noun"
    c = client.post(f"/api/packs/demo-1/words/{c['word']['id']}/known").json()
    assert c["word"]["word"] == "yacht"
    assert c["pack"]["known"] == 1 and c["pack"]["left"] == 4


def test_adding_puts_the_word_in_the_list_and_moves_on(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    c = client.post(f"/api/packs/demo-1/words/{first['id']}/add").json()
    assert c["word"]["word"] == "yacht" and c["pack"]["added"] == 1
    assert first["id"] in {w["id"] for w in client.get("/api/vocab").json()["words"]}
    with SessionLocal() as db:
        assert db.get(UserVocab, (db.scalars(select(UserVocab.user_id)).first(), first["id"])).added_at is not None


def test_a_word_already_in_the_list_is_not_offered(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/vocab/dictionary/{first['id']}")  # added from the dictionary tab
    assert client.get("/api/packs/demo-1").json()["word"]["word"] == "yacht"


def test_through_the_set_there_is_no_next_word(client, sets):
    c = client.get("/api/packs/demo-1").json()
    for n in range(5):
        c = client.post(f"/api/packs/demo-1/words/{c['word']['id']}/{'add' if n % 2 else 'known'}").json()
    assert c["word"] is None and c["pack"]["left"] == 0 and c["pack"]["added"] + c["pack"]["known"] == 5


def test_a_known_word_can_be_taken_back(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/packs/demo-1/words/{first['id']}/known")
    c = client.delete(f"/api/packs/demo-1/words/{first['id']}/known").json()
    assert c["word"]["id"] == first["id"] and c["pack"]["known"] == 0


def test_adding_a_word_you_said_you_know_makes_it_a_word_to_learn(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/packs/demo-1/words/{first['id']}/known")
    c = client.post(f"/api/packs/demo-1/words/{first['id']}/add").json()
    assert c["pack"]["added"] == 1 and c["pack"]["known"] == 0
    with SessionLocal() as db:
        assert db.scalars(select(KnownWord)).first() is None


def test_each_learner_has_their_own_progress(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/packs/demo-1/words/{first['id']}/known")
    client.headers["X-Device-Id"] = "second-learner-0002"
    assert client.get("/api/packs/demo-1").json()["word"]["word"] == "zebra"


def test_unknown_set_or_a_word_that_is_not_in_it(client, sets):
    assert client.get("/api/packs/nope").status_code == 404
    assert client.post("/api/packs/nope/words/1/add").status_code == 404
    with SessionLocal() as db:
        other = db.scalars(select(VocabWord.id).where(VocabWord.word.notin_(WORDS))).first()
    assert client.post(f"/api/packs/demo-1/words/{other}/known").status_code == 404
    assert client.post(f"/api/packs/demo-1/words/{other}/add").status_code == 404


def test_the_shipped_file_is_well_formed():
    defs = json.loads(packs.DATA.read_text(encoding="utf-8"))["packs"]
    assert len({p["id"] for p in defs}) == len(defs) >= 10
    for p in defs:
        assert p["words"] and len(set(p["words"])) == len(p["words"]) and all(w == w.lower() for w in p["words"])
        assert p["title"] and p["title_vi"] and p["description"] and p["description_vi"] and p["source"] and p["license"].startswith("CC BY-SA")
    assert next(p for p in defs if p["id"] == "toeic-500")["words"].__len__() == 500


def test_picture_progress_counts_recent_words_with_and_without_a_picture(client, sets):
    me = client.get("/api/vocab").json()["words"]  # starters (added just now, no picture)
    base = client.get("/api/vocab/pictures").json()
    assert base["recent"] == len(me) and base["recent_with_picture"] == 0 and base["days"] == 3
    with SessionLocal() as db:
        w = db.scalars(select(VocabWord).where(VocabWord.word == "zebra", VocabWord.definition != "")).first()
        w.image_url = "https://example.org/z.png"
        wid = w.id
        db.commit()
    client.post(f"/api/packs/demo-1/words/{wid}/add")
    r = client.get("/api/vocab/pictures").json()
    assert r["recent"] == len(me) + 1 and r["recent_with_picture"] == 1 and r["with_picture"] == 1
    with SessionLocal() as db:  # words added a week ago are not "recent", words from before this was kept have no date
        rows = db.scalars(select(UserVocab)).all()
        rows[0].added_at = datetime.now(timezone.utc) - timedelta(days=7)
        rows[1].added_at = None
        db.commit()
    assert client.get("/api/vocab/pictures").json()["recent"] == len(me) + 1 - 2


def test_the_overview_lists_every_word_with_where_the_learner_stands(client, sets):
    first = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/packs/demo-1/words/{first['id']}/add")
    nxt = client.get("/api/packs/demo-1").json()["word"]
    client.post(f"/api/packs/demo-1/words/{nxt['id']}/known")
    r = client.get("/api/packs/demo-1/words").json()
    assert [w["word"] for w in r] == ["zebra", "yacht", "xylophone", "walrus", "vortex"]
    assert [w["status"] for w in r] == ["added", "known", "todo", "todo", "todo"]
    assert client.get("/api/packs/nope/words").status_code == 404


def test_picture_progress_names_the_recent_words_those_without_a_picture_first(client, sets):
    with SessionLocal() as db:
        w = db.scalars(select(VocabWord).where(VocabWord.word == "zebra", VocabWord.definition != "")).first()
        w.image_url = "https://example.org/z.png"
        wid = w.id
        db.commit()
    client.post(f"/api/packs/demo-1/words/{wid}/add")
    r = client.get("/api/vocab/pictures").json()
    assert len(r["words"]) == r["recent"] and r["words"][-1] == {"id": wid, "word": "zebra", "pos": "noun", "has_picture": True}
    assert [w["has_picture"] for w in r["words"]] == sorted(w["has_picture"] for w in r["words"])


# ---- packages: a set is cut into parts a learner can finish ----

def test_a_set_is_cut_into_equal_parts_no_longer_than_the_most():
    ids = list(range(494))
    parts = packs.split(ids, 65)
    assert len(parts) == 8 and sorted({len(p) for p in parts}) == [61, 62]  # 494 = 6 x 62 + 2 x 61
    assert [i for p in parts for i in p] == ids  # nothing lost, in order
    assert packs.split(list(range(65)), 65) == [list(range(65))] and len(packs.split(list(range(66)), 65)) == 2
    assert packs.split([], 65) == [] and packs.split([1], 65) == [[1]]
    assert max(len(p) for p in packs.split(list(range(9338)), 65)) <= 65


def test_no_package_is_longer_than_the_most_whatever_the_size_of_the_set():
    for n in (1, 2, 64, 65, 66, 130, 131, 494, 2691):
        parts = packs.split(list(range(n)))
        assert all(0 < len(p) <= packs.PACKAGE_MAX for p in parts) and sum(map(len, parts)) == n


def test_a_long_set_becomes_numbered_packages_each_with_its_own_progress(client, sets, monkeypatch):
    monkeypatch.setattr(packs, "PACKAGE_MAX", 2)
    monkeypatch.setattr(packs, "_matched", None)
    r = client.get("/api/packs").json()
    assert [(p["id"], p["part"], p["parts"], p["total"]) for p in r] == [("demo-1", 1, 3, 2), ("demo-2", 2, 3, 2), ("demo-3", 3, 3, 1)]
    assert client.get("/api/packs/demo-2").json()["word"]["word"] == "xylophone"  # the third word is the first of part two
    first = client.get("/api/packs/demo-1").json()["word"]
    c = client.post(f"/api/packs/demo-1/words/{first['id']}/add").json()
    assert c["pack"]["added"] == 1 and client.get("/api/packs").json()[1]["added"] == 0  # progress is per package
    assert client.get("/api/packs/demo-4").status_code == 404 and client.get("/api/packs/demo").status_code == 404  # the old set id is gone
    assert [w["word"] for w in client.get("/api/packs/demo-3/words").json()] == ["vortex"]
    assert client.post(f"/api/packs/demo-3/words/{first['id']}/known").status_code == 404  # a word of another package
