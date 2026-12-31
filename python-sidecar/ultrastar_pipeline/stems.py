"""Stem export job: separate one song and write vocals + instrumental as OGG.

The OGG files are played in sync with the original audio, so they keep the
source sample rate and are neither trimmed nor padded (no -af / -ss).
"""

import os
import re
import subprocess
from pathlib import Path

from .cache import audio_fingerprint
from .errors import AudioDecodeError
from .progress import emit_error, emit_progress
from .separate import separate_stems
from .verarbeitung import _waehle_device


# Stems are listened to directly, so they get the best settings available
# without new dependencies: the fine-tuned Demucs bag (one model per source,
# about 4x the compute), two shifts (another 2x, fewer artifacts) and the
# highest Vorbis quality. The lyrics pipeline keeps its own model.
STEM_MODEL = "htdemucs_ft"
STEM_SHIFTS = 2
OGG_QUALITY = "10"


class StemEncodeError(Exception):
    """ffmpeg could not read or encode the audio."""


def _last_line(raw: bytes | str | None, fallback: str) -> str:
    if isinstance(raw, bytes):
        raw = raw.decode("utf8", errors="replace")
    lines = (raw or "").strip().splitlines()
    return lines[-1] if lines else fallback


# The first audio stream's rate in ffmpeg's input banner; line-bounded so a
# video stream's numbers never match. Same pattern as core/create/media.ts.
_AUDIO_RATE = re.compile(r"Stream #\d+:\d+[^\n]*?: Audio: [^\n]*?, (\d+) Hz")


def _source_rate(audio: Path) -> str:
    """Read via ffmpeg, not ffprobe: the managed tools ship ffmpeg only.

    Without an output file ffmpeg exits non-zero by design, so only the
    banner on stderr decides.
    """
    try:
        out = subprocess.run(
            ["ffmpeg", "-hide_banner", "-nostdin", "-i", str(audio)],
            capture_output=True,
        )
    except FileNotFoundError as exc:
        raise StemEncodeError("ffmpeg wurde nicht gefunden.") from exc
    banner = out.stderr.decode("utf8", errors="replace") if out.stderr else ""
    match = _AUDIO_RATE.search(banner)
    if match is None:
        raise StemEncodeError("Abtastrate der Quelle nicht lesbar.")
    return match.group(1)


def _encode(wav: Path, rate: str, tmp: Path) -> None:
    try:
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", str(wav),
             "-ar", rate, "-c:a", "libvorbis", "-q:a", OGG_QUALITY, "-f", "ogg", str(tmp)],
            capture_output=True, check=True,
        )
    except FileNotFoundError as exc:
        raise StemEncodeError("ffmpeg wurde nicht gefunden.") from exc
    except subprocess.CalledProcessError as exc:
        raise StemEncodeError(_last_line(exc.stderr, f"Exit-Code {exc.returncode}")) from exc


def export_stems(
    audio: Path,
    out_dir: Path,
    vocals_name: str,
    instrumental_name: str,
    work_dir: Path,
    device: str,
) -> int:
    """Write both stems into out_dir. Returns 0 on success, 1 on failure."""
    if not audio.is_file():
        emit_error("audio_unreadable", path=str(audio))
        return 1
    names = (vocals_name, instrumental_name)
    created: list[Path] = []
    tmps = [out_dir / f".{n}.part.ogg" for n in names]
    try:
        dev = _waehle_device(device, [])
        rate = _source_rate(audio)
        vocals, instrumental = separate_stems(
            audio, work_dir, audio_fingerprint(audio), dev,
            model=STEM_MODEL, shifts=STEM_SHIFTS,
        )
        out_dir.mkdir(parents=True, exist_ok=True)
        emit_progress("encode", 0.0)
        for i, (wav, tmp) in enumerate(zip((vocals, instrumental), tmps)):
            _encode(wav, rate, tmp)
            emit_progress("encode", (i + 1) / 2)
        # Both encodes succeeded: publish the pair back to back so a failure
        # never leaves a lone stem behind.
        for name, tmp in zip(names, tmps):
            final = out_dir / name
            if not final.exists():
                created.append(final)
            os.replace(tmp, final)
        return 0
    except (AudioDecodeError, StemEncodeError) as exc:
        emit_error("audio_unreadable", path=str(audio), detail=str(exc))
    except MemoryError:
        emit_error("device_error", detail="Speicher voll. Mit --device cpu erneut versuchen.")
    except ModuleNotFoundError as exc:
        emit_error("env_missing", module=exc.name)
    except Exception as exc:  # noqa: BLE001 - last resort, report structured
        art = type(exc).__name__
        if "OutOfMemory" in art or "out of memory" in str(exc).lower():
            emit_error("device_error", detail="GPU-Speicher voll. Mit --device cpu erneut versuchen.")
        else:
            emit_error("pipeline_failed", detail=f"{art}: {exc}")
    # Failure: drop part files and any final file this call created.
    for tmp in tmps:
        tmp.unlink(missing_ok=True)
    for final in created:
        final.unlink(missing_ok=True)
    return 1
