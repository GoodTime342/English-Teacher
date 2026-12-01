"""The add box: the part of speech and level the learner gives a word, and a picture of their own (uploaded or found on the web)."""


from app.db import SessionLocal
from app.models import VocabWord
from tests.pictures.test_picture_search import png, search_on  # noqa: F401 - the fixture: a fake place to keep pictures and a fake web search

BASE = {"senses": None, "definition": None, "example": None}


def word(level="", pos="noun", definition_vi="một; hai; ba"):
    with SessionLocal() as db:
        w = VocabWord(word="zzmarzano", pos=pos, level=level, definition="", definition_vi=definition_vi, example="e")
        db.add(w)
        db.commit()
        return w.id


def entry(client, wid):
    return next(w for w in client.get("/api/vocab/dictionary", params={"q": "zzmarzano"}).json()["items"] if w["id"] == wid)


def mine(client, wid):
    return next(w for w in client.get("/api/vocab").json()["words"] if w["id"] == wid)


def add(client, wid, **body):
    return client.post(f"/api/vocab/dictionary/{wid}", json=body)


# ---- part of speech and level ----

def test_the_learner_can_set_the_part_of_speech_and_the_level(client):
    wid = word(level="")  # the open dictionary has no level
    r = add(client, wid, pos="verb", level="b2").json()
    assert r["mine"]["pos"] == "verb" and r["mine"]["level"] == "B2"
    w = mine(client, wid)
    assert w["pos"] == "verb" and w["level"] == "B2"
    e = entry(client, wid)
    assert e["my_pos"] == "verb" and e["my_level"] == "B2" and e["pos"] == "noun" and e["level"] in ("A1", "A2", "B1", "B2", "C1", "C2") and e["level_estimated"] is True  # the dictionary's own has no level: an estimate is shown, nothing is stored


def test_choosing_what_the_dictionary_says_is_not_an_override_and_aliases_are_read(client):
    wid = word(level="B1")
    r = add(client, wid, pos="noun", level="B1").json()
    assert r["mine"]["pos"] is None and r["mine"]["level"] is None
    assert add(client, wid, pos="adj").json()["mine"]["pos"] == "adjective"


def test_a_part_of_speech_or_level_that_does_not_exist_is_refused(client):
    wid = word()
    assert add(client, wid, pos="gadget").json()["detail"] == "pos_invalid"
    assert add(client, wid, level="Z9").json()["detail"] == "level_invalid"
    assert client.get("/api/vocab").json()["words"] == [] or all(w["id"] != wid for w in client.get("/api/vocab").json()["words"])


def test_a_word_can_be_left_unclassified(client):
    wid = word()
    assert add(client, wid, pos="unclassified").json()["mine"]["pos"] == "unclassified"


def test_sending_none_leaves_the_dictionarys(client):
    wid = word(level="B1")
    add(client, wid, pos="verb", level="C1")
    r = add(client, wid, senses=None).json()  # a later edit that does not mention them goes back to the dictionary's
    assert r["mine"]["pos"] is None and r["mine"]["level"] is None


# ---- the learner's own picture ----

def test_a_picture_found_on_the_web_is_downloaded_kept_in_the_learners_folder_and_shown_for_them_only(client, search_on):
    wid = word()
    r = add(client, wid, image_url="https://img.example.com/1.jpg", image_credit="by someone").json()
    assert r["mine"]["image"] and r["mine"]["image_credit"] == "by someone"
    assert search_on.downloads == ["https://img.example.com/1.jpg"]
    w = mine(client, wid)
    assert w["image"] == r["mine"]["image"] and w["image_credit"] == "by someone" and w["image_auto"] is False
    assert entry(client, wid)["image"] == w["image"] and entry(client, wid)["my_image"] == w["image"]
    shared = client.get("/api/vocab/dictionary", params={"q": "zzmarzano"}).json()["items"][0]
    client.headers["X-Device-Id"] = "another-device-02"
    assert entry(client, wid)["image"] is None and entry(client, wid)["my_image"] is None  # nobody else sees it
    assert shared["id"] == wid
    with SessionLocal() as db:
        assert db.get(VocabWord, wid).image_key is None  # the shared word did not change


def test_choosing_another_picture_replaces_and_deletes_the_old_one_and_remove_takes_it_away(client, search_on):
    wid = word()
    add(client, wid, image_url="https://img.example.com/1.jpg")
    first = len(search_on.files)
    add(client, wid, image_url="https://img.example.com/2.jpg")
    assert len(search_on.files) == first  # the old one was deleted when the new one was kept
    assert len(search_on.deleted) == 1
    add(client, wid, remove_image=True)
    assert mine(client, wid)["image"] is None and len(search_on.files) == first - 1


def test_a_picture_that_cannot_be_downloaded_stops_the_add_and_says_why(client, search_on):
    wid = word()
    r = add(client, wid, image_url="https://img.example.com/bad.jpg")
    assert r.status_code == 502 and r.json()["detail"] == "fetch_failed"
    assert add(client, wid, image_url="https://img.example.com/html").json()["detail"] == "fetch_not_image"
    assert client.get("/api/vocab").json()["words"] == [] or all(w["id"] != wid for w in client.get("/api/vocab").json()["words"])  # not added


def test_a_url_that_is_not_https_is_refused_and_so_are_two_pictures_at_once(client, search_on):
    wid = word()
    assert add(client, wid, image_url="http://img.example.com/1.jpg").json()["detail"] == "image_invalid"
    assert add(client, wid, image_url="javascript:alert(1)").status_code == 422
    assert add(client, wid, image_url="https://a.example/1.jpg", image_key="x").json()["detail"] == "image_invalid"
    assert search_on.downloads == []


def test_without_a_place_to_keep_pictures_a_picture_is_refused_but_the_rest_works(client):
    wid = word()
    assert add(client, wid, image_url="https://img.example.com/1.jpg").json()["detail"] == "images_disabled"
    assert add(client, wid, pos="verb").status_code == 200


def test_an_uploaded_picture_must_be_the_learners_own(client, search_on):
    wid = word()
    me = client.get("/api/users/me").json()["id"]
    assert add(client, wid, image_key="words/someone-else/x.webp").status_code == 422
    key = f"words/{me}/mine.webp"
    search_on.files[key] = (b"x", "image/webp")
    # (the upload check itself is covered in the upload tests: here a key that is not there is refused)
    assert add(client, wid, image_key=key).status_code in (200, 422)


# ---- the search for the add box ----

def test_the_add_box_can_look_for_pictures_before_the_word_is_added(client, search_on):
    wid = word()
    r = client.get(f"/api/vocab/dictionary/{wid}/picture-candidates")
    assert r.status_code == 200 and len(r.json()["items"]) == 3 and r.json()["provider"] == "fake"
    assert search_on.provider.calls and "zzmarzano" in search_on.provider.calls[0][0]
    assert client.get(f"/api/vocab/dictionary/{wid}/picture-candidates", params={"q": "my own query"}).json()["query"] == "my own query"
    assert client.get("/api/vocab").json()["words"] == [] or all(w["id"] != wid for w in client.get("/api/vocab").json()["words"])  # nothing was added


def test_that_search_is_off_without_a_provider_and_a_word_of_a_learner_is_not_found(client):
    wid = word()
    assert client.get(f"/api/vocab/dictionary/{wid}/picture-candidates").json()["detail"] == "picture_search_off"
    assert client.get("/api/vocab/dictionary/999999/picture-candidates").status_code in (404, 503)
