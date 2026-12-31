"""Fehlerarten, die mehrere Stufen teilen.

Eigenes Modul statt in align.py, damit kein Importzyklus entsteht: align
wird spaeter von anchors importiert, anchors von transcribe — laege
LanguageUnsupported weiter in align.py, schluege dieser Zyklus beim Import
zur Laufzeit fehl.
"""


class LanguageUnsupported(Exception):
    """Fuer diese Sprache gibt es kein Modell der genannten Stufe."""

    def __init__(self, language: str, stufe: str = "align") -> None:
        super().__init__(f"{stufe}: {language}")
        self.language = language
        self.stufe = stufe


class AudioDecodeError(Exception):
    """The source audio could not be decoded."""


class ModelLoadFailed(Exception):
    """A model of the named stage could not be loaded, for a reason that has
    nothing to do with the language: network, proxy, a missing DLL, a full
    disk. `detail` names the root cause."""

    def __init__(self, stufe: str, detail: str) -> None:
        super().__init__(f"{stufe}: {detail}")
        self.stufe = stufe
        self.detail = detail


# The only two messages that really mean "this language has no model":
# thirdParty/alignment.py raises the first when the language is in neither
# default table, faster-whisper's Tokenizer raises the second for a code
# Whisper does not know. Everything else is a load failure.
_SPRACH_MELDUNGEN = (
    "no default align-model for language",
    "is not a valid language code",
)

_DETAIL_MAX = 600
_GLIED_MAX = 280


def _kette(exc: BaseException) -> list[BaseException]:
    """The exception and what caused it, outermost first.

    Follows `__cause__`, then `__context__`: thirdParty/alignment.py re-raises
    every HuggingFace failure as a bare ValueError inside its except block, so
    the real cause is only reachable through the implicit context.
    """
    glieder: list[BaseException] = []
    gesehen: set[int] = set()
    aktuell: BaseException | None = exc
    while aktuell is not None and id(aktuell) not in gesehen:
        gesehen.add(id(aktuell))
        glieder.append(aktuell)
        aktuell = aktuell.__cause__ or aktuell.__context__
    return glieder


def _ursache(exc: BaseException) -> str:
    """`TypeName: message` of every link, innermost last, bounded in length."""
    teile: list[str] = []
    for glied in _kette(exc):
        meldung = " ".join(str(glied).split())
        if len(meldung) > _GLIED_MAX:
            meldung = meldung[: _GLIED_MAX - 3] + "..."
        teile.append(f"{type(glied).__name__}: {meldung}" if meldung else type(glied).__name__)
    detail = " <- ".join(teile)
    if len(detail) > _DETAIL_MAX:
        # Cut the middle: the outermost link says what was attempted, the
        # innermost one why it failed.
        kopf = _DETAIL_MAX // 3
        detail = detail[:kopf] + " ... " + detail[-(_DETAIL_MAX - kopf - 5):]
    return detail


def ladefehler(exc: Exception, sprache: str, stufe: str) -> Exception:
    """What to raise when loading an ASR or alignment model failed.

    LanguageUnsupported only when the failure really is about the language;
    otherwise ModelLoadFailed with the cause chain, so that a missing DLL or
    an unreachable model host is not reported as an unsupported language.
    Callers re-raise MemoryError and "out of memory" themselves, before this.
    """
    for glied in _kette(exc):
        if isinstance(glied, ValueError) and any(
            m in str(glied).lower() for m in _SPRACH_MELDUNGEN
        ):
            return LanguageUnsupported(sprache, stufe)
    return ModelLoadFailed(stufe, _ursache(exc))
