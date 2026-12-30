# USDB-Updates: Hintergrundprüfung mit automatischer Einordnung

Stand: 28.12.2026. Entscheidungen des Users sind als solche markiert; alles andere ist mein Vorschlag.

## Warum

Die Bibliothek des Users hat 29.022 Songs, 28.949 davon mit USDB-ID. Fast alle stammen aus einem Archiv-Import. Für diese Songs gibt es keine `usdbSource.json`, also keine gespeicherte Ausgangsfassung. Heute passiert bei „USDB-Updates prüfen“ Folgendes:

- Weicht die lokale Datei musikalisch von der heutigen USDB-Fassung ab, landet sie als „Unterschied zur aktuellen USDB-Fassung (Erstabgleich)“ in der Liste. Bei einem alten Archiv ist das ein großer Teil der Songs.
- Jeder Eintrag ist ein eigenes Aufklappfeld. Es gibt weder Filter noch Sammelaktionen. Der User muss jeden Song einzeln öffnen und entscheiden.
- Die Ergebnisse leben nur im Fenster (`LibraryTools.tsx`, Schleife im Renderer). Lädt das Fenster neu, sind sie weg.
- Beim Übernehmen wird nur die `song.txt` ersetzt. Video und Ton bleiben die alten, auch wenn das Update GAP oder Timing für ein anderes Video ändert. Der Song läuft dann versetzt.
- Der User kann nicht beurteilen, ob eine Fassung besser ist. Ein Beispiel ist „Tweet – Oops (Oh My)“: BPM 492 und 328, aber jede Note liegt an derselben Millisekunde. Der Unterschied ist nur das Raster, plus feinere Verzierungen und ein Fehler (`ARTIST:` ohne `#`).

## Änderungen nach der Gegenprüfung (gehen dem Text unten vor)

Ein Devil's Advocate hat das Design gegen den Code geprüft. Die folgenden Regeln ersetzen widersprechende Stellen weiter unten.

**Herkunft der Songs (gemessen, 28.12.):** 27.865 der 29.022 Einträge stammen vom März 2026. Eine Stichprobe von 60 Songs ergab: alles App-Downloads, `#MP3` und `#VIDEO` zeigen auf dieselbe Videodatei, keine `usdbSource.json`. Die fehlende Basis heißt also nicht „unbekannte Archivfassung“, sondern „vor Einführung der Basis geladen“. Ein Unterschied zu USDB ist dort fast immer eine echte USDB-Änderung seit März. `downloaded.json` führt die Songs noch unter `J:\Ultrastar`; der Lauf löst Pfade wie heute über `realSongDir` auf.

1. **Keine Kopfzeile geht verloren.** `mergeUsdbText` baut die Datei heute aus den USDB-Kopfzeilen neu und behält nur die acht Medien-Kopfzeilen. Lokale Zusatzzeilen wie `#PREVIEWSTART`, `#MEDLEY…`, `P1`/`P2`-Namen oder eigene Tags fallen weg, ebenso Text nach `E`. Neu: Die Übernahme ersetzt nur Noten und die Kopfzeilen, die USDB hat. Alle lokalen Kopfzeilen, die USDB nicht hat, bleiben. Ein Update, das eine lokale Kopfzeile entfernen würde, ist nie eindeutig.
2. **Musikalische Kopfzeilen sind festgelegt:** BPM, GAP, `#START`, `#END`, `#VIDEOGAP`, `#PREVIEWSTART`, `#MEDLEYSTARTBEAT`, `#MEDLEYENDBEAT`, `#CALCMEDLEY`, `#RESOLUTION`, `#NOTESGAP`, `#RELATIVE`. Beat-basierte Werte vergleicht die Einordnung in Millisekunden. Eine Änderung an `#START` oder `#END` ist `timing`. „Metadaten“ sind nur noch TITLE, ARTIST, GENRE, YEAR, LANGUAGE, EDITION, CREATOR und unbekannte Tags; ARTIST/TITLE bleiben nie eindeutig.
3. **`gridOnly` ist streng:** BPM muss sich tatsächlich unterscheiden, und die mittlere Verschiebung aller Noten muss unter 5 ms liegen. Sonst rutscht eine kleine GAP-Verschiebung durch die Toleranz. Silben werden wörtlich verglichen, auch das führende Leerzeichen (es trennt Wörter, siehe `songTxt.ts`). Zeilenumbrüche müssen nach denselben Noten sitzen; verschobene Umbrüche sind ein Unterschied für die Liste, nicht eindeutig.
4. **Duette** werden pro Stimme verglichen, gruppiert nach `markerKey`, nicht nach Index im Array. `parseSongTxt` legt bei P1, P2, P1 drei Spuren an.
5. **`fixesErrors` nur, wo es sauber geht:** Eindeutig ist nur das Ergänzen von `endMarkerMissing` und `artistTitleMissing` bei sonst gleichen Noten. Lässt sich die lokale Datei nicht parsen (etwa `ARTIST:` ohne `#`), ist der Fall `content` mit dem Fakt „lokale Datei fehlerhaft“; die App übernimmt ihn nicht selbst.
6. **Schalter „Automatisch übernehmen“** neben dem Start, voreingestellt an. Ausgeschaltet läuft die Prüfung nur als Bericht, und die eindeutigen Fälle stehen mit Kategorie in der Liste und lassen sich gesammelt übernehmen. So kann der User einen ersten Lauf ohne Änderungen machen.
7. **Übernahme mit Neudownload in fester Reihenfolge, mit Journal:**
   1. Eintrag ins Journal (Absicht, alte und neue Dateinamen).
   2. Video in einen temporären Namen laden und prüfen: Dauer mindestens bis zum Ende der letzten Note (und bis `#END`, falls gesetzt), sonst Abbruch.
   3. `song.txt` atomar schreiben, mit neuen Noten und Kopfzeilen, die auf die neue Datei zeigen.
   4. Erst danach die alten Medien, alten Spuren und die alte `song.txt` in den Papierkorb.
   5. Journal-Eintrag abschließen.

   Schlägt Schritt 2 fehl, ist nichts geändert. Nach einem Absturz rollt der nächste Start jeden offenen Journal-Eintrag zu Ende oder zurück. Ist eine Datei gesperrt (EBUSY/EPERM, etwa weil Melody Mania oder der Editor sie offen hat), bricht dieser Song ab und meldet das; nichts wird halb ersetzt.
8. **Eigener Download, nicht `downloadSong`:** `downloadSong` sucht ohne USDB-Link bei YouTube und überspringt den Download, wenn schon eine `video.mp4` über 1 MB existiert. Der Neudownload nutzt nur den USDB-Link. Gibt es keinen, gibt es keinen Neudownload, sondern den Hinweis „Timing geändert, kein Video auf USDB verlinkt“. Hat der Link keinen VIDEOGAP, wird `#VIDEOGAP` entfernt statt den alten Wert zu behalten. **Vor dem Bauen** wird an einem bekannten Song geprüft, wie `#VIDEOGAP` wirkt, wenn `#MP3` und `#VIDEO` dieselbe Datei sind; der Plan hat dafür einen eigenen ersten Schritt.
9. **Speicher für Ergebnisse und Protokoll:**
   - Ergebnisse stehen in `usdbUpdates.jsonl`, eine Zeile pro geprüftem Song, angehängt; beim Laden gilt die letzte Zeile pro Song. Gelegentlich (beim Start) wird verdichtet.
   - Das Übernahme-Protokoll steht getrennt in `usdbApplied.jsonl`, nur angehängt, und wird nie automatisch verworfen. „Zustandsdatei kaputt“ betrifft nur die Ergebnisse.
   - Schlüssel ist der Pfad relativ zur Bibliothek plus `apiId`, nicht der absolute Pfad.
10. **Abgelaufener Login:** Liefern fünf Songs hintereinander „Song nicht gefunden“, prüft der Lauf einen bekannten Song. Fehlt auch der, pausiert er mit `usdbLoginRequired`. Fehler-Ergebnisse zählen nie als geprüft; die 30-Tage-Regel überspringt sie nicht.
11. **Papierkorb:**
    - Wiederherstellen arbeitet pro Vorgang (Text, Medien und Spuren zusammen), nicht pro Datei.
    - Der Eintrag in `trash.json` wird vor dem Verschieben geschrieben.
    - Im Papierkorb liegen keine `.txt`-Dateien: die alte `song.txt` heißt dort `song.txt.trashed`. So liest weder diese App noch UltraStar Deluxe, Vocaluxe oder Melody Mania den Papierkorb als Songs ein.
    - Die `.bak`-Datei im Songordner entfällt; die alte `song.txt` liegt stattdessen im Papierkorb.
    - Vor einem Neudownload prüft die App den freien Platz (mindestens 500 MB plus das Dreifache der alten Mediengröße).
12. **Sperren:** Die App übernimmt keinen Song, der im Editor offen ist oder gerade getrennt wird (auch beim Trennen einzelner Songs, das als Nächstes kommt).
13. **Kopfzeilen nur in der lokalen Datei (30.12.):** Eine Kopfzeile, die nur die lokale Datei hat (weder die Basis noch USDB), zählt nicht als eigene Änderung und macht den Song nicht zu `localEdited`, auch eine musikalische nicht. Die Übernahme behält sie immer. Aus den Texten allein lässt sich eine selbst ergänzte Kopfzeile nicht von einer unterscheiden, die USDB gestrichen hat und deren Fassung die App danach als Basis gespeichert hat.

## Ziele

1. Die Prüfung läuft als Hintergrundauftrag im Hauptprozess. Sie lässt sich abbrechen, setzt fort und übersteht einen Neustart. **(User: Weg B)**
2. Jedes Update wird automatisch eingeordnet. Eindeutige Fälle übernimmt die App selbst. **(User)**
3. Alle anderen Fälle sieht der User sortiert, mit einer Zusammenfassung der Unterschiede, mit Filtern und mit Sammelaktionen.
4. Beim Übernehmen eines Updates mit geändertem Timing lädt die App Video und Ton neu, vom auf USDB verlinkten YouTube-Video. **(User)**
5. USDB wird nicht überlastet.

## Nicht-Ziele

- Keine Bewertung der Qualität anhand des Audios, etwa ein Vergleich der Noten mit dem gemessenen Gesang. Das wäre eine spätere Ausbaustufe.
- Keine automatische Entscheidung bei inhaltlichen Änderungen wie Noten, Tonhöhen oder Text.
- Keine Änderung am Download-Ablauf für neue Songs.

## Anti-Ziele (das darf nie passieren)

- Eine Datei, die der User seit der letzten Basis selbst bearbeitet hat, wird automatisch überschrieben.
- Eine Datei oder ein Medium geht verloren. Jede Übernahme hinterlässt ein Backup. Ersetzte Medien und Spuren landen im Papierkorb der App, nie direkt im Nichts. Ein fehlgeschlagener Neudownload lässt die alten Medien unangetastet.
- Durch die Prüfung wird das USDB-Konto des Users gesperrt.

## Ansätze

| Weg | Kern | Abwägung |
|---|---|---|
| A | Prüfschleife bleibt im Renderer; nur Einordnung, Speichern und Auto-Übernahme kommen dazu | wenig Umbau, aber ein 8-Stunden-Lauf hängt am offenen Fenster |
| **B (gewählt)** | Hintergrundauftrag im Hauptprozess, wie `stems.ts`: Zustandsdatei, Fortschritts-Events, Abbruch, Fortsetzen | mehr Umbau, aber passt zur Menge und zu einem vorhandenen Muster |
| C | Prüfung nur bei Bedarf (beim Öffnen eines Songs) | passt nicht zum Ziel, die Bibliothek aufzuräumen |

## Einordnung (Kern, `src/core/library/usdbClassify.ts`)

Eingabe sind die lokale `song.txt` und die USDB-Fassung, wie `remoteTextOf` sie liefert. Optional kommt die gespeicherte Basis aus `usdbSource.json` dazu. Ausgabe ist eine Kategorie mit einer Liste von Unterschieden.

### Begriffe

- **Musikalische Kopfzeilen:** BPM, GAP und alles, was in die Noten-Zeitachse eingeht.
- **Metadaten:** TITLE, ARTIST, GENRE, YEAR, LANGUAGE, EDITION, CREATOR und alle sonstigen Kopfzeilen, außer den lokalen (`LOCAL_HEADERS` in `usdbUpdates.ts`).
- **Zeitachse einer Note:** Beginn und Ende in Millisekunden. Bei absoluten Dateien gilt `GAP + Beat × 60000 / (BPM × 4)`. Bei `RELATIVE`-Dateien werden die Zeilenoffsets vorher aufaddiert. Duette werden pro Stimme verglichen.
- **Note gleich:** Silbe gleich (nach Trimmen, aber `~` zählt mit), Tonhöhe gleich, Notentyp gleich. Beginn und Ende weichen höchstens um die Toleranz ab.
- **Toleranz:** ein halber Beat des gröberen der beiden Raster, höchstens 25 ms. Das deckt Rundung beim Umrechnen ab, aber keine echte Verschiebung.

### Kategorien

Geprüft wird von oben nach unten. Die erste Kategorie, deren Bedingung zutrifft, gilt. „Eindeutig“ heißt: Die App übernimmt automatisch.

| Kategorie | Bedingung | Eindeutig |
|---|---|---|
| `identical` | `musicalRevision` gleich (wie heute) | – (nur Basis speichern, kein Eintrag) |
| `localEdited` | Eine Basis existiert, und die lokale Datei weicht musikalisch von ihr ab | nein, nie |
| `gridOnly` | Alle Noten gleich im Sinne der Toleranz, nur BPM/Raster anders, eventuell Zeilenumbrüche verschoben | **ja** |
| `metadataOnly` | Noten und Zeitachse identisch, nur Metadaten anders | **ja**, außer ARTIST/TITLE (siehe unten) |
| `fixesErrors` | Die lokale Datei hat Fehler aus `inspectLibrary` (Schweregrad `error`), die USDB-Fassung hat sie nicht, und sonst ist nichts anders als in `gridOnly`/`metadataOnly` | **ja** |
| `timing` | Gleiche Silben, Tonhöhen und Typen in gleicher Reihenfolge, aber Zeitachse außerhalb der Toleranz (Einsätze oder GAP verschoben) | nein |
| `content` | Alles andere: Noten hinzugefügt oder entfernt, Tonhöhen, Silben oder Typen geändert | nein |

**ARTIST und TITLE (meine Entscheidung nach der Gegenprüfung):** Ändert ein Update Interpret oder Titel, ist es nie eindeutig. Ordnername und Bibliothekseintrag hängen an diesen Werten, deshalb sieht der User solche Fälle selbst. Übernimmt er sie, aktualisiert die App den Eintrag in `downloaded.json`. Der Ordner wird nicht umbenannt.

**Fehler, die zählen:** Für `fixesErrors` zählen nur Fehler im Text und im Format: `endMarkerMissing`, `artistTitleMissing`, `bpmInvalid`, `gapInvalid`, `noteInvalid`, `noteOverlap` sowie ein Kopfzeilenfehler wie `ARTIST:` ohne `#`. Medienfehler wie `audioMissing`, `mediaMissing` oder `trackedMissing` kann eine USDB-Fassung nicht beheben.

Kombinationen aus `gridOnly`, `metadataOnly` und `fixesErrors` bleiben eindeutig. Steckt zusätzlich eine `timing`- oder `content`-Änderung darin, gilt die strengere Kategorie.

`localEdited` hängt nur an einer vorhandenen Basis. Archiv-Songs ohne Basis gelten nicht als vom User bearbeitet. **Vorschlag:** Das ist vertretbar, weil die eindeutigen Kategorien die Musik nicht verändern und immer ein Backup entsteht.

### Zusammenfassung der Unterschiede

Pro Song liefert die Einordnung zählbare Fakten, die die Oberfläche übersetzt:
- Noten hinzugefügt/entfernt
- Tonhöhen geändert
- Silben geändert
- Typwechsel (z. B. „4 × Rap → Freestyle“)
- GAP-Verschiebung in ms
- mittlere und größte Einsatzverschiebung in ms
- BPM alt/neu
- geänderte Metadaten mit alt/neu
- behobene und neu hinzukommende Gültigkeitsfehler

Die Fakten kommen als Codes mit Zahlen, nicht als Text. Den Text erzeugt i18n.

## Hintergrundauftrag (Hauptprozess, `src/desktop/main/usdbUpdates.ts`)

Aufgebaut nach dem Muster von `src/desktop/main/stems.ts`.

- **Start:** `usdbUpdates:start({ scope })`.
  - `scope` ist entweder alle Songs mit `apiId > 0` oder die aktuell gefilterte Liste. Der Renderer schickt dann die `songDir`s mit.
  - Läuft schon ein Lauf, wird der zweite Start ignoriert.
- **Drossel:** höchstens ein USDB-Abruf pro Sekunde, für alle Abrufe des Auftrags zusammen, also auch Neuabruf beim Übernehmen und `getYoutubeLinksById`. Der Wert ist eine vorsichtige Annahme, keine von USDB dokumentierte Grenze. Die heutige Schleife wartet 250 ms plus Abrufzeit, die neue ist also langsamer. Meldet USDB HTTP 429 oder 503, wartet der Auftrag 60 s und verdoppelt danach den Abstand. 29.000 Songs dauern damit etwa 8 Stunden. Fehlt der Login, gibt es den Fehler `usdbLoginRequired` wie heute.
- **Zustandsdatei:** `usdbUpdates.json` im Datenverzeichnis. Sie wird nach jedem Song atomar geschrieben (`writeJson`) und enthält:
  - die Songs des Laufs,
  - die Position, bis zu der geprüft ist,
  - pro geprüftem Song das Ergebnis: Kategorie, Fakten, `localRevision`, `remoteRevision`, `checkedAt`, Fehlercode,
  - das Protokoll der automatischen Übernahmen.

  Kandidatentexte werden nicht gespeichert. Sie werden beim Übernehmen frisch geholt, siehe unten.
- **Fortsetzen:** Ein neuer Start mit vorhandener Zustandsdatei für denselben Umfang macht an der gespeicherten Position weiter.
- **Spätere Läufe (meine Entscheidung):** Ein neuer Lauf prüft nur Songs, die noch nie geprüft wurden oder deren `checkedAt` älter als 30 Tage ist. Erledigt der User einen offenen Eintrag (übernommen oder lokal behalten), verschwindet er aus der Liste. Dafür speichert die Zustandsdatei Ergebnisse pro `songDir`, nicht nur pro Lauf. „Alles neu prüfen“ setzt die Zeitstempel zurück.
- **Neben dem Spuren-Trennen (meine Entscheidung):** Beide Aufträge schreiben `song.txt`, und ein Neudownload ersetzt den Ton, den das Trennen gerade lesen könnte. Deshalb verweigert die App den Start des einen Auftrags, solange der andere läuft, mit einer Meldung. Einzelne Schreibzugriffe laufen wie heute über `serializeFile`.
- **Abbruch:** `usdbUpdates:cancel`. Der laufende Abruf darf noch zu Ende gehen, danach ist Schluss. Der Stand bleibt.
- **Events:**
  - `event:usdbUpdatesProgress` mit `{ done, total, autoApplied, needsReview, errors, current: { artist, title } }`, gedrosselt wie beim Spuren-Trennen. Am Ende kommt `null`.
  - `event:usdbUpdatesChanged`, wenn sich die Ergebnisliste ändert.
- **Abfrage:** `usdbUpdates:list()` liefert die gespeicherten Ergebnisse ohne Volltexte. `usdbUpdates:detail(songDir)` liefert für einen Song die drei Texte (Basis, lokal, Vorschlag). Dafür fragt die App USDB frisch ab.
- **Automatische Übernahme:** Ist ein Song eindeutig, übernimmt der Lauf ihn sofort über `applyUsdbCandidate`. Dabei entsteht das Backup `song.txt.<ts>.bak` wie heute, und die Basis wird gespeichert. Ins Protokoll kommen `songDir`, Backup-Pfad, Kategorie, Zeitpunkt und `revisionOf` der neu geschriebenen Datei.
- **Rückgängig:** `usdbUpdates:undo(songDir | "all")`. Das Backup wird nur zurückgespielt, wenn die aktuelle `song.txt` noch genau die geschriebene ist, erkennbar an der Revision. Sonst meldet die App „inzwischen geändert“ und lässt die Datei in Ruhe. Die Basis wird dabei auf den Stand vor der Übernahme zurückgesetzt. Gab es keine Basis, wird die Datei entfernt.

## Übernehmen von Hand und Neuladen der Medien

- **Übernehmen:** `usdbUpdates:apply({ songDirs })` übernimmt einen oder viele Songs. „Lokale Fassung behalten“ für einen oder viele Songs speichert nur die Basis, wie `keepLocal` heute.
  - Vor dem Schreiben holt die App die USDB-Fassung frisch. Ist sie nicht mehr die geprüfte (`remoteRevision` anders), wird der Song neu eingeordnet statt übernommen. Dasselbe gilt, wenn die lokale Datei nicht mehr die geprüfte ist (`localRevision` anders).
- **Medien bei `timing`:** Hat der übernommene Song die Kategorie `timing`, lädt die App Video und Ton neu. **(User)** Die Quelle ist dieselbe wie beim Download: `getYoutubeLinksById`, erster Link, dessen `videoGap`. Ohne Link gibt es keinen Neudownload, sondern einen Hinweis.
  - **Archiv-Songs mit eigener MP3 (User: Variante a):** Auch sie bekommen die YouTube-Datei, genau wie ein App-Download. Die App lädt eine `video.mp4` und richtet `#MP3` und `#VIDEO` darauf aus; `#AUDIO` wird entfernt. Hatte der Song kein Video, hat er danach eins. Der Grund: Das neue Timing gehört zu genau diesem Video. `#COVER` und `#BACKGROUND` bleiben unverändert.
  - Der Download geht zuerst in einen temporären Dateinamen im Songordner. Erst nach Erfolg wandern die alten Medien (die Dateien hinter `#MP3`, `#AUDIO`, `#VIDEO`) in den Papierkorb, und die neue Datei bekommt ihren Namen. Bis dahin bleiben die alten unangetastet. Bei einem Fehler bleibt alles beim Alten, und der Fehler steht beim Song.
  - `#VIDEOGAP` kommt aus dem USDB-Link, wie beim Download.
  - Bei `content` lädt die App keine Medien neu. **Vorschlag:** Inhaltliche Änderungen hängen nicht am Video.
- **Getrennte Spuren:** Wird der Ton ersetzt, passen vorhandene Spuren (`#VOCALS`/`#INSTRUMENTAL`) nicht mehr. Die App entfernt dann beide Kopfzeilen und verschiebt die beiden Spurdateien in den Papierkorb. Der Song taucht beim nächsten „Spuren trennen“ wieder als offen auf. **Vorschlag:** Veraltete Spuren wären schlimmer als keine, denn Melody Mania würde den alten Gesang über das neue Instrumental legen.
- **Bibliothek:** Ein Neudownload aktualisiert die Bibliothek (`downloaded.json`) nur, wenn sich Felder ändern, die dort stehen.

## Papierkorb der App (User)

Alles, was dieser Umbau ersetzt (alte Medien, alte Spuren), verschiebt die App in einen eigenen Papierkorb, statt es zu löschen.

- **Ort:** `.dlh-papierkorb` im Wurzelordner der Bibliothek. Er liegt auf demselben Laufwerk, damit das Verschieben ein schnelles Umbenennen bleibt und keine Kopie über Laufwerke hinweg wird. Pro Vorgang entsteht ein Unterordner mit Zeitstempel. Die Bibliotheksprüfung, das Spuren-Trennen und der Import überspringen den Ordner.
- **Verzeichnis:** Zu jedem Eintrag gibt es eine Zeile in `trash.json` im selben Ordner: Ursprungspfad, Song (Interpret, Titel, `songDir`), Grund (z. B. „USDB-Update: Medien neu geladen“), Zeitpunkt und Größe.
- **Ansicht:** Ein neuer Bereich „Papierkorb“ zeigt alle Einträge mit Song, Datei, Größe, Datum und Grund, dazu die Gesamtgröße.
  - Jede Zeile hat ein Kontrollkästchen, dazu gibt es „Alle auswählen“.
  - **Endgültig löschen** gilt für die Auswahl, **Papierkorb leeren** für alles. Beides fragt vorher nach, mit Anzahl und Größe.
  - **Wiederherstellen** legt eine Datei an ihren Ursprungsort zurück, aber nur, wenn dort nichts Neues liegt. Sonst meldet die App, dass die Datei inzwischen ersetzt wurde.
- **Rückgängig bei Updates:** „Rückgängig“ im Update-Protokoll stellt die `song.txt` aus dem Backup und die Medien aus dem Papierkorb wieder her. Das gilt jetzt auch für Übernahmen von Hand mit Neudownload.
- Der Papierkorb ist allgemein gebaut. Spätere Funktionen, die Dateien ersetzen, nutzen ihn mit.

## Oberfläche (Bibliothekswerkzeuge, ersetzt den heutigen USDB-Teil von `LibraryTools.tsx`)

- **Knöpfe:** „USDB-Updates prüfen (n)“ für alle oder für den Filter, „Fortsetzen“ bei vorhandenem Stand, „Abbrechen“, „Neu prüfen“.
- **Fortschritt:** Balken mit „x von y · a automatisch übernommen · b zu prüfen · c Fehler“ und dem aktuellen Song.
- **Zusammenfassung nach Kategorie** als Zähler, die zugleich Filter sind:
  - automatisch übernommen
  - Timing geändert
  - Inhalt geändert
  - von dir bearbeitet
  - Fehler
- **Liste:**
  - Sie zeigt eine Zeile pro Song mit Kategorie und Kurzfassung, z. B. „+38 Noten · 12 Tonhöhen · GAP +65 ms“.
  - Sie lädt beim Scrollen nach, wie die Bibliothek.
  - Jede Zeile hat ein Kontrollkästchen. Dazu kommt „alle im Filter auswählen“.
  - Für die Auswahl gibt es zwei Aktionen: „Übernehmen“ und „Lokale Fassung behalten“.
- **Detail:** Aufklappen zeigt die Fakten und die drei Texte wie heute. Die Texte holt die App erst beim Aufklappen über `usdbUpdates:detail`.
- **Protokoll:** Hier steht die Liste der automatischen Übernahmen mit „Rückgängig“ pro Song und für alle.
- Alle Texte kommen in de/en/es. Zahlen werden über `t.locale` formatiert.

## Tests

- **Kern `usdbClassify`:**
  - jede Kategorie mit kleinen Beispieltexten
  - das Oops-Beispiel als Fixture: Raster 492/328 mit identischer Zeitachse ergibt `gridOnly`, sobald Silben, Tonhöhen und Typen gleich sind; die echte Fassung mit mehr Noten ergibt `content`
  - eine RELATIVE-Datei
  - ein Duett
  - die Toleranzgrenze (knapp drin und knapp draußen)
  - eine reine GAP-Verschiebung ergibt `timing`
  - `fixesErrors` mit fehlendem `#` und mit einem Zeilenumbruch in einer Note
- **Hauptprozess, mit gefälschtem USDB-Abruf:**
  - Drossel
  - Fortsetzen nach Abbruch
  - Zustandsdatei korrupt, dann frischer Lauf
  - Auto-Übernahme mit Backup und Protokoll
  - „Rückgängig“ nur bei unveränderter Datei
  - Übernehmen mit veralteter `remoteRevision` ordnet neu ein
  - Medien-Neudownload: Erfolg ersetzt die Medien, schiebt alte Medien und Spuren in den Papierkorb und stellt die Kopfzeilen um. Bei einem Archiv-Song mit eigener MP3 und ohne Video entsteht danach ein Song mit `video.mp4`. Ein Fehler lässt alles stehen.
  - Papierkorb: Verschieben mit Verzeichniseintrag, Wiederherstellen (auch die Weigerung, wenn am Ursprungsort eine neue Datei liegt), Löschen der Auswahl, Leeren, Überspringen des Ordners beim Scan.
- **Ende:** `null`-Fortschritt am Ende, auch bei Fehlern.

## Dem Bauenden überlassen

- die genaue Form von Zustandsdatei und IPC-Typen
- ob die Einordnung `parseSongTxt` erweitert oder einen eigenen Zeitachsen-Helfer bekommt
- die Drossel-Implementierung
- die Seitengröße der Liste
- wie die alte Renderer-Schleife und die IPC-Kanäle `library:usdbCheck` und `library:usdbApply` abgelöst werden; Tests und i18n-Schlüssel müssen mitziehen
