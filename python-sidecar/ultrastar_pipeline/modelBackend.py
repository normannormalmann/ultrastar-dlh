"""Small model boundary: faster-whisper ASR and independently maintained CTC alignment.

Heavy imports stay inside calls so model-free tests and the worker protocol stay cheap.
"""
import subprocess
import ctypes
import os
import site
from contextlib import contextmanager
from pathlib import Path

from .errors import AudioDecodeError

SAMPLE_RATE = 16000
_dll_handles = []


def prepare_cuda_libraries():
    """CTranslate2 needs CUDA 12 even when Torch uses CUDA 13; keep their DLLs separate."""
    for base in site.getsitepackages():
        for package in ("cuda_runtime", "cuda_nvrtc", "cublas", "cudnn"):
            root = Path(base) / "nvidia" / package
            if os.name == "nt":
                directory = root / "bin"
                if directory.is_dir():
                    _dll_handles.append(os.add_dll_directory(str(directory)))
                    os.environ["PATH"] = str(directory) + os.pathsep + os.environ.get("PATH", "")
            else:
                for name in ("libcudart.so.12", "libcublasLt.so.12", "libcublas.so.12", "libcudnn.so.9"):
                    path = root / "lib" / name
                    if path.is_file():
                        _dll_handles.append(ctypes.CDLL(str(path), mode=ctypes.RTLD_GLOBAL))


def load_audio(path: str, sample_rate: int = SAMPLE_RATE):
    """Decode any ffmpeg-readable file to mono float32 PCM in memory (no temp file)."""
    import numpy as np
    output = subprocess.run([
        "ffmpeg", "-nostdin", "-loglevel", "error", "-i", path,
        "-f", "s16le", "-ac", "1", "-ar", str(sample_rate), "-",
    ], capture_output=True, check=True, timeout=120).stdout
    return np.frombuffer(output, np.int16).astype(np.float32) / 32768.0


@contextmanager
def decode_errors():
    """Word what goes wrong when ffmpeg decodes a source file."""
    try:
        yield
    except FileNotFoundError as exc:
        raise AudioDecodeError("ffmpeg wurde nicht gefunden.") from exc
    except subprocess.TimeoutExpired as exc:
        raise AudioDecodeError("ffmpeg hat das Audio nicht rechtzeitig dekodiert.") from exc
    except subprocess.CalledProcessError as exc:
        meldung = (exc.stderr or b"").decode("utf8", errors="replace").strip()
        letzte = meldung.splitlines()[-1] if meldung else f"Exit-Code {exc.returncode}"
        raise AudioDecodeError(f"ffmpeg konnte das Audio nicht dekodieren: {letzte}") from exc


def load_audio_channels(path: str, sample_rate: int, channels: int):
    """Decode the first audio stream to float32 PCM of shape [channels, samples].

    Same samples as demucs.audio.AudioFile.read, which needs ffprobe for the
    channel count; the managed tools ship ffmpeg only. The AU container is
    just a carrier here: its fixed header states the count. Not "-ac": ffmpeg
    lowers mono by 3 dB when it spreads it over two channels.
    """
    import numpy as np
    with decode_errors():
        output = subprocess.run([
            "ffmpeg", "-nostdin", "-loglevel", "error", "-i", path,
            "-map", "0:a:0", "-threads", "1", "-ar", str(sample_rate),
            "-c:a", "pcm_f32be", "-f", "au", "-",
        ], capture_output=True, check=True, timeout=300).stdout
    # AU header, big-endian: magic, data offset, size, encoding, rate, channels.
    start = int.from_bytes(output[4:8], "big")
    if output[:4] != b".snd" or len(output) <= start:
        raise AudioDecodeError("ffmpeg lieferte keine Audiodaten.")
    source_channels = int.from_bytes(output[20:24], "big")
    pcm = np.frombuffer(output, ">f4", offset=start).astype(np.float32)
    pcm = pcm.reshape(-1, source_channels).T
    if source_channels == 1:
        return np.repeat(pcm, channels, axis=0)
    if source_channels < channels:
        raise AudioDecodeError(f"Audio mit {source_channels} Kanälen wird nicht unterstützt.")
    return np.ascontiguousarray(pcm[:channels])


def interpolate_nans(values, method="nearest"):
    if method == "ignore":
        return values
    if values.notnull().sum() > 1:
        return values.interpolate(method=method).ffill().bfill()
    return values.ffill().bfill()


class Asr:
    def __init__(self, model):
        self.model = model

    def transcribe(self, audio, language):
        # Decode through our ffmpeg boundary; PyAV API changes must not affect ASR input.
        waveform = load_audio(audio) if isinstance(audio, str) else audio
        segments, _ = self.model.transcribe(waveform, language=language, beam_size=5,
                                            vad_filter=True, condition_on_previous_text=False)
        return {"segments": [{"start": s.start, "end": s.end, "text": s.text} for s in segments]}


def load_model(name, device, compute_type, language):
    if device == "cuda":
        prepare_cuda_libraries()
    from faster_whisper import BatchedInferencePipeline, WhisperModel
    return Asr(BatchedInferencePipeline(WhisperModel(name, device=device, compute_type=compute_type)))


def load_align_model(language_code, device, model_name=None):
    """`model_name` None: the language's default model (USC_ALIGN_MODELL)."""
    from .thirdParty.alignment import load_align_model as load
    return load(language_code=language_code, device=device, model_name=model_name)


def align(*args, **kwargs):
    from .thirdParty.alignment import align as align_segments
    return align_segments(*args, **kwargs)
