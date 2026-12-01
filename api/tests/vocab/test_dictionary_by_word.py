"""The dictionary lookup with one entry per word: every part of speech of a word together, paginated by word."""

from app.db import SessionLocal
from app.models import VocabWord


def words(*rows):
    with SessionLocal() as db:
        for word, pos, level, vi in rows:
            db.add(VocabWord(word=word, pos=pos, level=level, definition="", definition_vi=vi, example=""))
        db.commit()


def get(client, q, **kw):
    return client.get("/api/vocab/dictionary", params={"q": q, "by_word": "true", **kw}).json()


def test_all_the_parts_of_speech_of_a_word_come_together_and_total_counts_words(client):
    words(("zzrule", "noun", "A1", "quy tắc"), ("zzrule", "verb", "B2", "cai trị"), ("zzruler", "noun", "A1", "thước kẻ"), ("zzrun", "verb", "", "chạy"))
    r = get(client, "zzru")
    assert r["total"] == 3  # words, not entries
    assert [(w["word"], w["pos"]) for w in r["items"]] == [("zzrule", "noun"), ("zzrule", "verb"), ("zzruler", "noun"), ("zzrun", "verb")]
    flat = client.get("/api/vocab/dictionary", params={"q": "zzru", "limit": 50}).json()
    assert flat["total"] == 4  # the flat search is unchanged


def test_a_word_is_ranked_by_its_easiest_entry_and_unrated_words_come_last(client):
    words(("zzb", "verb", "C1", "x"), ("zzb", "noun", "A2", "y"), ("zza", "noun", "B1", "z"), ("zzc", "noun", "", "w"))
    order = []
    for w in get(client, "zz")["items"]:
        if w["word"] not in order:
            order.append(w["word"])
    assert order == ["zzb", "zza", "zzc"]  # zzb has an A2 entry, zza B1, zzc none
    zzb = [w for w in get(client, "zz")["items"] if w["word"] == "zzb"]
    assert [w["pos"] for w in zzb] == ["noun", "verb"]  # inside a word, the easiest first


def test_the_exact_word_comes_first(client):
    words(("zzcat", "noun", "A1", "mèo"), ("zzcats", "noun", "A1", "mèo (số nhiều)"), ("zzcatalog", "noun", "A1", "danh mục"))
    assert get(client, "zzcat")["items"][0]["word"] == "zzcat"


def test_limit_and_offset_count_words_and_keep_every_entry_of_each(client):
    words(*[(f"zzw{i}", pos, "A1", "x") for i in range(5) for pos in ("noun", "verb")])
    first = get(client, "zzw", limit=2)
    assert first["total"] == 5 and [w["word"] for w in first["items"]] == ["zzw0", "zzw0", "zzw1", "zzw1"]
    second = get(client, "zzw", limit=2, offset=2)
    assert [w["word"] for w in second["items"]] == ["zzw2", "zzw2", "zzw3", "zzw3"]
    last = get(client, "zzw", limit=2, offset=4)
    assert [w["word"] for w in last["items"]] == ["zzw4", "zzw4"]
    assert get(client, "zzw", limit=2, offset=6)["items"] == []


def test_no_text_returns_the_number_of_words(client):
    words(("zzx", "noun", "A1", "a"), ("zzx", "verb", "A1", "b"))
    r = get(client, "")
    with SessionLocal() as db:
        distinct = len({w for (w,) in db.query(VocabWord.word).filter(VocabWord.user_id.is_(None))})
    assert r["total"] == distinct and r["items"] == []


def test_own_words_are_never_in_it_and_in_my_list_is_per_entry(client):
    words(("zzmine", "noun", "A1", "a"), ("zzmine", "verb", "A1", "b"))
    ids = {w["pos"]: w["id"] for w in get(client, "zzmine")["items"]}
    client.post(f"/api/vocab/dictionary/{ids['verb']}")
    items = {w["pos"]: w["in_my_list"] for w in get(client, "zzmine")["items"]}
    assert items == {"noun": False, "verb": True}
