"""Align the complete known lyrics over the whole song in one CTC pass.

The anchor pipeline trusts the speech recognition to say where in the song a
phrase is, and only then measures inside that window. Where the recognition
hears nothing (a bridge, a third chorus, a fade-out) the window is wrong and
repeated phrases land on the wrong repetition - seconds off, not
milliseconds. This pass needs no transcript: the acoustic model scores every
frame of the vocal stem once, and a single Viterbi search places every
character of the lyrics in order. Repetitions cannot be confused, because
the order of the text is the only path through the song.

What it cannot do is skip text the recording does not contain: a missing
verse is forced in somewhere. That is why this is a selectable aligner
(USC_ALIGNER) and not a silent replacement.
"""

from dataclasses import dataclass

from .anchors import QUELLE_REALIGN, GemessenesWort
from .ctcZeichen import APOSTROPH, zielzeichen

NAME = "wav2vec2-global"

SAMPLE_RATE = 16000
# The models take any length, but memory grows with it: score the song in
# pieces. Each piece sees some audio beyond its borders, whose frames are
# dropped again, so a piece border is not an acoustic border.
CHUNK_SECONDS = 30.0
CONTEXT_SECONDS = 1.0
SEPARATOR = "|"


@dataclass(frozen=True)
class Zielfolge:
    """The lyrics as CTC targets. `bereiche[i]` is the half-open range of
    target positions of word i (empty for a word without any character the
    model knows); separators sit between the ranges, and between the parts
    of a word that is spoken as several. `ist_trenner[k]` says whether
    position k is such a separator and not a character."""

    tokens: list[int]
    bereiche: list[tuple[int, int]]
    hat_wildcard: bool
    ist_trenner: list[bool]


def blank_id(dictionary: dict[str, int]) -> int:
    """The CTC blank: the pad token of a Hugging Face vocabulary, else 0."""
    for name in ("[pad]", "<pad>"):
        if name in dictionary:
            return dictionary[name]
    return 0


def baue_zielfolge(
    wortteile: list[list[str]], dictionary: dict[str, int]
) -> Zielfolge:
    """Targets for the words, each given as its spoken parts (a number comes
    spelled out as several). A letter or digit the model does not know
    becomes the wildcard id `len(dictionary)`; punctuation is dropped - also
    where the vocabulary has a sign for it: torchaudio's blank is "-", and a
    hyphen in the lyrics must not turn into the blank."""
    wildcard = len(dictionary)
    blank = blank_id(dictionary)
    sep = dictionary.get(SEPARATOR)
    tokens: list[int] = []
    ist_trenner: list[bool] = []
    bereiche: list[tuple[int, int]] = []
    hat_wildcard = False
    for teile in wortteile:
        eigene: list[int] = []
        eigene_trenner: list[bool] = []
        for teil in teile:
            zeichen: list[int] = []
            # Which characters count is not decided here: notes.py finds the
            # first character of a syllable by the same rule.
            for z in zielzeichen(teil):
                if z in dictionary and dictionary[z] != blank:
                    zeichen.append(dictionary[z])
                elif z != APOSTROPH:
                    zeichen.append(wildcard)
                    hat_wildcard = True
            if not zeichen:
                continue
            if eigene and sep is not None:
                eigene.append(sep)
                eigene_trenner.append(True)
            eigene.extend(zeichen)
            eigene_trenner.extend([False] * len(zeichen))
        if not eigene:
            bereiche.append((len(tokens), len(tokens)))
            continue
        if tokens and sep is not None:
            tokens.append(sep)
            ist_trenner.append(True)
        bereiche.append((len(tokens), len(tokens) + len(eigene)))
        tokens.extend(eigene)
        ist_trenner.extend(eigene_trenner)
    return Zielfolge(tokens, bereiche, hat_wildcard, ist_trenner)


def zielpositionen(pfad: list[int], blank: int) -> list[tuple[int, int] | None]:
    """First and last frame of every target position along a CTC path. A new
    position starts at every non-blank frame that does not repeat the frame
    before it; two equal neighbours in the text are separated by a blank."""
    spannen: list[tuple[int, int] | None] = []
    vorher = blank
    for frame, token in enumerate(pfad):
        if token != blank:
            if token != vorher:
                spannen.append((frame, frame))
            else:
                erster, _ = spannen[-1]  # type: ignore[misc]
                spannen[-1] = (erster, frame)
        vorher = token
    return spannen


def woerter_aus_pfad(
    pfad: list[int],
    wahrscheinlichkeit: list[float],
    ziel: Zielfolge,
    blank: int,
    sekunden_je_frame: float,
) -> list[GemessenesWort | None]:
    """Word times from the path. A word starts at its first character and
    ends where the next target begins (the separator after it, or the next
    word): the model marks a character with one short peak, and the held
    vowel after it would otherwise not belong to the word. None for a word
    without targets. Every word also carries the start of each of its
    characters (separators left out), for syllable onsets inside the word."""
    spannen = zielpositionen(pfad, blank)
    if len(spannen) != len(ziel.tokens):
        raise ValueError(
            f"CTC-Pfad deckt {len(spannen)} von {len(ziel.tokens)} Zielzeichen ab"
        )
    ergebnis: list[GemessenesWort | None] = []
    for von, bis in ziel.bereiche:
        if bis <= von:
            ergebnis.append(None)
            continue
        erster = spannen[von][0]  # type: ignore[index]
        letzter = spannen[bis - 1][1]  # type: ignore[index]
        ende = (
            spannen[bis][0]  # type: ignore[index]
            if bis < len(spannen)
            else letzter + 1
        )
        werte = [
            wahrscheinlichkeit[f]
            for k in range(von, bis)
            for f in range(spannen[k][0], spannen[k][1] + 1)  # type: ignore[index]
        ]
        ergebnis.append(
            GemessenesWort(
                start=erster * sekunden_je_frame,
                ende=max(ende, erster + 1) * sekunden_je_frame,
                score=sum(werte) / len(werte),
                quelle=QUELLE_REALIGN,
                zeichen=tuple(
                    spannen[k][0] * sekunden_je_frame  # type: ignore[index]
                    for k in range(von, bis)
                    if not ziel.ist_trenner[k]
                ),
            )
        )
    return ergebnis


def stueckgrenzen(
    samples: int,
    chunk: int = int(CHUNK_SECONDS * SAMPLE_RATE),
    kontext: int = int(CONTEXT_SECONDS * SAMPLE_RATE),
) -> list[tuple[int, int, int, int]]:
    """(read_from, read_to, keep_from, keep_to) in samples for each piece:
    read with context on both sides, keep only the piece itself."""
    grenzen = []
    for start in range(0, samples, chunk):
        ende = min(start + chunk, samples)
        grenzen.append((max(0, start - kontext), min(samples, ende + kontext), start, ende))
    return grenzen


def _emissionen(modell, metadaten, audio, device: str):
    """Log probabilities for every frame of the song, [frames, vocabulary]."""
    import torch

    typ = metadaten["type"]
    stuecke = []
    with torch.inference_mode():
        for lese_von, lese_bis, von, bis in stueckgrenzen(len(audio)):
            welle = torch.from_numpy(audio[lese_von:lese_bis]).unsqueeze(0).to(device)
            if welle.shape[1] < 400:
                continue  # shorter than the model's first convolution
            if typ == "torchaudio":
                roh, _ = modell(welle)
            elif typ == "huggingface":
                roh = modell(welle).logits
            else:
                raise NotImplementedError(f"Align model of type {typ} not supported.")
            logp = torch.log_softmax(roh[0], dim=-1).cpu()
            # Frames are spread evenly over what was read: cut the context
            # off in proportion.
            je_sample = logp.shape[0] / (lese_bis - lese_von)
            a = int(round((von - lese_von) * je_sample))
            b = logp.shape[0] - int(round((lese_bis - bis) * je_sample))
            stuecke.append(logp[a:b])
    if not stuecke:
        raise ValueError("Audio zu kurz fuer die Ausrichtung")
    return torch.cat(stuecke, dim=0)


def richte_global_aus(
    wortteile: list[list[str]],
    modell,
    metadaten,
    audio,
    device: str,
) -> list[GemessenesWort | None]:
    """One measurement per word (None where a word has no usable character),
    from a single forced alignment of all words over the whole audio."""
    import torch
    import torchaudio

    dictionary = metadaten["dictionary"]
    blank = blank_id(dictionary)
    ziel = baue_zielfolge(wortteile, dictionary)
    if not ziel.tokens:
        return [None] * len(wortteile)

    emission = _emissionen(modell, metadaten, audio, device)
    if ziel.hat_wildcard:
        # A character the model does not know may be any sound that is not
        # silence: the best non-blank score of the frame.
        maske = torch.ones(emission.shape[1], dtype=torch.bool)
        maske[blank] = False
        emission = torch.cat(
            [emission, emission[:, maske].max(dim=1).values.unsqueeze(1)], dim=1
        )
    if emission.shape[0] < len(ziel.tokens):
        raise ValueError("Liedtext ist laenger, als das Audio Zeit dafuer hat")

    pfad, werte = torchaudio.functional.forced_align(
        emission.unsqueeze(0),
        torch.tensor([ziel.tokens], dtype=torch.int32),
        blank=blank,
    )
    sekunden_je_frame = (len(audio) / SAMPLE_RATE) / emission.shape[0]
    return woerter_aus_pfad(
        pfad[0].tolist(),
        werte[0].exp().tolist(),
        ziel,
        blank,
        sekunden_je_frame,
    )
