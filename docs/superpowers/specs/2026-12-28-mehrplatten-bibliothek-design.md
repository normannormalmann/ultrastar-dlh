# Paket A (1.9.0): Bibliothek über mehrere Festplatten, fit für 29.000 Songs

Stand: 28.12.2026. Entscheidungen des Users sind markiert; der Rest ist mein Vorschlag.

## Warum

Gemessen an der Bibliothek des Users am 28.12.:

- **Die App sieht nur einen kleinen Teil der Songs.** `downloaded.json` hat 29.022 Einträge. 27.865 davon stehen unter `J:\Ultrastar`, ein Laufwerk, das es nicht mehr gibt. Die Ordner liegen heute unter `D:\Ultrastar`, der Bibliotheksordner ist `D:\Ultrastar`. `reloadDownloadedEntries` (`state.ts`) blendet alles aus, was nicht unter dem Bibliotheksordner liegt. Die App sieht deshalb nur 1.342 Songs. Für die übrigen fehlen Bibliotheksliste, „schon heruntergeladen“, USDB-Prüfung und Reparatur-Zuordnung.
- **Ein Download kann einen vorhandenen Ordner überschreiben.** Ein Song, der als „nicht heruntergeladen“ gilt, wird beim erneuten Laden in den vorhandenen Ordner geschrieben. `downloadSong` überschreibt `song.txt`, `cover.jpg` und `usdbSource.json` ohne Backup. Dabei gehen Editor-Korrekturen und die Spur-Kopfzeilen verloren.
- **Die Bibliotheksansicht hält 29.000 Einträge nicht durch.** Werden die versteckten Songs wieder sichtbar, wird die Ansicht unbenutzbar. Geprüft am Code:
  - `DownloadedView.tsx` filtert, baut Facetten und sortiert bei jedem Rendern neu. Es gibt kein `useMemo`. Bei 29.000 Einträgen sind das grob 0,1 bis 0,25 s pro Durchgang.
  - `Shell` (`App.tsx:91`) hängt an `event:activeDownloads`, das bis zu 15-mal pro Sekunde und Download feuert. Während einer Queue rendert die Ansicht deshalb pausenlos.
  - Jeder fertige Download liest und schreibt die rund 12 MB große `downloaded.json` (formatiert) und schickt alle Einträge per IPC.
  - `StemTools` plant beim Einblenden, also bei jedem Wechsel in die Bibliothek, einen Lauf über die ganze Platte.
  - Vorschaubilder kommen von USDB, obwohl `cover.jpg` lokal liegt. Bei 500 Zeilen pro Seite sind das bis zu 500 gleichzeitige Anfragen.
- **Mehrere Festplatten (User):** Der User will seine Bibliothek über mehrere Festplatten pflegen. Melody Mania kann das schon: `SongDirs` in seiner `Settings.json` ist eine Liste.

## Ziele

1. **Mehrere Ordner:** Die Bibliothek besteht aus mehreren Ordnern, auch auf verschiedenen Laufwerken. Einer davon ist das Ziel für neue Downloads. **(User)**
2. **Dauerhafte Pfade:** Songs merken sich ihren Ordner und den Pfad darin. Ein geänderter Laufwerksbuchstabe heißt nur noch: den Ordner in den Einstellungen umstellen.
3. **Einmalige Umstellung:** Die vorhandenen Einträge werden einmal umgestellt. Danach sieht die App alle Songs, die es auf der Platte wirklich gibt.
4. **Kein Überschreiben:** Kein Download überschreibt mehr einen vorhandenen Songordner.
5. **Tempo:** Bei 29.000 Songs bleibt die Bibliotheksansicht flüssig, auch während Downloads laufen.

## Nicht-Ziele

- Die Ordner der App in Melody Mania oder UltraStar Deluxe eintragen. Das kommt später; Melody Mania könnte es über `SongDirs`.
- Songs zwischen Festplatten verschieben.
- Mehrere Ordner in der Terminal-Version. Sie nutzt weiter einen Ordner, nämlich das Download-Ziel.
- Die übrigen Befunde der Gegenprüfung: Datensicherheit (Paket B), USDB-Updates (Paket C), Bedienung (Paket D).

## Anti-Ziele

- Ein Eintrag wird gelöscht, weil seine Platte gerade fehlt. Ein abgestecktes Laufwerk darf nichts vergessen lassen.
- Die Umstellung ordnet einen Eintrag dem falschen Ordner zu.
- Die Terminal-Version überschreibt beim Speichern die neue Ordnerliste.

## Ansätze

| Weg | Kern | Abwägung |
|---|---|---|
| A | Nur einmal `J:\…` auf `D:\…` umschreiben, ein Ordner bleibt | klein, aber beim nächsten Buchstabenwechsel dasselbe Problem; mehrere Platten gehen nicht |
| **B (gewählt)** | Ordnerliste mit Kennung, Einträge mit Ordnerkennung plus relativem Pfad, Umstellung beim Start | etwa doppelt so groß, löst beides dauerhaft |
| C | Einträge ganz abschaffen und die Platten bei jedem Start scannen | kein Datenmodell-Problem mehr, aber Minuten Startzeit über 900 GB und kein „offline“ |

## Datenmodell

### Konfiguration (`core/storage/config.ts`)

- **Ordnerliste:** `libraryRoots: { id: string; path: string }[]`. Die `id` ist eine kurze, stabile Zufallskennung und ändert sich nicht, wenn der User den Pfad umstellt.
- **Download-Ziel:** `downloadRootId: string`.
- **`downloadDir` bleibt erhalten** und wird bei jedem Speichern auf den Pfad des Download-Ziels gesetzt. Die Terminal-Version und ältere Versionen lesen dieses Feld.
- **Umstellung beim Laden:** Fehlt `libraryRoots`, entsteht ein Ordner aus `downloadDir`.
- **Kein Überschreiben durch die Terminal-Version:** `saveConfig` mischt künftig in die gespeicherte Datei, statt sie zu ersetzen. Speichert die Terminal-Version nur `downloadDir` und `browser`, bleiben `libraryRoots` und alle übrigen Felder erhalten. Ändert sie `downloadDir`, wird der Pfad des Download-Ziels angepasst.

### Einträge (`core/storage/downloaded.ts`)

- **Neue Felder:** `rootId` und `relDir`. `relDir` ist der Pfad relativ zum Ordner, mit `/` als Trenner.
- **`songDir` bleibt** als absoluter Pfad, abgeleitet beim Laden aus Ordner plus `relDir`. Renderer, Terminal-Version und ältere Versionen arbeiten weiter damit. Gespeichert wird es auch.
- **Offline:** Ein Eintrag, dessen Ordner nicht erreichbar ist, bekommt im Speicher `offline: true`.

### Umstellung beim Start (einmal, danach bei Bedarf)

Für jeden Eintrag ohne `rootId`:
1. Liegt `songDir` unter einem Ordner der Liste, werden `rootId` und `relDir` gesetzt.
2. Sonst probiert die App die letzten 1, 2 und 3 Pfadteile von `songDir` (das deckt alle Ordnerlayouts ab) unter jedem erreichbaren Ordner. Treffer ist der erste Ordner, in dem genau dieser Unterordner existiert und eine `.txt` enthält. Geprüft wird vom längsten Pfad zum kürzesten, damit `T/Tiger` vor `Tiger` gewinnt.
3. Ohne Treffer bleibt der Eintrag unverändert gespeichert und gilt als „nicht gefunden“. Er wird nicht gelöscht.

Weitere Regeln:
- **Protokoll:** In eine Logdatei im Datenverzeichnis kommen Anzahl umgestellter, gefundener und nicht gefundener Einträge sowie die ersten 50 nicht gefundenen Pfade.
- **Backup:** Vor dem ersten Schreiben sichert die App `downloaded.json` einmal als `downloaded.json.before-1.9.0`.
- **Zeitaufwand:** etwa 28.000 `stat`-Aufrufe, also Sekunden, nicht Minuten. Die Umstellung läuft mit Fortschritt (`event:libraryRefreshProgress` gibt es schon). Das Fenster erscheint vorher.

### Entscheidungen nach der Gegenprüfung (gehen dem Text vor)

1. **Zuordnung absichern:** Ein per Suffix gefundener Ordner gilt nur, wenn er zum Eintrag passt:
   - Hat er eine `usdbSource.json`, muss deren `apiId` der des Eintrags entsprechen.
   - Sonst müssen `#ARTIST` und `#TITLE` der `.txt` (ohne Groß-/Kleinschreibung, getrimmt) zu Interpret und Titel des Eintrags passen.
   - Passt nichts, gilt der Eintrag als „nicht gefunden“.
   - Ein Suffix aus nur einem Pfadteil zählt nur, wenn dieser Teil dem `dirName` des Eintrags entspricht.
   - Gemessen am 28.12.: Für 60 von 60 Stichproben genügte es, `J:\Ultrastar` durch `D:\Ultrastar` zu ersetzen. Die Regel ist also meist eine Bestätigung, keine Suche.
2. **Doppelte Einträge:** Zeigen zwei Einträge auf denselben Ordner (nach der Umstellung oder schon vorher), löscht und verschmilzt die Umstellung nichts. Beide bleiben gespeichert. Die Bibliothek zeigt pro Ordner eine Zeile, die mit dem neuesten `downloadedAt`. Die Gültigkeitsprüfung meldet den Rest als „doppelter Eintrag“ mit einer Aktion „Eintrag vergessen“. Diese Aktion entfernt nur den Eintrag in `downloaded.json`, nie Dateien.
3. **Was als „schon heruntergeladen“ zählt:** Einträge erreichbarer und abgesteckter Ordner. Nicht zählen Einträge ohne gefundenen Ordner und Einträge eines entfernten Ordners. Ihre Songs lassen sich wieder in die Queue legen. Legt die Queue einen Song wegen „schon vorhanden“ nicht an, sagt sie das künftig mit Anzahl, statt still zu filtern.
4. **`downloaded.json` bleibt auf der Platte maßgeblich.** Kein verzögertes Schreiben: Main schreibt jede Änderung sofort, aber kompakt (ohne Einrückung) und ohne die Datei vorher neu zu lesen. Es nutzt seine Kopie im Speicher und schreibt über `serializeFile`. Die übrigen Schreiber (Import, Reparatur, Genres, Erstellen, Terminal-Version) lesen und schreiben weiter direkt. Main lädt nach ihren Läufen neu, wie heute. Desktop-App und Terminal-Version gleichzeitig zu betreiben wird wie bisher nicht unterstützt.
5. **Die Terminal-Version ändert `downloadDir`:** Beim nächsten Laden bemerkt die Desktop-App, dass `downloadDir` nicht dem Pfad des Download-Ziels entspricht. Dann fügt sie diesen Pfad als neuen Ordner hinzu (falls noch nicht in der Liste) und macht ihn zum Download-Ziel. Der Pfad eines vorhandenen Ordners wird dabei nie umgebogen. `saveConfig` mischt nur; die Logik dafür sitzt beim Laden in der Desktop-App.

## Verhalten

- **Sichtbarkeit:** Sichtbar sind alle Einträge, deren `rootId` in der Liste steht. Einträge erreichbarer Ordner sind normal. Einträge abgesteckter Ordner erscheinen ausgegraut mit „offline“ und lassen sich weder bearbeiten noch trennen oder reparieren. Einträge ohne Ordner (nicht gefunden) zeigt die Gültigkeitsprüfung wie heute als `trackedMissing`.
- **„Schon heruntergeladen“** zählt über alle Ordner, auch offline. Ein Song auf einer abgesteckten Platte wird nicht noch einmal geladen.
- **Pfadprüfung:** `realSongDir` prüft gegen alle erreichbaren Ordner statt gegen einen. Das ist die Sicherheitsgrenze für jeden Dateizugriff aus dem Fenster.
- **Suchläufe über alle erreichbaren Ordner:** Spuren-Trennen (Plan und Lauf), Gültigkeit & Duplikate, Archiv-Import, Videos reparieren, Genres nachtragen. Duplikate über Ordner hinweg erscheinen als Paar.
- **Neue Downloads** gehen in das Download-Ziel. Ist es offline, verweigert die Queue den Start mit einer Meldung.
- **Kein Überschreiben (Ziel 4):** Existiert der Zielordner eines Downloads schon, nimmt `downloadSong` einen freien Namen, wie `freierZielpfad` in `packageSong.ts`. Das betrifft auch zwei Fassungen desselben Songs im selben Durchlauf. Der Eintrag speichert den tatsächlich genutzten Ordner. Ein vorhandener Ordner wird nie beschrieben.
- **Fehlgeschlagene Downloads:** `failed-downloads.json` bleibt im Download-Ziel. Das Verschieben gehört zu Paket B.

## Einstellungen (Oberfläche)

Der Abschnitt „Bibliothek“ ersetzt das einzelne Feld „Download-Ordner“.
- **Liste der Ordner:** Pfad, Status (erreichbar / offline), Anzahl Songs.
- **Ordner hinzufügen:** über die Ordnerauswahl. Ein Ordner, der in einem anderen liegt (oder umgekehrt), wird abgelehnt, sonst würden Songs doppelt gezählt.
- **Pfad ändern:** für einen umgesteckten Laufwerksbuchstaben. Die Einträge bleiben am Ordner.
- **Als Download-Ziel festlegen.**
- **Entfernen:** nimmt den Ordner aus der Liste. Dateien bleiben unberührt. Die Einträge bleiben in `downloaded.json` und erscheinen wieder, wenn der Ordner erneut hinzukommt. Der letzte Ordner lässt sich nicht entfernen.

Alle Texte gibt es auf Deutsch, Englisch und Spanisch; Zahlen werden über `t.locale` formatiert. README und Tutorial werden in allen drei Sprachen nachgezogen.

## Tempo

- **Bibliotheksansicht:**
  - Filter, Facetten und Sortierung stehen in `useMemo` über `[entries, Filter, Sortierung]`.
  - Für den Textfilter gibt es `useDeferredValue`.
  - Ein einziger `Intl.Collator(t.locale)` übernimmt alle Textsortierungen.
  - „Neueste zuerst“ vergleicht Zeitstempel direkt statt mit `localeCompare`.
  - Gesplittete Sprach- und Genrewerte werden einmal pro Eintrag berechnet.
- **Laufende Anzeigen:** Die Abos `event:activeDownloads`, `event:archiveImportProgress`, `event:libraryRefreshProgress` und `event:genreEnrichProgress` hängen an den kleinen Komponenten, die sie anzeigen, nicht an `Shell` oder der ganzen Ansicht.
- **Spuren-Trennen** plant nur noch auf Knopfdruck. Main merkt sich die letzte Zusammenfassung und gibt sie beim Einblenden mit dem Zeitpunkt zurück („Stand: 14:05“).
- **`downloaded.json`:**
  - Main schreibt `downloaded.json` kompakt und ohne vorheriges Neulesen (siehe Entscheidung 4).
  - Statt der ganzen Liste schickt main `event:downloadedDelta` mit `{ upsert, remove }`. Die ganze Liste kommt nur beim Start und nach einem Neuladen.
- **„Schon heruntergeladen“:** Main führt die Mengen für Kennung und Ordnername inkrementell, statt sie pro Batch neu zu bauen. Nach einem Batch prüft die Queue nur die gerade fertigen Songs.
- **Vorschaubilder:**
  - Die lokale `cover.jpg` geht vor; USDB wird nur gefragt, wenn sie fehlt.
  - Höchstens 4 gleichzeitige Netzabrufe.
  - Die Größenprüfung des Cover-Caches läuft höchstens einmal pro Minute.

## Tests

- **Konfiguration:**
  - Die Umstellung von `downloadDir` auf `libraryRoots` funktioniert.
  - `saveConfig` mischt, die Ordnerliste übersteht ein Speichern der Terminal-Version.
  - `downloadDir` folgt dem Download-Ziel.
- **Einträge-Umstellung mit Temp-Ordnern:**
  - Ein Eintrag unter dem Ordner wird direkt zugeordnet.
  - Ein `J:\…`-Eintrag wird per Suffix gefunden, für jedes Ordnerlayout.
  - Der längere Suffix gewinnt.
  - Ein Eintrag ohne Treffer bleibt gespeichert.
  - Das Backup wird nur einmal angelegt.
  - Ein zweiter Start stellt nichts mehr um.
- **Offline:**
  - Ein abgesteckter Ordner verliert keine Einträge.
  - „Schon heruntergeladen“ zählt seine Songs mit.
  - Die Queue verweigert den Start bei offline-Ziel.
- **Pfadprüfung:** `realSongDir` akzeptiert Pfade unter jedem Ordner und lehnt alles außerhalb ab, auch über Links.
- **Ordner-Regeln:** Verschachtelte Ordner werden abgelehnt, der letzte Ordner lässt sich nicht entfernen.
- **Download:** Ein vorhandener Zielordner wird nicht beschrieben, sondern ein freier Name gewählt. Zwei Fassungen im selben Batch landen in zwei Ordnern.
- **Suchläufe:** Spuren-Plan, Gültigkeitsprüfung, Import und Reparatur sehen Songs aus zwei Ordnern.
- **Delta-Events:** Ein Download sendet ein Delta, keine ganze Liste.
- **Tempo:** Ein Test erzeugt 30.000 Einträge und misst, dass Filtern und Sortieren nur beim Ändern von Eingaben neu laufen. Das prüft der Test über einen Zähler, keine Zeitmessung.

## Dem Bauenden überlassen

- die Form der Delta-Events
- wo die Ordnerprüfung (erreichbar / offline) zwischengespeichert wird und wann sie neu läuft
- wie `StemTools`, Gültigkeitsprüfung und Import intern über mehrere Ordner laufen (nacheinander genügt)
- die genaue Anordnung im Einstellungsabschnitt
