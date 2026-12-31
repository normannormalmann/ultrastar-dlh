import sys
import types

import pytest

from ultrastar_pipeline import modelle


def _whisperx_zaehler(monkeypatch, ladungen: list[str]) -> None:
    modul = types.ModuleType("ultrastar_pipeline.modelBackend")
    modul.load_model = lambda name, device, compute_type, language: ladungen.append(
        f"asr:{name}:{device}:{language}"
    ) or object()
    modul.load_align_model = lambda language_code, device: ladungen.append(
        f"align:{language_code}:{device}"
    ) or (object(), {})
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", modul)


def test_asr_wird_je_schluessel_nur_einmal_geladen(monkeypatch):
    ladungen: list[str] = []
    _whisperx_zaehler(monkeypatch, ladungen)
    a = modelle.hole_asr("large-v2", "cpu", "de")
    b = modelle.hole_asr("large-v2", "cpu", "de")
    assert a is b
    assert ladungen == ["asr:large-v2:cpu:de"]


def test_verschiedene_schluessel_laden_getrennt(monkeypatch):
    ladungen: list[str] = []
    _whisperx_zaehler(monkeypatch, ladungen)
    modelle.hole_asr("large-v2", "cpu", "de")
    modelle.hole_asr("large-v2", "cpu", "en")
    modelle.hole_align("de", "cpu")
    modelle.hole_align("de", "cpu")
    assert ladungen == ["asr:large-v2:cpu:de", "asr:large-v2:cpu:en", "align:de:cpu"]


def test_demucs_und_swiftf0_cachen(monkeypatch):
    demucs_ladungen: list[str] = []
    demucs_pretrained = types.ModuleType("demucs.pretrained")
    demucs_pretrained.get_model = lambda name: demucs_ladungen.append(name) or object()
    monkeypatch.setitem(sys.modules, "demucs", types.ModuleType("demucs"))
    monkeypatch.setitem(sys.modules, "demucs.pretrained", demucs_pretrained)
    swift_ladungen: list[int] = []
    swift = types.ModuleType("swift_f0")
    swift.SwiftF0 = lambda: swift_ladungen.append(1) or object()
    monkeypatch.setitem(sys.modules, "swift_f0", swift)

    assert modelle.hole_demucs("htdemucs") is modelle.hole_demucs("htdemucs")
    assert modelle.hole_swiftf0() is modelle.hole_swiftf0()
    assert demucs_ladungen == ["htdemucs"]
    assert swift_ladungen == [1]


def test_align_model_override_is_passed_on_and_cached_by_name(monkeypatch):
    """USC_ALIGN_MODELL: the name reaches the loader, and a model loaded
    under one name never answers for another (a worker serves many jobs)."""
    from ultrastar_pipeline import modellwahl

    ladungen: list[str] = []
    modul = types.ModuleType("ultrastar_pipeline.modelBackend")
    modul.load_align_model = lambda language_code, device, model_name=None: ladungen.append(
        f"align:{language_code}:{device}:{model_name}"
    ) or (object(), {})
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", modul)

    standard = modelle.hole_align("en", "cpu")
    monkeypatch.setattr(modellwahl, "ALIGN_MODELL", "WAV2VEC2_ASR_LARGE_LV60K_960H")
    gross = modelle.hole_align("en", "cpu")
    assert modelle.hole_align("en", "cpu") is gross
    monkeypatch.setattr(modellwahl, "ALIGN_MODELL", "")
    assert modelle.hole_align("en", "cpu") is standard
    assert gross is not standard
    assert ladungen == ["align:en:cpu:None", "align:en:cpu:WAV2VEC2_ASR_LARGE_LV60K_960H"]


def test_without_an_override_the_loader_is_called_as_before(monkeypatch):
    """The default call carries no model_name at all."""
    aufrufe: list[dict] = []
    modul = types.ModuleType("ultrastar_pipeline.modelBackend")
    modul.load_align_model = lambda **k: aufrufe.append(k) or (object(), {})
    monkeypatch.setitem(sys.modules, "ultrastar_pipeline.modelBackend", modul)
    modelle.hole_align("de", "cpu")
    assert aufrufe == [{"language_code": "de", "device": "cpu"}]
