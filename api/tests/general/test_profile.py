"""Editing the profile (name, goal) and the profile picture."""
import pytest

from app.services import storage as image_storage
from app.services.storage import MAX_AVATAR_BYTES, MAX_IMAGE_BYTES
from tests.pictures.test_word_images import FakeStorage


@pytest.fixture()
def fake():
    f = FakeStorage()
    image_storage.set_storage(f)
    return f


def me(client):
    return client.get("/api/users/me").json()


def upload(client, fake, size=3000, content_type="image/webp", stored_size=None, stored_type=None):
    r = client.post("/api/users/me/avatar/upload", json={"content_type": content_type, "size": size})
    assert r.status_code == 200, r.text
    key = r.json()["image_key"]
    fake.files[key] = (stored_size or size, stored_type or content_type)
    return key


# ---- name and goal ----

def test_the_name_is_tidied(client):
    assert client.patch("/api/users/me", json={"name": "  Minh   Tran  "}).json()["name"] == "Minh Tran"
    assert me(client)["name"] == "Minh Tran"
    assert client.patch("/api/users/me", json={"name": "x" * 81}).status_code == 422


def test_the_goal_and_the_name_can_be_changed_separately(client):
    client.patch("/api/users/me", json={"name": "Minh", "goal": "Travel"})
    assert client.patch("/api/users/me", json={"goal": "Work and career"}).json()["name"] == "Minh"
    assert me(client)["goal"] == "Work and career"
    assert client.patch("/api/users/me", json={"name": "Lan"}).json()["goal"] == "Work and career"


def test_a_profile_belongs_to_one_learner(client):
    client.patch("/api/users/me", json={"name": "Minh"})
    client.headers["X-Device-Id"] = "test-device-0002"
    assert me(client)["name"] == ""


# ---- the profile picture ----

def test_without_a_bucket_there_is_no_profile_picture(client):
    assert me(client)["avatar"] is None and me(client)["avatars_enabled"] is False
    r = client.post("/api/users/me/avatar/upload", json={"content_type": "image/webp", "size": 1000})
    assert r.status_code == 503 and r.json()["detail"] == "images_disabled"
    assert client.put("/api/users/me/avatar", json={"image_key": "avatars/x/y.webp"}).status_code == 503
    assert client.delete("/api/users/me/avatar").status_code == 200  # nothing to remove is not an error


def test_the_upload_link_is_for_the_learners_own_avatar_folder(client, fake):
    assert me(client)["avatars_enabled"] is True
    r = client.post("/api/users/me/avatar/upload", json={"content_type": "image/webp", "size": 1000}).json()
    assert r["image_key"].startswith(f"avatars/{me(client)['id']}/") and r["image_key"].endswith(".webp")
    assert r["url"].startswith("https://bucket.test/") and r["headers"] == {"Content-Type": "image/webp"}


def test_only_small_pictures_of_the_allowed_types(client, fake):
    for ct in ("image/svg+xml", "image/gif", "text/html"):
        assert client.post("/api/users/me/avatar/upload", json={"content_type": ct, "size": 100}).json()["detail"] == "image_invalid"
    r = client.post("/api/users/me/avatar/upload", json={"content_type": "image/webp", "size": MAX_AVATAR_BYTES + 1})
    assert r.status_code == 422 and r.json()["detail"] == "image_too_big"
    assert client.post("/api/users/me/avatar/upload", json={"content_type": "image/webp", "size": MAX_IMAGE_BYTES + 1}).status_code == 200  # a sharp profile picture is bigger than a word picture


def test_setting_the_profile_picture_shows_it_in_the_profile(client, fake):
    key = upload(client, fake)
    r = client.put("/api/users/me/avatar", json={"image_key": key})
    assert r.status_code == 200 and r.json()["avatar"] == f"https://bucket.test/{key}?view"
    assert me(client)["avatar"] == f"https://bucket.test/{key}?view"
    # it is part of the profile wherever the profile is sent
    assert client.patch("/api/users/me", json={"name": "Minh"}).json()["avatar"] == f"https://bucket.test/{key}?view"


def test_a_new_picture_replaces_the_old_and_the_old_file_goes(client, fake):
    first, second = upload(client, fake), upload(client, fake)
    client.put("/api/users/me/avatar", json={"image_key": first})
    client.put("/api/users/me/avatar", json={"image_key": second})
    assert first in fake.deleted and first not in fake.files and second in fake.files
    assert me(client)["avatar"].endswith(f"{second}?view")


def test_removing_the_picture_deletes_the_file(client, fake):
    key = upload(client, fake)
    client.put("/api/users/me/avatar", json={"image_key": key})
    r = client.delete("/api/users/me/avatar")
    assert r.status_code == 200 and r.json()["avatar"] is None and key in fake.deleted
    assert me(client)["avatar"] is None


def test_the_file_must_really_be_there_and_be_small(client, fake):
    uid = me(client)["id"]
    assert client.put("/api/users/me/avatar", json={"image_key": f"avatars/{uid}/never.webp"}).json()["detail"] == "image_invalid"
    big = upload(client, fake, size=1000, stored_size=MAX_AVATAR_BYTES + 1)
    r = client.put("/api/users/me/avatar", json={"image_key": big})
    assert r.status_code == 422 and r.json()["detail"] == "image_too_big" and big in fake.deleted
    wrong = upload(client, fake, size=1000, stored_type="text/html")
    assert client.put("/api/users/me/avatar", json={"image_key": wrong}).json()["detail"] == "image_invalid" and wrong in fake.deleted
    assert me(client)["avatar"] is None


def test_only_the_learners_own_avatar_folder_counts(client, fake):
    mine = upload(client, fake)
    client.headers["X-Device-Id"] = "test-device-0002"
    assert client.put("/api/users/me/avatar", json={"image_key": mine}).json()["detail"] == "image_invalid"  # someone else's file
    uid = me(client)["id"]
    for bad in (f"words/{uid}/x.webp", f"avatars/{uid}/../x.webp", f"avatars/{uid}/a/b.webp", "avatars/someone/x.webp", "x.webp"):
        fake.files[bad] = (100, "image/webp")
        assert client.put("/api/users/me/avatar", json={"image_key": bad}).json()["detail"] == "image_invalid", bad
    client.headers["X-Device-Id"] = "test-device-0001"
    assert fake.files[mine]


def test_a_word_picture_cannot_be_used_as_an_avatar_nor_the_other_way_round(client, fake):
    uid = me(client)["id"]
    word_pic = client.post("/api/vocab/images", json={"content_type": "image/webp", "size": 1000}).json()["image_key"]
    fake.files[word_pic] = (1000, "image/webp")
    assert word_pic.startswith(f"words/{uid}/")
    assert client.put("/api/users/me/avatar", json={"image_key": word_pic}).json()["detail"] == "image_invalid"
    avatar = upload(client, fake)
    r = client.post("/api/vocab/words", json={"word": "avatarcheck", "pos": "noun", "level": "A1", "image_key": avatar})
    assert r.status_code == 422 and r.json()["detail"] == "image_invalid"


def test_each_learner_has_their_own_picture(client, fake):
    client.put("/api/users/me/avatar", json={"image_key": upload(client, fake)})
    client.headers["X-Device-Id"] = "test-device-0002"
    assert me(client)["avatar"] is None
