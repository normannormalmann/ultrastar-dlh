# Spurtrennung: Gesang und Instrumental für jeden Song

Stand: 21.12.2026 · Status: Entwurf

## Absicht

Jeder Song in der Bibliothek, ob heruntergeladen oder mit DLH erstellt, soll
eine Gesangs- und eine Instrumentalspur haben, eingetragen im Songtext. Dann
kann man in UltraStar Deluxe und Melody Mania den Originalgesang beim Singen
über den Mixer dazunehmen oder weglassen. Der Nutzer will das für **alle**
Songs der Bibliothek, nicht nur für neu erstellte.

## Was die Spiele schon können (geprüft im Quellcode)

- **UltraStar Deluxe** (`src/base/USong.pas`, `src/media/UAudioPlaybackBase.pas`):
  liest `#INSTRUMENTAL:` als Karaoke-Stream neben `#AUDIO:`. Der Regler
  „Vocals Volume“ blendet zwischen Original und Instrumental über, und die
  Taste K schaltet im Spiel um. `#VOCALS:` nutzt nur der Editor.
- **Melody Mania** (`SingSceneAlternativeAudioPlayer.cs`): braucht **beide**,
  `#VOCALS:` und `#INSTRUMENTAL:`. Steht „Gesangslautstärke“ unter 100 %,
  spielen Instrumental und Gesang getrennt und der Gesang ist einzeln regelbar.

Ein Fork der Spiele ist damit nicht nötig. Er wird erst ein Thema, wenn der
Praxistest eine echte Lücke zeigt; das ist ein eigenes Folgeprojekt.

## Ziele

1. Neu erstellte Songs bekommen beide Spuren und beide Kopfzeilen automatisch.
2. Ein Bibliothekswerkzeug „Spuren trennen“ verarbeitet alle Songs der
   Bibliothek in einem Durchlauf, mit Fortschritt, Abbrechen und Fortsetzen
   nach Abbruch oder Neustart der App.
3. Bereits getrennte Songs werden übersprungen. Ein zweiter Durchlauf
   erledigt nur, was neu dazugekommen oder fehlgeschlagen ist.
4. Fehler einzelner Songs halten den Durchlauf nicht an. Am Ende steht eine
   Liste, was nicht ging und warum.

## Nicht-Ziele

- Keine vier Einzelspuren (Drums, Bass, Rest). Für den Mixer reichen zwei.
- Keine Änderung an `#AUDIO:`/`#MP3:` oder an Noten. Das Original bleibt das
  Original.
- Kein Fork von USDX oder Melody Mania in diesem Projekt.
- Kein neues Trennmodell. Es bleibt `htdemucs`
  (`python-sidecar/ultrastar_pipeline/modellwahl.py`); `htdemucs_ft` ist
  gemessen und verworfen.

## Anti-Ziele (wäre ein Fehlschlag, auch wenn es technisch läuft)

- Ein Songtext ist nach dem Durchlauf kaputt, halb geschrieben, anders
  kodiert oder hat Zeilen verloren.
- Die Spuren laufen im Spiel hörbar versetzt zum Original oder zueinander.
- Ein Abbruch oder Absturz mitten im Durchlauf hinterlässt Songs mit
  Kopfzeilen, deren Dateien fehlen (oder Dateien ohne Kopfzeilen, die beim
  nächsten Lauf nicht erkannt werden).
- Die Trennung überschreibt Spuren, die der Nutzer oder USDB schon
  mitgebracht hat.

## Rahmenbedingungen

- Die Bibliothek liegt auf einem anderen Laufwerk (J:) als die App-Daten
  (C:). Moves zwischen beiden laufen über Kopieren, nie über `rename`.
  Temporäre Dateien deshalb im Songordner selbst anlegen und dort atomar
  umbenennen.
- GPU: RTX 3070 (CUDA). Auf CPU geht es, ist aber sehr langsam. Grob
  10–30 s pro Song auf GPU, bei tausend Songs also mehrere Stunden.
- Speicher: Zwei OGG-Spuren kosten grob 8–12 MB pro Song, bei tausend Songs
  also rund 10 GB. Die UI zeigt das vor dem Start als Schätzung.
- UI-Texte in DE/EN/ES über `src/desktop/renderer/i18n/`, Zahlen über
  `t.locale` (Projektkonvention).
- `src/core/` nutzt Effect, `src/desktop/main/` ist plain async.

## Ansätze

1. **Eigener Bibliotheksauftrag mit Fortsetzen (gewählt).** Bibliothekswerkzeug
   startet einen Durchlauf über alle Songs; der Sidecar bekommt eine Aufgabe
   „nur trennen“ im bestehenden Worker, damit Demucs einmal geladen bleibt.
   Fortschritt wird gespeichert. Neu erstellte Songs bekommen die Spuren aus
   dem Trennschritt, den die Pipeline ohnehin macht.
2. Über die bestehende Download-/Erstell-Warteschlange, ein Job pro Song.
   Weniger Code, aber tausend Einträge machen die Warteschlange unbrauchbar
   und vermischen sich mit Downloads.
3. Separates Kommandozeilen-Skript. Schnell gebaut, aber ohne Oberfläche,
   Fortschritt und Fehleranzeige.

Der Nutzer hat Ansatz 1 gewählt.

## Entwurf

### Python-Sidecar

- `separate.py` behält zusätzlich das Instrumental: Summe der drei übrigen
  Demucs-Quellen (`drums + bass + other`), nicht `Mix − Gesang`, damit
  Normalisierungsreste nicht im Instrumental landen. Der Cache-Schlüssel der
  Gesangsspur bleibt unverändert, damit der vorhandene `.pipeline-cache`
  (Messkorpus) gültig bleibt. Das Instrumental liegt als Geschwisterdatei
  daneben; fehlt es bei vorhandenem Gesang, wird neu getrennt.
- Neue Worker-Aufgabe `kind: "stems"` neben dem bisherigen Pipeline-Auftrag
  (`worker.py`; ohne `kind` bleibt alles wie heute). Eingabe: Audiodatei,
  Zielordner, Dateinamen, Gerät, Cache-Verzeichnis. Ausgabe: zwei fertige
  Dateien im Zielformat, Fortschritt über die bestehenden
  `@@PROGRESS`/`@@ERROR`/`@@JOB`-Zeilen.
- Kodierung nach OGG Vorbis über ffmpeg (liegt schon auf dem PATH, siehe
  `modelBackend.load_audio`). Samplerate und Länge entsprechen der Quelle:
  vor dem Kodieren auf die Samplerate des Originals zurückrechnen, damit
  beide Spuren sampelgenau zum `#AUDIO` laufen.
- Fehler nutzen die bestehenden Arten (`audio_unreadable`, `device_error`,
  `env_missing`, `pipeline_failed`).

### Kern (`src/core/`)

- Neues Modul `src/core/library/stems.ts`:
  - `stemStatus(songDir)`: hat der Song schon beide Kopfzeilen und existieren
    die Dateien? Kopfzeilen, die auf fremde, vorhandene Dateien zeigen,
    zählen als „schon getrennt“ und werden nie überschrieben.
  - `applyStems(songDir, files)`: schreibt `#VOCALS:` und `#INSTRUMENTAL:`
    über `parseSongTxt`/`withHeader`/`serializeSongTxt`
    (`src/core/edit/songTxt.ts`) und die Kodierung aus `decodeSongBytes`
    (`src/core/edit/songFile.ts`), atomar im Songordner. Reihenfolge: erst
    beide Audiodateien fertig, dann der Songtext. So entsteht nie eine
    Kopfzeile ohne Datei.
- `SidecarWorker` (`src/core/create/worker.ts`) bekommt die Aufgabenart
  `stems` im `WorkerJob`.
- Neue Songs: `packageSong.ts` kopiert die beiden Spuren in den Songordner,
  `writeSongTxt.ts` schreibt die beiden Kopfzeilen.

### Desktop

- Hauptprozess: neuer Ablauf `src/desktop/main/stems.ts` mit Start, Abbruch
  und Status über IPC (Vertrag in `src/desktop/shared/ipcContract.ts`,
  Validierung in `validateIpc.ts`). Zustand des Durchlaufs (welche Songs
  erledigt, welche fehlgeschlagen, wo es weitergeht) liegt als JSON in den
  App-Daten über `writeJson` (`src/core/storage/atomicFile.ts`).
- Songliste: **jede UltraStar-`.txt` im Bibliotheksordner**, nicht nur
  DLH-eigene `song.txt` (Nutzerentscheidung). Neue Erkennung neben
  `scanSongFiles` (`src/core/library/inspect.ts`), gleiche Regeln: keine
  Verzeichnis-Symlinks, Medienpfade nur innerhalb des Songordners
  (`safeSongFile`). Eine `.txt` gilt als Song, wenn `parseSongTxt` sie liest
  und sie `#TITLE`, `#ARTIST` und `#AUDIO` oder `#MP3` hat; alles andere
  (Readmes, Lizenztexte) wird still übergangen.
- Mehrere Songtexte, die dieselbe Audiodatei nutzen (Duett-Varianten,
  Editionen): einmal trennen, dann in jeden dieser Songtexte die Kopfzeilen
  schreiben. Gruppiert wird nach aufgelöstem Audiopfad.
- Fremde Songtexte behalten ihre Kodierung (UTF-8 mit/ohne BOM, Windows-1252
  usw., über `decodeSongBytes`); kann eine Datei nicht verlustfrei
  zurückgeschrieben werden, wird sie mit Grund übersprungen statt
  umkodiert.
- Oberfläche: Abschnitt in `LibraryTools.tsx`. Vor dem Start: Anzahl der
  offenen Songs und geschätzter Platzbedarf. Während des Laufs: „Song x von
  y“, aktueller Titel, Abbrechen. Danach: Liste der Fehlschläge mit Grund.
- Nur ein GPU-Auftrag gleichzeitig: während Spurtrennung läuft, warten
  Song-Erstellung und Vokalanalyse (und umgekehrt), statt um den
  Grafikspeicher zu konkurrieren.

### Dateinamen

`<Interpret> - <Titel> [Vocals].ogg` und `<Interpret> - <Titel>
[Instrumental].ogg`, mit derselben Bereinigung wie bestehende Dateinamen.
Gibt es eine gleichnamige Datei schon, die nicht im Songtext steht, wird sie
nicht überschrieben, sondern ein Zähler angehängt.

## Vom Nutzer entschieden

- Alle Songs der Bibliothek, nicht nur neue, und auch Songs aus anderen
  Quellen (jede UltraStar-`.txt`, nicht nur `song.txt`).
- Ansatz 1.
- Fork der Spiele nur, wenn nötig, dann mit späterem Pull-Request.

## Meine Festlegungen (korrigierbar)

- Zwei Spuren statt vier.
- OGG Vorbis statt MP3 (MP3-Encoder-Verzögerung würde die Spuren versetzen).
  Vor dem Bau prüfen, dass Melody Mania OGG über `#VOCALS`/`#INSTRUMENTAL`
  abspielt.
- Fremde, vorhandene Spuren werden nie überschrieben.
- Fehlschläge stoppen den Durchlauf nicht.
- Quelle der Trennung ist `#AUDIO:`, sonst `#MP3:`. Fehlt beides oder zeigt
  ins Leere, wird der Song mit Grund übersprungen.
- Duette werden wie jeder andere Song behandelt (eine Gesangsspur für beide).
- Keine zusätzliche Sicherung des Songtexts: `song.txt.bak` gehört dem Editor
  und darf nicht überschrieben werden. Schutz bietet der atomare Schreibvorgang
  plus ein Test, dass sich außer den zwei Kopfzeilen kein Byte ändert.
- Die Editor-Hilfsdatei `vocals.wav` bleibt, wie sie ist.

## Dem Bauenden überlassen

- Vorbis-Qualitätsstufe (Vorschlag q5) und genaue Fortschrittsgewichte.
- Wie der Zustand des Durchlaufs genau aussieht.
- Ob `vocalAnalysis` (Editor) auf die neuen Spuren zurückgreift, wenn sie
  schon da sind (wäre ein Gewinn, ist aber kein Muss).

## Abnahme

- Ein Testsong mit AAC-`audio.m4a` bekommt beide OGG-Spuren und beide
  Kopfzeilen; Rest des Songtexts byte-gleich (inklusive Kodierung und BOM).
- Abbruch mitten im Durchlauf, App neu starten: Durchlauf setzt beim
  nächsten offenen Song fort; kein Song hat Kopfzeilen ohne Dateien.
- Song mit vorhandenem `#INSTRUMENTAL:` wird übersprungen und nicht verändert.
- Fremder Song `Interpret - Titel.txt` in Windows-1252 bekommt die Kopfzeilen,
  Kodierung bleibt erhalten; zwei Songtexte mit derselben Audiodatei werden
  nur einmal getrennt und beide eingetragen.
- Praxistest: ein getrennter Song in USDX (Regler und Taste K) und in Melody
  Mania (Gesangslautstärke) läuft synchron.
