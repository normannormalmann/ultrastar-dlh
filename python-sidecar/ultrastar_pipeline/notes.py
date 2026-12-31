"""Alignment + Tonhoehe + Tempo -> UltraStar-Noten.

Bewusst rein: keine Modelle, kein Dateisystem, keine GPU. Hier wird die
Sync-Qualitaet entschieden, und genau deshalb muss dieses Modul in
Millisekunden testbar bleiben — sonst laeuft bei jeder Justierung Demucs.
"""

from bisect import bisect_left, bisect_right
from dataclasses import dataclass, replace
import math
from statistics import median

from . import modellwahl
from .ctcZeichen import zielzeichen
from .syllables import split_syllables


@dataclass(frozen=True)
class AlignedWord:
    text: str
    start: float  # Sekunden
    end: float
    confidence: float
    line_index: int
    # Herkunft des Zeitstempels (anchor/fuzzy/realign/lrc/interpolated).
    # Der Standardwert haelt bestehende Fixtures und Aufrufer gueltig.
    quelle: str = "anchor"
    # Start time (seconds) of every character of the word that the aligner
    # placed, in order (which characters: ctcZeichen.zielzeichen). None where
    # that is not known: another aligner, an interpolated word, a number that
    # was spelled out. Optional with a default, so align cache entries
    # written before the field existed still load.
    zeichen_zeiten: list[float] | None = None


@dataclass(frozen=True)
class PitchPoint:
    time: float  # Sekunden
    midi: float
    voiced: bool
    confidence: float | None = None
    source: str | None = None


@dataclass(frozen=True)
class Note:
    beat: int
    length: int
    pitch: int
    syllable: str
    confidence: float
    pitch_status: str | None = None
    timing_confidence: float | None = None


@dataclass(frozen=True)
class LineBreak:
    after_note_index: int
    beat: int


# UltraStar pitch 0 is MIDI 60. Legacy artifacts retain their own midiOffset.
MIDI_NULLAGE = 60
STAGE_VERSION = "3"
MAX_TIMING_SHIFT_SEC = 0.020
MAX_TICK_SEC = 0.010


class NoteTimingError(ValueError):
    """The measured timing cannot be exported without inventing new onsets."""


def export_bpm(musical_bpm: float) -> float:
    """Use an integer tempo multiple with at most 10 ms per export tick."""
    if not math.isfinite(musical_bpm) or musical_bpm <= 0:
        raise NoteTimingError("Ungültiges Songtempo.")
    result = musical_bpm
    while 60 / (result * 4) > MAX_TICK_SEC:
        result *= 2
    return result


# --- Recognition levers (modellwahl): all off by default -------------------

# USC_PITCH_RUECKFALL: a frame the tracker did not call voiced still counts
# as weak evidence from this confidence on (SwiftF0 calls a frame voiced only
# near 0.9; unvoiced frames have a median around 0.57).
RUECKFALL_KONFIDENZ_AB = 0.5
# ... and voiced frames this close to the note may lend it their pitch.
RUECKFALL_NACHBAR_SEC = 0.100
# Confidence of an estimated note, at most. Both stay below contract.
# KONFIDENZ_SCHWELLE (0.5) and UNSICHER_AB (0.6, UNSURE_BELOW in
# syncHints.ts): the editor marks the note, unsureRatio counts it, and a song
# of estimated notes is still reported as lowConfidence. Above 0, which
# means "nothing measured". A pitch borrowed from next to the note is worth
# less than weak evidence inside it.
GESCHAETZT_KONFIDENZ_MAX = 0.4
GESCHAETZT_NACHBAR_KONFIDENZ_MAX = 0.2

# USC_NOTENENDE=stimme: silence at the end of a note is cut from this length
# on, and a cut note keeps at least the minimum.
ENDE_STILLE_AB_SEC = 0.080
ENDE_MINDEST_SEC = 0.060

# USC_ONSET=stimme: a word follows a pause if the word before it ended this
# long ago; the voice sets in where a voiced frame follows this much time
# without one (three SwiftF0 hops); the onset moves at most this far.
ONSET_PAUSE_SEC = 0.150
ONSET_STILLE_SEC = 0.048
ONSET_BEREICH_SEC = 0.080

# USC_MELISMA: a stretch of one semitone counts from this length on, a new
# note needs this many semitones of difference, a syllable gets at most this
# many notes.
MELISMA_MINDEST_SEC = 0.120
MELISMA_HALBTOENE = 2
MELISMA_MAX_NOTEN = 4
FORTSETZUNG = "~"

_EPS = 1e-9


def pruefe_schalter() -> None:
    """Reject an unknown lever value. A typing mistake in an environment
    variable must not run the default and report it under the wrong name."""
    for name, wert, bekannt in (
        ("USC_SILBEN", modellwahl.SILBEN, modellwahl.SILBEN_WERTE),
        ("USC_PITCH_RUECKFALL", modellwahl.PITCH_RUECKFALL, modellwahl.AN_AUS_WERTE),
        ("USC_NOTENENDE", modellwahl.NOTENENDE, modellwahl.NOTENENDE_WERTE),
        ("USC_ONSET", modellwahl.ONSET, modellwahl.ONSET_WERTE),
        ("USC_MELISMA", modellwahl.MELISMA, modellwahl.AN_AUS_WERTE),
    ):
        if wert not in bekannt:
            raise ValueError(
                f"Unbekannter Wert {wert!r} fuer {name}; bekannt: "
                + ", ".join(repr(b) for b in bekannt)
            )


def _beats_pro_sekunde(bpm: float, beats_per_bpm_unit: int) -> float:
    return bpm * beats_per_bpm_unit / 60.0


def _hat_ton(p: PitchPoint) -> bool:
    """A frame that counts as sung pitch - the same condition under which
    _mittlere_tonhoehe uses it."""
    return p.voiced and math.isfinite(p.midi) and p.midi > 0


class _Verlauf:
    """The pitch track as the levers need it: in time order and searchable.
    Built only when a lever is on; the default path never touches it."""

    def __init__(self, pitch: list[PitchPoint]) -> None:
        punkte = sorted((p for p in pitch if math.isfinite(p.time)), key=lambda p: p.time)
        self.zeiten = [p.time for p in punkte]
        # Rounded semitone of every frame, None where nothing is sung.
        self.toene = [int(round(p.midi)) if _hat_ton(p) else None for p in punkte]
        stimme = [p for p in punkte if _hat_ton(p)]
        self.stimmzeiten = [p.time for p in stimme]
        self.stimm_midi = [p.midi for p in stimme]
        abstaende = [b - a for a, b in zip(self.zeiten, self.zeiten[1:]) if b > a]
        # Distance between two frames; None if the track is too short to say.
        self.hop = median(abstaende) if abstaende else None
        # Where the voice sets in: a voiced frame after ONSET_STILLE_SEC
        # without one (or the first voiced frame of the recording).
        self.einsaetze = [
            t
            for i, t in enumerate(self.stimmzeiten)
            if i == 0 or t - self.stimmzeiten[i - 1] > ONSET_STILLE_SEC + 1e-6
        ]

    def letzte_stimme(self, von: float, bis: float) -> float | None:
        """Time of the last voiced frame in [von, bis)."""
        i = bisect_left(self.stimmzeiten, bis) - 1
        if i < 0 or self.stimmzeiten[i] < von:
            return None
        return self.stimmzeiten[i]

    def naechster_einsatz(self, t: float) -> float | None:
        """The voice onset nearest to t within ONSET_BEREICH_SEC; of two at
        the same distance the earlier one."""
        lo = bisect_left(self.einsaetze, t - ONSET_BEREICH_SEC - _EPS)
        hi = bisect_right(self.einsaetze, t + ONSET_BEREICH_SEC + _EPS)
        kandidaten = self.einsaetze[lo:hi]
        if not kandidaten:
            return None
        return min(kandidaten, key=lambda e: (abs(e - t), e))


def silbenanfaenge_ctc(
    wort: AlignedWord, silben: list[str], tick: float
) -> list[float] | None:
    """USC_SILBEN=ctc: the start of every syllable of the word, taken from
    the start of its first character as the aligner placed it. None whenever
    that mapping is not exact - the caller then splits the word equally.

    Exact means: the word has character times, strictly increasing, the
    first one is the word's start; the syllables together have exactly as
    many target characters as there are times (counted by the rule the
    aligner built its targets with, with or without apostrophes - a model
    either knows the apostrophe or drops every one); every syllable has at
    least one such character and lasts at least one export tick."""
    zeiten = wort.zeichen_zeiten
    if not zeiten or not all(math.isfinite(z) for z in zeiten):
        return None
    if any(b <= a for a, b in zip(zeiten, zeiten[1:])):
        return None
    if abs(zeiten[0] - wort.start) > 1e-6 or zeiten[-1] >= wort.end:
        return None
    for mit_apostroph in (True, False):
        anzahl = [len(zielzeichen(silbe, mit_apostroph)) for silbe in silben]
        if sum(anzahl) == len(zeiten):
            break
    else:
        return None
    if any(n == 0 for n in anzahl):
        return None
    anfaenge = [wort.start]
    position = 0
    for n in anzahl[:-1]:
        position += n
        anfaenge.append(zeiten[position])
    grenzen = anfaenge + [wort.end]
    if any(b - a < tick - _EPS for a, b in zip(grenzen, grenzen[1:])):
        return None
    return anfaenge


def _laenge(dauer: float, bis_stimme: float | None, bps: float) -> int:
    """Length of a note in ticks. `bis_stimme` is the duration up to where
    USC_NOTENENDE cut it (None: not cut). Rounding to ticks must not take a
    cut note below ENDE_MINDEST_SEC, nor make it longer than uncut."""
    voll = max(1, int(round(dauer * bps)))
    if bis_stimme is None:
        return voll
    mindestens = math.ceil(ENDE_MINDEST_SEC * bps - _EPS)
    return min(voll, max(1, int(round(bis_stimme * bps)), mindestens))


def _silbenfenster(
    wort: AlignedWord, silben: list[str], tick: float
) -> list[tuple[float, float, float]]:
    """(start, end, duration) of every syllable of the word. The duration is
    carried on its own and not recomputed as end - start: for the equal
    split it is the exact value the note length was always rounded from."""
    dauer = max(wort.end - wort.start, 1e-3)
    pro_silbe = dauer / len(silben)
    if modellwahl.SILBEN == "ctc" and len(silben) > 1:
        anfaenge = silbenanfaenge_ctc(wort, silben, tick)
        if anfaenge is not None:
            grenzen = anfaenge + [wort.end]
            return [(a, b, b - a) for a, b in zip(grenzen, grenzen[1:])]
    fenster = []
    for i in range(len(silben)):
        von = wort.start + i * pro_silbe
        fenster.append((von, von + pro_silbe, pro_silbe))
    return fenster


def einsatz_an_stimme(
    verlauf: _Verlauf,
    start: float,
    ende: float,
    vorheriges_ende: float | None,
    tick: float,
) -> float:
    """USC_ONSET=stimme: the onset of a syllable that begins a word after a
    pause (`vorheriges_ende`: where the word before it ended, None for the
    first word), moved to the nearest onset of the voice. Unchanged if the
    word follows no pause, if no onset is in range, or if moving would reach
    into the word before or leave the syllable less than ENDE_MINDEST_SEC
    (less than it had, if it was shorter; never less than a tick)."""
    if vorheriges_ende is not None and start - vorheriges_ende < ONSET_PAUSE_SEC - _EPS:
        return start
    neu = verlauf.naechster_einsatz(start)
    if neu is None or neu < 0 or (vorheriges_ende is not None and neu < vorheriges_ende):
        return start
    if ende - neu < max(tick, min(ENDE_MINDEST_SEC, ende - start)) - _EPS:
        return start
    return neu


def ende_an_stimme(verlauf: _Verlauf, von: float, bis: float, tick: float) -> float:
    """USC_NOTENENDE=stimme: the end of a note, cut back to one frame after
    its last voiced frame if more than ENDE_STILLE_AB_SEC of the note follow
    that frame. Never later than `bis`, never leaving less than
    ENDE_MINDEST_SEC or a tick; unchanged for a note without a voiced frame."""
    letzte = verlauf.letzte_stimme(von, bis)
    if letzte is None or verlauf.hop is None:
        return bis
    if bis - letzte <= ENDE_STILLE_AB_SEC + _EPS:
        return bis
    return min(bis, von + max(letzte + verlauf.hop - von, ENDE_MINDEST_SEC, tick))


def geschaetzte_tonhoehe(
    pitch: list[PitchPoint], verlauf: _Verlauf, von: float, bis: float
) -> tuple[int, float] | None:
    """USC_PITCH_RUECKFALL: pitch and confidence ceiling for a note whose
    window has no voiced frame. First the frames inside the window that the
    tracker was not sure enough about to call voiced; failing that, the
    voiced frames just before or after it. None if there is neither."""
    schwach = [
        p
        for p in pitch
        if von <= p.time < bis
        and math.isfinite(p.midi)
        and p.midi > 0
        and p.confidence is not None
        and math.isfinite(p.confidence)
        and RUECKFALL_KONFIDENZ_AB <= p.confidence <= 1
    ]
    if schwach:
        return (
            int(round(median(p.midi for p in schwach))) - MIDI_NULLAGE,
            min(GESCHAETZT_KONFIDENZ_MAX, median(p.confidence for p in schwach)),
        )
    zeiten = verlauf.stimmzeiten
    davor = range(bisect_left(zeiten, von - RUECKFALL_NACHBAR_SEC - _EPS), bisect_left(zeiten, von))
    danach = range(bisect_left(zeiten, bis), bisect_right(zeiten, bis + RUECKFALL_NACHBAR_SEC + _EPS))
    nachbarn = [verlauf.stimm_midi[i] for i in (*davor, *danach)]
    if nachbarn:
        return int(round(median(nachbarn))) - MIDI_NULLAGE, GESCHAETZT_NACHBAR_KONFIDENZ_MAX
    return None


def melisma_anfaenge(verlauf: _Verlauf, von: float, bis: float) -> list[float] | None:
    """USC_MELISMA: where the notes of a held syllable begin if its pitch
    changes, or None if the syllable stays one note.

    The frames of the window fall into stretches of consecutive voiced
    frames with the same rounded semitone; a stretch counts if it lasts
    MELISMA_MINDEST_SEC. A counted stretch begins a new note if it is
    MELISMA_HALBTOENE or more away from the stretch the current note began
    with (so a vibrato of one semitone, or a drift back to it, stays one
    note). An unstable stretch between two counted ones belongs to the
    later one: the new note begins at the first voiced frame after the last
    counted stretch before it. Beyond MELISMA_MAX_NOTEN the rest stays with
    the last note.
    """
    hop = verlauf.hop
    if hop is None:
        return None
    zeiten, toene = verlauf.zeiten, verlauf.toene
    hi = bisect_left(zeiten, bis)
    i = bisect_left(zeiten, von)
    gezaehlt: list[tuple[int, int, int]] = []  # first frame, last frame, semitone
    while i < hi:
        ton = toene[i]
        if ton is None:
            i += 1
            continue
        j = i
        while j + 1 < hi and toene[j + 1] == ton:
            j += 1
        if zeiten[j] - zeiten[i] + hop >= MELISMA_MINDEST_SEC - _EPS:
            gezaehlt.append((i, j, ton))
        i = j + 1
    if len(gezaehlt) < 2:
        return None
    anfaenge = [von]
    bezug = gezaehlt[0][2]
    for (_, letzter_davor, _), (_, _, ton) in zip(gezaehlt, gezaehlt[1:]):
        if abs(ton - bezug) >= MELISMA_HALBTOENE and len(anfaenge) < MELISMA_MAX_NOTEN:
            # Ends at the latest on the first frame of this very stretch.
            beginn = letzter_davor + 1
            while toene[beginn] is None:
                beginn += 1
            anfaenge.append(zeiten[beginn])
            bezug = ton
    return anfaenge if len(anfaenge) > 1 else None


def _mittlere_tonhoehe(
    pitch: list[PitchPoint], von: float, bis: float
) -> int | None:
    werte = [p.midi for p in pitch if p.voiced and von <= p.time < bis and math.isfinite(p.midi) and p.midi > 0]
    if not werte:
        return None
    return int(round(median(werte))) - MIDI_NULLAGE


def build_notes(
    words: list[AlignedWord],
    pitch: list[PitchPoint],
    bpm: float,
    language: str,
    beats_per_bpm_unit: int = 4,
) -> tuple[list[Note], list[LineBreak], int, list[int]]:
    """Noten, Zeilenumbrueche, GAP (ms) und Wort->Note-Zuordnung bauen.

    Die vierte Rueckgabe (wort_zu_note) nennt zu jedem Eingabewort den Index
    seiner ersten Note, mit einem abschliessenden Element gleich der
    Gesamtzahl der Noten (bei n Woertern also n + 1 Eintraege). Ein
    Wortbereich [von, bis) entspricht damit dem Notenbereich
    [wort_zu_note[von], wort_zu_note[bis]).

    Diese Zuordnung wird hier mitgeliefert statt anderswo nachgerechnet:
    die Silbenzahl je Wort ist nicht konstant (siehe unten) und ein Wort
    kann null Silben ergeben, in welchem Fall zwei aufeinanderfolgende
    Eintraege gleich sind. Nur hier, direkt beim Silben-Splitting, ist diese
    Zuordnung ohne zweite, potenziell abweichende Berechnung bekannt; eine
    Nachberechnung ausserhalb waere eine zweite Quelle derselben Wahrheit.
    """
    pruefe_schalter()
    if not words:
        return [], [], 0, [0]

    if not math.isfinite(bpm) or bpm <= 0 or beats_per_bpm_unit <= 0:
        raise NoteTimingError("Ungültige Zeitauflösung.")
    for i, word in enumerate(words):
        if not all(math.isfinite(v) for v in (word.start, word.end)) or word.start < 0 or word.end <= word.start:
            raise NoteTimingError(f"Ungültiger Zeitbereich bei Wort {i + 1}. Bitte Text und Audiofassung prüfen.")
    bps = _beats_pro_sekunde(bpm, beats_per_bpm_unit)
    tick = 1.0 / bps
    rueckfall = modellwahl.PITCH_RUECKFALL == "1"
    ende_stimme = modellwahl.NOTENENDE == "stimme"
    onset_stimme = modellwahl.ONSET == "stimme"
    melisma = modellwahl.MELISMA == "1"
    verlauf = _Verlauf(pitch) if rueckfall or ende_stimme or onset_stimme or melisma else None

    # Syllables in time first, notes afterwards: the song's zero point is the
    # onset of the first word, and USC_ONSET may move exactly that one.
    plan: list[tuple[list[str], list[tuple[float, float, float]]]] = []
    for nummer, wort in enumerate(words):
        silben = split_syllables(wort.text, language)
        fenster = _silbenfenster(wort, silben, tick) if silben else []
        if fenster and onset_stimme:
            von, bis, _ = fenster[0]
            neu = einsatz_an_stimme(
                verlauf, von, bis, words[nummer - 1].end if nummer else None, tick
            )
            if neu != von:
                fenster[0] = (neu, bis, bis - neu)
        plan.append((silben, fenster))

    gap_sekunden = plan[0][1][0][0] if plan[0][1] else words[0].start
    gap_ms = int(round(gap_sekunden * 1000))

    noten: list[Note] = []
    onsets: list[float] = []
    umbrueche: list[LineBreak] = []
    wort_zu_note: list[int] = []
    letzte_zeile = words[0].line_index

    for wort, (silben, fenster) in zip(words, plan):
        # Vor dem Silben-Splitting festhalten: der erste Notenindex dieses
        # Wortes ist der aktuelle Notenstand. Ergibt das Wort keine Silben,
        # bleibt dieser Wert unveraendert und der naechste Eintrag ist gleich
        # (siehe Docstring).
        wort_zu_note.append(len(noten))

        # Silben zuerst bestimmen: ein Wort ohne Silben (z. B. leerer Text)
        # erzeugt keine Note. Wuerde die Zeile trotzdem verbucht, entstuende
        # beim naechsten echten Zeilenwechsel ein zweiter Umbruch mit
        # demselben after_note_index.
        if not silben:
            continue

        if wort.line_index != letzte_zeile:
            # Umbruch nur, wenn schon Noten existieren — sonst gibt es
            # nichts zu trennen.
            if noten:
                umbrueche.append(
                    LineBreak(
                        after_note_index=len(noten) - 1,
                        beat=int(round((fenster[0][0] - gap_sekunden) * bps)),
                    )
                )
            letzte_zeile = wort.line_index

        for i, (silbe, (silbe_von, silbe_bis, silbe_dauer)) in enumerate(zip(silben, fenster)):
            # Worttrennung im UltraStar-Format: die letzte Silbe eines Wortes
            # traegt ein trailing space als Trennzeichen zum naechsten Wort.
            # Nur hier ist bekannt, wo ein Wort endet (ein AlignedWord pro
            # Wort) — die Serialisierung schreibt die Silbe nur noch verbatim.
            ist_letzte_silbe = i == len(silben) - 1

            # One note per syllable, unless USC_MELISMA finds a pitch change
            # in it: then one note per pitch, the later ones as "~". The
            # word's trailing space moves to the last of them.
            anfaenge = melisma_anfaenge(verlauf, silbe_von, silbe_bis) if melisma else None
            if anfaenge is None:
                anfaenge = [silbe_von]
            # USC_NOTENENDE: only the length of the (last) note follows the
            # cut. Its pitch is still read up to the syllable's end: the part
            # cut off has no voiced frame, so the result is the same.
            gekuerzt = ende_an_stimme(verlauf, silbe_von, silbe_bis, tick) if ende_stimme else silbe_bis
            teile: list[tuple[float, float, float, float | None, str]] = []
            for k, (von, bis) in enumerate(zip(anfaenge, anfaenge[1:] + [silbe_bis])):
                ist_letzter_teil = k == len(anfaenge) - 1
                # The equal split keeps the exact duration its length was
                # always rounded from; every other part is end - start.
                dauer = silbe_dauer if len(anfaenge) == 1 else bis - von
                bis_stimme = gekuerzt - von if ist_letzter_teil and gekuerzt < silbe_bis else None
                text = silbe if k == 0 else FORTSETZUNG
                teile.append((
                    von, bis, dauer, bis_stimme,
                    f"{text} " if ist_letzte_silbe and ist_letzter_teil else text,
                ))

            for von, bis, dauer, bis_stimme, text in teile:
                measured_pitch = _mittlere_tonhoehe(pitch, von, bis)
                pitch_scores = [p.confidence for p in pitch if p.voiced and von <= p.time < bis
                                and p.confidence is not None and math.isfinite(p.confidence)
                                and 0 <= p.confidence <= 1 and math.isfinite(p.midi) and p.midi > 0]
                confidence = min(wort.confidence, median(pitch_scores)) if pitch_scores else wort.confidence
                status = "measured" if measured_pitch is not None else "missing"
                if measured_pitch is None:
                    confidence = 0.0
                    geschaetzt = geschaetzte_tonhoehe(pitch, verlauf, von, bis) if rueckfall else None
                    if geschaetzt is not None:
                        measured_pitch, obergrenze = geschaetzt
                        confidence = min(wort.confidence, obergrenze)
                        status = "estimated"
                onsets.append(von)
                noten.append(
                    Note(
                        beat=int(round((von - gap_sekunden) * bps)),
                        length=_laenge(dauer, bis_stimme, bps),
                        # Numeric placeholder only; missing pitches export as unscored freestyle.
                        pitch=measured_pitch if measured_pitch is not None else 0,
                        syllable=text,
                        confidence=confidence,
                        pitch_status=status,
                        timing_confidence=wort.confidence,
                    )
                )

    # Bound displacement against the original onset, never against a shifted neighbour.
    # A chain of individually small corrections must not accumulate into seconds.
    for i in range(1, len(noten)):
        mindest = noten[i - 1].beat + 1
        beat = max(noten[i].beat, mindest)
        if abs(gap_ms / 1000 + beat / bps - onsets[i]) > MAX_TIMING_SHIFT_SEC + 1e-9:
            raise NoteTimingError(
                f"Zeitkonflikt bei Note {i + 1} ({onsets[i]:.2f} s): "
                "Eine Korrektur würde den Einsatz um mehr als 20 ms verschieben. "
                "Bitte Textfolge, Audiofassung und überlappende Stimmen prüfen."
            )
        noten[i] = replace(noten[i], beat=beat)

    # ... dann die Laengen kuerzen, damit keine Note in die naechste
    # hineinreicht. Kuerzen statt Verschieben: der Einsatzzeitpunkt ist die
    # singbare Groesse und bleibt so erhalten.
    for i in range(len(noten) - 1):
        platz = noten[i + 1].beat - noten[i].beat
        if noten[i].length > platz:
            noten[i] = replace(noten[i], length=max(1, platz))

    # Umbruch-Beats stammen aus den unverschobenen Zeiten, die Normalisierung
    # hat die Noten aber nach hinten geschoben. Jeden Umbruch daher in die
    # Luecke zwischen der Note, der er folgt, und der naechsten klemmen.
    geklemmt: list[LineBreak] = []
    for umbruch in umbrueche:
        i = umbruch.after_note_index
        if i + 1 >= len(noten):
            continue                      # kein Umbruch hinter der letzten Note
        untere = noten[i].beat + noten[i].length
        obere = noten[i + 1].beat
        geklemmt.append(
            replace(umbruch, beat=min(max(umbruch.beat, untere), obere))
        )
    umbrueche = geklemmt

    # Abschliessendes Element: Gesamtzahl der Noten, damit ein Wortbereich
    # [von, bis) sich als [wort_zu_note[von], wort_zu_note[bis]) lesen laesst
    # auch dann, wenn bis das letzte Wort ist.
    wort_zu_note.append(len(noten))

    # The beats above are relative to the uncorrected gap and stay as they
    # are; only the song's zero point moves ahead. Clamped: a GAP cannot be
    # negative.
    gap_ms = max(0, gap_ms - modellwahl.ONSET_KORREKTUR_MS)

    return noten, umbrueche, gap_ms, wort_zu_note
