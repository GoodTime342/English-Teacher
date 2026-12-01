"""Pictures for words: stored in a bucket (here a fake), only a name in the database."""
import pytest

from app.config import Settings
from app.db import SessionLocal
from app.models import VocabWord
from app.services import storage as image_storage
from app.services.storage import MAX_IMAGE_BYTES, MemoryStorage, R2Storage
from tests.vocab.test_custom_words import add, bulk, my_words


class FakeStorage:
    def __init__(self):
        self.files: dict[str, tuple[int, str]] = {}
        self.deleted: list[str] = []

    def upload(self, key, content_type):
        return {"url": f"https://bucket.test/{key}?signed", "headers": {"Content-Type": content_type}}

    def head(self, key):
        return self.files.get(key)

    def view_url(self, key):
        return f"https://bucket.test/{key}?view"

    def delete(self, key):
        self.files.pop(key, None)
        self.deleted.append(key)


@pytest.fixture()
def fake():
    f = FakeStorage()
    image_storage.set_storage(f)
    return f


def me(client):
    return client.get("/api/users/me").json()["id"]


def upload(client, fake, size=3000, content_type="image/webp", stored_size=None, stored_type=None):
    """Ask for an upload link, then 'upload' a file to the fake bucket. Returns the name it was given."""
    r = client.post("/api/vocab/images", json={"content_type": content_type, "size": size})
    assert r.status_code == 200, r.text
    name = r.json()["image_key"]
    fake.files[name] = (stored_size or size, stored_type or content_type)
    return name


def test_pictures_are_off_without_a_bucket(client):
    assert client.get("/api/vocab").json()["images_enabled"] is False
    r = client.post("/api/vocab/images", json={"content_type": "image/webp", "size": 1000})
    assert r.status_code == 503 and r.json()["detail"] == "images_disabled"
    r = add(client, word="pictureless", image_key=f"words/{me(client)}/x.webp")
    assert r.status_code == 503 and r.json()["detail"] == "images_disabled"
    assert add(client, word="plainword").json()["word"]["image"] is None


def test_upload_link_is_for_my_own_folder(client, fake):
    assert client.get("/api/vocab").json()["images_enabled"] is True
    r = client.post("/api/vocab/images", json={"content_type": "image/webp", "size": 1000}).json()
    assert r["image_key"].startswith(f"words/{me(client)}/") and r["image_key"].endswith(".webp")
    assert r["url"].startswith("https://bucket.test/") and r["headers"] == {"Content-Type": "image/webp"}
    other = client.post("/api/vocab/images", json={"content_type": "image/png", "size": 1000}).json()["image_key"]
    assert other != r["image_key"] and other.endswith(".png")


def test_only_small_pictures_of_the_allowed_types(client, fake):
    assert client.post("/api/vocab/images", json={"content_type": "image/svg+xml", "size": 100}).json()["detail"] == "image_invalid"
    assert client.post("/api/vocab/images", json={"content_type": "text/html", "size": 100}).json()["detail"] == "image_invalid"
    r = client.post("/api/vocab/images", json={"content_type": "image/webp", "size": MAX_IMAGE_BYTES + 1})
    assert r.status_code == 422 and r.json()["detail"] == "image_too_big"
    assert client.post("/api/vocab/images", json={"content_type": "image/webp", "size": 0}).status_code == 422


def test_add_a_word_with_a_picture(client, fake):
    name = upload(client, fake)
    r = add(client, word="lantern", image_key=name).json()
    assert r["word"]["image"] == f"https://bucket.test/{name}?view"
    assert my_words(client)["lantern"]["image"] == f"https://bucket.test/{name}?view"


def test_a_picture_must_really_be_there_and_be_small(client, fake):
    uid = me(client)
    assert add(client, word="ghost", image_key=f"words/{uid}/never-uploaded.webp").json()["detail"] == "image_invalid"
    big = upload(client, fake, size=1000, stored_size=MAX_IMAGE_BYTES + 1)  # announced small, uploaded big
    assert add(client, word="huge", image_key=big).json()["detail"] == "image_too_big"
    assert big in fake.deleted
    wrong = upload(client, fake, size=1000, stored_type="text/html")  # announced an image, uploaded something else
    assert add(client, word="html", image_key=wrong).json()["detail"] == "image_invalid"
    assert wrong in fake.deleted
    assert "ghost" not in my_words(client) and "huge" not in my_words(client)


def test_other_peoples_pictures_and_odd_names_are_refused(client, fake):
    mine = upload(client, fake)
    client.headers["X-Device-Id"] = "test-device-0002"
    assert add(client, word="stolen", image_key=mine).json()["detail"] == "image_invalid"
    uid = me(client)
    for bad in [f"words/{uid}/../{mine.split('/')[-1]}", f"words/{uid}/a/b.webp", "words/someone-else/x.webp", "x.webp", f"words/{uid}"]:
        fake.files[bad] = (100, "image/webp")
        assert add(client, word="sneaky", image_key=bad).json()["detail"] == "image_invalid", bad
    client.headers["X-Device-Id"] = "test-device-0001"
    assert fake.files[mine]  # still there for its owner


def test_set_replace_and_remove_a_picture(client, fake):
    w = add(client, word="camera").json()["word"]
    first = upload(client, fake)
    r = client.put(f"/api/vocab/{w['id']}/image", json={"image_key": first})
    assert r.status_code == 200 and r.json()["image"].endswith(f"{first}?view")
    second = upload(client, fake)
    assert client.put(f"/api/vocab/{w['id']}/image", json={"image_key": second}).json()["image"].endswith(f"{second}?view")
    assert first in fake.deleted and second not in fake.deleted  # the old picture is cleaned up
    r = client.delete(f"/api/vocab/{w['id']}/image")
    assert r.status_code == 200 and r.json()["image"] is None and second in fake.deleted
    assert my_words(client)["camera"]["image"] is None


def test_only_my_own_words_take_pictures(client, fake):
    shared = next(x for x in client.get("/api/vocab").json()["words"] if not x["custom"])
    name = upload(client, fake)
    assert client.put(f"/api/vocab/{shared['id']}/image", json={"image_key": name}).status_code == 404
    assert client.delete(f"/api/vocab/{shared['id']}/image").status_code == 404
    mine = add(client, word="mine").json()["word"]
    client.headers["X-Device-Id"] = "test-device-0002"
    assert client.put(f"/api/vocab/{mine['id']}/image", json={"image_key": name}).status_code == 404
    assert client.put("/api/vocab/99999/image", json={"image_key": name}).status_code == 404


def test_deleting_a_word_deletes_its_picture(client, fake):
    name = upload(client, fake)
    w = add(client, word="doomed", image_key=name).json()["word"]
    assert client.delete(f"/api/vocab/{w['id']}").status_code == 204
    assert name in fake.deleted and name not in fake.files


def test_a_shared_word_does_not_take_the_upload(client, fake):
    mine = {(w["word"], w["pos"]) for w in client.get("/api/vocab").json()["words"]}
    with SessionLocal() as db:
        row = next(w for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None)) if (w.word, w.pos) not in mine)
        spelling, pos = row.word, row.pos
    name = upload(client, fake)
    r = add(client, word=spelling, pos=pos, image_key=name).json()
    assert r["existing"] is True and r["word"]["image"] is None
    assert name in fake.deleted  # not left behind in the bucket


def test_imported_rows_may_link_to_a_picture(client):
    r = bulk(client, [
        {"word": "okimage", "pos": "noun", "level": "A1", "image": "https://example.com/a.jpg"},
        {"word": "httpimage", "pos": "noun", "level": "A1", "image": "http://example.com/a.jpg"},
        {"word": "spaceimage", "pos": "noun", "level": "A1", "image": "https://example.com/a b.jpg"},
        {"word": "longimage", "pos": "noun", "level": "A1", "image": "https://example.com/" + "a" * 500},
        {"word": "scriptimage", "pos": "noun", "level": "A1", "image": "javascript:alert(1)"},
        {"word": "noimage", "pos": "noun", "level": "A1", "image": ""},
    ]).json()
    assert r["added"] == 2
    assert [(s["row"], s["reason"]) for s in r["skipped"]] == [(2, "image_invalid"), (3, "image_invalid"), (4, "image_invalid"), (5, "image_invalid")]
    words = my_words(client)
    assert words["okimage"]["image"] == "https://example.com/a.jpg" and words["noimage"]["image"] is None


def test_a_single_word_can_link_a_picture_too(client):
    assert add(client, word="linked", image="https://example.com/p.png").json()["word"]["image"] == "https://example.com/p.png"
    assert add(client, word="linkedtwo", image="ftp://example.com/p.png").json()["detail"] == "image_invalid"


# ---- the storage itself ----

def settings(**kw):
    return Settings(_env_file=None, r2_account_id="acct123", r2_access_key_id="AKIDEXAMPLE", r2_secret_access_key="notarealsecret", r2_bucket="talkwise-words", **kw)


def test_r2_signs_links_without_any_network_call():
    r2 = R2Storage(settings())
    up = r2.upload("words/u1/a.webp", "image/webp")
    assert up["url"].startswith("https://acct123.r2.cloudflarestorage.com/talkwise-words/words/u1/a.webp?")
    assert "X-Amz-Expires=300" in up["url"] and "X-Amz-Signature=" in up["url"] and up["headers"] == {"Content-Type": "image/webp"}
    view = r2.view_url("words/u1/a.webp")
    assert view.startswith("https://acct123.r2.cloudflarestorage.com/talkwise-words/words/u1/a.webp?") and "X-Amz-Expires=21600" in view
    assert "notarealsecret" not in up["url"] + view


def test_r2_uses_the_public_address_when_there_is_one():
    r2 = R2Storage(settings(r2_public_url="https://img.example.com/"))
    assert r2.view_url("words/u1/a.webp") == "https://img.example.com/words/u1/a.webp"


def test_which_storage_is_chosen(monkeypatch):
    def build(**kw):
        kw.setdefault("image_storage", "auto")  # the tests' own environment says "off"
        monkeypatch.setattr(image_storage, "get_settings", lambda: Settings(_env_file=None, **kw))
        image_storage._build.cache_clear()
        return image_storage._build()

    full = dict(r2_account_id="a", r2_access_key_id="b", r2_secret_access_key="c", r2_bucket="d")
    assert isinstance(build(**full), R2Storage)
    assert build(**{**full, "r2_bucket": None}) is None  # one value missing: off, not half configured
    assert build() is None
    assert build(**full, image_storage="off") is None
    assert isinstance(build(image_storage="memory"), MemoryStorage)
    image_storage._build.cache_clear()


def test_local_memory_storage_end_to_end(client):
    image_storage.set_storage(MemoryStorage())
    up = client.post("/api/vocab/images", json={"content_type": "image/webp", "size": 11}).json()
    assert up["url"] == f"/api/dev-uploads/{up['image_key']}"
    assert client.put(up["url"], content=b"not a webp!", headers=up["headers"]).status_code == 200
    w = add(client, word="local", image_key=up["image_key"]).json()["word"]
    got = client.get(w["image"])
    assert got.status_code == 200 and got.content == b"not a webp!" and got.headers["content-type"] == "image/webp"
    assert client.put("/api/dev-uploads/words/x/y.html", content=b"x", headers={"Content-Type": "text/html"}).status_code == 422


def test_the_dev_upload_routes_do_nothing_otherwise(client, fake):
    assert client.put("/api/dev-uploads/words/x/y.webp", content=b"x", headers={"Content-Type": "image/webp"}).status_code == 404
    assert client.get("/api/dev-uploads/words/x/y.webp").status_code == 404
    image_storage.set_storage(None)
    assert client.get("/api/dev-uploads/words/x/y.webp").status_code == 404
