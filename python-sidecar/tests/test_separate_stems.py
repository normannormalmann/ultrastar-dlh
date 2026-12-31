"""Tests for separate_stems: vocals plus instrumental, both cached.

The Demucs model, audio reader, apply_model and save_audio are faked so the
tests need no model weights, ffmpeg or audio files.
"""

from pathlib import Path

import pytest

# The fast CI job runs without the model stack; these tests fake Demucs but
# still need torch tensors and the demucs modules they patch.
torch = pytest.importorskip("torch")
pytest.importorskip("demucs")

from ultrastar_pipeline import modelBackend, modelle, separate as sep
from ultrastar_pipeline.cache import stage_path

SOURCES = ["drums", "bass", "other", "vocals"]
LEVELS = [1.0, 2.0, 3.0, 10.0]  # in the model's normalized space
N = 1000
# Non-zero mean and non-unit std so a wrong denormalisation is detectable.
WAV = torch.where(torch.arange(N) % 2 == 0, 1.5, -0.5).repeat(2, 1)


class FakeModel:
    samplerate = 44100
    audio_channels = 2
    sources = SOURCES

    def to(self, device):
        return self

    def eval(self):
        return self


@pytest.fixture
def fake(monkeypatch):
    state = {"model_calls": 0, "saved": {}, "models": [], "apply_kwargs": []}

    def hole(name):
        state["model_calls"] += 1
        state["models"].append(name)
        return FakeModel()

    def fake_load(path, sample_rate, channels):
        assert (sample_rate, channels) == (44100, 2)
        return WAV.numpy().copy()

    def fake_apply(model, mix, device=None, progress=False, **kwargs):
        state["apply_kwargs"].append(kwargs)
        out = torch.stack([torch.full_like(mix[0], v) for v in LEVELS])
        return out[None]

    def fake_save(wav, path, samplerate, **kwargs):
        state["saved"][Path(path).name] = (wav.clone(), kwargs)
        Path(path).write_bytes(b"RIFF")

    monkeypatch.setattr(modelle, "hole_demucs", hole)
    monkeypatch.setattr(modelBackend, "load_audio_channels", fake_load)
    monkeypatch.setattr("demucs.apply.apply_model", fake_apply)
    monkeypatch.setattr("demucs.audio.save_audio", fake_save)
    return state


def _stats():
    ref = WAV.mean(0)
    return ref.mean().item(), ref.std().item()


def test_instrumental_is_sum_of_non_vocal_sources(fake, tmp_path):
    vocals, instrumental = sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    mean, std = _stats()
    voc, voc_kwargs = fake["saved"][vocals.name.replace(".wav", ".roh.wav")]
    inst, inst_kwargs = fake["saved"][instrumental.name.replace(".wav", ".roh.wav")]
    assert torch.allclose(voc, torch.full_like(voc, 10 * std + mean), atol=1e-4)
    assert torch.allclose(inst, torch.full_like(inst, 6 * std + mean), atol=1e-4)
    # Float WAV for the instrumental (no rescale); vocals save is unchanged.
    assert inst_kwargs == {"clip": "none", "as_float": True}
    assert voc_kwargs == {}
    assert vocals.is_file() and instrumental.is_file()
    assert instrumental.name == vocals.name.replace(".wav", ".instrumental.wav")


def test_vocals_cache_key_unchanged(fake, tmp_path):
    expected = stage_path(tmp_path, "h", "separate", {"model": sep.MODELL}, sep.STAGE_VERSION, ".wav")
    assert sep.separate(tmp_path / "a.mp3", tmp_path, "h", "cpu") == expected


def test_missing_instrumental_triggers_reseparation(fake, tmp_path):
    vocals = stage_path(tmp_path, "h", "separate", {"model": sep.MODELL}, sep.STAGE_VERSION, ".wav")
    vocals.parent.mkdir(parents=True, exist_ok=True)
    vocals.write_bytes(b"RIFF")
    _, instrumental = sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    assert fake["model_calls"] == 1
    assert instrumental.is_file()


def test_existing_vocals_cache_is_kept_untouched(fake, tmp_path):
    # The vocals cache feeds the regression gate: a re-separation for the
    # missing instrumental must not replace it (Demucs is not deterministic).
    vocals = stage_path(tmp_path, "h", "separate", {"model": sep.MODELL}, sep.STAGE_VERSION, ".wav")
    vocals.parent.mkdir(parents=True, exist_ok=True)
    original = b"RIFF-cached-vocals"
    vocals.write_bytes(original)
    got_vocals, instrumental = sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    assert got_vocals == vocals
    assert vocals.read_bytes() == original
    assert instrumental.is_file()
    assert vocals.name.replace(".wav", ".roh.wav") not in fake["saved"]


def test_fully_cached_skips_model(fake, tmp_path):
    sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    assert fake["model_calls"] == 1


def test_quality_settings_use_their_own_cache_entry(fake, tmp_path):
    # The stem export asks for a better model and shifts; the pipeline's
    # vocals cache (default model, no shifts) must stay a separate entry.
    vocals, _ = sep.separate_stems(
        tmp_path / "a.mp3", tmp_path, "h", "cpu", model="htdemucs_ft", shifts=2
    )
    assert fake["models"] == ["htdemucs_ft"]
    assert fake["apply_kwargs"][-1].get("shifts") == 2
    assert vocals == stage_path(
        tmp_path, "h", "separate", {"model": "htdemucs_ft", "shifts": 2}, sep.STAGE_VERSION, ".wav"
    )
    default = stage_path(tmp_path, "h", "separate", {"model": sep.MODELL}, sep.STAGE_VERSION, ".wav")
    assert vocals != default and not default.exists()
