"""Which characters of a lyric word stand for a sound in the CTC alignment.

One rule, two users: globalAlign.baue_zielfolge turns exactly these
characters into alignment targets, and notes.py counts them per syllable to
find the target a syllable begins with. If the two counted differently, a
syllable would silently start at the wrong character - so neither of them
decides this on its own.

Pure: no models, no file system.
"""

APOSTROPH = "'"


def zielzeichen(text: str, mit_apostroph: bool = True) -> list[str]:
    """The characters of `text` that can become CTC targets, in order:
    letters and digits, case folded, plus the apostrophe. Everything else
    (punctuation, spaces, the word separator) is never a target.

    The apostrophe is the one character whose fate depends on the model: a
    vocabulary without it drops it. `mit_apostroph=False` gives the
    characters for such a model."""
    return [
        z
        for z in text.casefold()
        if z.isalnum() or (mit_apostroph and z == APOSTROPH)
    ]
