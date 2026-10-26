"""Where the news comes from, and how each feed is read.

Two kinds of source:
- **full**: the licence lets the whole text be kept and translated (Global Voices, CC BY 3.0, with credit; NASA, public domain),
  so the article is read here, side by side with its Vietnamese.
- **brief**: the big papers (BBC, The Guardian, NPR). Only the headline and the short summary their RSS feed offers are used, with a
  link to the paper for the rest: their articles are not copied.
Sources whose feeds have gone quiet (VOA Learning English since March 2025, Wikinews, closed) are not listed.
"""

import email.utils
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timezone

import httpx

TOPICS = [
    ("world", "World", "Thế giới"),
    ("society", "Society", "Xã hội"),
    ("environment", "Environment", "Môi trường"),
    ("science", "Science", "Khoa học"),
    ("space", "Space", "Vũ trụ"),
    ("technology", "Technology", "Công nghệ"),
    ("business", "Business", "Kinh doanh"),
    ("health", "Health", "Sức khoẻ"),
    ("sport", "Sport", "Thể thao"),
    ("culture", "Culture", "Văn hoá"),
]
TOPIC_IDS = tuple(t[0] for t in TOPICS)
USER_AGENT = "Mozilla/5.0 (compatible; TalkwiseReader/1.0; +https://talkwise-tszm.onrender.com)"
PER_FEED = 8  # newest items taken from each feed of a big paper
PER_FULL_FEED = 15

NS = {"c": "http://purl.org/rss/1.0/modules/content/", "dc": "http://purl.org/dc/elements/1.1/", "media": "http://search.yahoo.com/mrss/"}


@dataclass(frozen=True)
class Source:
    id: str
    name: str
    kind: str  # full | brief
    url: str
    topic: str | None  # fixed topic of the feed, or None to work it out from the item's categories
    license: str
    license_url: str


CC_BY = ("CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/")
PD = ("Public domain (NASA)", "https://www.nasa.gov/nasa-brand-center/images-and-media/")
HEADLINES = ("Headline and summary only", "")

SOURCES = [
    Source("gv", "Global Voices", "full", "https://globalvoices.org/feed/", None, *CC_BY),
    Source("nasa", "NASA", "full", "https://www.nasa.gov/feed/", "space", *PD),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/world/rss.xml", "world", *HEADLINES),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/technology/rss.xml", "technology", *HEADLINES),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/business/rss.xml", "business", *HEADLINES),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/health/rss.xml", "health", *HEADLINES),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", "science", *HEADLINES),
    Source("bbc", "BBC News", "brief", "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", "culture", *HEADLINES),
    Source("bbcsport", "BBC Sport", "brief", "https://feeds.bbci.co.uk/sport/rss.xml", "sport", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/world/rss", "world", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/technology/rss", "technology", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/business/rss", "business", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/science/rss", "science", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/environment/rss", "environment", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/society/rss", "society", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/sport/rss", "sport", *HEADLINES),
    Source("guardian", "The Guardian", "brief", "https://www.theguardian.com/culture/rss", "culture", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1004/rss.xml", "world", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1019/rss.xml", "technology", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1006/rss.xml", "business", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1128/rss.xml", "health", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1007/rss.xml", "science", *HEADLINES),
    Source("npr", "NPR", "brief", "https://feeds.npr.org/1008/rss.xml", "culture", *HEADLINES),
]
SOURCE_NAMES = {s.id: s for s in SOURCES}

# categories of a Global Voices post -> a topic (the first rule that matches wins)
CATEGORY_RULES = [
    (r"technolog|internet|digital|cyber|censorship|social media|artificial", "technology"),
    (r"environment|climate|nature|wildlife|ecolog|pollution|energy", "environment"),
    (r"health|disease|medic|covid|pandemic|hospital", "health"),
    (r"sport|football|soccer|olympic|cricket|athlet", "sport"),
    (r"arts|culture|music|film|cinema|literature|book|food|fashion|theat|heritage|language", "culture"),
    (r"business|econom|trade|labor|labour|finance|market|work", "business"),
    (r"science|research|space", "science"),
    (r"human rights|women|gender|lgbt|migrat|refugee|education|youth|indigenous|disability|religion|protest|justice|law", "society"),
]


def topic_from(categories: list[str], default: str = "world") -> str:
    text = " ".join(categories).lower()
    for pattern, topic in CATEGORY_RULES:
        if re.search(pattern, text):
            return topic
    return default


def clean_url(url: str) -> str:
    """The article's address without the tracking part ("?at_medium=RSS...") and the fragment."""
    return re.sub(r"[?#].*$", "", url.strip())[:500]


@dataclass
class Item:
    url: str
    title: str
    published: datetime
    html: str  # the article as HTML (full sources) or its short description (brief ones)
    author: str | None
    categories: list[str]
    image: str | None


def _date(text: str | None) -> datetime:
    try:
        d = email.utils.parsedate_to_datetime(text or "")
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return datetime.now(timezone.utc)


def parse_feed(xml: bytes | str, limit: int) -> list[Item]:
    """The newest `limit` items of an RSS 2.0 feed (content:encoded is the body when it has one, else the description)."""
    root = ET.fromstring(xml)
    out: list[Item] = []
    for it in root.findall("./channel/item"):
        url, title = clean_url(it.findtext("link") or ""), " ".join((it.findtext("title") or "").split())
        if not url.startswith("http") or not title:
            continue
        enc = it.find("c:encoded", NS)
        body = enc.text if enc is not None and enc.text else (it.findtext("description") or "")
        image = None
        for tag in ("media:thumbnail", "media:content"):
            m = it.find(tag, NS)
            if m is not None and (m.get("url") or "").startswith("http") and (m.get("type") or "image").startswith("image"):
                image = m.get("url")
                break
        if image is None:
            en = it.find("enclosure")
            if en is not None and (en.get("type") or "").startswith("image") and (en.get("url") or "").startswith("http"):
                image = en.get("url")
        if image is None:
            m = re.search(r'<img[^>]+src="(https?://[^"]+)"', body)
            image = m.group(1) if m else None
        out.append(Item(url, title, _date(it.findtext("pubDate")), body, it.findtext("dc:creator", namespaces=NS), [c.text or "" for c in it.findall("category")], image[:500] if image else None))
    out.sort(key=lambda i: i.published, reverse=True)
    return out[:limit]


def fetch(source: Source, client: httpx.Client) -> list[Item]:
    r = client.get(source.url, headers={"User-Agent": USER_AGENT}, follow_redirects=True)
    r.raise_for_status()
    return parse_feed(r.content, PER_FULL_FEED if source.kind == "full" else PER_FEED)
