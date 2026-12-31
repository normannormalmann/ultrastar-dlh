"""The global aligner's pure parts: targets from words, words from a path."""

import pytest

from ultrastar_pipeline.globalAlign import (
    baue_zielfolge,
    blank_id,
    stueckgrenzen,
    woerter_aus_pfad,
    zielpositionen,
)

D = {"-": 0, "|": 1, "a": 2, "b": 3, "c": 4, "'": 5}


def test_blank_is_the_pad_token_of_a_hugging_face_vocabulary():
    assert blank_id({"<pad>": 7, "a": 1}) == 7
    assert blank_id({"[pad]": 3, "a": 1}) == 3
    assert blank_id(D) == 0


def test_words_become_characters_with_separators_between_them():
    ziel = baue_zielfolge([["ab"], ["c"]], D)
    assert ziel.tokens == [2, 3, 1, 4]
    assert ziel.bereiche == [(0, 2), (3, 4)]
    assert not ziel.hat_wildcard


def test_punctuation_is_dropped_and_case_folded():
    ziel = baue_zielfolge([["(A'b,"]], D)
    assert ziel.tokens == [2, 5, 3]


def test_an_unknown_letter_becomes_the_wildcard():
    ziel = baue_zielfolge([["aéb"]], D)
    assert ziel.tokens == [2, len(D), 3]
    assert ziel.hat_wildcard


def test_a_word_without_usable_characters_keeps_its_place_with_an_empty_range():
    ziel = baue_zielfolge([["a"], ["..."], ["b"]], D)
    assert ziel.tokens == [2, 1, 3]
    assert ziel.bereiche == [(0, 1), (1, 1), (2, 3)]


def test_a_spelled_out_number_is_one_word_of_several_parts():
    ziel = baue_zielfolge([["ab", "c"]], D)
    assert ziel.tokens == [2, 3, 1, 4]
    assert ziel.bereiche == [(0, 4)]


def test_a_separator_inside_a_word_is_not_a_target():
    assert baue_zielfolge([["a|b"]], D).tokens == [2, 3]


def test_positions_follow_repeats_and_blanks():
    #        a  a  -  a  b  b  -  -  c
    pfad = [2, 2, 0, 2, 3, 3, 0, 0, 4]
    assert zielpositionen(pfad, 0) == [(0, 1), (3, 3), (4, 5), (8, 8)]


def test_a_word_runs_until_the_next_target_begins():
    ziel = baue_zielfolge([["ab"], ["c"]], D)
    #        -  a  b  -  -  |  -  c  -
    pfad = [0, 2, 3, 0, 0, 1, 0, 4, 0]
    p = [1.0, 0.9, 0.5, 1.0, 1.0, 0.8, 1.0, 0.6, 1.0]
    erstes, zweites = woerter_aus_pfad(pfad, p, ziel, 0, 0.02)
    # "ab" starts at frame 1 and ends where its separator starts (frame 5):
    # the two blank frames after "b" are the held sound.
    assert erstes.start == pytest.approx(0.02)
    assert erstes.ende == pytest.approx(0.10)
    assert erstes.score == pytest.approx(0.7)
    # The last word has nothing after it: it ends after its last frame.
    assert zweites.start == pytest.approx(0.14)
    assert zweites.ende == pytest.approx(0.16)
    assert zweites.quelle == "realign"


def test_words_never_overlap():
    ziel = baue_zielfolge([["a"], ["b"], ["c"]], D)
    pfad = [2, 1, 3, 1, 4]
    worte = woerter_aus_pfad(pfad, [1.0] * 5, ziel, 0, 0.02)
    for a, b in zip(worte, worte[1:]):
        assert a.ende <= b.start


def test_a_word_without_targets_is_not_measured():
    ziel = baue_zielfolge([["a"], ["..."], ["b"]], D)
    worte = woerter_aus_pfad([2, 1, 3], [1.0] * 3, ziel, 0, 0.02)
    assert worte[1] is None and worte[0] is not None and worte[2] is not None


def test_a_path_that_does_not_cover_the_text_is_an_error():
    ziel = baue_zielfolge([["ab"]], D)
    with pytest.raises(ValueError):
        woerter_aus_pfad([2, 0, 0], [1.0] * 3, ziel, 0, 0.02)


def test_pieces_cover_the_audio_once_and_read_context_on_both_sides():
    grenzen = stueckgrenzen(70, chunk=30, kontext=5)
    assert [(von, bis) for _, _, von, bis in grenzen] == [(0, 30), (30, 60), (60, 70)]
    assert grenzen[0][:2] == (0, 35)
    assert grenzen[1][:2] == (25, 65)
    assert grenzen[2][:2] == (55, 70)


def test_a_hyphen_never_becomes_the_blank():
    # torchaudio's vocabulary uses "-" as the blank sign.
    assert baue_zielfolge([["a-b"]], D).tokens == [2, 3]


def test_an_apostrophe_the_model_does_not_know_is_dropped():
    assert baue_zielfolge([["a'b"]], {"-": 0, "a": 2, "b": 3}).tokens == [2, 3]


def test_a_word_carries_the_start_of_each_of_its_characters():
    ziel = baue_zielfolge([["ab"], ["c"]], D)
    #        -  a  a  b  -  |  -  c  -
    pfad = [0, 2, 2, 3, 0, 1, 0, 4, 0]
    erstes, zweites = woerter_aus_pfad(pfad, [1.0] * 9, ziel, 0, 0.02)
    assert erstes.zeichen == pytest.approx((0.02, 0.06))
    assert zweites.zeichen == pytest.approx((0.14,))
    # The first character is the word's start, exactly: notes.py relies on it.
    assert erstes.zeichen[0] == erstes.start and zweites.zeichen[0] == zweites.start


def test_the_separator_inside_a_spelled_out_number_is_not_a_character():
    ziel = baue_zielfolge([["ab", "c"]], D)
    assert ziel.ist_trenner == [False, False, True, False]
    #        a  b  |  c
    (wort,) = woerter_aus_pfad([2, 3, 1, 4], [1.0] * 4, ziel, 0, 0.02)
    assert wort.zeichen == pytest.approx((0.0, 0.02, 0.06))


@pytest.mark.parametrize("woerterbuch", [D, {"-": 0, "|": 1, "a": 2, "b": 3, "c": 4}])
@pytest.mark.parametrize("wort", ["ab", "(A'b,", "a-b", "aéb", "a'b'c", "...", "a|b", "Ab1"])
def test_targets_and_character_rule_never_drift_apart(woerterbuch, wort):
    """notes.py counts the characters of a syllable with ctcZeichen; the
    number of targets built here has to be that count - with apostrophes if
    the model knows them, without if it does not."""
    from ultrastar_pipeline.ctcZeichen import zielzeichen

    ziel = baue_zielfolge([[wort]], woerterbuch)
    assert len(ziel.tokens) == len(zielzeichen(wort, mit_apostroph="'" in woerterbuch))
    assert not any(ziel.ist_trenner)
