"""Finding a picture on the web for a word: the providers, the safe download, and the endpoints that keep the one picked."""
import socket
from io import BytesIO

import httpx
import pytest
from PIL import Image

from app.config import Settings
from app.db import SessionLocal
from app.models import VocabWord
from app.routers import pictures
from app.services import image_fetch, image_search
from app.services import storage as image_storage
from app.services.image_fetch import FetchError
from app.services.image_search import Candidate, Chain, GoogleCSE, Openverse, Pexels, Pixabay, SearchError, auto_query
from app.services.storage import MAX_IMAGE_BYTES
from tests.vocab.test_custom_words import add


def png(size=(2000, 1500), color=(200, 60, 60), mode="RGB") -> bytes:
    out = BytesIO()
    Image.new(mode, size, color).save(out, "PNG")
    return out.getvalue()


# ---- what to search for ----

def test_the_query_is_the_word_plus_the_telling_words_of_its_meaning():
    assert auto_query("sprint", "A short race run at full speed.") == "sprint short race run"
    assert auto_query("run", "To move quickly on foot.") == "run move quickly foot"
    assert auto_query("sprint") == "sprint"
    assert auto_query("dog", "A dog is a pet that barks, a dog.") == "dog pet barks"  # not the word itself, no repeats


# ---- providers ----

def client_for(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_google_asks_for_safe_images_and_reads_the_results():
    seen = {}

    def handler(request):
        seen.update(dict(request.url.params))
        return httpx.Response(200, json={"items": [
            {"link": "https://img.example.com/a.jpg", "title": "Sprint finish", "image": {"thumbnailLink": "https://t.example.com/a", "contextLink": "https://www.example.com/page", "width": 800, "height": 600}},
            {"title": "no link"},
            {"link": "https://img.example.com/b.jpg", "title": "B", "image": {}},
        ]})

    got = GoogleCSE("KEY", "CX", client_for(handler)).search("sprint race", 6)
    assert seen == {"key": "KEY", "cx": "CX", "q": "sprint race", "searchType": "image", "num": "6", "safe": "active"}
    assert [c.url for c in got] == ["https://img.example.com/a.jpg", "https://img.example.com/b.jpg"]
    assert got[0].thumb == "https://t.example.com/a" and got[0].page == "https://www.example.com/page" and got[0].width == 800
    assert "example.com" in got[0].credit and got[1].thumb == got[1].url


@pytest.mark.parametrize("status,body,code", [
    (429, {}, "search_quota"),
    (403, {"error": {"errors": [{"reason": "dailyLimitExceeded"}]}}, "search_quota"),
    (403, {"error": {"errors": [{"reason": "forbidden"}]}}, "search_failed"),
    (400, {}, "search_failed"),
    (500, {}, "search_failed"),
])
def test_google_errors_are_told_apart(status, body, code):
    with pytest.raises(SearchError) as e:
        GoogleCSE("k", "c", client_for(lambda r: httpx.Response(status, json=body))).search("x", 3)
    assert e.value.code == code


def test_a_network_failure_is_a_failed_search():
    def boom(request):
        raise httpx.ConnectError("down")

    for provider in (GoogleCSE("k", "c", client_for(boom)), Openverse(client_for(boom))):
        with pytest.raises(SearchError) as e:
            provider.search("x", 3)
        assert e.value.code == "search_failed"


def test_openverse_results_carry_author_and_licence():
    def handler(request):
        assert request.url.params["q"] == "sprint" and request.url.params["mature"] == "false"
        return httpx.Response(200, json={"results": [
            {"url": "https://live.example.org/1.jpg", "thumbnail": "https://api.example.org/t/1", "title": "Sprint", "creator": "Ann", "license": "by", "license_version": "2.0", "foreign_landing_url": "https://www.example.org/photo/1", "width": 100, "height": 90},
            {"title": "no url"},
        ]})

    got = Openverse(client_for(handler)).search("sprint", 5)
    assert len(got) == 1 and got[0].credit == "“Sprint” by Ann, BY 2.0, example.org" and got[0].thumb == "https://api.example.org/t/1"
    with pytest.raises(SearchError) as e:
        Openverse(client_for(lambda r: httpx.Response(429))).search("x", 1)
    assert e.value.code == "search_quota"


def test_which_provider_is_chosen():
    def pick(**kw):
        return image_search.build(Settings(_env_file=None, **kw))

    both = dict(google_cse_api_key="k", google_cse_id="c")
    auto = pick(image_search="auto", **both)
    assert isinstance(auto, Chain) and [p.name for p in auto.providers] == ["google", "openverse"]  # Google first, Openverse as the back-up
    assert isinstance(pick(image_search="auto"), Openverse)  # no other values: the openly licensed one alone
    stock = pick(image_search="auto", pexels_api_key="x", pixabay_api_key="y", **both)
    assert [p.name for p in stock.providers] == ["google", "pexels", "pixabay", "openverse"]
    assert [p.name for p in pick(image_search="auto", pixabay_api_key="y").providers] == ["pixabay", "openverse"]
    assert isinstance(pick(image_search="pixabay", pixabay_api_key="y"), Pixabay) and pick(image_search="pixabay") is None
    assert isinstance(pick(image_search="pexels", pexels_api_key="x"), Pexels) and pick(image_search="pexels") is None
    assert isinstance(pick(image_search="auto", google_cse_api_key="k"), Openverse)  # half of them is none
    assert pick(image_search="google") is None
    assert isinstance(pick(image_search="google", **both), GoogleCSE)
    assert isinstance(pick(image_search="openverse", **both), Openverse)
    assert pick(image_search="off", **both) is None
    fake = pick(image_search="fake", image_search_fake_urls="https://a/1.png, https://a/2.png")
    assert [c.url for c in fake.search("q", 5)] == ["https://a/1.png", "https://a/2.png"]


def test_pixabay_reads_the_results_with_their_tags_and_says_when_the_allowance_is_used_up():
    seen = {}

    def handler(request):
        seen.update(dict(request.url.params))
        if request.url.params["q"] == "limit":
            return httpx.Response(429, text="limit")
        return httpx.Response(200, json={"hits": [
            {"pageURL": "https://pixabay.com/photos/girl-shy-1/", "tags": "timid, shy, afraid, child", "previewURL": "https://cdn/p1.jpg", "webformatURL": "https://cdn/w1.jpg", "imageWidth": 4000, "imageHeight": 3000, "user": "Ann"},
            {"tags": "no picture address"},
            {"pageURL": "https://pixabay.com/photos/b/", "tags": "", "webformatURL": "https://cdn/w2.jpg"},
        ]})

    p = Pixabay("secret-value", client_for(handler))
    found = p.search("timid", 8)
    assert seen["q"] == "timid" and seen["safesearch"] == "true" and seen["image_type"] == "photo" and int(seen["per_page"]) >= 3
    assert [c.url for c in found] == ["https://cdn/w1.jpg", "https://cdn/w2.jpg"]
    first = found[0]
    assert first.tags == ["timid", "shy", "afraid", "child"] and first.license == "pixabay" and first.thumb == "https://cdn/p1.jpg" and "Ann" in first.credit and "Pixabay" in first.credit
    with pytest.raises(SearchError) as e:
        p.search("limit", 3)
    assert e.value.code == "search_quota"
    with pytest.raises(SearchError):
        Pixabay("k", client_for(lambda r: httpx.Response(500))).search("x", 3)


def test_pexels_sends_its_key_in_the_header_and_reads_the_photos():
    seen = {}

    def handler(request):
        seen["auth"], seen["q"] = request.headers.get("authorization"), request.url.params["query"]
        return httpx.Response(200, json={"photos": [{"url": "https://www.pexels.com/photo/1/", "alt": "A shy girl", "photographer": "Bo", "width": 3000, "height": 2000, "src": {"large": "https://img/l.jpg", "medium": "https://img/m.jpg"}}, {"alt": "no src", "src": {}}]})

    found = Pexels("secret-value", client_for(handler)).search("shy", 5)
    assert seen == {"auth": "secret-value", "q": "shy"}
    assert len(found) == 1 and found[0].url == "https://img/l.jpg" and found[0].thumb == "https://img/m.jpg" and found[0].license == "pexels" and "Bo" in found[0].credit
    with pytest.raises(SearchError) as e:
        Pexels("k", client_for(lambda r: httpx.Response(429))).search("x", 3)
    assert e.value.code == "search_quota"


def test_the_chain_fills_up_from_the_next_search_skips_one_that_fails_and_drops_repeats():
    a = image_search.Fake(["https://x/1.png", "https://x/2.png"])
    b = image_search.Fake(["https://x/2.png", "https://x/3.png", "https://x/4.png"])

    class Down:
        name = "down"

        def search(self, query, count, safe_licenses=False):
            raise SearchError("search_quota")

    assert [c.url for c in Chain([a, b]).search("q", 3)] == ["https://x/1.png", "https://x/2.png", "https://x/3.png"]
    assert [c.url for c in Chain([a, b]).search("q", 1)] == ["https://x/1.png"]  # enough from the first: the second is not asked
    assert [c.url for c in Chain([Down(), b]).search("q", 5)] == ["https://x/2.png", "https://x/3.png", "https://x/4.png"]
    with pytest.raises(SearchError) as e:
        Chain([Down(), Down()]).search("q", 3)
    assert e.value.code == "search_quota"  # every one failed
    assert Chain([Down(), image_search.Fake([])]).search("q", 3) == []  # one answered, with nothing: not an error
    assert Chain([a, b]).name == "fake+fake"


# ---- the safe download ----

def resolver(mapping):
    def resolve(host, port, type=None):
        if host not in mapping:
            raise socket.gaierror("unknown host")
        return [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in mapping[host]]

    return resolve


PUBLIC = resolver({"img.example.com": ["93.184.216.34"], "cdn.example.com": ["93.184.216.35"]})


@pytest.mark.parametrize("ip", ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.169.254", "0.0.0.0", "::1", "fe80::1", "fc00::1", "100.64.0.1"])
def test_addresses_on_the_servers_own_network_are_refused(ip):
    with pytest.raises(FetchError) as e:
        image_fetch.public_address("evil.example", 443, resolve=resolver({"evil.example": [ip]}))
    assert e.value.code == "fetch_blocked"
    assert image_fetch.public_address("evil.example", 443, allow_private=True, resolve=resolver({"evil.example": [ip]})) == ip  # testing switch


def test_one_private_address_among_public_ones_is_enough_to_refuse():
    with pytest.raises(FetchError):
        image_fetch.public_address("mixed.example", 443, resolve=resolver({"mixed.example": ["93.184.216.34", "10.0.0.1"]}))
    assert image_fetch.public_address("ok.example", 443, resolve=resolver({"ok.example": ["93.184.216.34", "93.184.216.40"]})) == "93.184.216.34"
    with pytest.raises(FetchError) as e:
        image_fetch.public_address("nope.example", 443, resolve=resolver({}))
    assert e.value.code == "fetch_failed"


def serve(handler):
    return httpx.MockTransport(handler)


def fetch(url, handler, **kw):
    return image_fetch.download(url, transport=serve(handler), resolve=kw.pop("resolve", PUBLIC), **kw)


def test_a_picture_is_downloaded_from_the_checked_address_not_a_second_lookup():
    seen = {}

    def handler(request):
        seen.update(host=request.url.host, header=request.headers["host"], sni=request.extensions.get("sni_hostname"), path=request.url.raw_path.decode(), accept=request.headers["accept"])
        return httpx.Response(200, content=png((10, 10)), headers={"content-type": "image/png"})

    assert fetch("https://img.example.com/a/b.png?x=1", handler)[:4] == b"\x89PNG"
    assert seen == {"host": "93.184.216.34", "header": "img.example.com", "sni": "img.example.com", "path": "/a/b.png?x=1", "accept": "image/*"}


@pytest.mark.parametrize("url", ["file:///etc/passwd", "ftp://img.example.com/a.png", "gopher://img.example.com/", "https://img.example.com:8443/a.png", "http://img.example.com:22/a.png", "https:///nohost", "javascript:alert(1)"])
def test_only_http_and_https_on_the_usual_ports(url):
    with pytest.raises(FetchError) as e:
        fetch(url, lambda r: httpx.Response(200, content=b"x", headers={"content-type": "image/png"}))
    assert e.value.code == "fetch_blocked"


def test_what_is_not_a_small_picture_is_refused():
    def reply(**kw):
        return lambda r: httpx.Response(kw.pop("status", 200), content=kw.pop("content", b"x"), headers=kw)

    for headers, code in [({"content-type": "text/html"}, "fetch_not_image"), ({"content-type": "image/svg+xml"}, "fetch_not_image"), ({"content-type": "application/octet-stream"}, "fetch_not_image"),
                          ({"content-type": "image/png", "content-length": str(image_fetch.MAX_DOWNLOAD + 1)}, "fetch_too_big")]:
        with pytest.raises(FetchError) as e:
            fetch("https://img.example.com/a", lambda r, h=headers: httpx.Response(200, content=b"x", headers=h))
        assert e.value.code == code, headers
    with pytest.raises(FetchError) as e:  # no content-length: the size is counted as it arrives
        fetch("https://img.example.com/a", lambda r: httpx.Response(200, content=b"x" * (image_fetch.MAX_DOWNLOAD + 10), headers={"content-type": "image/jpeg"}))
    assert e.value.code == "fetch_too_big"
    for status in (403, 404, 500):
        with pytest.raises(FetchError) as e:
            fetch("https://img.example.com/a", lambda r, s=status: httpx.Response(s))
        assert e.value.code == "fetch_failed"


def test_redirects_are_followed_by_hand_and_checked_at_every_step():
    def handler(request):
        if request.headers["host"] == "img.example.com":
            return httpx.Response(302, headers={"location": "https://cdn.example.com/final.png"})
        return httpx.Response(200, content=png((8, 8)), headers={"content-type": "image/png"})

    assert fetch("https://img.example.com/start", handler)[:4] == b"\x89PNG"
    inside = resolver({"img.example.com": ["93.184.216.34"], "internal.example": ["10.1.2.3"]})
    with pytest.raises(FetchError) as e:  # a public address that sends you to the inside
        fetch("https://img.example.com/start", lambda r: httpx.Response(302, headers={"location": "https://internal.example/secret"}), resolve=inside)
    assert e.value.code == "fetch_blocked"
    with pytest.raises(FetchError) as e:
        fetch("https://img.example.com/start", lambda r: httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data"}), resolve=resolver({"img.example.com": ["93.184.216.34"], "169.254.169.254": ["169.254.169.254"]}))
    assert e.value.code == "fetch_blocked"
    with pytest.raises(FetchError) as e:  # a loop
        fetch("https://img.example.com/loop", lambda r: httpx.Response(302, headers={"location": "/loop"}))
    assert e.value.code == "fetch_failed"
    with pytest.raises(FetchError):  # to a scheme that is not web
        fetch("https://img.example.com/x", lambda r: httpx.Response(302, headers={"location": "file:///etc/passwd"}))


def test_a_connection_that_fails_is_a_failed_download():
    def boom(request):
        raise httpx.ConnectTimeout("slow")

    with pytest.raises(FetchError) as e:
        fetch("https://img.example.com/a", boom)
    assert e.value.code == "fetch_failed"


# ---- shrinking ----

def test_a_big_picture_becomes_a_small_webp():
    out = image_fetch.to_webp(png())
    im = Image.open(BytesIO(out))
    assert im.format == "WEBP" and max(im.size) == 480 and im.size == (480, 360) and len(out) <= MAX_IMAGE_BYTES


def test_a_small_picture_is_not_enlarged_and_transparency_becomes_white():
    im = Image.open(BytesIO(image_fetch.to_webp(png((60, 40), (255, 0, 0, 0), "RGBA"))))
    assert im.size == (60, 40) and im.convert("RGB").getpixel((30, 20)) == (255, 255, 255)


def test_busy_pictures_still_fit_the_limit():
    import random
    random.seed(1)
    noise = Image.frombytes("RGB", (1200, 900), bytes(random.getrandbits(8) for _ in range(1200 * 900 * 3)))
    out = BytesIO()
    noise.save(out, "PNG")
    try:
        assert len(image_fetch.to_webp(out.getvalue())) <= MAX_IMAGE_BYTES
    except FetchError as e:
        assert e.code == "fetch_too_big"


def test_what_is_not_a_picture_is_refused(monkeypatch):
    with pytest.raises(FetchError) as e:
        image_fetch.to_webp(b"<html>not a picture</html>")
    assert e.value.code == "fetch_not_image"
    with pytest.raises(FetchError) as e:
        image_fetch.to_webp(png()[:300])  # cut off
    assert e.value.code == "fetch_not_image"
    monkeypatch.setattr(image_fetch, "MAX_PIXELS", 1000)
    with pytest.raises(FetchError) as e:
        image_fetch.to_webp(png((100, 100)))
    assert e.value.code == "fetch_too_big"


# ---- the endpoints ----

class FakeStorage:
    def __init__(self):
        self.files: dict[str, tuple[bytes, str]] = {}
        self.deleted: list[str] = []

    def upload(self, key, content_type):
        return {"url": f"https://bucket.test/{key}?signed", "headers": {"Content-Type": content_type}}

    def head(self, key):
        f = self.files.get(key)
        return (len(f[0]), f[1]) if f else None

    def put(self, key, data, content_type):
        self.files[key] = (data, content_type)

    def view_url(self, key):
        return f"https://bucket.test/{key}?view"

    def delete(self, key):
        self.files.pop(key, None)
        self.deleted.append(key)


class FakeProvider:
    name = "fake"

    def __init__(self, urls=("https://img.example.com/1.jpg", "https://img.example.com/2.jpg", "https://img.example.com/3.jpg")):
        self.urls, self.calls = list(urls), []

    def search(self, query, count, safe_licenses=False):
        self.calls.append((query, count))
        return [Candidate(url=u, thumb=u + "?t", title=f"t{i}", page="https://p.example/" + str(i), credit=f"credit {i}") for i, u in enumerate(self.urls[:count])]


@pytest.fixture()
def search_on(monkeypatch):
    storage, provider = FakeStorage(), FakeProvider()
    image_storage.set_storage(storage)
    image_search.set_provider(provider)
    downloads = []

    def fake_download(url, **kw):
        downloads.append(url)
        if "bad" in url:
            raise FetchError("fetch_failed")
        if "html" in url:
            raise FetchError("fetch_not_image")
        return png((900, 600))

    monkeypatch.setattr(pictures.image_fetch, "download", fake_download)
    storage.downloads, storage.provider = downloads, provider
    return storage


def shared_word(client):
    return next(w for w in client.get("/api/vocab").json()["words"] if not w["custom"])


def candidates(client, word_id, **params):
    return client.get(f"/api/vocab/{word_id}/picture-candidates", params=params)


def test_search_is_off_without_a_provider_or_a_place_to_keep_pictures(client):
    word = shared_word(client)
    assert client.get("/api/vocab").json()["picture_search"] is False
    assert candidates(client, word["id"]).status_code == 503
    assert client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/a.jpg"}).json()["detail"] == "picture_search_off"
    assert client.post(f"/api/vocab/{word['id']}/auto-picture").status_code == 503
    image_search.set_provider(FakeProvider())  # a search, but nowhere to keep what is found
    assert client.get("/api/vocab").json()["picture_search"] is False and candidates(client, word["id"]).status_code == 503
    image_search.set_provider(None)
    image_storage.set_storage(FakeStorage())  # a bucket, but no search
    assert client.get("/api/vocab").json()["picture_search"] is False


def test_the_page_is_told_when_pictures_can_be_found(client, search_on):
    assert client.get("/api/vocab").json()["picture_search"] is True


def test_candidates_come_with_the_query_that_found_them(client, search_on):
    word = shared_word(client)
    r = candidates(client, word["id"]).json()
    assert r["provider"] == "fake" and r["query"] == auto_query(word["word"], word["definition"]) and len(r["items"]) == 3
    assert set(r["items"][0]) == {"url", "thumb", "title", "page", "credit", "width", "height", "tags", "license"}
    assert candidates(client, word["id"], q="  my   own  words ", count=2).json()["query"] == "my own words"
    assert search_on.provider.calls[-1] == ("my own words", 2)
    assert candidates(client, word["id"], count=11).status_code == 422


def test_search_errors_are_passed_on(client, search_on):
    word = shared_word(client)

    class Quota(FakeProvider):
        def search(self, q, n, safe_licenses=False):
            raise SearchError("search_quota")

    class Broken(FakeProvider):
        def search(self, q, n, safe_licenses=False):
            raise SearchError("search_failed")

    image_search.set_provider(Quota())
    r = candidates(client, word["id"])
    assert r.status_code == 429 and r.json()["detail"] == "search_quota"
    image_search.set_provider(Broken())
    assert candidates(client, word["id"]).status_code == 502
    assert client.post(f"/api/vocab/{word['id']}/auto-picture").status_code == 502


def test_only_words_on_my_own_list_can_be_searched_for(client, search_on):
    mine = add(client, word="mineword").json()["word"]
    shared_not_mine = None
    with SessionLocal() as db:
        have = {w["id"] for w in client.get("/api/vocab").json()["words"]}
        shared_not_mine = next(w.id for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None)) if w.id not in have)
    assert candidates(client, shared_not_mine).status_code == 404  # a dictionary word I have not added
    assert candidates(client, 999999).status_code == 404
    client.headers["X-Device-Id"] = "test-device-0002"
    assert candidates(client, mine["id"]).status_code == 404  # someone else's word
    assert client.post(f"/api/vocab/{mine['id']}/picture", json={"url": "https://img.example.com/a.jpg"}).status_code == 404


def test_picking_a_picture_downloads_shrinks_stores_and_attaches_it(client, search_on):
    word = shared_word(client)
    r = client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/1.jpg", "credit": "  Found on example.com  "})
    assert r.status_code == 200
    body = r.json()
    assert search_on.downloads == ["https://img.example.com/1.jpg"]
    (name, (data, ctype)), = search_on.files.items()
    uid = client.get("/api/users/me").json()["id"]
    assert name.startswith("words/shared/") and uid not in name and name.endswith(".webp") and ctype == "image/webp"  # a shared word's picture is in nobody's folder
    assert Image.open(BytesIO(data)).format == "WEBP" and Image.open(BytesIO(data)).size == (480, 320) and len(data) <= MAX_IMAGE_BYTES
    assert body["image"] == f"https://bucket.test/{name}?view" and body["image_credit"] == "Found on example.com" and body["custom"] is False
    assert {w["word"]: w for w in client.get("/api/vocab").json()["words"]}[word["word"]]["image"] == body["image"]


def test_a_shared_words_picture_is_for_everyone_and_a_learner_may_replace_or_remove_it(client, search_on):
    word = shared_word(client)
    client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/1.jpg", "credit": "first"})
    (first,) = search_on.files
    client.headers["X-Device-Id"] = "test-device-0002"
    other = {w["word"]: w for w in client.get("/api/vocab").json()["words"]}
    assert other[word["word"]]["image"] is not None and other[word["word"]]["image_auto"] is True  # another learner sees it, and may fix it
    r = client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/2.jpg", "credit": "second"})
    assert r.status_code == 200 and r.json()["image_credit"] == "second"
    assert first in search_on.deleted and len(search_on.files) == 1  # the old file went
    assert candidates(client, word["id"]).status_code == 200
    r = client.delete(f"/api/vocab/{word['id']}/image")
    assert r.status_code == 200 and r.json()["image"] is None and len(search_on.files) == 0
    client.headers["X-Device-Id"] = "test-device-0001"
    assert {w["word"]: w for w in client.get("/api/vocab").json()["words"]}[word["word"]]["image"] is None  # gone for everybody


def test_only_a_learner_who_has_the_word_can_change_its_picture(client, search_on):
    word = shared_word(client)
    client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/1.jpg"})
    with SessionLocal() as db:
        from app.models import UserVocab
        db.query(UserVocab).filter(UserVocab.word_id == word["id"]).delete()  # nobody has it on a list any more
        db.commit()
    assert client.delete(f"/api/vocab/{word['id']}/image").status_code == 404
    assert client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/2.jpg"}).status_code == 404


def test_a_shared_word_that_already_has_a_picture_from_a_set_is_left_alone(client, search_on):
    word = shared_word(client)
    with SessionLocal() as db:
        db.get(VocabWord, word["id"]).image_url = "https://static.arasaac.org/pictograms/1/1_300.png"
        db.commit()
    assert client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/1.jpg"}).status_code == 409
    assert search_on.files == {}


def test_a_word_i_made_can_have_its_picture_replaced_and_the_old_file_goes(client, search_on):
    w = add(client, word="camera").json()["word"]
    client.post(f"/api/vocab/{w['id']}/picture", json={"url": "https://img.example.com/1.jpg"})
    (first,) = search_on.files
    r = client.post(f"/api/vocab/{w['id']}/picture", json={"url": "https://img.example.com/2.jpg", "credit": "second"})
    assert r.status_code == 200 and r.json()["image_credit"] == "second"
    assert first in search_on.deleted and first not in search_on.files and len(search_on.files) == 1


def test_a_picture_that_cannot_be_used_changes_nothing(client, search_on):
    word = shared_word(client)
    for url, status, code in [("https://img.example.com/bad.jpg", 502, "fetch_failed"), ("https://img.example.com/html", 422, "fetch_not_image")]:
        r = client.post(f"/api/vocab/{word['id']}/picture", json={"url": url})
        assert r.status_code == status and r.json()["detail"] == code
    assert search_on.files == {}
    assert {w["word"]: w for w in client.get("/api/vocab").json()["words"]}[word["word"]]["image"] is None
    assert client.post(f"/api/vocab/{word['id']}/picture", json={"url": "x" * 1001}).status_code == 422


def test_auto_picture_uses_the_first_result_that_downloads(client, search_on):
    word = shared_word(client)
    search_on.provider.urls = ["https://img.example.com/bad1.jpg", "https://img.example.com/html2", "https://img.example.com/good.jpg", "https://img.example.com/other.jpg"]
    r = client.post(f"/api/vocab/{word['id']}/auto-picture")
    assert r.status_code == 200 and r.json()["image"] is not None and r.json()["image_credit"] == "credit 2"
    assert search_on.downloads == ["https://img.example.com/bad1.jpg", "https://img.example.com/html2", "https://img.example.com/good.jpg"]
    assert search_on.provider.calls[-1] == (auto_query(word["word"], word["definition"]), pictures.AUTO_TRIES * 2)  # twice as many as it will try, to rank them


def test_auto_picture_gives_up_politely(client, search_on):
    word = shared_word(client)
    search_on.provider.urls = [f"https://img.example.com/bad{i}.jpg" for i in range(6)]
    r = client.post(f"/api/vocab/{word['id']}/auto-picture")
    assert r.status_code == 404 and r.json()["detail"] == "no_picture_found"
    assert len(search_on.downloads) == pictures.AUTO_TRIES and search_on.files == {}
    search_on.provider.urls = []
    assert client.post(f"/api/vocab/{word['id']}/auto-picture").json()["detail"] == "no_picture_found"


def test_searches_are_limited_per_learner(client, search_on, monkeypatch):
    monkeypatch.setattr(pictures, "RATE_LIMIT", (3, 3600))
    pictures._hits.clear()
    word = shared_word(client)
    assert [candidates(client, word["id"]).status_code for _ in range(3)] == [200, 200, 200]
    r = candidates(client, word["id"])
    assert r.status_code == 429 and r.json()["detail"] == "rate_limited"
    client.headers["X-Device-Id"] = "test-device-0002"  # another learner has their own allowance
    other = shared_word(client)
    assert candidates(client, other["id"]).status_code == 200


def test_the_credit_shows_in_the_list_and_the_dictionary_search(client, search_on):
    word = shared_word(client)
    client.post(f"/api/vocab/{word['id']}/picture", json={"url": "https://img.example.com/1.jpg", "credit": "“Sprint” by Ann, BY 2.0, example.org"})
    assert {w["word"]: w for w in client.get("/api/vocab").json()["words"]}[word["word"]]["image_credit"] == "“Sprint” by Ann, BY 2.0, example.org"
    hit = next(i for i in client.get("/api/vocab/dictionary", params={"q": word["word"]}).json()["items"] if i["id"] == word["id"])
    assert hit["image"] is not None and hit["image_credit"] == "“Sprint” by Ann, BY 2.0, example.org"
    assert all("image_credit" in w for w in client.get("/api/vocab").json()["words"])


# ---- a search that finds nothing is tried again with fewer words ----

class FewResults:
    """Finds something only for a query of at most `max_words` words."""
    name = "few"

    def __init__(self, max_words):
        self.max_words, self.seen = max_words, []

    def search(self, query, count, safe_licenses=False):
        self.seen.append(query)
        return [Candidate(url="https://example.org/a.png", thumb="https://example.org/a.png", title=query, page="https://example.org", credit="x", width=None, height=None)] if len(query.split()) <= self.max_words else []


def test_a_word_whose_long_query_finds_nothing_is_searched_with_fewer_words():
    p = FewResults(max_words=1)
    query, found = pictures.search_word(p, "invoice", "An itemized statement of money owed for goods shipped.", 8)
    assert query == "invoice" and len(found) == 1
    assert p.seen == ["invoice itemized statement money", "invoice itemized", "invoice"]


def test_the_first_query_that_finds_something_is_the_one_used():
    p = FewResults(max_words=2)
    assert pictures.search_word(p, "invoice", "An itemized statement of money.", 8)[0] == "invoice itemized"
    assert pictures.search_word(FewResults(max_words=9), "dog", "A pet that barks.", 8)[0] == "dog pet barks"


def test_nothing_found_at_all_gives_an_empty_result():
    p = FewResults(max_words=0)
    assert pictures.search_word(p, "zzz", "", 8) == ("zzz", [])
    assert p.seen == ["zzz"]  # no meaning: just the word, once


def test_the_answer_says_what_each_source_did(client, monkeypatch):
    class Down:
        name = "google"

        def search(self, query, count, safe_licenses=False):
            raise SearchError("search_quota")

    class Empty:
        name = "pixabay"

        def search(self, query, count, safe_licenses=False):
            return []

    image_storage.set_storage(FakeStorage())
    image_search.set_provider(Chain([Down(), Empty()]))
    word = shared_word(client)
    r = candidates(client, word["id"]).json()
    assert r["items"] == []
    # asked for the word with its meaning, then with fewer words, then alone: three queries, summed per source
    assert r["sources"] == [{"source": "google", "found": 0, "error": "search_quota"}, {"source": "pixabay", "found": 0, "error": ""}]
    one = FakeProvider()
    image_search.set_provider(one)
    assert candidates(client, word["id"]).json()["sources"] == [{"source": "fake", "found": 3, "error": ""}]
    s = candidates(client, word["id"], q="x").json()
    assert s["sources"] == [{"source": "fake", "found": 3, "error": ""}]


def test_the_chain_lists_the_sources_it_asked(client):
    a, b = image_search.Fake(["https://x/1.png"]), image_search.Fake(["https://x/2.png"])
    out, trace = Chain([a, b]).search_traced("q", 1)
    assert [c.url for c in out] == ["https://x/1.png"] and trace == [{"source": "fake", "found": 1}]  # enough from the first: the second is not listed
