"""Reading the source for the separation with the tools the app installs.

ffmpeg is real and the only program on PATH: the app does not install
ffprobe, and demucs' own reader needs it (issue #61).
"""

import os
import shutil
import subprocess
import sys

import pytest

from ultrastar_pipeline import modelBackend as backend
from ultrastar_pipeline.errors import AudioDecodeError

np = pytest.importorskip("numpy")
RATE = 44100
FFMPEG = shutil.which("ffmpeg")
needs_ffmpeg = pytest.mark.skipif(FFMPEG is None, reason="ffmpeg not on PATH")


@pytest.fixture
def only_ffmpeg(tmp_path, monkeypatch):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    if sys.platform == "win32":
        shutil.copy(FFMPEG, bin_dir / "ffmpeg.exe")
    else:
        (bin_dir / "ffmpeg").symlink_to(FFMPEG)
    monkeypatch.setenv("PATH", str(bin_dir))
    assert shutil.which("ffprobe") is None


def _source(path, channels, codec):
    """A second of tones at 440, 880, ... Hz, one per channel."""
    t = np.arange(RATE) / RATE
    pcm = np.stack([0.1 * (c + 1) * np.sin(2 * np.pi * 440 * (c + 1) * t) for c in range(channels)])
    subprocess.run(
        [FFMPEG, "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", str(channels),
         "-i", "-", "-c:a", codec, str(path)],
        input=pcm.T.astype("<f4").tobytes(), check=True,
    )
    return pcm


@needs_ffmpeg
@pytest.mark.parametrize("channels", [1, 2, 6])
def test_keeps_the_level_and_the_first_channels(tmp_path, only_ffmpeg, channels):
    src = tmp_path / "a.wav"
    pcm = _source(src, channels, "pcm_f32le")
    wav = backend.load_audio_channels(str(src), RATE, 2)
    assert wav.dtype == np.float32 and wav.shape == (2, RATE)
    # Mono at full level on both sides, surround cut to its front channels.
    expected = np.repeat(pcm, 2, axis=0) if channels == 1 else pcm[:2]
    assert np.allclose(wav, expected, atol=1e-6)


@needs_ffmpeg
def test_reads_and_resamples_what_yt_dlp_delivers(tmp_path, only_ffmpeg):
    src = tmp_path / "a.m4a"
    _source(src, 2, "aac")
    wav = backend.load_audio_channels(str(src), 48000, 2)
    assert wav.shape[0] == 2
    assert wav.shape[1] == pytest.approx(48000, abs=3000)
    assert np.abs(wav).max() > 0.05


@needs_ffmpeg
def test_a_broken_file_is_named_as_such(tmp_path, only_ffmpeg):
    src = tmp_path / "a.m4a"
    src.write_bytes(b"not audio")
    with pytest.raises(AudioDecodeError, match="nicht dekodieren"):
        backend.load_audio_channels(str(src), RATE, 2)


def test_missing_ffmpeg_is_named(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    if os.name == "nt" and shutil.which("ffmpeg"):
        pytest.skip("ffmpeg next to the interpreter")
    with pytest.raises(AudioDecodeError, match="ffmpeg wurde nicht gefunden"):
        backend.load_audio_channels("a.m4a", RATE, 2)
