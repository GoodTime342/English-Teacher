"""Build data/word_packs.json: the word sets a learner can work through (Vocabulary > Word sets).

Sources, all Creative Commons BY-SA 4.0 (Charles Browne, Brent Culligan and Joseph Phillips, https://www.newgeneralservicelist.com):
  - TOEIC Service List 1.2 (TSL)       the words of the TOEIC tests, most frequent first
  - Business Service List 1.2.0 (BSL)  business English, in three bands of the same size
  - New General Service List 1.2 (NGSL) the everyday core of English
  - New Academic Word List 1.2 (NAWL)  the words of academic English beyond the NGSL (IELTS Academic, study abroad), in four sets
and, from the same lists as the app dictionary (CEFR-J and Octanove, CC BY-SA 4.0, see import_vocab.py), one set for each CEFR level
A1 to C2, the commonest words (by NGSL rank) first.

Before them come the themed sets (Food and cooking, Travel...): the topics of topics.py, filled from data/word_topics.json, which
scripts/classify_topics.py makes by sorting the levelled dictionary words into those topics. Each topic gives up to three sets by
level (A1-A2, B1-B2, C1-C2) of at most TOPIC_MAX words, the commonest first; a band with too few words joins the band below it.

A word list is only headwords: the meaning, example and picture of a word come from the app dictionary when the set is opened
(app/services/packs.py), and a headword the dictionary does not have is left out there.

Run from api/:  uv run python -m scripts.build_packs     (commit the json it writes)
"""

import csv
import json
from pathlib import Path

from app.services.levels import LEVELS

from .common import download
from .import_vocab import read_entries
from .topics import TOPICS

SITE = "https://newgeneralservicelist.com/s"
OUT = Path(__file__).resolve().parent.parent / "data" / "word_packs.json"
CC = "CC BY-SA 4.0"
BROWNE = "Browne, Culligan and Phillips, New General Service List Project"
TOPICS_FILE = Path(__file__).resolve().parent.parent / "data" / "word_topics.json"
TOPIC_MAX = 30  # words in a themed set: one sitting
TOPIC_MIN = 8  # a band with fewer words than this joins the band below
BANDS = [("a", ("A1", "A2")), ("b", ("B1", "B2")), ("c", ("C1", "C2"))]


def column(remote: str, local: str) -> list[str]:
    """The first column of a stats file, in the order of the file (which is the rank order)."""
    with open(download(f"{SITE}/{remote}", local), newline="", encoding="cp1252", errors="replace") as f:
        rows = list(csv.reader(f))[1:]
    return [r[0].strip().lower() for r in rows if r and r[0].strip() and not r[0].startswith("#")]


def band(remote: str, local: str, n: int) -> list[str]:
    with open(download(f"{SITE}/{remote}", local), newline="", encoding="cp1252", errors="replace") as f:
        rows = list(csv.reader(f))[1:]
    return [r[0].strip().lower() for r in rows if len(r) > 2 and r[2].strip() == str(n) and r[0].strip()]


def main() -> None:
    tsl = column("TSL_12_stats.csv", "tsl.csv")
    ngsl = column("NGSL_12_stats.csv", "ngsl.csv")
    rank = {w: i for i, w in enumerate(ngsl)}
    packs = []

    def add(id, title, title_vi, desc, desc_vi, source, url, words, **extra):
        seen: set[str] = set()
        words = [w for w in words if not (w in seen or seen.add(w))]
        packs.append({"id": id, "title": title, "title_vi": title_vi, "description": desc, "description_vi": desc_vi, "source": source, "license": CC, "url": url, "words": words, **extra})

    entries = read_entries()
    level_of: dict[str, str] = {}
    for (word, _pos), level in entries.items():
        if word not in level_of or LEVELS.index(level) < LEVELS.index(level_of[word]):
            level_of[word] = level
    labels = json.loads(TOPICS_FILE.read_text(encoding="utf-8")) if TOPICS_FILE.exists() else {}
    for topic in TOPICS:
        words = sorted((w for w, t in labels.items() if t == topic["id"] and w in level_of), key=lambda w: (LEVELS.index(level_of[w]), rank.get(w, 10_000), w))
        bands = [(key, levels, [w for w in words if level_of[w] in levels]) for key, levels in BANDS]
        for i in range(len(bands) - 1, 0, -1):  # a thin band joins the one below it
            if 0 < len(bands[i][2]) < TOPIC_MIN:
                key, levels, below = bands[i - 1]
                bands[i - 1] = (key, (levels[0], bands[i][1][-1]), below + bands[i][2])
                bands[i] = (bands[i][0], bands[i][1], [])
        for key, levels, band_words in bands:
            if len(band_words) < TOPIC_MIN:
                continue
            n = -(-len(band_words) // TOPIC_MAX)
            size, more = divmod(len(band_words), n)
            start = 0
            for k in range(n):
                end = start + size + (1 if k < more else 0)
                label = f"{levels[0]}-{levels[-1]}"
                suffix = f" · {k + 1}" if n > 1 else ""
                add(f"topic-{topic['id']}-{key}{k + 1 if n > 1 else ''}", f"{topic['en']}{suffix}", f"{topic['vi']}{suffix}",
                    f"Words for {topic['about']}.", f"{topic['vi']}: những từ ở trình độ {label}.",
                    "CEFR-J and Octanove Vocabulary Profiles (CC BY-SA 4.0), sorted into topics by Parlavo",
                    "https://github.com/openlanguageprofiles/olp-en-cefrj", band_words[start:end], icon=topic["icon"], band=label, topic=topic["id"])
                start = end

    toeic = "https://www.newgeneralservicelist.com/toeic-service-list"
    add("toeic-500", "TOEIC: the first 500 words", "TOEIC: 500 từ đầu tiên",
        "The 500 most frequent words of the TOEIC tests. A good start if you are aiming for a score around 500.",
        "500 từ xuất hiện nhiều nhất trong đề thi TOEIC. Khởi đầu tốt nếu bạn nhắm tới khoảng 500 điểm.", f"TOEIC Service List 1.2 ({BROWNE})", toeic, tsl[:500])
    add("toeic-more", "TOEIC: the next words", "TOEIC: các từ tiếp theo",
        "The rest of the TOEIC Service List, for scores above 500.", "Phần còn lại của danh sách từ TOEIC, cho mục tiêu trên 500 điểm.", f"TOEIC Service List 1.2 ({BROWNE})", toeic, tsl[500:])

    bsl = "https://www.newgeneralservicelist.com/business-service-list"
    for n, (en, vi) in enumerate([("the commonest business words", "những từ kinh doanh thông dụng nhất"), ("more business words", "thêm từ kinh doanh"), ("the less common business words", "những từ kinh doanh ít gặp hơn")], 1):
        add(f"business-{n}", f"Business English {n}: {en}", f"Tiếng Anh thương mại {n}: {vi}",
            "Words from business texts, for meetings, emails and reports.", "Từ trong văn bản kinh doanh, cho họp hành, email và báo cáo.", f"Business Service List 1.2 ({BROWNE})", bsl, band("BSL_120_stats.csv", "bsl.csv", n))

    nawl_url = "https://www.newgeneralservicelist.com/new-academic-word-list"
    with open(download(f"{SITE}/NAWL_12_stats.csv", "nawl.csv"), newline="", encoding="utf-8-sig", errors="replace") as f:
        rows = [r for r in list(csv.reader(f))[1:] if len(r) > 1 and r[0].strip() and r[1].strip().isdigit()]
    nawl = [r[0].strip().lower() for r in sorted(rows, key=lambda r: int(r[1]))]
    quarter = -(-len(nawl) // 4)
    for n, (en, vi) in enumerate([("the commonest academic words", "những từ học thuật thông dụng nhất"), ("more academic words", "thêm từ học thuật"), ("academic words for higher scores", "từ học thuật cho điểm cao hơn"), ("the less common academic words", "những từ học thuật ít gặp hơn")], 1):
        add(f"ielts-{n}", f"IELTS Academic {n}: {en}", f"IELTS học thuật {n}: {vi}",
            "Words of academic English (lectures, articles, essays) that everyday English does not cover: the reading and writing of IELTS Academic.",
            "Từ của tiếng Anh học thuật (bài giảng, bài báo, bài luận) mà tiếng Anh hằng ngày không có: phần đọc và viết của IELTS Academic.",
            f"New Academic Word List 1.2 ({BROWNE})", nawl_url, nawl[(n - 1) * quarter : n * quarter])

    core = "https://www.newgeneralservicelist.com/new-general-service-list"
    for n, (a, b) in enumerate([(0, 1000), (1000, 2000), (2000, 2800)], 1):
        add(f"general-{n}", f"Everyday English {n}: words {a + 1}-{min(b, len(ngsl))}", f"Tiếng Anh hằng ngày {n}: từ {a + 1}-{min(b, len(ngsl))}",
            "The most useful words of everyday English, commonest first.", "Những từ hữu ích nhất của tiếng Anh hằng ngày, từ thông dụng nhất trước.", f"New General Service List 1.2 ({BROWNE})", core, ngsl[a:b])

    by_level: dict[str, list[str]] = {level: [] for level in LEVELS}
    for (word, _pos), level in entries.items():
        by_level[level].append(word)
    for level in LEVELS:
        words = sorted(set(by_level[level]), key=lambda w: (rank.get(w, 10_000), w))
        add(f"cefr-{level.lower()}", f"CEFR {level} words", f"Từ vựng CEFR {level}", f"The words of level {level} of the CEFR, the commonest first.", f"Các từ ở trình độ {level} theo CEFR, từ thông dụng nhất trước.", "CEFR-J Vocabulary Profile and Octanove Vocabulary Profile (CC BY-SA 4.0)", "https://github.com/openlanguageprofiles/olp-en-cefrj", words)

    OUT.write_text(json.dumps({"packs": packs}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for p in packs:
        print(f"{p['id']:12} {len(p['words']):5}")


if __name__ == "__main__":
    main()
