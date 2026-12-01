"""The "find pictures for my words" button: a background run of the picture filler over one learner's list."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.db import SessionLocal
from app.models import UserVocab, VocabWord
from app.services import autofill, image_search, picture_job
from app.services import storage as image_storage
from tests.pictures.test_autofill import Provider, Storage, cand, good, png, shared  # the same fakes as the filler's own tests


@pytest.fixture()
def env(client, monkeypatch):
    monkeypatch.setattr(autofill.image_fetch, "download", lambda url, **kw: png())
    monkeypatch.setattr(picture_job, "PAUSE", 0)
    monkeypatch.setattr(picture_job, "_spawn", lambda fn: fn())  # the run happens in the request, so the test can look at the result
    with SessionLocal() as db:
        db.query(UserVocab).delete()
        db.query(VocabWord).delete()
        db.commit()
    storage = Storage()
    storage.view_url = lambda key: f"https://pictures.example/{key}"
    image_storage.set_storage(storage)
    picture_job._state.update(user=None, running=False, total=0, done=0, found=0, no_match=0, stopped="", finished_at=None)
    return SimpleEnv(client, storage)


class SimpleEnv:
    def __init__(self, client, storage):
        self.client, self.storage = client, storage

    def mine(self, *words, pos="noun"):
        """Put these words (new, without a picture) on the current learner's list."""
        me = {"id": uuid.UUID(self.client.get("/api/users/me").json()["id"])}
        with SessionLocal() as db:
            ids = [shared(db, w, pos=pos) for w in words]
            for i in ids:
                db.add(UserVocab(user_id=me["id"], word_id=i, added_at=datetime.now(timezone.utc)))
            db.commit()
        return ids

    def find(self, provider):
        image_search.set_provider(provider)
        return self.client.post("/api/vocab/pictures/find")

    def status(self):
        return self.client.get("/api/vocab/pictures/find").json()


def test_it_gives_the_words_on_my_list_a_picture_and_says_how_it_went(env):
    env.mine("penguin", "horse")
    p = Provider({"penguin": [good("penguin")], "horse": [good("horse")]})
    r = env.find(p)
    assert r.status_code == 200
    s = env.status()
    assert (s["running"], s["total"], s["done"], s["found"], s["no_match"], s["waiting"]) == (False, 2, 2, 2, 0, 0)
    assert s["finished_at"] and s["stopped"] == "" and s["available"] is True
    with SessionLocal() as db:
        assert all(w.image_key and w.image_key.startswith("words/shared/") for w in db.query(VocabWord).all())
    shown = env.client.get("/api/vocab/pictures").json()  # what the bell reports follows
    assert shown["recent_with_picture"] == 2


def test_it_leaves_other_peoples_words_alone(env):
    env.mine("penguin")
    with SessionLocal() as db:
        shared(db, "beaver")  # in the shared list, on nobody's list
    p = Provider({"penguin": [good("penguin")], "beaver": [good("beaver")]})
    env.find(p)
    with SessionLocal() as db:
        assert db.query(VocabWord).filter(VocabWord.word == "penguin").one().image_key
        assert db.query(VocabWord).filter(VocabWord.word == "beaver").one().image_key is None
    assert [q for q, *_ in p.calls] == ["penguin"]


def test_a_word_without_a_good_picture_is_counted_as_not_found(env):
    env.mine("penguin", "horse")
    p = Provider({"penguin": [good("penguin")], "horse": [cand(title="Antarctica", tags=["ice"], license="by-nc")]})  # a licence that does not allow keeping a copy
    env.find(p)
    s = env.status()
    assert (s["found"], s["no_match"], s["done"]) == (1, 1, 2)


def test_the_button_takes_any_part_of_speech_and_a_near_picture_and_retries_what_an_earlier_run_left(env):
    env.mine("insistent", "recluse", "dire", pos="adjective")
    long_ago = datetime.now(timezone.utc) - timedelta(hours=1)
    just_now = datetime.now(timezone.utc) - timedelta(minutes=1)
    with SessionLocal() as db:
        db.query(VocabWord).filter(VocabWord.word == "recluse").update({"image_tried_at": long_ago})  # the strict automatic run found nothing
        db.query(VocabWord).filter(VocabWord.word == "dire").update({"image_tried_at": just_now})  # tried a moment ago: left alone
        db.commit()
    near = cand(title="a sad man alone", tags=["lonely"], license="pexels")  # does not say the word, but is a picture the learner can replace
    p = Provider({"insistent": [near], "recluse": [near]})
    env.find(p)
    s = env.status()
    assert (s["total"], s["found"]) == (2, 2)
    with SessionLocal() as db:
        got = {w.word: bool(w.image_key) for w in db.query(VocabWord).all()}
    assert got == {"insistent": True, "recluse": True, "dire": False}


def test_only_a_batch_is_taken_at_a_time(env, monkeypatch):
    monkeypatch.setattr(picture_job, "JOB_LIMIT", 2)
    env.mine(*[f"thing{c}" for c in "abcdef"])
    p = Provider({})
    env.find(p)
    s = env.status()
    assert s["total"] == 2 and len(p.calls) == 2 and s["waiting"] == 2  # 4 of 6 are still waiting (the batch is capped at 2)


def test_nothing_to_find_is_said_not_started(env):
    assert env.find(Provider({})).status_code == 409 and env.find(Provider({})).json()["detail"] == "nothing_to_find"
    env.mine("penguin")
    env.find(Provider({"penguin": [good("penguin")]}))
    assert env.find(Provider({})).json()["detail"] == "nothing_to_find"  # it has its picture now


def test_it_needs_the_picture_search_and_storage(client):
    image_search.set_provider(False)
    assert client.post("/api/vocab/pictures/find").status_code == 503
    assert client.get("/api/vocab/pictures/find").json()["available"] is False


def test_only_one_run_goes_at_a_time_and_the_light_stays_honest(env, monkeypatch):
    env.mine("penguin")
    monkeypatch.setattr(picture_job, "_spawn", lambda fn: None)  # started but not finished
    image_search.set_provider(Provider({"penguin": [good("penguin")]}))
    assert env.client.post("/api/vocab/pictures/find").status_code == 200
    assert env.status()["running"] is True and env.status()["total"] == 1
    again = env.client.post("/api/vocab/pictures/find")
    assert again.status_code == 409 and again.json()["detail"] == "busy"
    env.client.headers["X-Device-Id"] = "another-learner-02"
    s = env.status()  # somebody else sees only that the server is busy, not whose run it is
    assert s["running"] is False and s["busy"] is True and s["total"] == 0
    env.client.headers["X-Device-Id"] = "test-device-0001"
    picture_job.run(uuid.UUID(env.client.get("/api/users/me").json()["id"]), pause=0)
    assert env.status()["running"] is False and env.status()["found"] == 1


def test_a_failing_run_does_not_leave_the_button_stuck(env, monkeypatch):
    env.mine("penguin")
    monkeypatch.setattr(autofill, "fill", lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("boom")))
    image_search.set_provider(Provider({}))
    env.client.post("/api/vocab/pictures/find")
    s = env.status()
    assert s["running"] is False and s["stopped"] == "error" and s["finished_at"]


def test_a_word_added_from_the_dictionary_gets_its_picture_without_pressing_the_button(env):
    image_search.set_provider(Provider({"penguin": [good("penguin")]}))
    with SessionLocal() as db:
        wid = shared(db, "penguin")
    assert env.client.post(f"/api/vocab/dictionary/{wid}").status_code == 200
    s = env.status()
    # the learner also got the 20 starter words (none of them has a picture to find in this test), so the run covers them too
    assert (s["running"], s["found"]) == (False, 1)
    with SessionLocal() as db:
        assert db.get(VocabWord, wid).image_key


def test_words_added_while_a_run_goes_are_picked_up_by_that_run(env, monkeypatch):
    monkeypatch.setattr(picture_job, "JOB_LIMIT", 2)
    names = ["penguin", "horse", "beaver", "otter", "badger"]
    env.mine(*names)
    image_search.set_provider(Provider({n: [good(n)] for n in names}))
    assert picture_job.kick(uuid.UUID(env.client.get("/api/users/me").json()["id"])) is True
    s = env.status()
    assert (s["running"], s["total"], s["done"], s["found"], s["waiting"]) == (False, 5, 5, 5, 0)  # three rounds of two, one run


def test_adding_words_never_fails_when_pictures_are_off(client):
    image_search.set_provider(False)
    with SessionLocal() as db:
        wid = shared(db, "penguin")
    assert picture_job.kick(uuid.uuid4()) is False
    assert client.post(f"/api/vocab/dictionary/{wid}").status_code == 200
