"""An admin looking after the shared word list: search, add, edit, delete, and what the starter list and learners see of it."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import User, UserVocab, VocabWord
from app.services.vocab import curated_starters
from app.starter_words import STARTER_LIST
from tests.admin.test_admin import boss  # noqa: F401  (the fixture of the admin tests)

BODY = {"word": " umbrella ", "pos": "noun", "level": "A2", "phonetic": "", "definition": "A thing for the rain.", "definition_vi": "cái ô; cái dù", "example": "Take an umbrella."}


def add(client, **over):
    r = client.post("/api/admin/words", json={**BODY, **over})
    assert r.status_code == 201, r.text
    return r.json()


def found(client, **params):
    return [w["word"] for w in client.get("/api/admin/words", params=params).json()["items"]]


def test_add_search_and_filter(client, boss):
    made = add(client)
    assert made["word"] == "umbrella" and made["learners"] == 0 and made["builtin"] is False
    add(client, word="umpire", level="")
    assert found(client, q="UM") == ["umbrella", "umpire"] and found(client, q="um", level="none") == ["umpire"] and found(client, q="um", level="A2") == ["umbrella"]
    assert client.get("/api/admin/words", params={"q": "um", "limit": 1}).json()["total"] == 2
    assert client.get("/api/vocab/dictionary", params={"q": "umbrella"}).json()["items"][0]["word"] == "umbrella"


def test_the_content_is_checked(client, boss):
    add(client)
    r = client.post("/api/admin/words", json=BODY)
    assert r.status_code == 409 and r.json()["detail"] == "word_exists"
    for over in ({"word": "u2"}, {"word": " "}, {"pos": "nouny"}, {"level": "Z9"}, {"definition": "", "definition_vi": ""}):
        assert client.post("/api/admin/words", json={**BODY, "word": "parasol", **over}).status_code == 422, over


def test_a_new_vietnamese_meaning_drops_a_learners_choice_of_meanings(client, boss):
    made = add(client)
    me = client.get("/api/users/me").json()["id"]
    with SessionLocal() as db:
        db.add(UserVocab(user_id=db.scalar(select(User.id).where(User.id == __import__("uuid").UUID(me))), word_id=made["id"], senses=[1]))
        db.commit()
    senses = lambda: SessionLocal().scalars(select(UserVocab.senses).where(UserVocab.word_id == made["id"])).one()  # noqa: E731
    assert client.put(f"/api/admin/words/{made['id']}", json={**BODY, "example": "My umbrella."}).json()["learners"] == 1
    assert senses() == [1]
    client.put(f"/api/admin/words/{made['id']}", json={**BODY, "definition_vi": "ô"})
    assert senses() is None
    r = client.delete(f"/api/admin/words/{made['id']}")
    assert r.status_code == 409 and r.json()["detail"] == "word_in_use"


def test_the_starter_list_keeps_an_admins_edit(client, boss):
    starter = STARTER_LIST[0]
    with SessionLocal() as db:
        ids = curated_starters(db)
        db.commit()
    body = {**BODY, "word": starter["word"], "pos": starter["pos"], "definition": "Put right by the admin."}
    assert client.put(f"/api/admin/words/{ids[0]}", json=body).status_code == 200
    with SessionLocal() as db:
        assert curated_starters(db) == ids
        db.commit()
        assert db.get(VocabWord, ids[0]).definition == "Put right by the admin."
    for r in (client.put(f"/api/admin/words/{ids[0]}", json={**body, "word": "other"}), client.delete(f"/api/admin/words/{ids[0]}")):
        assert r.status_code == 409 and r.json()["detail"] == "word_builtin"


def test_delete_an_unused_word_but_never_touch_a_learners_own(client, boss):
    made = add(client)
    assert client.delete(f"/api/admin/words/{made['id']}").status_code == 204 and found(client, q="umbrella") == []
    me = __import__("uuid").UUID(client.get("/api/users/me").json()["id"])
    with SessionLocal() as db:
        own = VocabWord(user_id=me, word="secretword", pos="noun", level="A1", definition="mine")
        db.add(own)
        db.commit()
        own_id = own.id
    assert found(client, q="secret") == []
    assert client.put(f"/api/admin/words/{own_id}", json=BODY).status_code == 404 and client.delete(f"/api/admin/words/{own_id}").status_code == 404


def test_only_an_admin_may(client):
    assert client.get("/api/admin/words").status_code == 403
    assert client.post("/api/admin/words", json=BODY).status_code == 403
    assert client.delete("/api/admin/words/1").status_code == 403
