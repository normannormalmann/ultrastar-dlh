from ultrastar_pipeline.errors import LanguageUnsupported, ModelLoadFailed, ladefehler


def _verpackt(innen: Exception) -> Exception:
    """The shape thirdParty/alignment.py produces: a bare ValueError raised
    inside the except block, the real cause only in __context__."""
    try:
        try:
            raise innen
        except Exception:
            raise ValueError(
                'The chosen align_model "x/y" could not be found in huggingface '
                "(https://huggingface.co/models) or torchaudio"
            )
    except ValueError as aussen:
        return aussen


def test_missing_default_align_model_is_a_language_problem():
    fehler = ladefehler(ValueError("No default align-model for language: xx"), "xx", "align")
    assert isinstance(fehler, LanguageUnsupported)
    assert (fehler.language, fehler.stufe) == ("xx", "align")


def test_invalid_whisper_language_code_is_a_language_problem():
    fehler = ladefehler(
        ValueError("'xx' is not a valid language code (accepted language codes: af, am)"),
        "xx",
        "transcribe",
    )
    assert isinstance(fehler, LanguageUnsupported)
    assert fehler.stufe == "transcribe"


def test_other_value_errors_are_not_language_problems():
    fehler = ladefehler(ValueError("Requested float16 compute type, but the device does not support it"), "de", "transcribe")
    assert isinstance(fehler, ModelLoadFailed)
    # The same words in another exception type are no library verdict either.
    assert isinstance(
        ladefehler(RuntimeError("No default align-model for language: de"), "de", "align"),
        ModelLoadFailed,
    )


def test_wrapped_network_error_keeps_the_inner_cause():
    fehler = ladefehler(_verpackt(ConnectionError("Read timed out. (read timeout=10)")), "de", "align")
    assert isinstance(fehler, ModelLoadFailed)
    assert fehler.stufe == "align"
    aussen = fehler.detail.index("ValueError: The chosen align_model")
    innen = fehler.detail.index("ConnectionError: Read timed out.")
    assert aussen < innen  # innermost last


def test_explicit_cause_is_followed_before_the_context():
    try:
        try:
            raise KeyError("context")
        except KeyError:
            raise RuntimeError("outer") from OSError("[WinError 126] cause")
    except RuntimeError as exc:
        detail = ladefehler(exc, "de", "align").detail
    assert "WinError 126" in detail
    assert "context" not in detail


def test_dll_load_failure_is_reported_verbatim():
    fehler = ladefehler(
        OSError("DLL load failed while importing _ext: Das angegebene Modul wurde nicht gefunden."),
        "de",
        "transcribe",
    )
    assert isinstance(fehler, ModelLoadFailed)
    assert fehler.detail.startswith("OSError: DLL load failed while importing _ext")


def test_cyclic_chain_terminates():
    a, b = RuntimeError("a"), RuntimeError("b")
    a.__cause__, b.__cause__ = b, a
    assert ladefehler(a, "de", "align").detail == "RuntimeError: a <- RuntimeError: b"


def test_detail_is_bounded_and_keeps_the_innermost_cause():
    fehler = ladefehler(_verpackt(OSError("x" * 5000 + " No space left on device")), "de", "align")
    assert len(fehler.detail) <= 600
    assert fehler.detail.startswith("ValueError: The chosen align_model")

    viele: Exception = OSError("No space left on device")
    for i in range(40):
        aussen = RuntimeError(f"Schicht {i} " + "y" * 60)
        aussen.__cause__ = viele
        viele = aussen
    detail = ladefehler(viele, "de", "align").detail
    assert len(detail) <= 600
    assert detail.endswith("OSError: No space left on device")


def test_an_unknown_align_model_name_is_a_load_failure_not_a_language_problem():
    """USC_ALIGN_MODELL with a name that exists nowhere: thirdParty/alignment
    raises this ValueError. The language is fine - the name is wrong."""
    try:
        try:
            raise OSError("gibts-nicht is not a local folder and is not a valid model identifier")
        except OSError:
            raise ValueError(
                'The chosen align_model "gibts-nicht" could not be found in huggingface '
                "(https://huggingface.co/models) or torchaudio "
                "(https://pytorch.org/audio/stable/pipelines.html#id14)"
            )
    except ValueError as exc:
        fehler = ladefehler(exc, "en", "align")
    assert isinstance(fehler, ModelLoadFailed)
    assert "gibts-nicht" in fehler.detail
