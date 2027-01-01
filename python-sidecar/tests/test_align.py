import hashlib
import json
import sys
import types
import wave
from pathlib import Path

import pytest

from ultrastar_pipeline import align as align_modul, modellwahl, separate
from ultrastar_pipeline.align import (
    AlignmentFailed,
    LanguageUnsupported,
    align,
    dauer_oder_rueckfall,
    zeilen_zuordnen,
)
from ultrastar_pipeline.cache import atomic_write_bytes, stage_path
from ultrastar_pipeline.errors import ModelLoadFailed
from ultrastar_pipeline.notes import AlignedWord


@pytest.fixture(autouse=True)
def _anker_aligner(monkeypatch):
    """Most tests here are about the alignment in windows between anchors,
    which is no longer the default; a test of the global aligner sets it."""
    monkeypatch.setattr(modellwahl, "ALIGNER", "wav2vec2")


def w(text, i=0):
    """AlignedWord mit Platzhalter-Zeiten; line_index absichtlich falsch (99),
    damit ein Test wirklich prueft, dass zeilen_zuordnen ihn ueberschreibt."""
    return AlignedWord(text=text, start=float(i), end=float(i) + 0.5, confidence=0.9, line_index=99)


def test_exakte_zuordnung_ueber_mehrere_zeilen():
    lines = ["eins zwei", "drei", "vier fuenf sechs"]
    woerter = [w(t, i) for i, t in enumerate(["eins", "zwei", "drei", "vier", "fuenf", "sechs"])]
    ergebnis, abweichung = zeilen_zuordnen(woerter, lines)
    assert [e.line_index for e in ergebnis] == [0, 0, 1, 2, 2, 2]
    # Text und Zeitwerte bleiben unveraendert, nur line_index wird ersetzt.
    assert [e.text for e in ergebnis] == [e.text for e in woerter]
    assert abweichung == 0  # Anzahl stimmt genau ueberein


def test_ueberzaehlige_woerter_fallen_an_die_letzte_zeile():
    lines = ["eins", "zwei"]
    woerter = [w(t, i) for i, t in enumerate(["eins", "zwei", "extra1", "extra2"])]
    ergebnis, abweichung = zeilen_zuordnen(woerter, lines)
    assert [e.line_index for e in ergebnis] == [0, 1, 1, 1]
    assert abweichung == 2  # zwei Woerter mehr als die Zeilen erwarten liessen


def test_fehlende_woerter_lassen_spaetere_zeilen_leer():
    lines = ["eins", "zwei", "drei"]
    woerter = [w(t, i) for i, t in enumerate(["eins", "zwei"])]
    ergebnis, abweichung = zeilen_zuordnen(woerter, lines)
    # Nur zwei Woerter geliefert: die dritte Zeile bekommt nichts, statt dass
    # etwas erfunden wird.
    assert [e.line_index for e in ergebnis] == [0, 1]
    assert len(ergebnis) == 2
    assert abweichung == -1  # ein Wort weniger als die Zeilen erwarten liessen


def test_einzelne_zeile_bekommt_alle_woerter():
    lines = ["ein einziges wort hier"]
    woerter = [w(t, i) for i, t in enumerate(["ein", "einziges", "wort", "hier"])]
    ergebnis, abweichung = zeilen_zuordnen(woerter, lines)
    assert [e.line_index for e in ergebnis] == [0, 0, 0, 0]
    assert abweichung == 0


def test_leere_wortliste_ergibt_leere_liste():
    ergebnis, abweichung = zeilen_zuordnen([], ["eins", "zwei"])
    assert ergebnis == []
    assert abweichung == -2  # zwei erwartete Woerter, keines geliefert


def _cache_pfad(
    work_dir: Path, audio_hash: str, lines: list[str], anker: list, language: str = "de"
) -> Path:
    text_digest = hashlib.sha256("\n".join(lines).encode("utf8")).hexdigest()[:16]
    # Die Anker gehen in den Schluessel ein, wie in align() selbst - der
    # Digest muss deshalb genau demselben Verfahren folgen.
    anker_digest = hashlib.sha256(
        json.dumps(
            [None if a is None else [a.start, a.ende, a.score, a.quelle] for a in anker]
        ).encode("utf8")
    ).hexdigest()[:16]
    return stage_path(
        work_dir,
        audio_hash,
        "align",
        {
            "language": language,
            "lines": len(lines),
            "text": text_digest,
            "anker": anker_digest,
            "aligner": modellwahl.ALIGNER,
            "separate_stage_version": separate.STAGE_VERSION,
            "separate_model": separate.MODELL,
        },
        align_modul.STAGE_VERSION,
        ".json",
    )


def test_separate_versionswechsel_invalidiert_den_align_cache(tmp_path, monkeypatch):
    """separate.STAGE_VERSION geht in den align-Cache-Schluessel ein: eine
    geanderte Stimmtrennung darf keine Ausrichtung wiederverwenden, die noch
    auf dem alten Stem beruht. Nachweis: derselbe Cache-Inhalt ist nach dem
    Versionswechsel ein Treffer unter dem alten, aber ein Fehlschlag unter
    dem neuen Pfad.

    Der Fehlschlag wird an einem vorgeschalteten Platzhalter-whisperx
    abgelesen, der jeden Zugriff mitzaehlt. Vorher diente der Importfehler des
    echten Pakets als Beweis - das prueft die Umgebung statt des Caches und
    faellt in dem Moment um, in dem die Modelle wirklich installiert sind.
    """
    lines = ["eins"]
    anker = [None]
    ziel = _cache_pfad(tmp_path, "hashXYZ", lines, anker)
    atomic_write_bytes(
        ziel, json.dumps({"words": [], "warnungen": []}, ensure_ascii=False).encode("utf8")
    )

    zugriffe: list[str] = []

    def load_align_model(language_code: str, device: str):
        zugriffe.append(language_code)
        raise RuntimeError("Platzhalter: dieser Test laedt kein Modell")

    platzhalter = types.ModuleType("ultrastar_pipeline.modelBackend")
    platzhalter.load_align_model = load_align_model
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", platzhalter)

    # Vor dem Versionswechsel: Cache-Treffer, das Modell bleibt unberuehrt.
    assert align(Path("egal.wav"), lines, "de", tmp_path, "hashXYZ", "cpu", [], anker) == []
    assert zugriffe == []

    monkeypatch.setattr(separate, "STAGE_VERSION", "999")
    # Derselbe Cache-Inhalt liegt jetzt unter einem anderen Pfad -> Treffer
    # bleibt aus, der Aligner wird angefasst. Dass daraus ModelLoadFailed
    # wird, ist nur die Huelle des Platzhalter-Fehlers; entscheidend ist der
    # gezaehlte Zugriff.
    with pytest.raises(ModelLoadFailed):
        align(Path("egal.wav"), lines, "de", tmp_path, "hashXYZ", "cpu", [], anker)
    assert zugriffe == ["de"]


def test_anderer_aligner_invalidiert_den_align_cache(tmp_path, monkeypatch):
    """Die Aligner-Identitaet gehoert in den Schluessel, sonst liefert ein
    Vergleichslauf mit einem anderen Aligner still die Zeiten des alten -
    und der A/B-Vergleich zeigt "kein Unterschied", wo keiner gemessen wurde.
    Gleicher Nachweis wie beim Versionswechsel, nur ueber modellwahl.ALIGNER.
    """
    lines = ["eins"]
    anker_liste = [None]
    ziel = _cache_pfad(tmp_path, "hashALG", lines, anker_liste)
    atomic_write_bytes(
        ziel, json.dumps({"words": [], "warnungen": []}, ensure_ascii=False).encode("utf8")
    )

    zugriffe: list[str] = []

    def load_align_model(language_code: str, device: str):
        zugriffe.append(language_code)
        raise RuntimeError("Platzhalter: dieser Test laedt kein Modell")

    platzhalter = types.ModuleType("ultrastar_pipeline.modelBackend")
    platzhalter.load_align_model = load_align_model
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", platzhalter)

    assert align(Path("egal.wav"), lines, "de", tmp_path, "hashALG", "cpu", [], anker_liste) == []
    assert zugriffe == []

    monkeypatch.setattr(modellwahl, "ALIGNER", "ein-anderer-aligner")
    with pytest.raises(ModelLoadFailed):
        align(Path("egal.wav"), lines, "de", tmp_path, "hashALG", "cpu", [], anker_liste)
    assert zugriffe == ["de"]


def _align_mit_ladefehler(tmp_path, monkeypatch, fehler: Exception, language: str = "de"):
    def load_align_model(language_code: str, device: str):
        raise fehler

    platzhalter = types.ModuleType("ultrastar_pipeline.modelBackend")
    platzhalter.load_align_model = load_align_model
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", platzhalter)
    return align(Path("egal.wav"), ["eins"], language, tmp_path, "hashLOAD", "cpu", [], [None])


def test_missing_default_align_model_is_language_unsupported(tmp_path, monkeypatch):
    with pytest.raises(LanguageUnsupported) as fehler:
        _align_mit_ladefehler(
            tmp_path, monkeypatch, ValueError("No default align-model for language: xx"), "xx"
        )
    assert fehler.value.language == "xx"
    assert fehler.value.stufe == "align"


def test_align_model_load_failure_names_the_cause(tmp_path, monkeypatch):
    with pytest.raises(ModelLoadFailed) as fehler:
        _align_mit_ladefehler(tmp_path, monkeypatch, OSError(28, "No space left on device"))
    assert fehler.value.stufe == "align"
    assert "No space left on device" in fehler.value.detail


def test_align_out_of_memory_is_reraised_untouched(tmp_path, monkeypatch):
    with pytest.raises(RuntimeError, match="out of memory"):
        _align_mit_ladefehler(tmp_path, monkeypatch, RuntimeError("CUDA out of memory"))
    with pytest.raises(MemoryError):
        _align_mit_ladefehler(tmp_path, monkeypatch, MemoryError())


def test_dauer_oder_rueckfall_liest_die_echte_wav_laenge(tmp_path):
    pfad = tmp_path / "clip.wav"
    with wave.open(str(pfad), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(100)
        w.writeframes(b"\x00\x00" * 250)  # 2.5 Sekunden bei 100 Hz
    assert dauer_oder_rueckfall(pfad, 999.0) == pytest.approx(2.5)


def test_dauer_oder_rueckfall_faellt_bei_unlesbarer_datei_auf_den_rueckfall_zurueck(tmp_path):
    pfad = tmp_path / "kaputt.wav"
    pfad.write_bytes(b"kein echtes wav")
    assert dauer_oder_rueckfall(pfad, 4.1) == 4.1


from ultrastar_pipeline.anchors import GemessenesWort
from ultrastar_pipeline.align import (
    WortZeit,
    silbengewicht,
    interpoliere,
    stille_grenzen,
    _ctc_tokens,
    _fasse_zusammen,
    _pruefe_fenster,
    richte_fenster_aus,
)


def test_silbengewicht_zaehlt_vokalgruppen():
    assert silbengewicht("und", "de") == 1
    assert silbengewicht("melodie", "de") == 3
    # Akzentfaltung: Umlaute bleiben Vokale (o-Umlaut -> o).
    # Unicode-Escape waehrt ASCII-Pflicht.
    assert silbengewicht("sch\u00f6n", "de") == 1


def test_silbengewicht_zaehlt_zahlen_wie_gesungen():
    # "20" hat keine Vokale und woege 1; gesungen wird "zwanzig" (2 Gruppen).
    assert silbengewicht("20", "de") == 2


def test_silbengewicht_ist_nie_null():
    assert silbengewicht("pst", "de") == 1


def test_interpoliere_verteilt_nach_silbengewicht():
    """Luecke zwischen zwei Messungen: "melodie" (3 Gruppen) bekommt dreimal
    so viel Zeit wie "und" (1 Gruppe), und vor dem naechsten gemessenen
    Wort bleibt eine Atempause."""
    anker = [
        GemessenesWort(0.0, 1.0, 0.5, "anchor"),
        None,
        None,
        GemessenesWort(9.0, 9.5, 0.5, "anchor"),
    ]
    zeiten = interpoliere(anker, ["start", "und", "melodie", "ende"], "de", 20.0)
    assert [z.quelle for z in zeiten] == ["anchor", "interpolated", "interpolated", "anchor"]
    dauer_und = zeiten[1].ende - zeiten[1].start
    dauer_melodie = zeiten[2].ende - zeiten[2].start
    assert dauer_melodie == pytest.approx(3 * dauer_und)
    assert zeiten[1].start == pytest.approx(1.0)
    # Atempause: das letzte interpolierte Wort endet vor der Messung bei 9.0.
    assert zeiten[2].ende < 9.0
    assert all(z.score == 0.0 for z in zeiten[1:3])


def test_interpoliere_kette_am_ende_bleibt_im_audio():
    """Ohne Deckel liefe die Kette hinter das Songende (im Vorbild gemessen:
    163 Woerter bis 207,6 s bei 199 s Audio) - Noten nach dem Ende sind
    objektiver Muell."""
    anker = [GemessenesWort(9.0, 9.4, 0.5, "anchor")] + [None] * 20
    woerter = ["a"] + ["lalala"] * 20
    zeiten = interpoliere(anker, woerter, "de", 10.0)
    assert zeiten[-1].ende <= 10.0 + 1e-9


def test_interpoliere_kette_am_anfang_endet_an_der_ersten_messung():
    anker = [None, None, GemessenesWort(5.0, 5.4, 0.5, "anchor")]
    zeiten = interpoliere(anker, ["eins", "zwei", "drei"], "de", 20.0)
    assert zeiten[1].ende == pytest.approx(5.0)
    assert zeiten[0].start >= 0.0
    assert zeiten[0].ende == pytest.approx(zeiten[1].start)


def test_interpoliere_ohne_jeden_anker_beginnt_bei_null():
    zeiten = interpoliere([None, None], ["eins", "zwei"], "de", 100.0)
    assert zeiten[0].start == 0.0
    assert all(z.quelle == "interpolated" for z in zeiten)


def test_stille_grenzen_trimmt_raender():
    import numpy as np

    abtastrate = 16000
    rahmen = int(abtastrate * 0.02)
    stille = np.zeros(rahmen * 10, dtype=np.float32)
    ton = np.full(rahmen * 5, 0.5, dtype=np.float32)
    audio = np.concatenate([stille, ton, stille])
    von, bis = stille_grenzen(audio, 0, len(audio))
    # Ein Rahmen Vorlauf bleibt: der Konsonantenansatz hat weniger Energie
    # als der Vokal, gehoert aber zum Wort.
    assert von == rahmen * 9
    assert bis <= rahmen * 16


def test_stille_grenzen_ohne_energie_bleibt_unveraendert():
    import numpy as np

    audio = np.zeros(16000, dtype=np.float32)
    assert stille_grenzen(audio, 100, 8000) == (100, 8000)


def test_ctc_tokens_schreiben_zahlen_aus_und_lassen_rest_stehen():
    assert _ctc_tokens("20", "de") == ["zwanzig"]
    assert _ctc_tokens("Haus,", "de") == ["Haus,"]


def test_fasse_zusammen_vereinigt_expandierte_tokens():
    roh = [
        {"word": "twenty", "start": 1.0, "end": 1.4, "score": 0.5},
        {"word": "one", "start": 1.5, "end": 1.8, "score": 0.3},
    ]
    ergebnis = _fasse_zusammen(roh, [0, 0], 1)
    assert ergebnis is not None
    assert ergebnis[0]["start"] == 1.0
    assert ergebnis[0]["end"] == 1.8
    assert ergebnis[0]["score"] == 0.3


def test_fasse_zusammen_meldet_fehlende_zeitstempel():
    roh = [{"word": "x", "start": None, "end": None}]
    assert _fasse_zusammen(roh, [0], 1) is None


def test_pruefe_fenster_akzeptiert_monotone_zeiten_im_fenster():
    roh = [
        {"word": "a", "start": 1.0, "end": 1.2, "score": 0.4},
        {"word": "b", "start": 1.3, "end": 1.6, "score": 0.2},
    ]
    assert _pruefe_fenster(roh, 0.9, 2.0) == [(1.0, 1.2, 0.4), (1.3, 1.6, 0.2)]


def test_pruefe_fenster_verwirft_woerter_vor_dem_fensterrand():
    """A result outside its window can overlap the neighbouring anchor."""
    knapp_davor = [{"word": "a", "start": 0.7, "end": 0.9, "score": 0.4}]
    assert _pruefe_fenster(knapp_davor, 1.0, 2.0) is None
    zu_frueh = [{"word": "a", "start": 0.4, "end": 0.6, "score": 0.4}]
    assert _pruefe_fenster(zu_frueh, 1.0, 2.0) is None


def test_pruefe_fenster_verwirft_ausbrecher_und_rueckwaertslauf():
    ausserhalb = [{"word": "a", "start": 5.0, "end": 5.2, "score": 0.4}]
    assert _pruefe_fenster(ausserhalb, 0.9, 2.0) is None
    rueckwaerts = [
        {"word": "a", "start": 1.5, "end": 1.7, "score": 0.4},
        {"word": "b", "start": 1.0, "end": 1.2, "score": 0.4},
    ]
    assert _pruefe_fenster(rueckwaerts, 0.9, 2.0) is None


def _vierpass_platzhalter(
    align_aufrufe: list, fenster_woerter: list[dict]
) -> types.ModuleType:
    """whisperx-Stub fuer den Vierpass-Weg: 30 s stilles Audio, ein
    vorgegebenes Fensterergebnis."""
    import numpy as np

    modul = types.ModuleType("ultrastar_pipeline.modelBackend")
    modul.load_align_model = lambda **k: ("modell", {"meta": True})
    modul.load_audio = lambda pfad: np.zeros(16000 * 30, dtype=np.float32)

    def align_fn(segmente, modell, metadaten, audio, device,
                 interpolate_method=None, return_char_alignments=False):
        align_aufrufe.append(segmente)
        return {"segments": [{"words": fenster_woerter}]}

    modul.align = align_fn
    return modul


def _drei_woerter_anker() -> list:
    return [
        GemessenesWort(1.0, 1.4, 0.5, "anchor"),
        None,
        GemessenesWort(9.0, 9.4, 0.5, "anchor"),
    ]


def test_align_misst_luecken_im_fenster_zwischen_den_nachbarn(tmp_path, monkeypatch):
    aufrufe: list = []
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter(
        aufrufe, [{"word": "zwei", "start": 4.0, "end": 4.5, "score": 0.2}]
    ))
    warnungen: list[str] = []
    woerter = align(
        Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashG", "cpu",
        warnungen, _drei_woerter_anker(),
    )
    assert [w.quelle for w in woerter] == ["anchor", "realign", "anchor"]
    assert woerter[1].start == 4.0 and woerter[1].confidence == 0.2
    assert warnungen == []
    # Das Fenster liegt zwischen Ende des Vorgaengers und Start des
    # Nachfolgers - nicht ueber der ganzen Spur.
    assert aufrufe[0][0]["start"] >= 1.4 - 1e-9
    assert aufrufe[0][0]["end"] <= 9.0 + 1e-9


def test_align_faellt_bei_ausbrechern_auf_interpolation_zurueck(tmp_path, monkeypatch):
    aufrufe: list = []
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter(
        aufrufe, [{"word": "zwei", "start": 25.0, "end": 25.5, "score": 0.9}]
    ))
    warnungen: list[str] = []
    woerter = align(
        Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashH", "cpu",
        warnungen, _drei_woerter_anker(),
    )
    assert woerter[1].quelle == "interpolated"
    assert woerter[1].confidence == 0.0
    assert 1.4 <= woerter[1].start <= 9.0
    assert len(warnungen) == 2 and "Wort" in warnungen[0]


def test_align_cache_traegt_quelle_und_warnungen(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter(
        [], [{"word": "zwei", "start": 25.0, "end": 25.5, "score": 0.9}]
    ))
    erste: list[str] = []
    align(Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashI", "cpu",
          erste, _drei_woerter_anker())

    kaputt = types.ModuleType("ultrastar_pipeline.modelBackend")  # jeder Zugriff waere ein Fehler
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", kaputt)
    zweite: list[str] = []
    woerter = align(Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashI",
                    "cpu", zweite, _drei_woerter_anker())
    assert [w.quelle for w in woerter] == ["anchor", "interpolated", "anchor"]
    assert zweite == erste and len(zweite) == 2


def test_geaenderte_anker_invalidieren_den_align_cache(tmp_path, monkeypatch):
    """Die Anker tragen den Einfluss von Transkript und LRC - ein
    geaenderter Anker darf nie eine alte Ausrichtung wiederverwenden."""
    aufrufe: list = []
    stub = _vierpass_platzhalter(aufrufe, [{"word": "zwei", "start": 4.0, "end": 4.5, "score": 0.2}])
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    align(Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashJ", "cpu",
          [], _drei_woerter_anker())
    andere = _drei_woerter_anker()
    andere[0] = GemessenesWort(2.0, 2.4, 0.5, "anchor")
    align(Path("egal.wav"), ["eins zwei drei"], "de", tmp_path, "hashJ", "cpu",
          [], andere)
    assert len(aufrufe) == 2


def test_anker_laenge_muss_zur_wortzahl_passen(tmp_path):
    with pytest.raises(AlignmentFailed):
        align(Path("egal.wav"), ["eins zwei"], "de", tmp_path, "hashK", "cpu",
              [], [None])


def test_song_ohne_anker_bekommt_ein_fenster_ueber_die_volle_spur(tmp_path, monkeypatch):
    aufrufe: list = []
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter(
        aufrufe,
        [
            {"word": "eins", "start": 0.5, "end": 1.0, "score": 0.3},
            {"word": "zwei", "start": 1.1, "end": 1.6, "score": 0.3},
        ],
    ))
    woerter = align(Path("egal.wav"), ["eins zwei"], "de", tmp_path, "hashL", "cpu",
                    [], [None, None])
    assert [w.quelle for w in woerter] == ["realign", "realign"]
    assert aufrufe[0][0]["start"] == 0.0
    assert aufrufe[0][0]["end"] == pytest.approx(30.0)


def test_rejected_anchor_reopens_window_and_preserves_repeated_word_occurrences(tmp_path, monkeypatch):
    calls = []
    stub = _vierpass_platzhalter(calls, [
        {"word": "la", "start": 1.0, "end": 1.5, "score": 0.5},
        {"word": "la", "start": 2.0, "end": 2.5, "score": 0.5},
        {"word": "la", "start": 3.0, "end": 3.5, "score": 0.5},
    ])
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    warnings = []
    result = align(Path("x.wav"), ["la la", "la"], "de", tmp_path, "repeated", "cpu",
                   warnings, [None, None, GemessenesWort(0, 0.2, .9, "anchor")])
    assert [(w.start, w.line_index, w.quelle) for w in result] == [
        (1, 0, "realign"), (2, 0, "realign"), (3, 1, "realign")]
    assert len(warnings) == 1 and "Wortanker" in warnings[0]
    assert calls[0][0]["end"] == 30


def test_same_token_count_with_wrong_text_does_not_become_measured(tmp_path, monkeypatch):
    stub = _vierpass_platzhalter([], [{"word": "wrong", "start": 4, "end": 4.5, "score": .9}])
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    result = align(Path("x.wav"), ["eins zwei drei"], "de", tmp_path, "wrong", "cpu",
                   [], _drei_woerter_anker())
    assert result[1].quelle == "interpolated" and result[1].confidence == 0


@pytest.mark.parametrize("error", [MemoryError(), RuntimeError("CUDA out of memory")])
def test_window_memory_failure_propagates(tmp_path, monkeypatch, error):
    stub = _vierpass_platzhalter([], [])
    def fail(*args, **kwargs):
        raise error
    stub.align = fail
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    with pytest.raises(type(error)):
        align(Path("x.wav"), ["eins zwei drei"], "de", tmp_path, "oom", "cpu",
              [], _drei_woerter_anker())
    assert not list(tmp_path.rglob("align-*.json"))


def test_long_unanchored_region_does_not_trigger_unbounded_ctc(tmp_path, monkeypatch):
    import numpy as np
    calls = []
    stub = _vierpass_platzhalter(calls, [])
    stub.load_audio = lambda path: np.zeros(16000 * 61, dtype=np.float32)
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    warnings = []
    result = align(Path("x.wav"), ["eins zwei"], "de", tmp_path, "long", "cpu", warnings, [None, None])
    assert calls == []
    assert all(w.quelle == "interpolated" and w.confidence == 0 for w in result)
    assert any("Unterteilung" in warning for warning in warnings)


def test_invalid_expanded_token_is_not_hidden_by_word_merging(tmp_path, monkeypatch):
    stub = _vierpass_platzhalter([], [
        {"word": "twenty", "start": 1.0, "end": 1.5},
        {"word": "one", "start": 1.4, "end": 1.8},
    ])
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    result = align(Path("x.wav"), ["21"], "en", tmp_path, "number", "cpu", [], [None])
    assert result[0].quelle == "interpolated"


def test_sparse_asr_does_not_pin_known_text_to_the_wrong_occurrence(tmp_path, monkeypatch):
    calls = []
    tokens = ["eins", "zwei", "drei", "vier", "fuenf"]
    stub = _vierpass_platzhalter(calls, [
        {"word": token, "start": i + 1, "end": i + 1.5, "score": .5}
        for i, token in enumerate(tokens)
    ])
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    evidence = [None, None, GemessenesWort(10, 10.5, .9, "anchor"), None, None]
    warnings = []
    result = align(Path("x.wav"), [" ".join(tokens)], "de", tmp_path, "sparse", "cpu", warnings, evidence)
    assert len(calls) == 1 and calls[0][0]["text"] == " ".join(tokens)
    assert all(w.quelle == "realign" for w in result)
    assert result[2].start == 3 and evidence[2].start == 10
    assert any("vollstaendig neu" in message for message in warnings)


def test_failed_direct_attempt_keeps_anchors_and_realigns_local_windows(tmp_path, monkeypatch):
    calls = []
    stub = _vierpass_platzhalter([], [])
    def measure(segments, *args, **kwargs):
        segment = segments[0]
        calls.append(segment)
        tokens = segment["text"].split()
        if len(tokens) == 5:
            return {"segments": [{"words": [{"word": "eins", "start": 1, "end": 2}]}]}
        return {"segments": [{"words": [
            {"word": token, "start": segment["start"] + i + .1,
             "end": segment["start"] + i + .6, "score": .5}
            for i, token in enumerate(tokens)
        ]}]}
    stub.align = measure
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", stub)
    result = align(Path("x.wav"), ["eins zwei drei vier fuenf"], "de", tmp_path, "retry", "cpu", [],
                   [None, None, GemessenesWort(10, 10.5, .9, "anchor"), None, None])
    assert [len(call["text"].split()) for call in calls] == [5, 2, 2]
    assert result[2].quelle == "anchor" and result[2].start == 10
    assert [w.quelle for w in result] == ["realign", "realign", "anchor", "realign", "realign"]


def test_word_limit_bounds_ctc_even_for_short_audio(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter(calls, []))
    result = align(Path("x.wav"), [" ".join(["la"] * 161)], "de", tmp_path, "dense", "cpu", [], [None] * 161)
    assert not calls and len(result) == 161
    assert all(w.quelle == "interpolated" for w in result)


# --- Recognition levers: character times (USC_SILBEN) and USC_ALIGN_MODELL ---


def _globaler_aufbau(monkeypatch, aufrufe: list) -> None:
    """The global aligner with a stubbed measurement: one word per text
    word, each with the start of its characters."""
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", _vierpass_platzhalter([], []))
    monkeypatch.setattr(modellwahl, "ALIGNER", align_modul.globalAlign.NAME)

    def richte_global_aus(wortteile, modell, metadaten, audio, device):
        aufrufe.append(wortteile)
        return [
            GemessenesWort(
                1.0 + 2 * i, 2.0 + 2 * i, 0.5, "realign",
                zeichen=tuple(1.0 + 2 * i + 0.1 * k for k in range(sum(len(t) for t in teile))),
            )
            for i, teile in enumerate(wortteile)
        ]

    monkeypatch.setattr(align_modul.globalAlign, "richte_global_aus", richte_global_aus)


def test_character_times_reach_the_words_and_survive_the_cache(tmp_path, monkeypatch):
    aufrufe: list = []
    _globaler_aufbau(monkeypatch, aufrufe)
    monkeypatch.setattr(modellwahl, "SILBEN", "ctc")
    erste = align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashZ", "cpu", [], [None, None])
    assert erste[0].zeichen_zeiten == pytest.approx([1.0, 1.1, 1.2, 1.3, 1.4])
    assert erste[1].zeichen_zeiten == pytest.approx([3.0, 3.1])
    assert isinstance(erste[0].zeichen_zeiten, list)

    zweite = align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashZ", "cpu", [], [None, None])
    assert len(aufrufe) == 1  # the second call was a cache hit
    assert zweite == erste


def test_a_text_the_global_aligner_cannot_place_falls_back_to_the_windows(tmp_path, monkeypatch):
    _globaler_aufbau(monkeypatch, [])

    def zu_viel_text(*_):
        raise ValueError("Liedtext ist laenger, als das Audio Zeit dafuer hat")

    monkeypatch.setattr(align_modul.globalAlign, "richte_global_aus", zu_viel_text)
    warnungen: list[str] = []
    woerter = align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashF", "cpu", warnungen, [None, None])
    assert [w.text for w in woerter] == ["Hallo", "du"]
    assert any("abschnittsweise ausgerichtet" in w for w in warnungen)


def test_a_spelled_out_number_has_no_character_times(tmp_path, monkeypatch):
    aufrufe: list = []
    _globaler_aufbau(monkeypatch, aufrufe)
    monkeypatch.setattr(modellwahl, "SILBEN", "ctc")
    woerter = align(Path("egal.wav"), ["Hallo 20"], "de", tmp_path, "hashN", "cpu", [], [None, None])
    assert aufrufe == [[["Hallo"], ["zwanzig"]]]
    assert woerter[0].zeichen_zeiten is not None
    assert woerter[1].zeichen_zeiten is None
    assert woerter[1].quelle == "realign"


def test_without_the_lever_words_and_cache_entry_are_what_they_were(tmp_path, monkeypatch):
    """The default must not change by a byte: no character times on the
    words, no new field in the cache file (an older sidecar reading the same
    cache builds AlignedWord(**entry) and would trip over it), same key."""
    aufrufe: list = []
    _globaler_aufbau(monkeypatch, aufrufe)
    woerter = align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashD", "cpu", [], [None, None])
    assert all(wort.zeichen_zeiten is None for wort in woerter)
    ziel = _cache_pfad(tmp_path, "hashD", ["Hallo du"], [None, None])
    gespeichert = json.loads(ziel.read_text(encoding="utf8"))
    assert [sorted(eintrag) for eintrag in gespeichert["words"]] == [
        ["confidence", "end", "line_index", "quelle", "start", "text"]
    ] * 2


def test_the_syllable_lever_has_its_own_cache_entry_for_the_global_aligner(tmp_path, monkeypatch):
    """A default entry has no character times. Reading it under USC_SILBEN=ctc
    would silently measure the equal split under the lever's name."""
    aufrufe: list = []
    _globaler_aufbau(monkeypatch, aufrufe)
    align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashS", "cpu", [], [None, None])
    monkeypatch.setattr(modellwahl, "SILBEN", "ctc")
    woerter = align(Path("egal.wav"), ["Hallo du"], "de", tmp_path, "hashS", "cpu", [], [None, None])
    assert len(aufrufe) == 2
    assert woerter[0].zeichen_zeiten is not None


def test_the_syllable_lever_does_not_touch_the_anchor_aligners_cache(tmp_path, monkeypatch):
    """The anchor aligner measures no characters: same result, same entry."""
    lines, anker = ["eins"], [None]
    atomic_write_bytes(
        _cache_pfad(tmp_path, "hashA", lines, anker),
        json.dumps({"words": [], "warnungen": []}).encode("utf8"),
    )
    monkeypatch.setattr(modellwahl, "SILBEN", "ctc")
    assert align(Path("egal.wav"), lines, "de", tmp_path, "hashA", "cpu", [], anker) == []


def test_another_align_model_invalidates_the_align_cache(tmp_path, monkeypatch):
    lines, anker = ["eins"], [None]
    atomic_write_bytes(
        _cache_pfad(tmp_path, "hashM", lines, anker),
        json.dumps({"words": [], "warnungen": []}).encode("utf8"),
    )
    geladen: list[dict] = []

    def load_align_model(**k):
        geladen.append(k)
        raise ValueError('The chosen align_model "gibts-nicht" could not be found in huggingface')

    platzhalter = types.ModuleType("ultrastar_pipeline.modelBackend")
    platzhalter.load_align_model = load_align_model
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", platzhalter)

    assert align(Path("egal.wav"), lines, "de", tmp_path, "hashM", "cpu", [], anker) == []
    monkeypatch.setattr(modellwahl, "ALIGN_MODELL", "gibts-nicht")
    # An unknown name is a load failure that names it, not an unsupported language.
    with pytest.raises(ModelLoadFailed, match="gibts-nicht"):
        align(Path("egal.wav"), lines, "de", tmp_path, "hashM", "cpu", [], anker)
    assert geladen == [{"language_code": "de", "device": "cpu", "model_name": "gibts-nicht"}]


def test_an_old_cache_entry_without_character_times_still_loads(tmp_path):
    lines, anker = ["eins"], [None]
    alt = {"text": "eins", "start": 1.0, "end": 1.5, "confidence": 0.4, "line_index": 0, "quelle": "realign"}
    atomic_write_bytes(
        _cache_pfad(tmp_path, "hashO", lines, anker),
        json.dumps({"words": [alt], "warnungen": []}).encode("utf8"),
    )
    (wort,) = align(Path("egal.wav"), lines, "de", tmp_path, "hashO", "cpu", [], anker)
    assert wort.zeichen_zeiten is None and wort.start == 1.0
