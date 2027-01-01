"""Smoke test for verarbeitung core - wiring verification."""

from pathlib import Path
from types import SimpleNamespace

import pytest

from ultrastar_pipeline.notes import AlignedWord
from ultrastar_pipeline.verarbeitung import Auftrag, verarbeite_auftrag


@pytest.mark.parametrize("conflicting", [False, True])
def test_verarbeite_auftrag_happy_path_smoke(tmp_path, monkeypatch, capsys, conflicting):
    """Smoke test that verarbeite_auftrag wiring works end-to-end.

    Catches import and basic call errors that fast tests miss because
    the full integration test is slow/deselected. Uses monkeypatch to stub
    expensive operations."""

    # Create minimal tmp files
    audio = tmp_path / "test.wav"
    audio.write_bytes(b"dummy audio")

    lyrics = tmp_path / "lyrics.txt"
    lyrics.write_text("Hallo Welt\nTest Text\n", encoding="utf8")

    out = tmp_path / "out.json"

    # Stub expensive operations at module level
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung._erkenne_bpm", lambda _: 120.0)
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.audio_fingerprint", lambda _: "hashX")

    # Stub separate_stems to return dummy files; the instrumental sits in a
    # cache dir like the real one, so it has to be copied next to the output.
    dummy_vocals = tmp_path / "vocals.wav"
    dummy_vocals.write_bytes(b"vocal")
    dummy_instrumental = tmp_path / "cache_stub" / "x.instrumental.wav"
    dummy_instrumental.parent.mkdir()
    dummy_instrumental.write_bytes(b"instrumental")
    monkeypatch.setattr(
        "ultrastar_pipeline.verarbeitung.separate_stems",
        lambda *_: (dummy_vocals, dummy_instrumental),
    )

    # Stub transcribe module with SimpleNamespace
    def stub_transcribe(*_):
        return []

    transcribe_stub = SimpleNamespace(transcribe=stub_transcribe)
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.transcribe", transcribe_stub)

    # Stub anchors
    def stub_berechne_anker(flat, _):
        return [None] * len(flat)

    anchors_stub = SimpleNamespace(
        berechne_anker=stub_berechne_anker,
        lese_lrc=lambda _: [],
        ordne_lrc_zeilen=lambda *_: [],
        finde_lrc_konflikte=lambda *_: [],
        entlarve_mit_lrc=lambda *_: 0,
        saee_lrc_anker=lambda *_: 0,
        MAX_LRC_KONFLIKT_QUOTE=0.5,
    )
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.anchors", anchors_stub)

    # Stub align to return one AlignedWord per text word
    def stub_align(*_):
        return [
            AlignedWord("Hallo", 2.0 if conflicting else 0.0, 2.5 if conflicting else 0.5, 0.8, 0, quelle="anchor"),
            AlignedWord("Welt", 0.5, 1.0, 0.8, 0, quelle="anchor"),
            AlignedWord("Test", 1.0, 1.5, 0.8, 0, quelle="anchor"),
            AlignedWord("Text", 1.5, 2.0, 0.8, 0, quelle="anchor"),
        ]

    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.align", stub_align)

    # Stub pitch tracking
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.track_pitch", lambda *_: [])

    # Stub duration
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.dauer_oder_rueckfall", lambda *_: 2.0)
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.dauer_sekunden", lambda _: 2.0)

    # Create auftrag and run
    auftrag = Auftrag(
        language="de",
        out=out,
        audio=audio,
        lyrics_file=lyrics,
        bpm=120.0,
        device="cpu",
        work_dir=tmp_path / "cache",
        synced_lyrics=None,
    )

    result = verarbeite_auftrag(auftrag)

    if conflicting:
        assert result == 1
        assert not out.exists()
        assert not (out.parent / "originalPitch.json").exists()
        message = capsys.readouterr().out
        assert '"kind":"alignment_failed"' in message
        assert "Zeitkonflikt" in message
        return

    # Verify success
    assert result == 0, "verarbeite_auftrag should return 0 on success"
    assert out.is_file(), "Output file should exist"

    # Verify JSON structure
    import json

    data = json.loads(out.read_text(encoding="utf8"))
    assert "schemaVersion" in data
    assert "notes" in data
    assert "sections" in data
    assert len(data["sections"]) > 0, "Should have sections"
    trace = json.loads((out.parent / "originalPitch.json").read_text(encoding="utf8"))
    assert trace == {"midiOffset": 60, "points": []}
    assert data["bpm"] == 1920
    assert data["meta"]["musicalBpm"] == 120
    assert all(n["pitchStatus"] == "missing" and n["confidence"] == 0 for n in data["notes"])
    assert all(n["timingConfidence"] == 0.8 for n in data["notes"])
    assert (out.parent / "vocals.wav").read_bytes() == dummy_vocals.read_bytes()
    assert (out.parent / "instrumental.wav").read_bytes() == b"instrumental"


def _auftrag_ohne_bpm(tmp_path: Path) -> Auftrag:
    audio = tmp_path / "audio.m4a"
    audio.write_bytes(b"not decodable by libsndfile")
    lyrics = tmp_path / "lyrics.txt"
    lyrics.write_text("Hallo Welt\n", encoding="utf8")
    return Auftrag(language="de", out=tmp_path / "out.json", audio=audio, lyrics_file=lyrics,
                   bpm=None, device="cpu", work_dir=tmp_path / "cache")


def test_erkenne_bpm_dekodiert_ueber_ffmpeg_statt_libsndfile(tmp_path, monkeypatch):
    """librosa 1.0 dropped the audioread fallback, so librosa.load fails on the
    downloaded AAC-in-M4A with LibsndfileError. Tempo detection must decode
    through the same ffmpeg boundary as the rest of the pipeline."""
    librosa = pytest.importorskip("librosa")
    import numpy as np

    from ultrastar_pipeline import verarbeitung

    sr = verarbeitung.BPM_SAMPLE_RATE
    klicks = np.zeros(sr * 12, dtype=np.float32)
    for start in range(0, klicks.size, sr // 2):  # one click every 0.5 s = 120 BPM
        klicks[start:start + 200] = 1.0
    aufrufe = []

    def stub_load_audio(path, sample_rate):
        aufrufe.append((path, sample_rate))
        return klicks

    def librosa_load_verboten(*_args, **_kwargs):
        raise AssertionError("librosa.load must not decode the source file")

    monkeypatch.setattr("ultrastar_pipeline.modelBackend.load_audio", stub_load_audio)
    monkeypatch.setattr(librosa, "load", librosa_load_verboten)

    bpm = verarbeitung._erkenne_bpm(tmp_path / "audio.m4a")

    assert aufrufe == [(str(tmp_path / "audio.m4a"), sr)]
    assert bpm == pytest.approx(120.0, rel=0.05)


def test_nicht_dekodierbares_audio_wird_verstaendlich_gemeldet(tmp_path, monkeypatch, capsys):
    import subprocess

    def ffmpeg_scheitert(path, sample_rate):
        raise subprocess.CalledProcessError(
            1, ["ffmpeg"], stderr=b"[mov] moov atom not found\naudio.m4a: Invalid data found\n"
        )

    monkeypatch.setattr("ultrastar_pipeline.modelBackend.load_audio", ffmpeg_scheitert)

    assert verarbeite_auftrag(_auftrag_ohne_bpm(tmp_path)) == 1

    ausgabe = capsys.readouterr().out
    assert '"kind":"audio_unreadable"' in ausgabe
    assert "Invalid data found" in ausgabe
    assert "pipeline_failed" not in ausgabe


def test_fehlendes_ffmpeg_wird_verstaendlich_gemeldet(tmp_path, monkeypatch, capsys):
    def kein_ffmpeg(path, sample_rate):
        raise FileNotFoundError("ffmpeg")

    monkeypatch.setattr("ultrastar_pipeline.modelBackend.load_audio", kein_ffmpeg)

    assert verarbeite_auftrag(_auftrag_ohne_bpm(tmp_path)) == 1

    ausgabe = capsys.readouterr().out
    assert '"kind":"audio_unreadable"' in ausgabe
    assert "ffmpeg" in ausgabe


def test_model_load_failure_is_reported_with_its_cause(tmp_path, monkeypatch, capsys):
    """A model that cannot be loaded is not an unsupported language."""
    from ultrastar_pipeline.errors import ModelLoadFailed

    def kein_modell(*_):
        raise ModelLoadFailed("transcribe", "OSError: DLL load failed while importing _ext")

    vocals = tmp_path / "vocals.wav"
    vocals.write_bytes(b"vocal")
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung._erkenne_bpm", lambda _: 120.0)
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.audio_fingerprint", lambda _: "hashX")
    monkeypatch.setattr("ultrastar_pipeline.verarbeitung.separate_stems", lambda *_: (vocals, vocals))
    monkeypatch.setattr(
        "ultrastar_pipeline.verarbeitung.transcribe", SimpleNamespace(transcribe=kein_modell)
    )

    assert verarbeite_auftrag(_auftrag_ohne_bpm(tmp_path)) == 1

    ausgabe = capsys.readouterr().out
    assert '"kind":"model_load_failed"' in ausgabe
    assert '"stufe":"transcribe"' in ausgabe
    assert "DLL load failed while importing _ext" in ausgabe
    assert "language_unsupported" not in ausgabe


# --- Recognition levers ------------------------------------------------------


# Key in meta.stageVersions, constant in modellwahl, default, a set value.
SCHALTER = [
    ("silben", "SILBEN", "gleich", "ctc"),
    ("pitch_rueckfall", "PITCH_RUECKFALL", "0", "1"),
    ("notenende", "NOTENENDE", "stimme", "wort"),
    ("onset", "ONSET", "fest", "stimme"),
    ("align_modell", "ALIGN_MODELL", "", "ein/modell"),
    ("melisma", "MELISMA", "0", "1"),
]


def test_every_lever_is_reported_in_the_stage_versions(monkeypatch):
    """Also at its default: a result says what it was made with."""
    from ultrastar_pipeline import modellwahl, verarbeitung

    versionen = verarbeitung._stage_versions()
    assert {s[0]: versionen[s[0]] for s in SCHALTER} == {s[0]: s[2] for s in SCHALTER}
    for _, name, _, wert in SCHALTER:
        monkeypatch.setattr(modellwahl, name, wert)
    versionen = verarbeitung._stage_versions()
    assert {s[0]: versionen[s[0]] for s in SCHALTER} == {s[0]: s[3] for s in SCHALTER}


def _lauf_mit_stubs(tmp_path, monkeypatch, verlauf, getrennt: list | None = None):
    """verarbeite_auftrag with every model stage stubbed: two words, the
    given pitch track. Returns (exit code, parsed song_data or None)."""
    import json

    audio = tmp_path / "a.wav"
    audio.write_bytes(b"x")
    lyrics = tmp_path / "l.txt"
    lyrics.write_text("ah oh\n", encoding="utf8")
    vocals = tmp_path / "vocals.wav"
    vocals.write_bytes(b"v")
    begleitung = tmp_path / "stub" / "i.wav"
    begleitung.parent.mkdir()
    begleitung.write_bytes(b"i")

    def separate(*_):
        if getrennt is not None:
            getrennt.append(1)
        return vocals, begleitung

    basis = "ultrastar_pipeline.verarbeitung."
    monkeypatch.setattr(basis + "audio_fingerprint", lambda _: "h")
    monkeypatch.setattr(basis + "separate_stems", separate)
    monkeypatch.setattr(basis + "transcribe", SimpleNamespace(transcribe=lambda *_: []))
    monkeypatch.setattr(basis + "anchors", SimpleNamespace(berechne_anker=lambda flach, _: [None] * len(flach)))
    monkeypatch.setattr(basis + "align", lambda *_: [
        AlignedWord("ah", 1.0, 1.5, 0.8, 0), AlignedWord("oh", 2.0, 2.5, 0.8, 0),
    ])
    monkeypatch.setattr(basis + "track_pitch", lambda *_: verlauf)
    monkeypatch.setattr(basis + "dauer_oder_rueckfall", lambda *_: 3.0)
    out = tmp_path / "out" / "song_data.json"
    code = verarbeite_auftrag(Auftrag(language="de", out=out, audio=audio, lyrics_file=lyrics,
                                      bpm=120.0, device="cpu", work_dir=tmp_path / "cache"))
    return code, json.loads(out.read_text(encoding="utf8")) if out.is_file() else None


def test_estimated_pitches_are_counted_apart_from_missing_ones(tmp_path, monkeypatch):
    from ultrastar_pipeline import modellwahl
    from ultrastar_pipeline.notes import PitchPoint

    # "ah": weak evidence only. "oh": nothing at all.
    verlauf = [PitchPoint(i / 100, 62.0 if 100 <= i < 150 else 0.0, False,
                          0.7 if 100 <= i < 150 else 0.1, "x") for i in range(300)]
    monkeypatch.setattr(modellwahl, "PITCH_RUECKFALL", "1")
    code, daten = _lauf_mit_stubs(tmp_path, monkeypatch, verlauf)
    assert code == 0
    assert [n["pitchStatus"] for n in daten["notes"]] == ["estimated", "missing"]
    assert daten["notes"][0]["pitch"] == 2 and 0 < daten["notes"][0]["confidence"] < 0.5
    assert daten["meta"]["stageVersions"]["pitch_rueckfall"] == "1"
    warnungen = daten["meta"]["warnings"]
    assert any(w.startswith("1 von 2 Noten mit geschätzter Tonhöhe") for w in warnungen)
    assert any(w.startswith("1 von 2 Noten ohne gemessene Tonhöhe") for w in warnungen)


def test_without_the_fallback_nothing_is_estimated(tmp_path, monkeypatch):
    from ultrastar_pipeline.notes import PitchPoint

    verlauf = [PitchPoint(i / 100, 62.0, False, 0.7, "x") for i in range(300)]
    code, daten = _lauf_mit_stubs(tmp_path, monkeypatch, verlauf)
    assert code == 0
    assert [n["pitchStatus"] for n in daten["notes"]] == ["missing", "missing"]
    assert not any("geschätzter" in w for w in daten["meta"]["warnings"])


def test_a_mistyped_lever_fails_before_any_model_runs(tmp_path, monkeypatch, capsys):
    from ultrastar_pipeline import modellwahl

    monkeypatch.setattr(modellwahl, "SILBEN", "ctcc")
    getrennt: list = []
    code, daten = _lauf_mit_stubs(tmp_path, monkeypatch, [], getrennt)
    assert code == 1 and daten is None and getrennt == []
    meldung = capsys.readouterr().out
    assert '"kind":"pipeline_failed"' in meldung and "USC_SILBEN" in meldung
