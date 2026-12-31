import json
import sys
import types
from pathlib import Path

import pytest

import ultrastar_pipeline.__main__ as haupt
from ultrastar_pipeline import syllables as silben_modul
from ultrastar_pipeline.progress import ERROR_PREFIX, PROGRESS_PREFIX


def _stub_module(name: str, **attrs) -> types.ModuleType:
    modul = types.ModuleType(name)
    for k, v in attrs.items():
        setattr(modul, k, v)
    return modul


@pytest.fixture
def pyphen_stub(monkeypatch):
    """Ersatz fuer pyphen: has_dictionary soll echt laufen, aber gegen einen
    kontrollierten Stub statt gegen das echte Woerterbuch. syllables.py bindet
    den Namen `pyphen` beim eigenen Modul-Import einmal an sich selbst, darum
    reicht ein sys.modules-Eintrag allein nicht - das Modulattribut muss
    ebenfalls ersetzt werden. _woerterbuch ist lru_cache-gecacht und wird vor
    und nach dem Test geleert, damit kein anderer Test (z.B. test_syllables.py)
    einen gestubbten Eintrag zu sehen bekommt."""
    geladen: list[str] = []
    woerterbuch_attrappe = object()
    fake_pyphen = _stub_module(
        "pyphen",
        language_fallback=lambda lang: lang,
        Pyphen=lambda lang: geladen.append(f"pyphen:{lang}") or woerterbuch_attrappe,
    )
    monkeypatch.setitem(sys.modules, "pyphen", fake_pyphen)
    monkeypatch.setattr(silben_modul, "pyphen", fake_pyphen)
    silben_modul._woerterbuch.cache_clear()
    yield geladen
    silben_modul._woerterbuch.cache_clear()


def _installiere_modell_stubs(monkeypatch, geladen: list[str]) -> None:
    """Alle vier Modellquellen als Platzhalter, die nur mitzaehlen."""
    monkeypatch.setitem(
        sys.modules, "torch",
        _stub_module("torch", cuda=_stub_module("cuda", is_available=lambda: False)),
    )
    demucs_pretrained = _stub_module(
        "demucs.pretrained", get_model=lambda name: geladen.append(f"demucs:{name}")
    )
    monkeypatch.setitem(sys.modules, "demucs", _stub_module("demucs"))
    monkeypatch.setitem(sys.modules, "demucs.pretrained", demucs_pretrained)
    whisperx = _stub_module(
        "ultrastar_pipeline.modelBackend",
        load_model=lambda *a, **k: geladen.append("asr"),
        load_align_model=lambda **k: (geladen.append(f"align:{k['language_code']}"), ("m", {}))[1],
    )
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", whisperx)
    monkeypatch.setitem(
        sys.modules, "swift_f0",
        _stub_module("swift_f0", SwiftF0=lambda: geladen.append("pitch")),
    )


def test_preload_laedt_alle_vier_modellarten_und_schreibt_ergebnis(
    tmp_path, monkeypatch, capsys, pyphen_stub
):
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)
    out = tmp_path / "preload.json"

    rc = haupt.main(["--preload", "--language", "de", "--device", "cpu", "--out", str(out)])

    assert rc == 0
    assert "demucs:htdemucs" in geladen
    assert "asr" in geladen
    assert "align:de" in geladen
    assert "pitch" in geladen
    assert "pyphen:de" in pyphen_stub
    daten = json.loads(out.read_text(encoding="utf8"))
    assert daten["device"] == "cpu"
    assert daten["modelle"]["demucs"] == "htdemucs"
    assert daten["silben"] is True
    stufen = [
        json.loads(z[len(PROGRESS_PREFIX):])["stage"]
        for z in capsys.readouterr().out.splitlines()
        if z.startswith(PROGRESS_PREFIX)
    ]
    for stufe in ("preload:demucs", "preload:asr", "preload:align", "preload:pitch", "preload:silben"):
        assert stufe in stufen


def test_preload_fehlende_sprache_meldet_language_unsupported(tmp_path, monkeypatch, capsys):
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)

    def kein_align(**k):
        raise ValueError(f"No default align-model for language: {k['language_code']}")

    sys.modules["ultrastar_pipeline.modelBackend"].load_align_model = kein_align

    rc = haupt.main(["--preload", "--language", "xx", "--device", "cpu",
                     "--out", str(tmp_path / "p.json")])
    assert rc == 1
    assert _fehler(capsys) == {"kind": "language_unsupported", "language": "xx", "stufe": "align"}


def _fehler(capsys) -> dict:
    """The single @@ERROR line of a run, parsed."""
    zeilen = [z for z in capsys.readouterr().out.splitlines() if z.startswith(ERROR_PREFIX)]
    assert len(zeilen) == 1
    return json.loads(zeilen[0][len(ERROR_PREFIX):])


def test_preload_unreachable_model_host_reports_model_load_failed(tmp_path, monkeypatch, capsys):
    """thirdParty/alignment.py hides every HuggingFace failure behind a
    "could not be found" ValueError; the real cause must survive."""
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)

    def kein_netz(**k):
        try:
            raise ConnectionError("HTTPSConnectionPool(host='huggingface.co', port=443): Read timed out.")
        except Exception:
            raise ValueError(
                'The chosen align_model "x/y" could not be found in huggingface '
                "(https://huggingface.co/models) or torchaudio"
            )

    sys.modules["ultrastar_pipeline.modelBackend"].load_align_model = kein_netz

    rc = haupt.main(["--preload", "--language", "de", "--device", "cpu",
                     "--out", str(tmp_path / "p.json")])
    assert rc == 1
    fehler = _fehler(capsys)
    assert fehler["kind"] == "model_load_failed"
    assert fehler["stufe"] == "align"
    assert "could not be found in huggingface" in fehler["detail"]
    assert "ConnectionError" in fehler["detail"]
    assert "timed out" in fehler["detail"]
    assert not (tmp_path / "p.json").exists()


def test_preload_missing_dll_reports_model_load_failed(tmp_path, monkeypatch, capsys):
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)

    def keine_dll(*a, **k):
        raise OSError("DLL load failed while importing _ext: Das angegebene Modul wurde nicht gefunden.")

    sys.modules["ultrastar_pipeline.modelBackend"].load_model = keine_dll

    rc = haupt.main(["--preload", "--language", "de", "--device", "cpu",
                     "--out", str(tmp_path / "p.json")])
    assert rc == 1
    fehler = _fehler(capsys)
    assert fehler["kind"] == "model_load_failed"
    assert fehler["stufe"] == "transcribe"
    assert "OSError: DLL load failed while importing _ext" in fehler["detail"]


def test_preload_out_of_memory_stays_a_device_error(tmp_path, monkeypatch, capsys):
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)

    def voll(*a, **k):
        raise RuntimeError("CUDA out of memory")

    sys.modules["ultrastar_pipeline.modelBackend"].load_model = voll

    rc = haupt.main(["--preload", "--language", "de", "--device", "cpu",
                     "--out", str(tmp_path / "p.json")])
    assert rc == 1
    assert _fehler(capsys)["kind"] == "device_error"


def test_ohne_preload_bleiben_audio_und_lyrics_pflicht(tmp_path, capsys):
    rc = haupt.main(["--language", "de", "--out", str(tmp_path / "o.json")])
    assert rc == 1
    assert "audio_unreadable" in capsys.readouterr().out


def test_preload_fehlendes_pyphen_meldet_env_missing(tmp_path, monkeypatch, capsys):
    """sys.modules[name] = None reproduziert genau das reale Verhalten eines
    fehlenden Pakets: die Importmaschinerie wirft ModuleNotFoundError mit
    gesetztem .name, ohne dass pyphen tatsaechlich deinstalliert sein muss."""
    geladen: list[str] = []
    _installiere_modell_stubs(monkeypatch, geladen)
    monkeypatch.setitem(sys.modules, "pyphen", None)

    rc = haupt.main(["--preload", "--language", "de", "--device", "cpu",
                     "--out", str(tmp_path / "p.json")])

    assert rc == 1
    ausgabe = capsys.readouterr().out
    assert "env_missing" in ausgabe
    assert "pyphen" in ausgabe
