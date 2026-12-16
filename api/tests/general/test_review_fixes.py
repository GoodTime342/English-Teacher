"""Things a code review found: a picture is not lost by a refused request, the sign-in limit cannot be walked around, the limit on the
paid audio call counts every try, a bad Content-Length and a redirect to another host are handled."""
from types import SimpleNamespace

import httpx
import pytest
from starlette.requests import Request

from app.routers import auth, pronunciation as pron_router
from app.services import image_fetch, news_fetch, pronunciation
from app.services.openrouter import OpenRouterError
from tests.vocab.test_add_box_extras import add, mine, word
from tests.pictures.test_picture_search import PUBLIC, png, search_on  # noqa: F401
from tests.assistant.test_pronunciation import b64, wav


# ---- the learner's picture and a refused request ----

def test_a_refused_choice_of_meanings_leaves_the_picture_alone(client, search_on):
    wid = word()
    add(client, wid, image_url="https://img.example.com/1.jpg")
    kept, downloads = dict(search_on.files), list(search_on.downloads)
    r = add(client, wid, image_url="https://img.example.com/2.jpg", senses=[50])
    assert r.status_code == 422 and r.json()["detail"] == "sense_invalid"
    assert search_on.downloads == downloads  # the new one was not even downloaded
    assert search_on.files == kept and search_on.deleted == []  # nothing stored, nothing deleted
    assert mine(client, wid)["image"]


def test_taking_a_dictionary_word_out_of_the_list_takes_the_learners_own_picture_with_it(client, search_on):
    wid, other = word(), None
    add(client, wid, image_url="https://img.example.com/1.jpg")
    assert len(search_on.files) == 1
    assert client.delete(f"/api/vocab/{wid}").status_code == 204
    assert search_on.files == {}
    add(client, wid, image_url="https://img.example.com/1.jpg")
    assert len(search_on.files) == 1
    assert client.post("/api/vocab/remove", json={"ids": [wid]}).json() == {"removed": 1}
    assert search_on.files == {} and other is None


# ---- which address a sign-in attempt came from ----

def request(forwarded=None, host="10.0.0.9"):
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    return Request({"type": "http", "headers": headers, "client": (host, 1234), "method": "GET", "path": "/"})


@pytest.fixture()
def hops(monkeypatch):
    def set_(n):
        monkeypatch.setattr(auth, "get_settings", lambda: SimpleNamespace(forwarded_hops=n))
    return set_


def test_by_default_the_first_forwarded_address_is_used(hops):
    hops(0)
    assert auth._client(request("1.1.1.1, 2.2.2.2")) == "1.1.1.1"
    assert auth._client(request()) == "10.0.0.9"


def test_behind_proxies_the_address_they_wrote_is_used_not_what_the_caller_put_first(hops):
    hops(1)
    assert auth._client(request("6.6.6.6, 203.0.113.7")) == "203.0.113.7"  # 6.6.6.6 was written by the caller
    hops(2)
    assert auth._client(request("6.6.6.6, 203.0.113.7, 10.1.1.1")) == "203.0.113.7"
    assert auth._client(request("203.0.113.7")) == "203.0.113.7"  # fewer addresses than hops: the only one there is


def test_a_table_of_attempts_does_not_grow_without_end():
    from collections import deque
    table = {f"ip{i}": deque([100.0]) for i in range(10)}
    table["busy"] = deque([995.0])
    auth._forget_idle(table, now=1000.0, window=60, at=5)
    assert list(table) == ["busy"]
    small = {"a": deque([1.0])}
    auth._forget_idle(small, now=1000.0, window=60, at=5)  # not worth the work below the size
    assert "a" in small


# ---- the paid audio call ----

def test_a_failed_assessment_still_counts_against_the_hourly_limit(client, monkeypatch):
    def fail(*a, **k):
        raise OpenRouterError("down")
    monkeypatch.setattr(pronunciation, "assess", fail)
    monkeypatch.setattr(pron_router, "ASSESS_LIMIT", (2, 3600))
    pron_router._hits.clear()
    body = {"target": "think", "audio": b64(wav())}
    assert [client.post("/api/pronunciation/assess", json=body).status_code for _ in range(3)] == [502, 502, 429]
    pron_router._hits.clear()


def test_a_recording_that_is_far_too_long_is_refused_before_it_is_decoded(client):
    r = client.post("/api/pronunciation/assess", json={"target": "think", "audio": "A" * 3_000_000})
    assert r.status_code == 422 and isinstance(r.json()["detail"], list)  # the field's own limit, not the checks made after decoding


# ---- downloads ----

def test_a_content_length_that_is_not_a_number_does_not_break_the_download():
    data = png(size=(20, 20))
    got = image_fetch.download("https://img.example.com/x.png", transport=httpx.MockTransport(lambda r: httpx.Response(200, headers={"content-type": "image/png", "content-length": "abc"}, content=data)), resolve=PUBLIC)
    assert got == data


@pytest.fixture()
def web(monkeypatch):
    """The client news_fetch makes for itself, answering from `handler` and keeping the redirect setting it asked for."""
    real = httpx.Client
    box = SimpleNamespace(handler=None)
    monkeypatch.setattr(news_fetch.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(lambda r: box.handler(r)), **kw))
    return box


def test_an_article_page_that_redirects_to_another_host_is_not_followed(web):
    seen = []

    def handler(request):
        seen.append(str(request.url))
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})
    web.handler = handler
    assert news_fetch.fetch("https://www.bbc.com/news/a") == []
    assert seen == ["https://www.bbc.com/news/a"]  # the second address was never asked


def test_a_redirect_inside_the_allowed_hosts_is_followed_and_a_loop_ends(web):
    seen = []

    def handler(request):
        seen.append(str(request.url))
        if request.url.path == "/old":
            return httpx.Response(302, headers={"location": "https://www.bbc.co.uk/news/new"})
        return httpx.Response(200, headers={"content-type": "text/html"}, text="<html></html>")
    web.handler = handler
    assert news_fetch.fetch("https://www.bbc.com/old") == []  # the page has no article
    assert seen == ["https://www.bbc.com/old", "https://www.bbc.co.uk/news/new"]  # followed once, inside the allowed hosts
    seen.clear()
    web.handler = lambda r: (seen.append(1), httpx.Response(302, headers={"location": "/again"}))[1]
    assert news_fetch.fetch("https://www.bbc.com/again") == []
    assert len(seen) == news_fetch.MAX_HOPS + 1  # a loop is given up after a few hops
