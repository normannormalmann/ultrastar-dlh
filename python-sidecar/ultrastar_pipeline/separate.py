"""Stimmtrennung ueber Demucs. Duenner Adapter, sonst nichts.

Die Modell-Importe stehen absichtlich in der Funktion: so bleibt der
Modulkopf modellfrei und der Import kostet nichts, solange nicht getrennt
wird.
"""

from pathlib import Path

from . import modelle
from .cache import atomic_write_bytes, stage_path
from . import modellwahl
from .progress import emit_progress

STAGE_VERSION = "1"
MODELL = modellwahl.SEPARATOR


def separate_stems(
    audio: Path, work_dir: Path, audio_hash: str, device: str
) -> tuple[Path, Path]:
    """Gesangsspur und Instrumental erzeugen und cachen.

    Gibt (vocals.wav, instrumental.wav) zurueck. Der Vocals-Cache-Key bleibt
    unveraendert; das Instrumental liegt daneben mit Suffix .instrumental.wav.
    """
    ziel = stage_path(work_dir, audio_hash, "separate", {"model": MODELL}, STAGE_VERSION, ".wav")
    instrumental = ziel.with_suffix(".instrumental.wav")
    if ziel.is_file() and instrumental.is_file():
        emit_progress("separate", 1.0)
        return ziel, instrumental

    emit_progress("separate", 0.0)
    import torch
    from demucs.apply import apply_model
    from demucs.audio import AudioFile, save_audio

    modell = modelle.hole_demucs(MODELL)
    modell.to(device)
    modell.eval()

    wav = AudioFile(audio).read(
        streams=0, samplerate=modell.samplerate, channels=modell.audio_channels
    )
    referenz = wav.mean(0)
    wav = (wav - referenz.mean()) / referenz.std()

    with torch.no_grad():
        quellen = apply_model(modell, wav[None], device=device, progress=False)[0]

    # Instrumental = sum of all non-vocal sources in the normalized space,
    # denormalized once (summing denormalized sources would add the mean 3x).
    vocals_idx = modell.sources.index("vocals")
    instr_norm = sum(q for i, q in enumerate(quellen) if i != vocals_idx)
    vocals = quellen[vocals_idx] * referenz.std() + referenz.mean()
    instr = instr_norm * referenz.std() + referenz.mean()

    for spur, pfad in ((vocals, ziel), (instr, instrumental)):
        roh = pfad.with_suffix(".roh.wav")
        roh.parent.mkdir(parents=True, exist_ok=True)
        save_audio(spur, str(roh), modell.samplerate)
        atomic_write_bytes(pfad, roh.read_bytes())
        roh.unlink(missing_ok=True)

    emit_progress("separate", 1.0)
    return ziel, instrumental


def separate(audio: Path, work_dir: Path, audio_hash: str, device: str) -> Path:
    """Gesangsspur erzeugen und cachen. Gibt den Pfad zur vocals.wav zurueck."""
    return separate_stems(audio, work_dir, audio_hash, device)[0]
