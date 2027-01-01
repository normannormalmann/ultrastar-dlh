"""The recognition levers of notes.py (USC_SILBEN, USC_PITCH_RUECKFALL,
USC_NOTENENDE, USC_ONSET, USC_MELISMA): what each one changes, when it falls
back, and that none of them is on by default."""

import math
import random
from statistics import median

import pytest

from ultrastar_pipeline import contract, modellwahl, notes
from ultrastar_pipeline.notes import (
    AlignedWord,
    Note,
    PitchPoint,
    build_notes,
    export_bpm,
    silbenanfaenge_ctc,
)
from ultrastar_pipeline.syllables import split_syllables

BPM = export_bpm(120)  # 1920: one tick is 7.8125 ms
BPS = BPM * 4 / 60
TICK = 1 / BPS
HOP = 0.01


def w(text, start, end, line=0, conf=0.9, zeichen=None):
    return AlignedWord(text, start, end, conf, line, zeichen_zeiten=zeichen)


def spur(*stuecke, bis=6.0):
    """A pitch track with a frame every 10 ms. Each piece is
    (from, to, midi[, confidence[, voiced]]); frames outside every piece are
    unvoiced with confidence 0.1."""
    punkte = []
    for i in range(int(round(bis / HOP))):
        t = i * HOP
        punkt = PitchPoint(t, 0.0, False, 0.1, "test")
        for stueck in stuecke:
            von, ende, midi = stueck[:3]
            if von - 1e-9 <= t < ende - 1e-9:
                konfidenz = stueck[3] if len(stueck) > 3 else 0.95
                stimmhaft = stueck[4] if len(stueck) > 4 else True
                punkt = PitchPoint(t, float(midi), stimmhaft, konfidenz, "test")
        punkte.append(punkt)
    return punkte


def zeit(note: Note, gap_ms: int) -> float:
    return gap_ms / 1000 + note.beat / BPS


def schalter(monkeypatch, **werte):
    for name, wert in werte.items():
        monkeypatch.setattr(modellwahl, name, wert)


# --- defaults ---------------------------------------------------------------


def test_only_the_note_end_lever_is_on_by_default():
    assert modellwahl.SILBEN == "gleich"
    assert modellwahl.PITCH_RUECKFALL == "0"
    assert modellwahl.NOTENENDE == "stimme"
    assert modellwahl.ONSET == "fest"
    assert modellwahl.ALIGN_MODELL == ""
    assert modellwahl.MELISMA == "0"


def _build_notes_vor_den_schaltern(words, pitch, bpm, language):
    """The note builder as it was before the levers existed, kept here as
    the reference the default has to reproduce exactly."""
    bps = bpm * 4 / 60.0
    gap_sekunden = words[0].start
    gap_ms = int(round(gap_sekunden * 1000))
    noten, onsets = [], []
    for wort in words:
        silben = split_syllables(wort.text, language)
        if not silben:
            continue
        pro_silbe = max(wort.end - wort.start, 1e-3) / len(silben)
        for i, silbe in enumerate(silben):
            von = wort.start + i * pro_silbe
            bis = von + pro_silbe
            werte = [p.midi for p in pitch if p.voiced and von <= p.time < bis and p.midi > 0]
            scores = [p.confidence for p in pitch if p.voiced and von <= p.time < bis and p.midi > 0]
            gemessen = int(round(median(werte))) - 60 if werte else None
            konfidenz = min(wort.confidence, median(scores)) if scores else wort.confidence
            onsets.append(von)
            noten.append(Note(
                beat=int(round((von - gap_sekunden) * bps)),
                length=max(1, int(round(pro_silbe * bps))),
                pitch=gemessen if gemessen is not None else 0,
                syllable=f"{silbe} " if i == len(silben) - 1 else silbe,
                confidence=konfidenz if gemessen is not None else 0.0,
                pitch_status="measured" if gemessen is not None else "missing",
                timing_confidence=wort.confidence,
            ))
    for i in range(1, len(noten)):
        noten[i] = Note(**{**noten[i].__dict__, "beat": max(noten[i].beat, noten[i - 1].beat + 1)})
    for i in range(len(noten) - 1):
        platz = noten[i + 1].beat - noten[i].beat
        if noten[i].length > platz:
            noten[i] = Note(**{**noten[i].__dict__, "length": max(1, platz)})
    return noten, gap_ms


def test_all_levers_off_reproduce_the_builder_from_before_the_levers(monkeypatch):
    # USC_NOTENENDE is on by default now; with it off as well, nothing of
    # the levers may show.
    schalter(monkeypatch, NOTENENDE="wort")
    zufall = random.Random(7)
    texte = ["Hallo", "Welt", "Banane", "ich", "Melodie", "don't", "Straße", "20", "Lied"]
    words, t = [], 0.37
    for _ in range(120):
        text = zufall.choice(texte)
        dauer = zufall.uniform(0.09, 0.9)
        # Character times are present but must be ignored by the default.
        zeichen = [t + k * dauer / 12 for k in range(len(text))]
        words.append(w(text, t, t + dauer, conf=zufall.uniform(0.1, 1.0), zeichen=zeichen))
        t += dauer + zufall.choice([0.0, 0.0, 0.03, 0.2, 0.6])
    pitch = []
    for i in range(int(t / 0.016) + 10):
        stimmhaft = zufall.random() < 0.7
        pitch.append(PitchPoint(i * 0.016, zufall.uniform(48, 72), stimmhaft, zufall.uniform(0.3, 1.0), "x"))

    noten, _, gap, _ = build_notes(words, pitch, BPM, "de")
    erwartet, erwartetes_gap = _build_notes_vor_den_schaltern(words, pitch, BPM, "de")
    assert gap == erwartetes_gap
    assert noten == erwartet


@pytest.mark.parametrize(
    "name,wert",
    [("SILBEN", "ctx"), ("PITCH_RUECKFALL", "ja"), ("NOTENENDE", "stimmen"),
     ("ONSET", "1"), ("MELISMA", "an")],
)
def test_an_unknown_lever_value_fails_instead_of_running_the_default(monkeypatch, name, wert):
    schalter(monkeypatch, **{name: wert})
    with pytest.raises(ValueError, match=f"USC_{name}"):
        build_notes([w("ah", 1, 2)], spur((1, 2, 60)), BPM, "de")


# --- USC_SILBEN -------------------------------------------------------------

# "Hallo" is Hal-lo: the second syllable begins with the fourth character.
HALLO_ZEICHEN = [1.0, 1.1, 1.2, 1.7, 1.8]


def test_ctc_starts_a_syllable_at_its_first_character(monkeypatch):
    schalter(monkeypatch, SILBEN="ctc")
    noten, _, gap, _ = build_notes(
        [w("Hallo", 1.0, 2.0, zeichen=HALLO_ZEICHEN)], spur((0, 6, 60)), BPM, "de"
    )
    assert [n.syllable for n in noten] == ["Hal", "lo "]
    assert zeit(noten[0], gap) == pytest.approx(1.0)
    assert zeit(noten[1], gap) == pytest.approx(1.7, abs=TICK / 2)
    # The first syllable ends where the second begins, the last one at the word's end.
    assert noten[0].length == noten[1].beat
    assert noten[1].length == round(0.3 * BPS)


def test_without_the_lever_character_times_change_nothing(monkeypatch):
    mit, *_ = build_notes([w("Hallo", 1.0, 2.0, zeichen=HALLO_ZEICHEN)], spur((0, 6, 60)), BPM, "de")
    ohne, *_ = build_notes([w("Hallo", 1.0, 2.0)], spur((0, 6, 60)), BPM, "de")
    assert mit == ohne
    assert mit[1].beat == round(0.5 * BPS)


@pytest.mark.parametrize(
    "zeichen",
    [
        None,                                   # anchor aligner, interpolated word
        [],
        [1.0, 1.1, 1.2, 1.7],                   # one character too few
        [1.0, 1.1, 1.2, 1.7, 1.8, 1.9],         # one too many (a spelled-out number)
        [1.0, 1.1, 1.2, 1.2, 1.8],              # not increasing
        [1.0, 1.1, 1.7, 1.6, 1.8],              # going backwards
        [1.05, 1.1, 1.2, 1.7, 1.8],             # the word's start was moved since
        [1.0, 1.1, 1.2, 1.7, 2.0],              # a character at or after the word's end
        [1.0, 1.1, 1.2, float("nan"), 1.8],
        [1.0, 1.001, 1.002, 1.003, 1.8],        # first syllable shorter than a tick
        [1.0, 1.1, 1.2, 1.997, 1.998],          # last syllable shorter than a tick
    ],
)
def test_ctc_falls_back_to_the_equal_split_when_the_mapping_is_not_exact(monkeypatch, zeichen):
    gleich, *_ = build_notes([w("Hallo", 1.0, 2.0)], spur((0, 6, 60)), BPM, "de")
    schalter(monkeypatch, SILBEN="ctc")
    assert silbenanfaenge_ctc(w("Hallo", 1.0, 2.0, zeichen=zeichen), ["Hal", "lo"], TICK) is None
    noten, *_ = build_notes([w("Hallo", 1.0, 2.0, zeichen=zeichen)], spur((0, 6, 60)), BPM, "de")
    assert noten == gleich


def test_ctc_falls_back_per_word_not_per_song(monkeypatch):
    schalter(monkeypatch, SILBEN="ctc")
    words = [
        w("Hallo", 1.0, 2.0, zeichen=HALLO_ZEICHEN),
        w("Hallo", 3.0, 4.0),
    ]
    noten, _, gap, _ = build_notes(words, spur((0, 6, 60)), BPM, "de")
    assert zeit(noten[1], gap) == pytest.approx(1.7, abs=TICK / 2)
    assert zeit(noten[3], gap) == pytest.approx(3.5, abs=TICK / 2)


def test_ctc_counts_characters_the_way_the_aligner_builds_its_targets():
    # Punctuation is no target, case does not matter.
    assert silbenanfaenge_ctc(
        w("(Hal-lo!)", 1.0, 2.0, zeichen=HALLO_ZEICHEN), ["(Hal-", "lo!)"], TICK
    ) == [1.0, 1.7]
    # casefold turns the sharp s into two characters on both sides.
    zeiten = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.7]
    assert silbenanfaenge_ctc(w("Straße", 1.0, 2.0, zeichen=zeiten), ["Stra", "ße"], TICK) == [1.0, 1.5]


def test_ctc_follows_the_model_on_apostrophes():
    silben = ["rock'n'", "roll"]
    mit = [1.0 + 0.05 * k for k in range(11)]   # r o c k ' n ' r o l l
    ohne = [1.0 + 0.05 * k for k in range(9)]   # r o c k n r o l l
    wort = "rock'n'roll"
    assert silbenanfaenge_ctc(w(wort, 1.0, 2.0, zeichen=mit), silben, TICK) == [1.0, mit[7]]
    assert silbenanfaenge_ctc(w(wort, 1.0, 2.0, zeichen=ohne), silben, TICK) == [1.0, ohne[5]]
    # Ten times fit neither reading.
    assert silbenanfaenge_ctc(w(wort, 1.0, 2.0, zeichen=mit[:10]), silben, TICK) is None


def test_ctc_needs_a_character_in_every_syllable():
    assert silbenanfaenge_ctc(w("ab...", 1.0, 2.0, zeichen=[1.0, 1.4]), ["ab", "..."], TICK) is None
    assert silbenanfaenge_ctc(w("...ab", 1.0, 2.0, zeichen=[1.0, 1.4]), ["...", "ab"], TICK) is None


def test_ctc_onsets_are_strictly_increasing_and_begin_at_the_word(monkeypatch):
    schalter(monkeypatch, SILBEN="ctc")
    zufall = random.Random(3)
    for _ in range(200):
        dauer = zufall.uniform(0.02, 1.5)
        schritte = sorted(zufall.uniform(0, dauer * 1.1) for _ in range(5))
        wort = w("Banane", 2.0, 2.0 + dauer, zeichen=[2.0, *(2.0 + s for s in schritte)])
        anfaenge = silbenanfaenge_ctc(wort, ["Ba", "na", "ne"], TICK)
        if anfaenge is None:
            continue
        assert anfaenge[0] == wort.start
        grenzen = anfaenge + [wort.end]
        assert all(b - a >= TICK - 1e-9 for a, b in zip(grenzen, grenzen[1:]))
        noten, *_ = build_notes([wort], spur((0, 6, 60)), BPM, "de")
        assert all(a.beat + a.length <= b.beat for a, b in zip(noten, noten[1:]))


# --- USC_PITCH_RUECKFALL ----------------------------------------------------


def test_weak_frames_inside_the_note_give_an_estimated_pitch(monkeypatch):
    # The tracker heard 62 but was not sure enough to call it voiced.
    pitch = spur((1.0, 1.5, 62, 0.6, False))
    ohne, *_ = build_notes([w("ah", 1.0, 1.5)], pitch, BPM, "de")
    assert ohne[0].pitch_status == "missing" and ohne[0].pitch == 0 and ohne[0].confidence == 0

    schalter(monkeypatch, PITCH_RUECKFALL="1")
    mit, *_ = build_notes([w("ah", 1.0, 1.5)], pitch, BPM, "de")
    assert mit[0].pitch_status == "estimated"
    assert mit[0].pitch == 2
    assert mit[0].confidence == notes.GESCHAETZT_KONFIDENZ_MAX
    assert (mit[0].beat, mit[0].length, mit[0].syllable) == (ohne[0].beat, ohne[0].length, ohne[0].syllable)


def test_frames_below_the_weak_threshold_are_no_evidence(monkeypatch):
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    noten, *_ = build_notes([w("ah", 1.0, 1.5)], spur((1.0, 1.5, 62, 0.49, False)), BPM, "de")
    assert noten[0].pitch_status == "missing" and noten[0].pitch == 0 and noten[0].confidence == 0


@pytest.mark.parametrize("nachbar", [(0.93, 1.0), (1.5, 1.58)])
def test_voiced_frames_next_to_the_note_lend_their_pitch(monkeypatch, nachbar):
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    noten, *_ = build_notes([w("ah", 1.0, 1.5)], spur((*nachbar, 65)), BPM, "de")
    assert noten[0].pitch_status == "estimated"
    assert noten[0].pitch == 5
    assert noten[0].confidence == notes.GESCHAETZT_NACHBAR_KONFIDENZ_MAX


def test_weak_frames_inside_win_over_voiced_neighbours(monkeypatch):
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    pitch = spur((0.9, 1.0, 70), (1.0, 1.5, 62, 0.7, False))
    noten, *_ = build_notes([w("ah", 1.0, 1.5)], pitch, BPM, "de")
    assert noten[0].pitch == 2


@pytest.mark.parametrize("nachbar", [(0.5, 0.89), (1.62, 2.0)])
def test_a_voice_further_away_than_100_ms_is_not_borrowed(monkeypatch, nachbar):
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    noten, *_ = build_notes([w("ah", 1.0, 1.5)], spur((*nachbar, 65)), BPM, "de")
    assert noten[0].pitch_status == "missing" and noten[0].confidence == 0


def test_a_measured_note_is_untouched_by_the_fallback(monkeypatch):
    pitch = spur((1.0, 1.5, 62), (1.5, 1.6, 70))
    ohne = build_notes([w("ah", 1.0, 1.5)], pitch, BPM, "de")
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    assert build_notes([w("ah", 1.0, 1.5)], pitch, BPM, "de") == ohne


def test_an_estimated_note_stays_flagged(monkeypatch):
    """Whatever the evidence, the confidence stays under both thresholds the
    result is judged by, and is never above the timing confidence."""
    schalter(monkeypatch, PITCH_RUECKFALL="1")
    grenze = min(contract.UNSICHER_AB, contract.KONFIDENZ_SCHWELLE)
    for konfidenz_wort, konfidenz_frames in [(0.99, 0.89), (0.99, 0.5), (0.05, 0.89)]:
        noten, *_ = build_notes(
            [w("ah", 1.0, 1.5, conf=konfidenz_wort)],
            spur((1.0, 1.5, 62, konfidenz_frames, False)), BPM, "de",
        )
        assert noten[0].pitch_status == "estimated"
        assert 0 < noten[0].confidence < grenze
        assert noten[0].confidence <= konfidenz_wort
        assert noten[0].timing_confidence == konfidenz_wort


# --- USC_NOTENENDE ----------------------------------------------------------


def test_a_note_ends_where_the_voice_stops(monkeypatch):
    pitch = spur((1.0, 1.4, 60))            # last voiced frame at 1.39
    schalter(monkeypatch, NOTENENDE="wort")
    ohne, *_ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    schalter(monkeypatch, NOTENENDE="stimme")
    mit, *_ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert ohne[0].length == round(1.0 * BPS)
    # One hop after the last voiced frame: 1.40.
    assert mit[0].length == round(0.40 * BPS)
    assert (mit[0].beat, mit[0].pitch, mit[0].confidence, mit[0].pitch_status) == (
        ohne[0].beat, ohne[0].pitch, ohne[0].confidence, ohne[0].pitch_status)


def test_up_to_80_ms_of_silence_at_the_end_are_left_alone(monkeypatch):
    schalter(monkeypatch, NOTENENDE="stimme")
    # Last voiced frame at 1.92: 80 ms before the end, not more.
    noten, *_ = build_notes([w("ah", 1.0, 2.0)], spur((1.0, 1.925, 60)), BPM, "de")
    assert noten[0].length == round(1.0 * BPS)
    # At 1.91 it is 90 ms: cut.
    noten, *_ = build_notes([w("ah", 1.0, 2.0)], spur((1.0, 1.915, 60)), BPM, "de")
    assert noten[0].length == round(0.92 * BPS)


def test_a_cut_note_keeps_60_ms(monkeypatch):
    schalter(monkeypatch, NOTENENDE="stimme")
    noten, *_ = build_notes([w("ah", 1.0, 2.0)], spur((1.0, 1.015, 60)), BPM, "de")
    # 60 ms are 7.68 ticks: rounded up, not to the nearest.
    assert noten[0].length == 8 and noten[0].length * TICK >= notes.ENDE_MINDEST_SEC
    # A note that was shorter than that to begin with is not made longer.
    kurz, *_ = build_notes([w("ah", 1.0, 1.05)], spur((1.0, 1.015, 60)), BPM, "de")
    assert kurz[0].length == round(0.05 * BPS)


def test_a_note_without_any_voiced_frame_keeps_its_end(monkeypatch):
    schalter(monkeypatch, NOTENENDE="stimme")
    noten, *_ = build_notes([w("ah", 1.0, 2.0)], spur((3.0, 4.0, 60)), BPM, "de")
    assert noten[0].length == round(1.0 * BPS) and noten[0].pitch_status == "missing"


def test_cutting_never_extends_a_note_and_never_moves_an_onset(monkeypatch):
    zufall = random.Random(11)
    words, t = [], 0.5
    for _ in range(80):
        dauer = zufall.uniform(0.03, 0.8)
        words.append(w(zufall.choice(["Hallo", "ich", "Banane"]), t, t + dauer))
        t += dauer + zufall.choice([0.0, 0.05, 0.4])
    pitch = [PitchPoint(i * 0.016, 60.0, zufall.random() < 0.5, 0.9, "x") for i in range(int(t / 0.016) + 5)]
    schalter(monkeypatch, NOTENENDE="wort")
    ohne, umbrueche, gap, zuordnung = build_notes(words, pitch, BPM, "de")
    schalter(monkeypatch, NOTENENDE="stimme")
    mit, umbrueche_mit, gap_mit, zuordnung_mit = build_notes(words, pitch, BPM, "de")
    assert (gap_mit, zuordnung_mit) == (gap, zuordnung)
    assert len(mit) == len(ohne)
    kuerzer = 0
    for a, b in zip(ohne, mit):
        assert b.length <= a.length and b.length >= 1
        assert (b.beat, b.pitch, b.syllable, b.confidence, b.pitch_status) == (
            a.beat, a.pitch, a.syllable, a.confidence, a.pitch_status)
        kuerzer += b.length < a.length
        if b.length < a.length:
            assert b.length * TICK >= notes.ENDE_MINDEST_SEC - 1e-9
    assert kuerzer > 0


# --- USC_ONSET --------------------------------------------------------------


def test_the_first_word_moves_to_where_the_voice_sets_in(monkeypatch):
    pitch = spur((1.05, 3.0, 60))
    _, _, gap_fest, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    schalter(monkeypatch, ONSET="stimme")
    noten, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert (gap_fest, gap) == (1000, 1050)
    assert noten[0].beat == 0
    # The end stays where it was: the note is shorter by what the onset moved.
    assert noten[0].length == round(0.95 * BPS)


def test_the_onset_can_move_earlier_too(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    _, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], spur((0.94, 3.0, 60)), BPM, "de")
    assert gap == 940


def test_the_constant_lead_is_applied_after_the_snap(monkeypatch):
    schalter(monkeypatch, ONSET="stimme", ONSET_KORREKTUR_MS=60)
    _, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], spur((1.05, 3.0, 60)), BPM, "de")
    assert gap == 990


def test_only_a_word_after_a_pause_is_moved(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    # Voice sets in at 1.00, 2.04 and 3.04. The second word follows a pause
    # of 100 ms, the third one of 200 ms.
    pitch = spur((1.0, 1.9, 60), (2.04, 2.8, 60), (3.04, 3.5, 60))
    words = [w("eins", 1.0, 1.9), w("zwei", 2.0, 2.8), w("drei", 3.0, 3.5)]
    noten, _, gap, _ = build_notes(words, pitch, BPM, "de")
    assert zeit(noten[1], gap) == pytest.approx(2.0, abs=TICK / 2)
    assert zeit(noten[2], gap) == pytest.approx(3.04, abs=TICK / 2)


def test_no_voice_onset_in_range_leaves_the_word_alone(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    for pitch in (spur((1.09, 3.0, 60)), spur((0.91, 3.0, 60)), spur()):
        _, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
        assert gap == 1000


def test_a_short_dropout_is_not_a_voice_onset(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    # Voiced until 0.96, again from 1.00: 40 ms without a voiced frame.
    _, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], spur((0.5, 0.965, 60), (1.0, 3.0, 60)), BPM, "de")
    assert gap == 1000 and notes._Verlauf(spur((0.5, 0.965, 60), (1.0, 3.0, 60))).einsaetze == [0.5]
    # 50 ms without one: an onset.
    _, _, gap, _ = build_notes([w("ah", 1.04, 2.0)], spur((0.5, 0.955, 60), (1.0, 3.0, 60)), BPM, "de")
    assert gap == 1000


def test_the_nearest_of_two_onsets_is_taken(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    pitch = spur((0.93, 0.95, 60), (1.03, 3.0, 60))
    _, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert gap == 1030


def test_only_the_first_syllable_of_the_word_moves(monkeypatch):
    pitch = spur((1.05, 3.0, 60))
    fest, _, gap_fest, _ = build_notes([w("Hallo", 1.0, 2.0)], pitch, BPM, "de")
    schalter(monkeypatch, ONSET="stimme")
    noten, _, gap, _ = build_notes([w("Hallo", 1.0, 2.0)], pitch, BPM, "de")
    assert zeit(noten[0], gap) == pytest.approx(1.05)
    assert zeit(noten[1], gap) == pytest.approx(zeit(fest[1], gap_fest), abs=TICK)
    assert noten[0].beat + noten[0].length <= noten[1].beat


def test_a_snap_that_would_leave_almost_nothing_of_the_syllable_is_skipped(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    # A 50 ms word and a voice onset 40 ms into it.
    _, _, gap, _ = build_notes([w("ah", 1.0, 1.05)], spur((1.04, 3.0, 60)), BPM, "de")
    assert gap == 1000


def test_snapped_notes_stay_ordered_and_apart(monkeypatch):
    schalter(monkeypatch, ONSET="stimme")
    zufall = random.Random(5)
    words, t = [], 0.5
    for _ in range(150):
        dauer = zufall.uniform(0.05, 0.6)
        words.append(w(zufall.choice(["Hallo", "ich", "Banane"]), t, t + dauer))
        t += dauer + zufall.choice([0.0, 0.1, 0.15, 0.16, 0.5])
    pitch = [PitchPoint(i * 0.016, 60.0, zufall.random() < 0.6, 0.9, "x") for i in range(int(t / 0.016) + 5)]
    noten, _, gap, zuordnung = build_notes(words, pitch, BPM, "de")
    assert all(a.beat + a.length <= b.beat for a, b in zip(noten, noten[1:]))
    # No onset moved further than the range, none but a word's first syllable.
    for wort, erste in zip(words, zuordnung):
        assert abs(zeit(noten[erste], gap) - wort.start) <= notes.ONSET_BEREICH_SEC + TICK


def test_a_snapped_onset_is_the_measured_onset_for_the_conflict_check(monkeypatch):
    """The 20 ms rule guards the onsets the notes are built from. A snap of
    70 ms is not a "correction" it has to reject."""
    schalter(monkeypatch, ONSET="stimme")
    noten, _, gap, _ = build_notes(
        [w("eins", 1.0, 1.5), w("zwei", 2.0, 2.5)],
        spur((1.0, 1.5, 60), (2.07, 2.5, 60)), BPM, "de",
    )
    assert zeit(noten[1], gap) == pytest.approx(2.07, abs=TICK / 2)


# --- USC_MELISMA ------------------------------------------------------------


def test_a_pitch_change_in_a_held_syllable_becomes_a_continuation_note(monkeypatch):
    pitch = spur((1.0, 1.5, 60), (1.5, 2.0, 64))
    ohne, *_ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert [n.syllable for n in ohne] == ["ah "]

    schalter(monkeypatch, MELISMA="1")
    noten, _, gap, zuordnung = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~ "]
    assert [n.pitch for n in noten] == [0, 4]
    assert zeit(noten[1], gap) == pytest.approx(1.5, abs=TICK / 2)
    assert noten[0].beat + noten[0].length == noten[1].beat
    assert noten[1].beat + noten[1].length == round(1.0 * BPS)
    assert zuordnung == [0, 2]
    assert all(n.pitch_status == "measured" for n in noten)


def test_the_word_end_stays_on_the_last_note_of_the_word(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    # Hal-lo over 2 s: the change is inside the first syllable ...
    noten, *_ = build_notes([w("Hallo", 1.0, 3.0)], spur((1.0, 1.5, 60), (1.5, 3.0, 64)), BPM, "de")
    assert [n.syllable for n in noten] == ["Hal", "~", "lo "]
    # ... or inside the last one.
    noten, *_ = build_notes([w("Hallo", 1.0, 3.0)], spur((1.0, 2.5, 60), (2.5, 3.0, 64)), BPM, "de")
    assert [n.syllable for n in noten] == ["Hal", "lo", "~ "]


def test_word_to_note_mapping_and_line_breaks_count_the_extra_notes(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    words = [w("ah", 1.0, 2.0, line=0), w("Hallo", 2.5, 3.5, line=1), w("du", 4.0, 4.4, line=1)]
    pitch = spur((1.0, 1.5, 60), (1.5, 2.0, 64), (2.5, 4.4, 62))
    noten, umbrueche, _, zuordnung = build_notes(words, pitch, BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~ ", "Hal", "lo ", "du "]
    assert zuordnung == [0, 2, 4, 5]
    assert [u.after_note_index for u in umbrueche] == [1]
    assert noten[1].beat + noten[1].length <= umbrueche[0].beat <= noten[2].beat


@pytest.mark.parametrize(
    "pitch",
    [
        spur((1.0, 1.5, 60), (1.5, 2.0, 61)),                 # one semitone
        spur((1.0, 1.9, 60), (1.9, 2.0, 64)),                 # 100 ms is no stretch
        spur((1.0, 2.0, 60)),
        spur((1.0, 1.15, 60), (1.15, 1.3, 61), (1.3, 1.45, 60), (1.45, 1.6, 61), (1.6, 2.0, 60)),  # vibrato
        spur(),
    ],
)
def test_one_pitch_one_note(monkeypatch, pitch):
    ohne = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    schalter(monkeypatch, MELISMA="1")
    assert build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de") == ohne


def test_an_unstable_stretch_belongs_to_the_note_after_it(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    # 60 until 1.4, a glide of 60 ms, 64 from 1.46.
    pitch = spur((1.0, 1.4, 60), (1.4, 1.42, 61), (1.42, 1.44, 62), (1.44, 1.46, 63), (1.46, 2.0, 64))
    noten, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~ "]
    assert zeit(noten[1], gap) == pytest.approx(1.4, abs=TICK / 2)


def test_a_continuation_begins_with_the_voice_not_in_the_silence_before_it(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    noten, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], spur((1.0, 1.3, 60), (1.5, 2.0, 64)), BPM, "de")
    assert zeit(noten[1], gap) == pytest.approx(1.5, abs=TICK / 2)


def test_a_slow_drift_is_split_once_it_is_two_semitones_from_where_the_note_began(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    pitch = spur((1.0, 1.25, 60), (1.25, 1.5, 61), (1.5, 1.75, 62), (1.75, 2.0, 63))
    noten, _, gap, _ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~ "]
    assert zeit(noten[1], gap) == pytest.approx(1.5, abs=TICK / 2)


def test_returning_to_a_pitch_is_a_new_note(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    pitch = spur((1.0, 1.3, 60), (1.3, 1.6, 62), (1.6, 2.0, 60))
    noten, *_ = build_notes([w("ah", 1.0, 2.0)], pitch, BPM, "de")
    assert [(n.syllable, n.pitch) for n in noten] == [("ah", 0), ("~", 2), ("~ ", 0)]


def test_a_syllable_gets_at_most_four_notes(monkeypatch):
    schalter(monkeypatch, MELISMA="1")
    stufen = [(1.0 + 0.2 * k, 1.2 + 0.2 * k, 60 + 2 * k) for k in range(7)]
    noten, _, gap, zuordnung = build_notes([w("ah", 1.0, 2.4)], spur(*stufen), BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~", "~", "~ "]
    assert zuordnung == [0, 4]
    # The fourth note keeps everything that follows.
    assert noten[3].beat + noten[3].length == round(1.4 * BPS)
    assert all(a.beat + a.length <= b.beat for a, b in zip(noten, noten[1:]))


def test_melisma_and_note_end_work_together(monkeypatch):
    schalter(monkeypatch, MELISMA="1", NOTENENDE="stimme")
    noten, _, gap, _ = build_notes([w("ah", 1.0, 3.0)], spur((1.0, 1.5, 60), (1.5, 2.0, 64)), BPM, "de")
    assert [n.syllable for n in noten] == ["ah", "~ "]
    # The last note ends one hop after the last voiced frame (1.99).
    assert noten[1].beat + noten[1].length == round(1.0 * BPS)


def test_all_levers_together_keep_the_notes_valid(monkeypatch):
    schalter(monkeypatch, SILBEN="ctc", PITCH_RUECKFALL="1", NOTENENDE="stimme",
             ONSET="stimme", MELISMA="1")
    zufall = random.Random(23)
    words, t = [], 0.4
    for _ in range(200):
        text = zufall.choice(["Hallo", "ich", "Banane", "Melodie"])
        dauer = zufall.uniform(0.08, 1.4)
        zeichen = sorted(zufall.uniform(0, dauer) for _ in range(len(text) - 1))
        words.append(w(text, t, t + dauer, zeichen=[t, *(t + z for z in zeichen)]))
        t += dauer + zufall.choice([0.0, 0.05, 0.2, 0.7])
    pitch, ton = [], 60
    for i in range(int(t / 0.016) + 5):
        if zufall.random() < 0.03:
            ton = zufall.randint(55, 70)
        stimmhaft = zufall.random() < 0.85
        pitch.append(PitchPoint(i * 0.016, float(ton), stimmhaft, 0.95 if stimmhaft else 0.6, "x"))
    noten, umbrueche, gap, zuordnung = build_notes(words, pitch, BPM, "de")
    assert gap >= 0 and noten[0].beat == 0
    assert all(n.length >= 1 and math.isfinite(n.confidence) for n in noten)
    assert all(a.beat + a.length <= b.beat for a, b in zip(noten, noten[1:]))
    assert len(zuordnung) == len(words) + 1 and zuordnung[-1] == len(noten)
    assert zuordnung == sorted(zuordnung)
    for erste, naechste in zip(zuordnung, zuordnung[1:]):
        texte = [n.syllable for n in noten[erste:naechste]]
        # Exactly the last note of every word carries the word separator.
        assert [x.endswith(" ") for x in texte] == [False] * (len(texte) - 1) + [True]
        assert not texte[0].startswith("~")
    assert {n.pitch_status for n in noten} <= {"measured", "estimated", "missing"}
