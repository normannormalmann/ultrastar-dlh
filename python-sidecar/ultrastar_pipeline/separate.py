"""Stimmtrennung ueber Demucs. Duenner Adapter, sonst nichts.

Die Modell-Importe stehen absichtlich in der Funktion: so bleibt der
Modulkopf modellfrei und der Import kostet nichts, solange nicht getrennt
wird.
"""

from pathlib import Path

from . import modelBackend, modelle
from .cache import atomic_write_bytes, stage_path
from . import modellwahl
from .progress import emit_progress

STAGE_VERSION = "1"
MODELL = modellwahl.SEPARATOR


def separate_stems(
    audio: Path,
    work_dir: Path,
    audio_hash: str,
    device: str,
    model: str = MODELL,
    shifts: int = 0,
) -> tuple[Path, Path]:
    """Create and cache the vocals and the instrumental stem.

    Returns (vocals.wav, instrumental.wav). With the defaults the vocals cache
    key is the pipeline's, unchanged; another model or shifts get their own
    entry. The instrumental sits next to it with the suffix .instrumental.wav.
    """
    params: dict[str, object] = {"model": model}
    if shifts:
        params["shifts"] = shifts
    ziel = stage_path(work_dir, audio_hash, "separate", params, STAGE_VERSION, ".wav")
    instrumental = ziel.with_suffix(".instrumental.wav")
    if ziel.is_file() and instrumental.is_file():
        emit_progress("separate", 1.0)
        return ziel, instrumental

    emit_progress("separate", 0.0)
    import torch
    from demucs.apply import apply_model
    from demucs.audio import save_audio

    modell = modelle.hole_demucs(model)
    modell.to(device)
    modell.eval()

    # Not demucs.audio.AudioFile: that calls ffprobe, which the app does not
    # install (issue #61).
    wav = torch.from_numpy(
        modelBackend.load_audio_channels(
            str(audio), modell.samplerate, modell.audio_channels
        )
    )
    referenz = wav.mean(0)
    wav = (wav - referenz.mean()) / referenz.std()

    with torch.no_grad():
        # shifts: the song is separated several times with small time
        # offsets and averaged, which reduces artifacts.
        quellen = apply_model(
            modell, wav[None], device=device, progress=False, shifts=shifts
        )[0]

    # Instrumental = sum of all non-vocal sources in the normalized space,
    # denormalized once (summing denormalized sources would add the mean 3x).
    vocals_idx = modell.sources.index("vocals")
    instr_norm = sum(q for i, q in enumerate(quellen) if i != vocals_idx)
    vocals = quellen[vocals_idx] * referenz.std() + referenz.mean()
    instr = instr_norm * referenz.std() + referenz.mean()

    # The instrumental is saved as an unclipped float WAV: the default clip="rescale"
    # would scale it down on its own when the 3-stem sum peaks above 1.0, so
    # it would end up quieter than the original (USDX crossfades the two).
    # An existing vocals cache entry stays untouched: Demucs is not
    # deterministic, and those files are the inputs of the regression gate.
    spuren = [(instr, instrumental, {"clip": "none", "as_float": True})]
    if not ziel.is_file():
        spuren.insert(0, (vocals, ziel, {}))
    for spur, pfad, optionen in spuren:
        roh = pfad.with_suffix(".roh.wav")
        roh.parent.mkdir(parents=True, exist_ok=True)
        save_audio(spur, str(roh), modell.samplerate, **optionen)
        atomic_write_bytes(pfad, roh.read_bytes())
        roh.unlink(missing_ok=True)

    emit_progress("separate", 1.0)
    return ziel, instrumental


def separate(audio: Path, work_dir: Path, audio_hash: str, device: str) -> Path:
    """Gesangsspur erzeugen und cachen. Gibt den Pfad zur vocals.wav zurueck."""
    return separate_stems(audio, work_dir, audio_hash, device)[0]
