"""Reading the whole article of a big paper (BBC, The Guardian, NPR) from its page, when the owner has switched that on.

Off by default (`NEWS_FULLTEXT=1` turns it on): those papers' articles are theirs, so this is for a private copy of Talkwise used by
its owner and a few people they know, which reads a page when somebody opens it, as a reader mode would. Nothing is shown as the
paper's own listing; the credit and the link to the original stay on the page, and the text is dropped after FULL_DAYS days.
"""

import json
import re
from urllib.parse import urljoin, urlparse

import httpx

from . import news_text

HOSTS = ("bbc.co.uk", "bbc.com", "theguardian.com", "npr.org")
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
MAX_BYTES = 3_000_000
FULL_DAYS = 3  # how long a fetched text is kept
MIN_WORDS = 80
MAX_HOPS = 3  # redirects followed, each one checked against HOSTS

# lines the pages put in the article that are not the article
JUNK = re.compile(
    r"^(get our (breaking )?news|explore more on these topics|sign up|subscribe|share|related|updated\b|originally published|by ?[A-Z]|npr does not offer|"
    r"this article is|advertisement|listen to|follow\b|image source|image caption|more on this story|"
    r"copyright|all rights reserved|read more|you may also like|top stories)",
    re.I,
)
ARTICLE = re.compile(r"<article\b.*?</article>", re.S | re.I)
LD = re.compile(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', re.S | re.I)


def allowed(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return urlparse(url).scheme in ("http", "https") and any(host == h or host.endswith("." + h) for h in HOSTS)


def _from_ld(html: str) -> list[str]:
    for blob in LD.findall(html):
        try:
            data = json.loads(blob)
        except ValueError:
            continue
        for it in data if isinstance(data, list) else data.get("@graph", [data]):
            body = it.get("articleBody") if isinstance(it, dict) else None
            if isinstance(body, str) and len(body.split()) >= MIN_WORDS:
                return [" ".join(p.split()) for p in re.split(r"\n+", body) if len(p.split()) >= 4]
    return []


def extract(html: str, title: str = "") -> list[str]:
    """The paragraphs of the article on a page: its structured data when it carries the text, else the <article> element; without the
    headline again, bylines, "share" lines and the like."""
    paras = _from_ld(html)
    if not paras:
        m = ARTICLE.search(html)
        paras = news_text.paragraphs(m.group(0)) if m else []
    out = []
    for p in paras:
        if JUNK.match(p) or p.strip().lower() == title.strip().lower() or len(p.split()) < 4:
            continue
        out.append(p)
    while out and len(out[0].split()) < 8 and out[0] != out[-1] and not out[0].rstrip().endswith((".", "!", "?", '"', "”")):
        out.pop(0)  # a standfirst or a label that is not a sentence at the very top (the headline's sub-line)
    return out if sum(len(p.split()) for p in out) >= MIN_WORDS else []


def fetch(url: str, title: str = "", client: httpx.Client | None = None) -> list[str]:
    """The paragraphs of the article at `url`; [] when the page cannot be read or has no article (blocked, paywalled, changed)."""
    if not allowed(url):
        return []
    own = client is None
    client = client or httpx.Client(timeout=10, follow_redirects=False)
    try:
        for _hop in range(MAX_HOPS + 1):
            r = client.get(url, headers={"User-Agent": UA, "Accept-Language": "en"})
            if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                url = urljoin(url, r.headers["location"])
                if not allowed(url):
                    return []  # a redirect to another host (or to an address on a private network) is not followed
                continue
            break
        else:
            return []  # too many redirects
        if r.status_code != 200 or len(r.content) > MAX_BYTES or "text/html" not in r.headers.get("content-type", ""):
            return []
        return extract(r.text, title)
    except httpx.HTTPError:
        return []
    finally:
        if own:
            client.close()
