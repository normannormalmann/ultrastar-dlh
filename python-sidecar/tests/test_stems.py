"""Tests for the stems worker job: separate once, write two OGG files.

separate_stems is stubbed with short generated WAVs; ffmpeg is real.
"""

import io
import json
import shutil
import subprocess
import wave
from pathlib import Path

import pytest

import ultrastar_pipeline.stems as stems
import ultrastar_pipeline.worker as worker
from ultrastar_pipeline.worker import JOB_PREFIX

# Only ffmpeg: the managed tools ship no ffprobe, so neither code nor tests
# may rely on it.
needs_ffmpeg = pytest.mark.skipif(
    shutil.which("ffmpeg") is None, reason="ffmpeg not on PATH"
)


def _write_wav(path: Path, rate: int) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x10\x00\xf0\xff" * (rate // 2))


def _banner(path: Path) -> str:
    """ffmpeg's input banner for path (it exits non-zero without an output)."""
    out = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-i", str(path)], capture_output=True
    )
    return out.stderr.decode("utf8", errors="replace")


def _is_encode(cmd) -> bool:
    return cmd[0] == "ffmpeg" and "libvorbis" in cmd


@pytest.fixture
def stub_separation(monkeypatch, tmp_path):
    calls = []

    def fake(audio, work_dir, audio_hash, device, **kwargs):
        calls.append(kwargs)
        v, i = tmp_path / "v.wav", tmp_path / "i.wav"
        _write_wav(v, 44100)
        _write_wav(i, 44100)
        return v, i

    monkeypatch.setattr(stems, "separate_stems", fake)
    return calls


@needs_ffmpeg
def test_export_writes_two_ogg_files_at_source_rate(stub_separation, tmp_path):
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)
    out = tmp_path / "out"
    out.mkdir()
    rc = stems.export_stems(src, out, "v.ogg", "i.ogg", tmp_path / "work", "cpu")
    assert rc == 0
    for name in ("v.ogg", "i.ogg"):
        assert (out / name).is_file()
        banner = _banner(out / name)
        assert "Audio: vorbis" in banner
        assert stems._source_rate(out / name) == "44100"
    assert not list(out.glob("*.part.ogg"))


def test_failure_leaves_no_part_files(stub_separation, tmp_path, monkeypatch, capsys):
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)
    out = tmp_path / "out"
    out.mkdir()
    real_run = subprocess.run

    def fake_run(cmd, *a, **kw):
        if _is_encode(cmd):
            Path(cmd[-1]).write_bytes(b"partial")
            raise subprocess.CalledProcessError(1, cmd, stderr=b"x\nBoom happened\n")
        banner = b"  Stream #0:0: Audio: pcm_s16le, 44100 Hz, mono, s16\n"
        return subprocess.CompletedProcess(cmd, 1, stdout=b"", stderr=banner)

    monkeypatch.setattr(stems.subprocess, "run", fake_run)
    rc = stems.export_stems(src, out, "v.ogg", "i.ogg", tmp_path / "work", "cpu")
    assert rc == 1
    err = [l for l in capsys.readouterr().out.splitlines() if l.startswith("@@ERROR")]
    payload = json.loads(err[0][len("@@ERROR "):])
    assert payload["kind"] == "audio_unreadable"
    assert "Boom happened" in payload["detail"]
    assert not list(out.glob("*.part.ogg"))
    assert not (out / "v.ogg").exists()


def test_worker_dispatches_stems_kind(monkeypatch, capsys):
    calls = {"stems": [], "pipeline": []}
    monkeypatch.setattr(
        worker, "export_stems", lambda *a: calls["stems"].append(a) or 0
    )
    monkeypatch.setattr(
        worker, "verarbeite_auftrag", lambda a: calls["pipeline"].append(a) or 0
    )
    lines = [
        {"id": "s1", "kind": "stems", "audio": "a.mp3", "outDir": "o",
         "vocalsName": "v.ogg", "instrumentalName": "i.ogg",
         "workDir": "w", "device": "cpu"},
        {"id": "p1", "audio": "a.wav", "language": "de", "out": "o.json"},
    ]
    worker.run_worker(io.StringIO("\n".join(json.dumps(l) for l in lines) + "\n"))
    jobs = [
        json.loads(z[len(JOB_PREFIX):])
        for z in capsys.readouterr().out.splitlines()
        if z.startswith(JOB_PREFIX)
    ]
    assert len(calls["stems"]) == 1 and len(calls["pipeline"]) == 1
    assert jobs == [{"id": "s1", "ok": True}, {"id": "p1", "ok": True}]
    assert calls["stems"][0] == (
        Path("a.mp3"), Path("o"), "v.ogg", "i.ogg", Path("w"), "cpu"
    )


@needs_ffmpeg
def test_second_encode_failure_leaves_no_final_or_part_files(
    stub_separation, tmp_path, monkeypatch, capsys
):
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)
    out = tmp_path / "out"
    out.mkdir()
    real_run = subprocess.run
    encodes = []

    def fake_run(cmd, *a, **kw):
        if _is_encode(cmd):
            encodes.append(cmd)
            if len(encodes) == 2:
                Path(cmd[-1]).write_bytes(b"partial")
                raise subprocess.CalledProcessError(1, cmd, stderr=b"second failed\n")
        return real_run(cmd, *a, **kw)

    monkeypatch.setattr(stems.subprocess, "run", fake_run)
    rc = stems.export_stems(src, out, "v.ogg", "i.ogg", tmp_path / "work", "cpu")
    assert rc == 1
    assert len(encodes) == 2
    assert not list(out.glob("*.ogg"))
    assert "audio_unreadable" in capsys.readouterr().out


def _fake_banner(monkeypatch, banner: str) -> list:
    """Fakes ffmpeg's input probe: banner on stderr, non-zero exit by design."""
    calls = []

    def fake_run(cmd, *a, **kw):
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 1, stdout=b"", stderr=banner.encode("utf8"))

    monkeypatch.setattr(stems.subprocess, "run", fake_run)
    return calls


def test_source_rate_reads_ffmpeg_banner_past_a_video_stream(monkeypatch, tmp_path):
    calls = _fake_banner(monkeypatch, "\n".join([
        "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'video.mp4':",
        "  Stream #0:0[0x1](und): Video: h264 (High), yuv420p, 1920x1080, 30000 Hz, 25 fps",
        "  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp",
        "At least one output file must be specified",
    ]))
    assert stems._source_rate(tmp_path / "video.mp4") == "48000"
    assert calls[0][0] == "ffmpeg"
    assert not any("ffprobe" in str(part) for cmd in calls for part in cmd)


def test_source_without_audio_stream_is_audio_unreadable(
    stub_separation, tmp_path, monkeypatch, capsys
):
    src = tmp_path / "silent.mp4"
    src.write_bytes(b"x")
    out = tmp_path / "out"
    out.mkdir()
    _fake_banner(monkeypatch, "  Stream #0:0: Video: h264, yuv420p, 25 fps\n")
    rc = stems.export_stems(src, out, "v.ogg", "i.ogg", tmp_path / "work", "cpu")
    assert rc == 1
    err = [l for l in capsys.readouterr().out.splitlines() if l.startswith("@@ERROR")]
    assert json.loads(err[0][len("@@ERROR "):])["kind"] == "audio_unreadable"
    assert not list(out.iterdir())


def test_missing_ffmpeg_for_the_probe_is_reported(stub_separation, tmp_path, monkeypatch, capsys):
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)

    def no_ffmpeg(cmd, *a, **kw):
        raise FileNotFoundError(cmd[0])

    monkeypatch.setattr(stems.subprocess, "run", no_ffmpeg)
    rc = stems.export_stems(src, tmp_path / "out", "v.ogg", "i.ogg", tmp_path / "work", "cpu")
    assert rc == 1
    out = capsys.readouterr().out
    assert "ffmpeg wurde nicht gefunden" in out
    assert "ffprobe" not in out


@needs_ffmpeg
def test_export_uses_the_highest_quality(stub_separation, tmp_path, monkeypatch):
    encodes = []
    real_run = stems.subprocess.run

    def spy(cmd, *args, **kwargs):
        if _is_encode(cmd):
            encodes.append(cmd)
        return real_run(cmd, *args, **kwargs)

    monkeypatch.setattr(stems.subprocess, "run", spy)
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)
    out = tmp_path / "out"
    out.mkdir()
    assert stems.export_stems(src, out, "v.ogg", "i.ogg", tmp_path / "work", "cpu") == 0
    assert stub_separation == [{"model": "htdemucs_ft", "shifts": 2}]
    assert len(encodes) == 2
    for cmd in encodes:
        assert cmd[cmd.index("-q:a") + 1] == "10"
