"""Finding English words from a Vietnamese word: the dictionary search by meaning."""
from app.db import SessionLocal
from app.models import VocabWord
from app.services import meaning_search


def words(*rows):
    with SessionLocal() as db:
        for word, pos, level, vi in rows:
            db.add(VocabWord(word=word, pos=pos, level=level, definition="", definition_vi=vi, example=""))
        db.commit()


def get(client, q, **kw):
    return client.get("/api/vocab/dictionary", params={"q": q, "by_word": "true", **kw}).json()


def test_a_meaning_is_ranked_exact_then_starting_then_whole_word_then_anywhere():
    q = "xe hơi"
    assert meaning_search.kind("xe hơi", q) == 0
    assert meaning_search.kind("ô tô; xe hơi", q) == 0  # one of several meanings
    assert meaning_search.kind("xe hơi cũ", q) == 1
    assert meaning_search.kind("một chiếc xe hơi nhỏ", q) == 2
    assert meaning_search.kind("cái xe hơixyz", q) == 3
    assert meaning_search.kind("quả táo", q) is None
    assert meaning_search.kind(None, q) is None


def test_vietnamese_is_told_by_its_letters():
    assert meaning_search.is_vietnamese("xe hơi") and meaning_search.is_vietnamese("đi")
    assert not meaning_search.is_vietnamese("xe hoi") and not meaning_search.is_vietnamese("car")


def test_a_vietnamese_word_gives_the_english_words_whose_meaning_it_is(client):
    words(
        ("zzcar", "noun", "A1", "xe hơi; ô tô"),
        ("zzvehicle", "noun", "B1", "phương tiện, xe hơi hoặc xe tải"),
        ("zzautomobile", "noun", "", "xe hơi"),
        ("zzapple", "noun", "A1", "quả táo"),
    )
    r = get(client, "xe hơi")
    assert r["matched"] == "meaning" and r["total"] == 3
    assert [w["word"] for w in r["items"]] == ["zzcar", "zzautomobile", "zzvehicle"]  # exact meaning first (the rated one before the unrated), then the one that only contains it
    assert all(w["definition_vi"] for w in r["items"])


def test_the_words_are_paged_and_the_pages_do_not_overlap(client):
    words(*[(f"zzmeo{i}", "noun", "A1", "con mèo con") for i in range(5)])
    a, b = get(client, "con mèo", limit=3), get(client, "con mèo", limit=3, offset=3)
    got = [w["word"] for w in a["items"]] + [w["word"] for w in b["items"]]
    assert a["total"] == 5 and sorted(got) == [f"zzmeo{i}" for i in range(5)]


def test_an_english_search_is_unchanged_and_says_it_matched_a_word(client):
    words(("zzcat", "noun", "A1", "con mèo"))
    r = get(client, "zzca")
    assert r["matched"] == "word" and [w["word"] for w in r["items"]] == ["zzcat"]


def test_text_no_english_word_starts_with_is_tried_as_vietnamese_without_accents(client):
    words(("zzdog", "noun", "A1", "con cho"))
    r = get(client, "con cho")
    assert r["matched"] == "meaning" and [w["word"] for w in r["items"]] == ["zzdog"]
    none = get(client, "qqqqzzzz")
    assert none["total"] == 0 and none["matched"] == "word"


def test_the_flat_search_is_not_affected(client):
    words(("zzbird", "noun", "A1", "con chim"))
    r = client.get("/api/vocab/dictionary", params={"q": "con chim"}).json()
    assert r["total"] == 0 and r["matched"] == "word"
