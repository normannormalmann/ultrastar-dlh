"""Die Identitaet der vier Modelle, an einer Stelle.

Bis hierher standen die Namen verstreut: zwei als Konstanten in ihren Stufen,
zwei gar nicht (der Aligner steckte implizit in whisperx, die Tonhoehe war ein
String-Literal im Preload-Bericht). Das war der Grund fuer einen stillen
Fehler: wer den Aligner oder das Pitch-Modell tauscht, bekommt aus dem Cache
weiter die alten Ergebnisse, weil deren Schluessel die Modellidentitaet nicht
kennen. Ein A/B-Vergleich haette identische Zahlen gezeigt und als "kein
Unterschied" gelesen werden muessen.

Ueber Umgebungsvariablen ueberschreibbar, damit ein Vergleichslauf nicht vier
neue Parameter durch worker.py, __main__.py, preload.py und den TypeScript-
Harness faedeln muss. Welche Werte tatsaechlich galten, steht danach im Bericht
(verarbeitung._stage_versions) und damit in jeder song_data.json - die
Umgebungsvariable ist also kein unsichtbarer Zustand.
"""

import os

SEPARATOR = os.environ.get("USC_SEPARATOR", "htdemucs")
ASR = os.environ.get("USC_ASR", "large-v2")
# "wav2vec2-global": one forced alignment over the whole vocal stem. Default
# since January 2027: on 137 held-out songs with a USDB songcheck it put 63 %
# of the notes within 100 ms of the reference instead of 49 % ("wav2vec2",
# the alignment in windows between the anchors of the transcription).
ALIGNER = os.environ.get("USC_ALIGNER", "wav2vec2-global")
PITCH = os.environ.get("USC_PITCH", "swift-f0")

# How far all notes are moved ahead of the measured onsets, in ms. The
# aligner marks where a phoneme begins; people who sync songs by hand place
# the note earlier, on the beat. 60 ms was measured against a reference
# corpus in July 2026 and applied until December 2026, when it was dropped
# without a new measurement. 0 keeps today's behaviour; an arm sets it.
ONSET_KORREKTUR_MS = int(os.environ.get("USC_ONSET_KORREKTUR_MS", "0"))

# Recognition levers. Each default is the behaviour before the lever existed,
# except USC_NOTENENDE, which the measurement of January 2027 turned on. All
# of them are reported in meta.stageVersions; the ones that change the result of a
# cached stage are part of that stage's cache key, but only when they are
# set, so that existing cache entries stay valid for the default.
#
# Values are checked where they are used (notes.pruefe_schalter): a typing
# mistake must fail the run, not silently measure the default under a new name.

# Where the syllables of a word begin. "gleich": the word's duration is split
# into equal parts. "ctc": at the first character of each syllable, as the
# global aligner (USC_ALIGNER=wav2vec2-global) placed it; a word for which
# that is not known exactly keeps the equal split. In the align cache key for
# the global aligner: only then do the cached words carry character times,
# and a default entry must not be read as "no character times measured".
SILBEN = os.environ.get("USC_SILBEN", "gleich")
SILBEN_WERTE = ("gleich", "ctc")

# "1": a note without a voiced pitch frame gets its pitch from weaker
# evidence (pitch_status "estimated") instead of becoming a freestyle note.
PITCH_RUECKFALL = os.environ.get("USC_PITCH_RUECKFALL", "0")
AN_AUS_WERTE = ("0", "1")

# Where a note ends. "wort": where the aligner ends the syllable. "stimme":
# cut back to where the voice stops, if that is clearly earlier. Default
# since January 2027: more of each note is singable (+4 points on the
# development songs, +3 together with the global aligner on the held-out
# ones) and the note ends are closer to the reference.
NOTENENDE = os.environ.get("USC_NOTENENDE", "stimme")
NOTENENDE_WERTE = ("wort", "stimme")

# Where a word after a pause begins. "fest": where the aligner puts it.
# "stimme": at the nearest onset of the voice, if one is close.
ONSET = os.environ.get("USC_ONSET", "fest")
ONSET_WERTE = ("fest", "stimme")

# Alignment model instead of the language's default: a torchaudio pipeline
# name (WAV2VEC2_ASR_LARGE_LV60K_960H) or a Hugging Face wav2vec2 CTC
# repository. Empty: the default of thirdParty/alignment.py. Part of the
# align and transcribe cache keys (pass 1 of transcribe aligns with it too).
ALIGN_MODELL = os.environ.get("USC_ALIGN_MODELL", "").strip()

# "1": a pitch change inside a held syllable becomes continuation notes ("~").
MELISMA = os.environ.get("USC_MELISMA", "0")
