"""A level shown for a word that has none: estimated, never stored."""
from app.db import SessionLocal
from app.models import VocabWord
from app.services import vocab_test, word_level
from tests.vocab.test_custom_words import add, my_words


def test_the_rank_gives_the_level_and_a_word_rarer_than_the_list_is_c2():
    assert [word_level.level_for_rank(r) for r in (1, 1599, 1600, 3149, 3150, 5399, 5400, 8499, 8500, 11999, 12000, 20000)] == ["A1", "A1", "A2", "A2", "B1", "B1", "B2", "B2", "C1", "C1", "C2", "C2"]
    assert word_level.level_for_rank(None) == "C2"


def test_a_level_that_is_set_is_kept_and_a_sibling_gives_the_lowest_level():
    assert word_level.shown("other", "B2") == ("B2", "")
    assert word_level.shown("other", "", ["A2", "A1", ""]) == ("A1", "entry")
    word = vocab_test.ranked()[6000]
    assert word_level.shown(word, "") == (word_level.level_for_rank(6001), "rank")
    assert word_level.shown("zzzzqx", "") == ("C2", "rank")
    assert word_level.shown("zzzzqx", "", ["A1"], "B1") == ("B1", "ai")  # the AI's level comes before the other entries and the rank
    assert word_level.shown("zzzzqx", "A2", [], "B1") == ("A2", "")  # the word's own always wins
    assert word_level.shown("zzzzqx", "", [], "Z9") == ("C2", "rank")  # not a level: ignored


def add_unrated(word: str, pos: str, level: str = ""):
    with SessionLocal() as db:
        row = VocabWord(word=word, pos=pos, level=level, definition="", definition_vi="nghĩa", example="")
        db.add(row)
        db.commit()
        return row.id


def test_the_lookup_shows_an_estimate_for_a_word_with_no_level_and_the_flag_says_so(client):
    common, rare = vocab_test.ranked()[300], "zzzzqx"
    add_unrated(common, "noun")
    add_unrated(rare, "noun")
    items = {i["word"]: i for q in (common, rare) for i in client.get("/api/vocab/dictionary", params={"q": q, "by_word": "true"}).json()["items"]}
    assert items[common]["level"] == "A1" and items[common]["level_estimated"] is True
    assert items[rare]["level"] == "C2" and items[rare]["level_estimated"] is True
    with SessionLocal() as db:  # nothing was stored
        assert {r.level for r in db.query(VocabWord).filter(VocabWord.word.in_([common, rare]))} == {""}


def test_an_entry_with_no_level_takes_the_lowest_level_of_another_entry_of_the_word(client):
    add_unrated("zzzzword", "noun", "")
    add_unrated("zzzzword", "verb", "B1")
    add_unrated("zzzzword", "adjective", "A2")
    got = {i["pos"]: (i["level"], i["level_estimated"]) for i in client.get("/api/vocab/dictionary", params={"q": "zzzzword", "by_word": "true"}).json()["items"]}
    assert got == {"noun": ("A2", True), "verb": ("B1", False), "adjective": ("A2", False)}


def test_a_word_the_learner_made_keeps_its_own_level_and_a_shared_word_in_my_list_shows_the_estimate(client):
    client.get("/api/vocab")  # starter words
    assert add(client, word="blorptastic", level="C1", definition="very good").status_code in (200, 201)
    mine = my_words(client)["blorptastic"]
    assert (mine["level"], mine["level_estimated"]) == ("C1", False)
    common = vocab_test.ranked()[300]
    wid = add_unrated(common, "noun")
    assert client.post(f"/api/vocab/dictionary/{wid}").status_code in (200, 201)
    shown = my_words(client)[common]
    assert (shown["level"], shown["level_estimated"]) == ("A1", True)
