"""IPA (American) for English words, from the CMU Pronouncing Dictionary (package `cmudict`, about 126,000 words, works offline).

CMUdict writes sounds as ARPAbet ("TH IH1 NG K"); this turns them into IPA ("/θɪŋk/"), with the stress mark where the stressed
syllable starts (a good rule of thumb, not a full syllabifier). A word it does not have gives None.
"""

import re
from functools import lru_cache

VOWELS = {"AA": "ɑ", "AE": "æ", "AH": "ʌ", "AO": "ɔ", "AW": "aʊ", "AY": "aɪ", "EH": "ɛ", "ER": "ɝ", "EY": "eɪ", "IH": "ɪ", "IY": "i", "OW": "oʊ", "OY": "ɔɪ", "UH": "ʊ", "UW": "u"}
CONSONANTS = {"B": "b", "CH": "tʃ", "D": "d", "DH": "ð", "F": "f", "G": "ɡ", "HH": "h", "JH": "dʒ", "K": "k", "L": "l", "M": "m", "N": "n", "NG": "ŋ", "P": "p", "R": "ɹ", "S": "s", "SH": "ʃ", "T": "t", "TH": "θ", "V": "v", "W": "w", "Y": "j", "Z": "z", "ZH": "ʒ"}
WORD = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?")


@lru_cache(maxsize=1)
def _dict() -> dict:
    import cmudict

    return cmudict.dict()


def _phone(p: str) -> tuple[str, int | None]:
    """("IH1") -> ("IH", 1); a consonant has no stress digit."""
    return (p[:-1], int(p[-1])) if p[-1].isdigit() else (p, None)


def from_arpabet(phones: list[str]) -> str:
    """ARPAbet phones to IPA without the slashes: unstressed AH is the schwa, unstressed ER is ɚ, and a stress mark goes before the
    syllable (the vowel with up to two consonants before it, or the single consonant between two vowels)."""
    out: list[str] = []  # each item is [kind, ipa]
    for raw in phones:
        base, stress = _phone(raw)
        if base in VOWELS:
            ipa = VOWELS[base]
            if base == "AH" and stress == 0:
                ipa = "ə"
            elif base == "ER" and stress == 0:
                ipa = "ɚ"
            out.append(["v", ipa, stress])
        elif base in CONSONANTS:
            out.append(["c", CONSONANTS[base], None])
    marks: dict[int, str] = {}
    for i, (kind, _ipa, stress) in enumerate(out):
        if kind == "v" and stress in (1, 2):
            j = i
            while j > 0 and out[j - 1][0] == "c" and i - j < 2:
                j -= 1
            marks[j] = "ˈ" if stress == 1 else "ˌ"
    if len([1 for k, *_ in out if k == "v"]) < 2:  # a one-syllable word has no stress mark
        marks = {}
    return "".join(marks.get(i, "") + ipa for i, (_k, ipa, _s) in enumerate(out))


def word_ipa(word: str) -> str | None:
    """"/θɪŋk/" for a word (the first pronunciation CMUdict lists), or None when it does not know the word."""
    prons = _dict().get(word.lower().strip())
    return f"/{from_arpabet(prons[0])}/" if prons else None


def text_ipa(text: str) -> list[dict]:
    """[{word, ipa}] for each word of a text (ipa None for an unknown word)."""
    return [{"word": w, "ipa": word_ipa(w)} for w in WORD.findall(text)]
