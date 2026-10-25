"""Finding candidate pictures for a word on the web.

Providers (IMAGE_SEARCH, default "auto"):
  google     Google's Custom Search JSON API (image search): needs GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID, 100 free searches a day.
             Its results are ordinary web pages' pictures with unknown licences: fine for one person's private use, not
             for a public app (the Programmable Search terms also forbid keeping its results, which is why only the
             picture the learner picks is downloaded and stored).
  openverse  Openverse (https://openverse.org): openly licensed pictures, no key needed. Each result carries its author and
             licence, which the page then shows.
  fake       fixed links from IMAGE_SEARCH_FAKE_URLS, for trying and testing the feature without the network.
  off        no search.
"auto" is google when both Google values are set, otherwise openverse.
"""
import re
from dataclasses import dataclass, asdict
from typing import Protocol
from urllib.parse import urlparse

import httpx

from ..config import Settings, get_settings

STOPWORDS = {
    "a", "an", "the", "of", "to", "in", "on", "at", "for", "and", "or", "is", "are", "be", "by", "with", "from", "that", "this", "it", "as", "who", "which",
    "something", "someone", "somebody", "person", "people", "thing", "things", "very", "not", "no", "used", "make", "made", "one", "any", "more", "most",
}


class SearchError(Exception):
    """code: search_quota (the provider's allowance is used up) or search_failed."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass
class Candidate:
    url: str  # the picture itself
    thumb: str  # a small version to choose from
    title: str
    page: str  # the page it was found on
    credit: str
    width: int | None = None
    height: int | None = None

    def asdict(self) -> dict:
        return asdict(self)


class Provider(Protocol):
    name: str

    def search(self, query: str, count: int) -> list[Candidate]: ...


def auto_query(word: str, definition: str = "") -> str:
    """What to search for: the word plus the first few telling words of its meaning ("sprint short race run"), so that
    "sprint" finds the race and not the phone company."""
    hint = []
    for token in re.findall(r"[a-z]+", definition.lower()):
        if token != word and token not in STOPWORDS and len(token) > 2 and token not in hint:
            hint.append(token)
        if len(hint) == 3:
            break
    return " ".join([word, *hint])


def _host(url: str) -> str:
    return urlparse(url).netloc.removeprefix("www.")


class GoogleCSE:
    name = "google"
    URL = "https://www.googleapis.com/customsearch/v1"

    def __init__(self, key: str, cx: str, client: httpx.Client | None = None):
        self.key, self.cx, self.client = key, cx, client or httpx.Client(timeout=10)

    def search(self, query: str, count: int) -> list[Candidate]:
        try:
            r = self.client.get(self.URL, params={"key": self.key, "cx": self.cx, "q": query, "searchType": "image", "num": max(1, min(count, 10)), "safe": "active"})
        except httpx.HTTPError:
            raise SearchError("search_failed")
        if r.status_code in (403, 429):
            reasons = " ".join(e.get("reason", "") for e in r.json().get("error", {}).get("errors", [])) if r.headers.get("content-type", "").startswith("application/json") else ""
            raise SearchError("search_quota" if r.status_code == 429 or "limit" in reasons.lower() or "quota" in reasons.lower() else "search_failed")
        if r.status_code != 200:
            raise SearchError("search_failed")
        out = []
        for item in r.json().get("items", []):
            image = item.get("image", {})
            link = item.get("link") or ""
            if link:
                page = image.get("contextLink") or link
                out.append(Candidate(url=link, thumb=image.get("thumbnailLink") or link, title=item.get("title") or "", page=page, credit=f"Found with Google Images, from {_host(page)}", width=image.get("width"), height=image.get("height")))
        return out


class Openverse:
    name = "openverse"
    URL = "https://api.openverse.org/v1/images/"

    def __init__(self, client: httpx.Client | None = None):
        self.client = client or httpx.Client(timeout=10)

    def search(self, query: str, count: int) -> list[Candidate]:
        try:
            r = self.client.get(self.URL, params={"q": query, "page_size": max(1, min(count, 20)), "mature": "false"})
        except httpx.HTTPError:
            raise SearchError("search_failed")
        if r.status_code == 429:
            raise SearchError("search_quota")
        if r.status_code != 200:
            raise SearchError("search_failed")
        out = []
        for item in r.json().get("results", []):
            url = item.get("url") or ""
            if not url:
                continue
            licence = f"{(item.get('license') or '').upper()} {item.get('license_version') or ''}".strip()
            who = f" by {item['creator']}" if item.get("creator") else ""
            page = item.get("foreign_landing_url") or url
            out.append(Candidate(url=url, thumb=item.get("thumbnail") or url, title=item.get("title") or "", page=page, credit=f"“{item.get('title') or 'Picture'}”{who}, {licence}, {_host(page)}", width=item.get("width"), height=item.get("height")))
        return out


class Fake:
    name = "fake"

    def __init__(self, urls: list[str]):
        self.urls = urls

    def search(self, query: str, count: int) -> list[Candidate]:
        return [Candidate(url=u, thumb=u, title=f"{query} {i + 1}", page=u, credit="Test picture") for i, u in enumerate(self.urls[:count])]


_override: Provider | None | bool = False  # tests put a fake here


def set_provider(provider: Provider | None | bool) -> None:
    global _override
    _override = provider


def build(s: Settings) -> Provider | None:
    mode = s.image_search.lower()
    if mode == "fake":
        return Fake([u.strip() for u in s.image_search_fake_urls.split(",") if u.strip()])
    google = bool(s.google_cse_api_key and s.google_cse_id)
    if mode == "google" or (mode == "auto" and google):
        return GoogleCSE(s.google_cse_api_key, s.google_cse_id) if google else None
    if mode in ("auto", "openverse"):
        return Openverse()
    return None


_built: dict = {}


def search_available() -> bool:
    """Pictures can be found and kept: a search is set up and so is the place to keep them."""
    from .storage import get_storage

    return get_provider() is not None and get_storage() is not None


def get_provider() -> Provider | None:
    """The configured picture search, or None when it is off."""
    if _override is not False:
        return _override  # type: ignore[return-value]
    s = get_settings()
    key = (s.image_search, s.google_cse_api_key, s.google_cse_id, s.image_search_fake_urls)
    if key not in _built:
        _built.clear()
        _built[key] = build(s)
    return _built[key]
