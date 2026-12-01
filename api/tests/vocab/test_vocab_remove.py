"""Taking words out of the list: any word, the starter words included, and an emptied list stays empty."""
from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import UserVocab, VocabWord


def listed(client):
    return client.get("/api/vocab").json()["words"]


def test_a_starter_word_can_be_removed_and_stays_in_the_shared_list(client):
    words = listed(client)
    shared = next(w for w in words if not w["custom"])
    assert client.delete(f"/api/vocab/{shared['id']}").status_code == 204
    assert shared["id"] not in {w["id"] for w in listed(client)} and len(listed(client)) == len(words) - 1
    with SessionLocal() as db:
        assert db.get(VocabWord, shared["id"]) is not None  # the word itself is not deleted
        assert db.scalar(select(func.count()).select_from(UserVocab).where(UserVocab.word_id == shared["id"])) == 0


def test_removing_a_shared_word_does_not_touch_another_learners_list(client):
    shared = next(w for w in listed(client) if not w["custom"])
    client.headers["X-Device-Id"] = "second-learner-0002"
    assert shared["id"] in {w["id"] for w in listed(client)}  # a different learner starts with the same starter words
    client.headers["X-Device-Id"] = "test-device-0001"
    client.delete(f"/api/vocab/{shared['id']}")
    client.headers["X-Device-Id"] = "second-learner-0002"
    assert shared["id"] in {w["id"] for w in listed(client)}


def test_a_list_emptied_by_the_learner_stays_empty(client):
    for w in listed(client):
        assert client.delete(f"/api/vocab/{w['id']}").status_code == 204
    assert listed(client) == []
    assert listed(client) == []  # asked again: the starter words do not come back
    assert client.get("/api/vocab/review").json() == []
    assert client.get("/api/vocab/progress").status_code == 200


def test_a_learner_with_an_emptied_list_can_still_add_words(client):
    for w in listed(client):
        client.delete(f"/api/vocab/{w['id']}")
    r = client.post("/api/vocab/words", json={"word": "fresh", "pos": "noun", "level": "B1", "definition": "new"})
    assert r.status_code == 200
    assert [w["word"] for w in listed(client)] == ["fresh"]  # not "fresh" plus a new set of starters


def test_a_learner_who_had_words_before_this_rule_is_not_given_starters_again(client):
    """Accounts made before the marker existed: it is set the first time their list is read, so a later removal sticks."""
    listed(client)
    with SessionLocal() as db:
        from app.models import User
        u = db.scalar(select(User))
        u.settings = {k: v for k, v in (u.settings or {}).items() if not k.startswith("_")}  # as it was before
        db.commit()
    for w in listed(client):
        client.delete(f"/api/vocab/{w['id']}")
    assert listed(client) == []


def test_the_starters_marker_is_not_shown_and_cannot_be_set(client):
    listed(client)
    assert not any(k.startswith("_") for k in client.get("/api/users/me").json()["settings"])
    assert client.patch("/api/users/me", json={"settings": {"_starters_given": False}}).status_code == 422
    assert client.patch("/api/users/me", json={"settings": {"pace": "Fast"}}).status_code == 200
    for w in listed(client):
        client.delete(f"/api/vocab/{w['id']}")
    client.patch("/api/users/me", json={"settings": {"fix_on": False}})  # another settings change keeps the marker
    assert listed(client) == []


def test_someone_elses_word_or_a_missing_one_is_not_found(client):
    client.post("/api/vocab/words", json={"word": "private", "pos": "noun", "level": "B1", "definition": "mine"})
    mine = next(w for w in listed(client) if w["word"] == "private")
    client.headers["X-Device-Id"] = "second-learner-0002"
    assert client.delete(f"/api/vocab/{mine['id']}").status_code == 404
    assert client.delete("/api/vocab/999999").status_code == 404
    client.headers["X-Device-Id"] = "test-device-0001"
    assert any(w["word"] == "private" for w in listed(client))


def test_a_shared_word_that_is_not_in_my_list_is_not_found(client):
    with SessionLocal() as db:
        outside = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), ~VocabWord.id.in_([w["id"] for w in listed(client)])))
    assert outside is not None
    assert client.delete(f"/api/vocab/{outside.id}").status_code == 404


def test_the_progress_of_a_removed_word_is_reset_when_it_is_added_again(client):
    shared = next(w for w in listed(client) if not w["custom"])
    client.post(f"/api/vocab/{shared['id']}/review", json={"grade": "good"})
    assert next(w for w in listed(client) if w["id"] == shared["id"])["reps"] >= 1
    client.delete(f"/api/vocab/{shared['id']}")
    assert client.post(f"/api/vocab/dictionary/{shared['id']}").status_code == 200
    assert next(w for w in listed(client) if w["id"] == shared["id"])["reps"] == 0


def test_many_words_can_be_removed_at_once_and_what_is_not_theirs_is_skipped(client):
    words = listed(client)
    shared = [w for w in words if not w["custom"]][:3]
    mine = client.post("/api/vocab/words", json={"word": "zzbulk", "pos": "noun", "level": "A1", "definition": "x"}).json()["word"]
    ids = [w["id"] for w in shared] + [mine["id"], 987654321]  # the last one does not exist
    r = client.post("/api/vocab/remove", json={"ids": ids})
    assert r.status_code == 200 and r.json() == {"removed": len(shared) + 1}
    left = {w["id"] for w in listed(client)}
    assert not left & set(ids) and len(left) == len(words) - len(shared)
    with SessionLocal() as db:
        assert db.get(VocabWord, shared[0]["id"]) is not None and db.get(VocabWord, mine["id"]) is None  # the dictionary keeps its words
    assert client.post("/api/vocab/remove", json={"ids": ids}).json() == {"removed": 0}  # again: nothing is left to remove


def test_removing_many_words_leaves_another_learners_list_and_words_alone(client):
    shared = next(w for w in listed(client) if not w["custom"])
    client.headers["X-Device-Id"] = "second-learner-0002"
    theirs = client.post("/api/vocab/words", json={"word": "zzother", "pos": "noun", "level": "A1", "definition": "x"}).json()["word"]
    client.headers["X-Device-Id"] = "test-device-0001"
    assert client.post("/api/vocab/remove", json={"ids": [theirs["id"], shared["id"]]}).json() == {"removed": 1}  # only their own
    client.headers["X-Device-Id"] = "second-learner-0002"
    assert theirs["id"] in {w["id"] for w in listed(client)} and shared["id"] in {w["id"] for w in listed(client)}


def test_the_list_to_remove_must_not_be_empty_or_huge(client):
    assert client.post("/api/vocab/remove", json={"ids": []}).status_code == 422
    assert client.post("/api/vocab/remove", json={"ids": list(range(5001))}).status_code == 422
