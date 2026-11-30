"""Working on the text of a news article: paragraphs out of HTML, words, minutes, level, and the words worth learning.

Pure functions (the dictionary is passed in as a lexicon), so they are tested without a database; news.py feeds them.
"""

import html
import re
from collections import Counter
from html.parser import HTMLParser

from .picture_pick import stem

LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]
WPM = 200  # words a minute a learner reads
MAX_WORDS = 1800  # a longer article is cut at a paragraph (translation costs by the word)
WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
STOP = set("a an the and or but if so of to in on at by for with from as is are was were be been being am do does did have has had will would can could should may might must not no it its this that these those i you he she we they me him her us them my your his our their there here what which who whom whose when where why how than then also just very more most much many some any each every other such".split())

SKIP_TAGS = {"script", "style", "figure", "figcaption", "aside", "iframe", "noscript", "nav", "footer", "form", "button", "svg", "video", "audio", "table"}
BLOCK_TAGS = {"p", "h1", "h2", "h3", "h4", "li", "blockquote"}


class _Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[tuple[str, bool]] = []  # (text, is a heading)
        self.buf: list[str] = []
        self.skip = 0
        self.heading = False

    def handle_starttag(self, tag, attrs):
        if tag in SKIP_TAGS:
            self.skip += 1
        elif tag in BLOCK_TAGS and not self.skip:
            self.flush()
            self.heading = tag in ("h1", "h2", "h3", "h4")
        elif tag == "br" and not self.skip:
            self.buf.append(" ")

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS:
            self.skip = max(0, self.skip - 1)
        elif tag in BLOCK_TAGS and not self.skip:
            self.flush()

    def handle_data(self, data):
        if not self.skip:
            self.buf.append(data)

    def flush(self):
        text = " ".join("".join(self.buf).split())
        if text:
            self.out.append((text, self.heading))
        self.buf, self.heading = [], False


def paragraphs(markup: str) -> list[str]:
    """The paragraphs of an HTML article body: text of <p>, headings and list items, without pictures, captions, scripts and
    the "read more" lines papers add. Bare text without any tag counts as one paragraph per line."""
    if not re.search(r"<[a-zA-Z]", markup):
        return [" ".join(line.split()) for line in html.unescape(markup).splitlines() if len(line.split()) >= 4]
    p = _Paragraphs()
    p.feed(markup)
    p.flush()
    out = []
    for text, heading in p.out:
        low = text.lower()
        if re.match(r"^(read more|continue reading|related|share this|subscribe|sign up|follow us|advertisement|the post .* appeared first)", low):
            continue
        if not heading and len(text.split()) < 4:
            continue
        out.append(text)
    return out


def trim(paras: list[str], max_words: int = MAX_WORDS) -> tuple[list[str], bool]:
    """Keep whole paragraphs up to about `max_words`; says whether anything was cut."""
    out, n = [], 0
    for p in paras:
        w = len(p.split())
        if out and n + w > max_words:
            return out, True
        out.append(p)
        n += w
    return out, False


def words_of(text: str) -> list[str]:
    return WORD.findall(text)


def minutes(words: int) -> int:
    """Minutes to read at WPM, at least one."""
    return max(1, round(words / WPM))


def sentences(text: str) -> list[str]:
    return [s for s in SENTENCE_END.split(text.strip()) if s]


def snippet(text: str, most: int = 420) -> str:
    """A short summary: whole sentences up to `most` characters (the first sentence even when it is longer is cut at a space)."""
    text = " ".join(html.unescape(text).split())
    if len(text) <= most:
        return text
    out = ""
    for s in sentences(text):
        if out and len(out) + 1 + len(s) > most:
            break
        out = (out + " " + s).strip()
    return out if len(out) <= most else out[:most].rsplit(" ", 1)[0] + "…"


# lexicon: stem -> (dictionary word id, level rank 0-5, word)
Lexicon = dict[str, tuple[int, int, str]]


def _is_name(tokens_text: str, start: int, token: str) -> bool:
    """A capitalised word in the middle of a sentence is taken for a name (not vocabulary, and not a hard word)."""
    if not token[0].isupper():
        return False
    before = tokens_text[:start].rstrip()
    return bool(before) and before[-1] not in ".!?:\"“”‘" and not before.endswith("\n")


def analyse(paras: list[str], lex: Lexicon) -> dict:
    """{words, minutes, level, vocab}: the length, the reading level (A1-C2) and [[word id, times], ...] for the dictionary words
    used. The level comes from how hard the words are (their CEFR level in the app dictionary; a word it does not know counts as
    C1, a name is left out) and from how long the sentences are."""
    text = "\n".join(paras)
    n_words = len(words_of(text))
    ranks: list[int] = []
    counts: Counter[int] = Counter()
    for m in WORD.finditer(text):
        w = m.group(0)
        low = w.lower().replace("’", "'")
        if low in STOP or len(low) < 2 or _is_name(text, m.start(), w):
            continue
        hit = lex.get(stem(low.split("'")[0]))
        if hit:
            ranks.append(hit[1])
            counts[hit[0]] += 1
        else:
            ranks.append(4)  # not in the dictionary: rare
    sents = [len(words_of(s)) for p in paras for s in sentences(p)]
    avg_sentence = sum(sents) / len(sents) if sents else 0
    mean = sum(ranks) / len(ranks) if ranks else 0
    hard = sum(1 for r in ranks if r >= 3) / len(ranks) if ranks else 0  # share of B2 or harder words
    score = mean + 0.9 * hard + 0.045 * max(0, avg_sentence - 12)
    cuts = [0.6, 1.0, 1.6, 2.0, 2.7]  # A1 | A2 | B1 | B2 | C1 | C2: set against simple texts (A1-A2), Simple English Wikipedia (B1-B2), Global Voices and NASA (B2-C1)
    level = LEVELS[sum(1 for c in cuts if score >= c)]
    return {"words": n_words, "minutes": minutes(n_words), "level": level, "vocab": [[i, n] for i, n in counts.most_common(300)], "score": round(score, 2)}


def suggest(vocab: list[list[int]], levels: dict[int, int], have: set[int], user_rank: int, most: int = 12) -> list[tuple[int, int]]:
    """The words of an article worth adding for a learner of `user_rank`: dictionary words one to two levels above theirs, not already
    on their list or known, the ones that occur most first (then the easier). `levels` maps word id to its level rank.
    Returns [(word id, times)]."""
    wanted = {user_rank + 1, user_rank + 2}
    picks = [(i, n) for i, n in vocab if levels.get(i) in wanted and i not in have]
    picks.sort(key=lambda x: (-x[1], levels[x[0]], x[0]))
    return picks[:most]
