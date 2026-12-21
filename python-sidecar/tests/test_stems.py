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

needs_ffmpeg = pytest.mark.skipif(
    shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None,
    reason="ffmpeg/ffprobe not on PATH",
)


def _write_wav(path: Path, rate: int) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x10\x00\xf0\xff" * (rate // 2))


def _probe(path: Path, entry: str) -> str:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", f"stream={entry}", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return out.stdout.strip()


@pytest.fixture
def stub_separation(monkeypatch, tmp_path):
    def fake(audio, work_dir, audio_hash, device):
        v, i = tmp_path / "v.wav", tmp_path / "i.wav"
        _write_wav(v, 44100)
        _write_wav(i, 44100)
        return v, i

    monkeypatch.setattr(stems, "separate_stems", fake)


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
        assert _probe(out / name, "sample_rate") == "44100"
        assert _probe(out / name, "codec_name") == "vorbis"
    assert not list(out.glob("*.part.ogg"))


def test_failure_leaves_no_part_files(stub_separation, tmp_path, monkeypatch, capsys):
    src = tmp_path / "song.wav"
    _write_wav(src, 44100)
    out = tmp_path / "out"
    out.mkdir()
    real_run = subprocess.run

    def fake_run(cmd, *a, **kw):
        if cmd[0] == "ffmpeg":
            Path(cmd[-1]).write_bytes(b"partial")
            raise subprocess.CalledProcessError(1, cmd, stderr=b"x\nBoom happened\n")
        return subprocess.CompletedProcess(cmd, 0, stdout="44100\n", stderr="")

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
        if cmd[0] == "ffmpeg":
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
