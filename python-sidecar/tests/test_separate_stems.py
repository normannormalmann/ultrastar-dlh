"""Tests for separate_stems: vocals plus instrumental, both cached.

The Demucs model, audio reader, apply_model and save_audio are faked so the
tests need no model weights, ffmpeg or audio files.
"""

from pathlib import Path

import pytest
import torch

from ultrastar_pipeline import modelle, separate as sep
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
    state = {"model_calls": 0, "saved": {}}

    def hole(name):
        state["model_calls"] += 1
        return FakeModel()

    class FakeAudioFile:
        def __init__(self, path):
            pass

        def read(self, **kwargs):
            return WAV.clone()

    def fake_apply(model, mix, device=None, progress=False):
        out = torch.stack([torch.full_like(mix[0], v) for v in LEVELS])
        return out[None]

    def fake_save(wav, path, samplerate, **kwargs):
        state["saved"][Path(path).name] = (wav.clone(), kwargs)
        Path(path).write_bytes(b"RIFF")

    monkeypatch.setattr(modelle, "hole_demucs", hole)
    monkeypatch.setattr("demucs.audio.AudioFile", FakeAudioFile)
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
    sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    assert fake["model_calls"] == 1


def test_fully_cached_skips_model(fake, tmp_path):
    sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    sep.separate_stems(tmp_path / "a.mp3", tmp_path, "h", "cpu")
    assert fake["model_calls"] == 1
