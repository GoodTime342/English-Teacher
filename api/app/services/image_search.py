"""Finding candidate pictures for a word on the web.

Providers (IMAGE_SEARCH, default "auto"):
  google     Google's Custom Search JSON API (image search): needs GOOGLE_CSE_API_KEY and GOOGLE_CSE_ID, 100 free searches a day.
             Its results are ordinary web pages' pictures with unknown licences: fine for one person's private use, not
             for a public app (the Programmable Search terms also forbid keeping its results, which is why only the
             picture the learner picks is downloaded and stored).
  pixabay    Pixabay (https://pixabay.com/api/docs/): free stock photos, needs PIXABAY_API_KEY (free to register). Its pictures carry
             a long list of tags, abstract words included ("timid": shy, afraid, ...), so it finds more for verbs and adjectives.
             The Pixabay licence lets a copy be kept and used, also commercially, without credit (the credit is shown anyway).
  pexels     Pexels (https://www.pexels.com/api/): free stock photos, needs PEXELS_API_KEY (free to register). Same kind of licence.
  openverse  Openverse (https://openverse.org): openly licensed pictures, no key needed. Each result carries its author and
             licence, which the page then shows.
  fake       fixed links from IMAGE_SEARCH_FAKE_URLS, for trying and testing the feature without the network.
  off        no search.
"auto" asks every search that is set up, in this order, until there are enough pictures: google (both Google values set),
pexels (key set), pixabay (key set), and always openverse last. One that fails or has used its allowance is skipped.
"""
import re
import time
from dataclasses import dataclass, asdict, field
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
    tags: list[str] = field(default_factory=list)  # what the picture is tagged with (Openverse)
    license: str = ""  # creative commons licence code such as "by-sa" (Openverse)

    def asdict(self) -> dict:
        return asdict(self)


class Provider(Protocol):
    name: str

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
        """safe_licenses: only pictures whose licence lets a copy be kept even in a commercial app (a provider that cannot tell
        ignores it)."""


def auto_query(word: str, definition: str = "", hint_words: int = 3) -> str:
    """What to search for: the word plus the first few telling words of its meaning ("sprint short race run"), so that
    "sprint" finds the race and not the phone company."""
    hint = []
    for token in re.findall(r"[a-z]+", definition.lower()):
        if token != word and token not in STOPWORDS and len(token) > 2 and token not in hint:
            hint.append(token)
        if len(hint) == hint_words:
            break
    return " ".join([word, *hint])


def _host(url: str) -> str:
    return urlparse(url).netloc.removeprefix("www.")


class GoogleCSE:
    name = "google"
    URL = "https://www.googleapis.com/customsearch/v1"

    def __init__(self, key: str, cx: str, client: httpx.Client | None = None):
        self.key, self.cx, self.client = key, cx, client or httpx.Client(timeout=10)

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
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

    TOKEN_URL = "https://api.openverse.org/v1/auth_tokens/token/"

    def __init__(self, client: httpx.Client | None = None, client_id: str | None = None, client_secret: str | None = None):
        # Openverse is sometimes slow (10 s or more for a search it has not seen before), so wait longer than usual
        self.client = client or httpx.Client(timeout=httpx.Timeout(25, connect=5))
        self.client_id, self.client_secret = client_id, client_secret
        self._token: tuple[str, float] | None = None  # (access token, when it runs out)

    def _headers(self) -> dict:
        """With a registered application the searches carry a token and get a bigger allowance; without one they are anonymous."""
        if not (self.client_id and self.client_secret):
            return {}
        if self._token is None or time.monotonic() > self._token[1]:
            try:
                r = self.client.post(self.TOKEN_URL, data={"grant_type": "client_credentials", "client_id": self.client_id, "client_secret": self.client_secret})
                body = r.json()
            except (httpx.HTTPError, ValueError):
                return {}  # fall back to an anonymous search rather than failing
            if r.status_code != 200 or "access_token" not in body:
                return {}
            self._token = (body["access_token"], time.monotonic() + max(60, int(body.get("expires_in", 3600)) - 60))
        return {"Authorization": f"Bearer {self._token[0]}"}

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
        params = {"q": query, "page_size": max(1, min(count, 20)), "mature": "false"}
        if safe_licenses:
            params["license_type"] = "commercial"  # creative commons licences that allow commercial use; "nd" is filtered by the caller
        try:
            r = self.client.get(self.URL, params=params, headers=self._headers())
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
            out.append(Candidate(url=url, thumb=item.get("thumbnail") or url, title=item.get("title") or "", page=page, credit=f"“{item.get('title') or 'Picture'}”{who}, {licence}, {_host(page)}", width=item.get("width"), height=item.get("height"),
                                 tags=[t.get("name", "") for t in item.get("tags") or [] if isinstance(t, dict)], license=(item.get("license") or "").lower()))
        return out


class Pixabay:
    name = "pixabay"
    URL = "https://pixabay.com/api/"

    def __init__(self, api_key: str, client: httpx.Client | None = None):
        self.api_key, self.client = api_key, client or httpx.Client(timeout=10)

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
        # per_page is 3 to 200; the pictures' addresses only work for 24 hours, which is fine: the one picked is downloaded at once
        params = {"key": self.api_key, "q": query[:100], "image_type": "photo", "safesearch": "true", "per_page": max(3, min(count, 20)), "lang": "en"}
        try:
            r = self.client.get(self.URL, params=params)
        except httpx.HTTPError:
            raise SearchError("search_failed")
        if r.status_code == 429:
            raise SearchError("search_quota")
        if r.status_code != 200:
            raise SearchError("search_failed")
        out = []
        for item in r.json().get("hits", [])[:count]:
            url = item.get("webformatURL") or item.get("largeImageURL") or ""
            if not url:
                continue
            tags = [t.strip() for t in (item.get("tags") or "").split(",") if t.strip()]
            who = f" by {item['user']}" if item.get("user") else ""
            out.append(Candidate(url=url, thumb=item.get("previewURL") or url, title=", ".join(tags[:3]), page=item.get("pageURL") or url, credit=f"Picture{who} on Pixabay", width=item.get("imageWidth"), height=item.get("imageHeight"), tags=tags, license="pixabay"))
        return out


class Pexels:
    name = "pexels"
    URL = "https://api.pexels.com/v1/search"

    def __init__(self, api_key: str, client: httpx.Client | None = None):
        self.api_key, self.client = api_key, client or httpx.Client(timeout=10)

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
        try:
            r = self.client.get(self.URL, params={"query": query[:100], "per_page": max(1, min(count, 40))}, headers={"Authorization": self.api_key})
        except httpx.HTTPError:
            raise SearchError("search_failed")
        if r.status_code == 429:
            raise SearchError("search_quota")
        if r.status_code != 200:
            raise SearchError("search_failed")
        out = []
        for item in r.json().get("photos", [])[:count]:
            src = item.get("src") or {}
            url = src.get("large") or src.get("original") or ""
            if not url:
                continue
            who = f" by {item['photographer']}" if item.get("photographer") else ""
            out.append(Candidate(url=url, thumb=src.get("medium") or url, title=item.get("alt") or "", page=item.get("url") or url, credit=f"Photo{who} on Pexels", width=item.get("width"), height=item.get("height"), license="pexels"))
        return out


class Chain:
    """Several searches asked one after the other until there are enough pictures. One that fails (or has no allowance left) is skipped;
    only when every one failed does the search fail, with the last error."""

    def __init__(self, providers: list[Provider]):
        self.providers = providers
        self.name = "+".join(p.name for p in providers)

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
        return self.search_traced(query, count, safe_licenses)[0]

    def search_traced(self, query: str, count: int, safe_licenses: bool = False) -> tuple[list[Candidate], list[dict]]:
        """The search, and what each source did: `{source, found}` for one that answered, `{source, error}` for one that failed. Sources
        after the one that gave enough pictures were not asked and are not listed."""
        out: list[Candidate] = []
        seen: set[str] = set()
        error: SearchError | None = None
        answered = False
        trace: list[dict] = []
        for p in self.providers:
            try:
                found = p.search(query, count, safe_licenses)
            except SearchError as e:
                error = e
                trace.append({"source": p.name, "error": e.code})
                continue
            answered = True
            trace.append({"source": p.name, "found": len(found)})
            for c in found:
                if c.url not in seen:
                    seen.add(c.url)
                    out.append(c)
            if len(out) >= count:
                break
        if not answered and error is not None:
            raise error
        return out[:count], trace


class Fake:
    name = "fake"

    def __init__(self, urls: list[str]):
        self.urls = urls

    def search(self, query: str, count: int, safe_licenses: bool = False) -> list[Candidate]:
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
    if mode == "google":
        return GoogleCSE(s.google_cse_api_key, s.google_cse_id) if google else None
    if mode == "pixabay":
        return Pixabay(s.pixabay_api_key) if s.pixabay_api_key else None
    if mode == "pexels":
        return Pexels(s.pexels_api_key) if s.pexels_api_key else None
    if mode == "openverse":
        return Openverse(client_id=s.openverse_client_id, client_secret=s.openverse_client_secret)
    if mode != "auto":
        return None
    chain: list[Provider] = []
    if google:
        chain.append(GoogleCSE(s.google_cse_api_key, s.google_cse_id))
    if s.pexels_api_key:
        chain.append(Pexels(s.pexels_api_key))
    if s.pixabay_api_key:
        chain.append(Pixabay(s.pixabay_api_key))
    chain.append(Openverse(client_id=s.openverse_client_id, client_secret=s.openverse_client_secret))
    return chain[0] if len(chain) == 1 else Chain(chain)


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
    key = (s.image_search, s.google_cse_api_key, s.google_cse_id, s.pixabay_api_key, s.pexels_api_key, s.image_search_fake_urls, s.openverse_client_id, s.openverse_client_secret)
    if key not in _built:
        _built.clear()
        _built[key] = build(s)
    return _built[key]
