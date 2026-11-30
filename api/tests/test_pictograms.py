"""Pictures for the shared words: picking them (build_word_images) and applying them (import_images)."""
import csv

from app.db import SessionLocal
from app.models import VocabWord
from scripts import build_word_images as build
from scripts import import_images as imp

ENTRIES = {
    ("dog", "noun"): "A1", ("light", "noun"): "A1", ("light", "adjective"): "A1", ("run", "verb"): "A1",
    ("ever", "adverb"): "B1", ("above", "adverb"): "A2", ("rich", "adjective"): "A2", ("standard", "noun"): "B1",
    ("the", "determiner"): "A1", ("tree", "noun"): "A1", ("nothing", "noun"): "A1",
}


def pic(pid, keywords, synsets, downloads=0, **flags):
    return {"_id": pid, "keywords": [{"keyword": k} for k in keywords], "synsets": synsets, "downloads": downloads, **flags}


def test_arasaac_needs_the_same_word_and_part_of_speech():
    pics = [
        pic(1, ["dog"], ["02084071-n"]),
        pic(2, ["light"], ["11-n"]), pic(3, ["light"], ["12-a"]),
        pic(4, ["rich"], ["13-s"]),  # WordNet "satellite" adjectives count as adjectives
        pic(5, ["the"], ["14-n"]),  # not a part of speech we match
    ]
    got = build.pick_arasaac(ENTRIES, pics)
    assert got == {("dog", "noun"): 1, ("light", "noun"): 2, ("light", "adjective"): 3, ("rich", "adjective"): 4}


def test_arasaac_prefers_the_main_keyword_then_the_most_downloaded():
    pics = [
        pic(10, ["house", "dog"], ["1-n"], downloads=99),  # "dog" is only a synonym here
        pic(11, ["dog", "pooch"], ["2-n"], downloads=5),
        pic(12, ["dog"], ["3-n"], downloads=50),
    ]
    assert build.pick_arasaac(ENTRIES, pics)[("dog", "noun")] == 12
    assert build.pick_arasaac(ENTRIES, pics[:1])[("dog", "noun")] == 10  # a synonym is fine when nothing better exists


def test_arasaac_skips_sensitive_pictograms_adverb_synonyms_and_excluded_words():
    pics = [
        pic(20, ["run"], ["1-v"], sex=True), pic(21, ["run"], ["2-v"], violence=True), pic(22, ["run"], ["3-v"]),
        pic(23, ["always", "ever"], ["4-r"]),  # adverb, but "ever" is not its main keyword
        pic(24, ["above"], ["5-r"]),
        pic(25, ["standard", "banner"], ["6-n"]),
    ]
    got = build.pick_arasaac(ENTRIES, pics, excluded={("standard", "noun")})
    assert got == {("run", "verb"): 22, ("above", "adverb"): 24}


def emoji(hexcode, name, order=1, **kw):
    return {"hexcode": hexcode, "annotation": name, "group": "animals-nature", "skintone": "", "order": order, **kw}


def test_openmoji_matches_only_exact_names_of_nouns():
    emojis = [
        emoji("1F333", "tree", order=5), emoji("1F332", "tree", order=2),  # the earlier one in OpenMoji's order
        emoji("1F436", "dog face"),  # not exactly "dog"
        emoji("1F3FB", "tree", skintone="1"),
        emoji("1F1E6", "tree", group="flags"),
        emoji("1F4A9", "light", order=1), emoji("1F4A8", "run", order=1), emoji("1F4A7", "rich", order=1),  # not nouns in our list
        emoji("1F600", "nothing", order=1, group="component"),
    ]
    got = build.pick_openmoji(ENTRIES, emojis)
    assert got == {("tree", "noun"): "1F332", ("light", "noun"): "1F4A9"}
    assert ("tree", "noun") not in build.pick_openmoji(ENTRIES, emojis, excluded={("tree", "noun")})


def test_the_exclude_file_ignores_comments(tmp_path):
    f = tmp_path / "x.txt"
    f.write_text("# header\nstandard|noun   # a banner\n\n  Ever | Adverb \nbroken line\n")
    assert build.read_excluded(f) == {("standard", "noun"), ("ever", "adverb")}


def test_rows_are_sorted_and_carry_the_set_and_link():
    rows = build.rows_for({("b", "noun"): 7}, {("a", "noun"): "1F333"})
    assert rows[0][:3] == ("openmoji", "a", "noun") and rows[0][3].endswith("/color/svg/1F333.svg") and "@17.0.0/" in rows[0][3]
    assert rows[1] == ("arasaac", "b", "noun", "https://static.arasaac.org/pictograms/7/7_300.png")


def test_the_shipped_csv_is_well_formed():
    with open(imp.CSV_PATH, newline="") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) > 2500
    assert {r["set"] for r in rows} == {"arasaac", "openmoji"}
    keys = [(r["set"], r["word"], r["pos"]) for r in rows]
    assert len(keys) == len(set(keys))
    assert all(r["url"].startswith(imp.SETS[r["set"]]) and r["url"].startswith("https://") for r in rows)
    assert all(r["pos"] in ("noun", "verb", "adjective", "adverb") for r in rows)
    assert all(r["pos"] == "noun" for r in rows if r["set"] == "openmoji")
    assert not {(r["word"], r["pos"]) for r in rows} & build.read_excluded()


# ---- applying them ----

def shared(db, word, pos="noun", **kw):
    w = VocabWord(word=word, pos=pos, level="A1", definition="d", example="e", **kw)
    db.add(w)
    db.commit()
    return w.id


def write_csv(path, rows):
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["set", "word", "pos", "url"])
        w.writerows(rows)
    return path


AR = "https://static.arasaac.org/pictograms/1/1_300.png"
OM = "https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@17.0.0/color/svg/1F436.svg"


def image_of(word_id):
    with SessionLocal() as db:
        return db.get(VocabWord, word_id).image_url


def test_nothing_happens_until_a_set_is_turned_on(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "doggy", "noun", AR)])
    with SessionLocal() as db:
        wid = shared(db, "doggy")
    assert imp.run(sets=[], csv_path=csv_path)["words with a picture added or changed"] == 0
    assert image_of(wid) is None
    assert imp.run(csv_path=csv_path)["sets"] == 0  # WORD_IMAGE_SETS is empty by default


def test_a_set_gives_pictures_by_word_and_part_of_speech(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "doggy", "noun", AR), ("arasaac", "doggy", "verb", AR.replace("/1", "/2"))])
    with SessionLocal() as db:
        n, v, other = shared(db, "doggy"), shared(db, "doggy", "verb"), shared(db, "cat")
    r = imp.run(sets=["arasaac"], csv_path=csv_path)
    assert r["words with a picture added or changed"] == 2
    assert image_of(n) == AR and image_of(v) == AR.replace("/1", "/2") and image_of(other) is None


def test_the_first_listed_set_wins_and_the_second_fills_gaps(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "doggy", "noun", AR), ("openmoji", "doggy", "noun", OM), ("openmoji", "pup", "noun", OM)])
    with SessionLocal() as db:
        a, b = shared(db, "doggy"), shared(db, "pup")
    imp.run(sets=["arasaac", "openmoji"], csv_path=csv_path)
    assert (image_of(a), image_of(b)) == (AR, OM)
    imp.run(sets=["openmoji", "arasaac"], csv_path=csv_path)  # a changed preference moves the word to the other set
    assert (image_of(a), image_of(b)) == (OM, OM)


def test_running_again_changes_nothing(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "doggy", "noun", AR)])
    with SessionLocal() as db:
        shared(db, "doggy")
    assert imp.run(sets=["arasaac"], csv_path=csv_path)["words with a picture added or changed"] == 1
    assert imp.run(sets=["arasaac"], csv_path=csv_path) == {"words with a picture added or changed": 0, "pictures removed": 0, "sets": 1}


def test_a_picture_of_its_own_is_never_replaced(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "a", "noun", AR), ("arasaac", "b", "noun", AR), ("arasaac", "c", "noun", AR)])
    with SessionLocal() as db:
        keyed = shared(db, "a", image_key="words/someone/x.webp")
        linked = shared(db, "b", image_url="https://example.com/mine.jpg")
        empty = shared(db, "c")
    imp.run(sets=["arasaac"], csv_path=csv_path)
    with SessionLocal() as db:
        assert db.get(VocabWord, keyed).image_url is None and db.get(VocabWord, keyed).image_key
        assert db.get(VocabWord, linked).image_url == "https://example.com/mine.jpg"
    assert image_of(empty) == AR
    imp.run(sets=[], csv_path=csv_path)  # turning everything off removes ours only
    with SessionLocal() as db:
        assert db.get(VocabWord, linked).image_url == "https://example.com/mine.jpg" and db.get(VocabWord, keyed).image_key
    assert image_of(empty) is None


def test_turning_a_set_off_removes_only_its_pictures(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "doggy", "noun", AR), ("openmoji", "pup", "noun", OM)])
    with SessionLocal() as db:
        a, b = shared(db, "doggy"), shared(db, "pup")
    imp.run(sets=["arasaac", "openmoji"], csv_path=csv_path)
    r = imp.run(sets=["openmoji"], csv_path=csv_path)
    assert r["pictures removed"] == 1 and (image_of(a), image_of(b)) == (None, OM)


def test_a_learners_own_words_are_not_given_pictures(client, tmp_path):
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", "mine", "noun", AR)])
    r = client.post("/api/vocab/words", json={"word": "mine", "pos": "noun", "level": "A1"})
    imp.run(sets=["arasaac"], csv_path=csv_path)
    assert image_of(r.json()["word"]["id"]) is None


def test_unknown_set_names_are_ignored(capsys):
    assert imp.parse_sets(" ARASAAC , nonsense,arasaac,openmoji") == ["arasaac", "openmoji"]
    assert "nonsense" in capsys.readouterr().out
    assert imp.parse_sets("") == []


def test_a_word_with_a_set_picture_shows_it_in_the_learners_list(client, tmp_path):
    first = next(w for w in client.get("/api/vocab").json()["words"])
    csv_path = write_csv(tmp_path / "w.csv", [("arasaac", first["word"], first["pos"], AR)])
    imp.run(sets=["arasaac"], csv_path=csv_path)
    words = {w["word"]: w for w in client.get("/api/vocab").json()["words"]}
    assert words[first["word"]]["image"] == AR and words[first["word"]]["custom"] is False


def test_word_image_sets_saved_on_the_keys_page_is_used_on_start(tmp_path, monkeypatch):
    """The importer runs before the app: it must apply what the keys page saved, like the app does."""
    from app.config import get_settings
    from app.services import secret_store

    seen = []
    monkeypatch.setattr(secret_store, "apply_overrides", lambda db: seen.append(True) or monkeypatch.setattr(get_settings(), "word_image_sets", "arasaac"))
    csv_path = tmp_path / "none.csv"
    assert imp.run(csv_path=csv_path)["sets"] == 1 and seen == [True]
