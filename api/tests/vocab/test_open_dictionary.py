"""Adding the open English-Vietnamese dictionary to the shared word list."""

import sqlite3

import pytest

from app.db import SessionLocal
from app.models import VocabWord
from app.services import news, open_dictionary
from scripts import import_open_dictionary


@pytest.fixture()
def source(tmp_path):
    """A small database shaped like the open dictionary's."""
    path = tmp_path / "dictionary_en_vi.db"
    con = sqlite3.connect(path)
    con.executescript(
        """
        create table words (id integer primary key, word text, lang_code text);
        create table definitions (id integer primary key autoincrement, definition text, pos text, sub_pos text);
        create table word_definitions (id integer primary key autoincrement, word_id integer, definition_id integer, example text);
        create table pronunciations (id integer primary key, word_id integer, ipa text, region text);
        """
    )
    def add(word_id, word, senses, ipas=()):
        con.execute("insert into words values (?, ?, 'en')", (word_id, word))
        for pos, text, example in senses:
            cur = con.execute("insert into definitions (definition, pos) values (?, ?)", (text, pos))
            con.execute("insert into word_definitions (word_id, definition_id, example) values (?, ?, ?)", (word_id, cur.lastrowid, example))
        for ipa, region in ipas:
            con.execute("insert into pronunciations (word_id, ipa, region) values (?, ?, ?)", (word_id, ipa, region))

    add(1, "zebra", [("N", "Ngựa vằn.", "The zebra ran across the plain")], [("/ˈzɛbɹə/", "UK"), ("/ˈzibɹə/", "US")])
    add(2, "rule", [("N", "Quy tắc.", "Follow the rule."), ("V", "Cai trị.", "The king will rule."), ("N", "Luật lệ.", "x"), ("N", "Thước kẻ.", "x"), ("N", "Phép tắc.", "x")], [("/ruːl/", "")])
    add(3, "ice cream", [("N", "Kem.", "I like ice cream.")])  # two words: left out
    add(4, "kick the bucket", [("idiom", "Chết.", "He kicked the bucket.")])
    add(5, "red", [("A", "Đỏ.", "A red apple."), ("N", "Màu đỏ.", "Red suits you.")])
    add(6, "co-op", [("N", "Hợp tác xã.", "")])
    add(7, "x2", [("N", "bad", "digits are left out")])
    add(8, "quickly", [("D", "Nhanh chóng.", "Run quickly.")])
    add(9, "Paris", [("name", "Pa-ri.", "x")])
    add(10, "adverseness", [("N", "Xem adverse", "The entry points to adverse.")])  # only a pointer: left out
    add(11, "refreshes", [("V", "Động từ chia ở ngôi thứ ba số ít của refresh", "A shower refreshes me.")])  # only an inflected form: left out
    add(12, "tippler", [("N", ", Người nghiện rượu", "The tippler came home late."), ("N", "Xem tipple", "x")])  # a leading comma is cleaned, the pointer skipped
    add(13, "timelessly", [("D", "Vô tận", "The bridge stood timelessli against the storm.")])  # the example has the word misspelt: no example
    con.commit()
    con.close()
    return str(path)


def shared(db):
    return db.query(VocabWord).filter(VocabWord.user_id.is_(None)).count()


def rows(db):
    return {(w.word, w.pos): w for w in db.query(VocabWord).filter(VocabWord.user_id.is_(None)).all()}


def test_single_words_with_a_known_part_of_speech_are_read_one_entry_per_word_and_part_of_speech(source):
    got = {(e.word, e.pos): e for e in open_dictionary.read_entries(source)}
    assert set(got) == {("zebra", "noun"), ("rule", "noun"), ("rule", "verb"), ("red", "adjective"), ("red", "noun"), ("co-op", "noun"), ("quickly", "adverb"), ("tippler", "noun"), ("timelessly", "adverb")}
    assert got[("tippler", "noun")].vi == "Người nghiện rượu"
    assert got[("timelessly", "adverb")].vi == "Vô tận" and got[("timelessly", "adverb")].example == ""
    assert got[("rule", "noun")].vi == "Quy tắc; Luật lệ; Thước kẻ"  # the first three meanings, tidied and joined (not five)
    assert got[("rule", "verb")].vi == "Cai trị"
    assert got[("zebra", "noun")].example == "The zebra ran across the plain."  # a full stop is added
    assert got[("zebra", "noun")].ipa == "/ˈzibɹə/"  # the US one
    assert got[("rule", "noun")].ipa == "/ruːl/"
    assert got[("co-op", "noun")].example == ""


def test_new_words_are_added_without_a_level_and_with_the_vietnamese_meaning(client, source):
    with SessionLocal() as db:
        out = open_dictionary.import_entries(db, open_dictionary.read_entries(source))
        assert out == {"filled": 0, "added": 9}
        z = rows(db)[("zebra", "noun")]
        assert z.level == "" and z.definition == "" and z.definition_vi == "Ngựa vằn" and z.phonetic == "/ˈzibɹə/" and z.user_id is None


def test_words_the_app_already_has_only_get_a_missing_vietnamese_meaning(client, source):
    with SessionLocal() as db:
        db.add_all([
            VocabWord(word="rule", pos="noun", level="A1", definition="A statement of what you must do.", example="Follow the rules."),
            VocabWord(word="red", pos="adjective", level="A1", definition="The colour of blood.", definition_vi="màu đỏ (đã có)"),
        ])
        db.commit()
        out = open_dictionary.import_entries(db, open_dictionary.read_entries(source))
        assert out == {"filled": 1, "added": 7}
        r = rows(db)
        assert r[("rule", "noun")].definition_vi == "Quy tắc; Luật lệ; Thước kẻ" and r[("rule", "noun")].level == "A1" and r[("rule", "noun")].definition.startswith("A statement")
        assert r[("red", "adjective")].definition_vi == "màu đỏ (đã có)"  # never overwritten
        assert r[("rule", "noun")].phonetic == "/ruːl/"  # the IPA fills a blank


def test_running_it_again_changes_nothing_and_the_limit_caps_new_words(client, source):
    with SessionLocal() as db:
        before = shared(db)
        entries = open_dictionary.read_entries(source)
        assert open_dictionary.import_entries(db, entries, limit=3)["added"] == 3
        again = open_dictionary.import_entries(db, entries)
        assert again == {"filled": 0, "added": 6}  # only what was left
        assert open_dictionary.import_entries(db, entries) == {"filled": 0, "added": 0}
        assert shared(db) == before + 9


def test_the_lookup_finds_them_after_the_rated_words_and_shows_the_vietnamese(client, source):
    with SessionLocal() as db:
        db.add(VocabWord(word="redo", pos="verb", level="B2", definition="To do again.", example="e"))
        db.add(VocabWord(word="redden", pos="verb", level="C1", definition="To turn red.", example="e"))
        db.commit()
        open_dictionary.import_entries(db, open_dictionary.read_entries(source))
    items = client.get("/api/vocab/dictionary", params={"q": "re", "limit": 50}).json()["items"]
    items = [w for w in items if w["word"] in ("redo", "redden", "red")]  # the seed has other words starting with re
    words = [w["word"] for w in items]
    assert [w["level"] for w in items] == ["B2", "C1", "A1", "A1"] and [w["level_estimated"] for w in items] == [False, False, True, True] and words == ["redo", "redden", "red", "red"]  # rated first, by level; then the unrated, which show an estimate
    red = next(w for w in items if w["word"] == "red" and w["pos"] == "adjective")
    assert red["definition_vi"] == "Đỏ" and red["definition"] == "" and red["level"] == "A1" and red["level_estimated"] is True


def test_an_exact_match_still_comes_first(client, source):
    with SessionLocal() as db:
        db.add(VocabWord(word="reddish", pos="adjective", level="A1", definition="Slightly red.", example="e"))
        db.commit()
        open_dictionary.import_entries(db, open_dictionary.read_entries(source))
    items = client.get("/api/vocab/dictionary", params={"q": "red", "limit": 20}).json()["items"]
    assert [w["word"] for w in items][0] == "red" and items[-1]["word"] == "reddish" and items[-1]["level"] == "A1"  # the exact word, even with no level, then the rest


def test_words_with_no_level_stay_out_of_the_news_suggestions_and_the_picture_search(client, source):
    from datetime import datetime, timezone

    from app.services import autofill

    with SessionLocal() as db:
        db.add(VocabWord(word="zebra", pos="noun", level="B1", definition="A striped animal.", example="e"))
        open_dictionary.import_entries(db, open_dictionary.read_entries(source))
        news._lex = None
        lex, levels = news.lexicon(db)
        ids = {w.id for w in db.query(VocabWord).filter(VocabWord.level == "")}
        assert not ids & set(levels) and all(wid not in ids for wid, _r, _w in lex.values())
        pending = {w.word for w in db.scalars(autofill.pending(db, datetime.now(timezone.utc)))}
        assert "zebra" in pending and "quickly" not in pending and "co-op" not in pending  # rated nouns only; the others have no level


def test_a_learner_can_add_one_to_their_list_and_it_has_its_meaning(client, source):
    with SessionLocal() as db:
        open_dictionary.import_entries(db, open_dictionary.read_entries(source))
    zebra = client.get("/api/vocab/dictionary", params={"q": "zebra"}).json()["items"][0]
    client.post(f"/api/vocab/dictionary/{zebra['id']}")
    mine = [w for w in client.get("/api/vocab").json()["words"] if w["word"] == "zebra"][0]
    assert mine["definition_vi"] == "Ngựa vằn" and mine["definition"] == "" and mine["level"] in ("A1", "A2", "B1", "B2", "C1", "C2") and mine["level_estimated"] is True


def test_the_script_counts_without_changing_anything(client, source, capsys):
    with SessionLocal() as db:
        db.add(VocabWord(word="rule", pos="noun", level="A1", definition="x", example="e"))
        db.commit()
        before = shared(db)
    assert import_open_dictionary.main(["--db", source, "--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "9 words with a part of speech" in out and "1 are already in the app" in out and "8 are new" in out
    with SessionLocal() as db:
        assert shared(db) == before
    assert import_open_dictionary.main(["--db", source, "--limit", "2"]) == 0
    with SessionLocal() as db:
        assert shared(db) == before + 2
