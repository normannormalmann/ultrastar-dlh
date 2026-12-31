🇩🇪 Deutsch | 🇬🇧 [English](TUTORIAL.en.md) | 🇪🇸 [Español](TUTORIAL.es.md)

# Tutorial: UltraStar - Dirty Little Helper

Dieses Tutorial führt dich von der Installation bis zur fertig gepflegten Karaoke-Bibliothek — Schritt für Schritt. Du brauchst keine Vorkenntnisse.

> Die Bilder zeigen eine Demo-Bibliothek mit erfundenen Interpreten und Titeln. Deine App sieht genauso aus, nur mit deinen Songs.

**Inhalt**
1. [Installation & erster Start](#1-installation--erster-start)
2. [Grundeinstellungen](#2-grundeinstellungen)
3. [Bestehende Sammlung importieren](#3-bestehende-sammlung-importieren)
4. [Songs suchen und herunterladen](#4-songs-suchen-und-herunterladen)
5. [Massen-Downloads mit der Queue](#5-massen-downloads-mit-der-queue)
6. [Die Bibliothek: filtern, sortieren, finden](#6-die-bibliothek-filtern-sortieren-finden)
7. [Genres automatisch nachtragen](#7-genres-automatisch-nachtragen)
8. [Videos reparieren](#8-videos-reparieren)
9. [Songs selbst erstellen](#9-songs-selbst-erstellen)
10. [Noten korrigieren: der Korrektur-Editor](#10-noten-korrigieren-der-korrektur-editor)
11. [Bibliothek prüfen, USDB-Updates und Papierkorb](#11-bibliothek-prüfen-usdb-updates-und-papierkorb)
12. [Live-Vocals in Melody Mania](#12-live-vocals-in-melody-mania)
13. [Problemlösung](#13-problemlösung)

---

## 1. Installation & erster Start

1. Lade die neueste `UltraStar-DLH-Setup-*.exe` von den [Releases](https://github.com/normannormalmann/ultrastar-dlh/releases) herunter. Für Linux liegt dort ein `UltraStar-DLH-*.AppImage` — ausführbar machen und starten.
2. Führe die Datei aus. Windows SmartScreen zeigt eine Warnung (die App ist nicht signiert): klicke **„Weitere Informationen" → „Trotzdem ausführen"**. Die Installation läuft ohne weitere Fragen durch und startet die App.
3. Beim ersten Start passiert automatisch:
   - Die App legt ein anonymes **USDB-Konto** an und meldet sich an.
   - Fehlen **yt-dlp**, **ffmpeg** oder **Deno** (damit löst yt-dlp die JavaScript-Prüfungen von YouTube), lädt die App sie selbst herunter. Du musst nichts tun.
   - Die App fragt als Erstes, **wo deine Songs liegen sollen**. Der Vorschlag ist `Musik\UltraStar`; über **„Anderen Ordner wählen…“** nimmst du einen eigenen. Ohne diese Antwort geht es nicht weiter. Der Installationsordner der App ist als Ziel gesperrt, weil Windows ihn bei jedem Update ersetzt. Lagen deine Songs bisher dort, bietet die App nach dem Update an, sie zu verschieben.

Links siehst du die Seitenleiste mit allen Bereichen, unten die **Status-Punkte**: USDB-Anmeldung, yt-dlp, ffmpeg, Deno und KI (die KI-Umgebung für das [Erstellen eigener Songs](#9-songs-selbst-erstellen)). Grün heißt startklar, gelb heißt „wird noch geprüft“. Der KI-Punkt bleibt rot, bis du die KI-Umgebung einrichtest — für Suchen und Herunterladen brauchst du sie nicht, der rote Punkt stört dabei nicht.

> **Updates:** Die App meldet sich selbst, wenn eine neue Version vorliegt: **Einstellungen → App → „Auf Updates prüfen"**, herunterladen, **„Neu starten und installieren"**. Weil der Installer nicht signiert ist, fragt SmartScreen auch beim Update noch einmal. Von Hand geht es weiterhin: Eine neue Version installierst du einfach über die alte — Einstellungen, Bibliothek und Queue bleiben erhalten.

> **Tour und Neuigkeiten:** Beim ersten Start bietet die App eine kurze Tour an, nach einem Update zeigt sie, was neu ist. Beides holst du in den **Einstellungen** unter **App** zurück: **„Tour noch einmal ansehen“** und **„Neuigkeiten anzeigen“**.

## 2. Grundeinstellungen

Öffne **Einstellungen** (Zahnrad in der Seitenleiste):

![Einstellungen](screenshots/de/settings.png)

- **Bibliothek:** Die Ordner, in denen deine Songs liegen (sollen) — z.B. `D:\UltraStar\Songs`. Neue Downloads gehen in das **Download-Ziel**, siehe [Bibliothek über mehrere Festplatten](#bibliothek-über-mehrere-festplatten). *Das sind dieselben Ordner, die du in Melody Mania als Song-Ordner bzw. in UltraStar Deluxe als SongDir einträgst.*
- **Browser für YouTube-Cookies:** Wähle den Browser, in dem du bei YouTube **angemeldet** bist (z.B. Edge, Chrome oder Firefox). YouTube blockiert anonyme Downloads häufig; mit deinen Browser-Cookies umgeht die App das. Wichtig beim Herunterladen: Browser schließen, sonst ist seine Cookie-Datenbank gesperrt.
- **Downloads:**
  - *Ordnerstruktur neuer Downloads* — wie neue Songs abgelegt werden:
    - `Artist - Titel` (flach): alles in einer Ebene — Standard.
    - `Artist / Artist - Titel`: ein Unterordner je Interpret.
    - `A / Artist - Titel`: Unterordner nach Anfangsbuchstabe.
    Die Beispielzeile darunter zeigt den Pfad live. UltraStar Deluxe kommt mit allen Varianten (auch gemischt) klar; bereits vorhandene Songs werden nicht verschoben.
  - *Parallele Downloads* (1–5): Wie viele Songs gleichzeitig laden. 2–3 ist ein guter Standard.
  - *Video-Qualität*: max. 720p spart Platz, max. 1080p ist Standard, „Beste verfügbare" nimmt, was YouTube hergibt.
- **Genre-Quelle:** siehe [Kapitel 7](#7-genres-automatisch-nachtragen).

**„Speichern"** unter der Genre-Quelle übernimmt diese Einstellungen — und auch die Sprache (siehe unten).

Weiter unten stehen diese Bereiche:

- **Tools:** Woher yt-dlp, ffmpeg und Deno kommen („System" = schon installiert, „App-verwaltet" = von der App geladen). Fehlt eines, holt **„Fehlende Tools automatisch installieren"** es nach. **„Cover-Cache leeren"** löscht zwischengespeicherte Vorschaubilder der Suche.
- **KI-Umgebung (Song-Erstellung):** Status und Einrichtung, siehe [Kapitel 9](#9-songs-selbst-erstellen).
- **App:** installierte Version und **„Auf Updates prüfen"**.
- **Sprache:** Deutsch, Englisch oder Spanisch. Die Oberfläche wechselt sofort; dauerhaft gespeichert wird die Wahl mit „Speichern" weiter oben. Ohne eigene Wahl folgt die App der Sprache deines Systems.

### Bibliothek über mehrere Festplatten

Unter **Einstellungen → Bibliothek** stehen alle deine Song-Ordner, jeweils mit Pfad, Status („erreichbar" oder „offline") und Anzahl Songs. Änderungen hier gelten sofort, ohne „Speichern".

- **Ordner hinzufügen:** **„Ordner hinzufügen…"** wählen. Die Ordner dürfen auf verschiedenen Festplatten liegen, aber nicht ineinander, sonst würden Songs doppelt gezählt. Liegen dort schon Songs, die die App noch nicht kennt, hol sie mit dem [Archiv-Import](#3-bestehende-sammlung-importieren) in die Liste.
- **Download-Ziel:** Neue und selbst erstellte Songs landen in genau einem Ordner. Mit **„Als Download-Ziel festlegen"** wechselst du ihn.
- **Laufwerksbuchstabe geändert?** Beim betroffenen Ordner **„Pfad ändern…"** wählen und den neuen Ort angeben. Die Einträge bleiben am Ordner, nichts wird neu geladen. Den Ordner dafür nicht entfernen und neu hinzufügen: Unter neuem Pfad würden die Einträge nicht wiedererkannt.
- **Festplatte nicht angeschlossen:** Ihre Songs bleiben in der Bibliothek, ausgegraut mit „Offline". Sie zählen weiter als vorhanden und werden nicht erneut heruntergeladen. Nach dem Anschließen unter **Heruntergeladen** auf **„Aktualisieren"** klicken. Ist das Download-Ziel offline, startet die Queue nicht.
- **„Entfernen":** nimmt den Ordner nur aus der Liste, deine Dateien bleiben unberührt. Fügst du denselben Ordner später wieder hinzu, erscheinen seine Songs wieder. Der letzte Ordner lässt sich nicht entfernen.

**Einmalige Umstellung bei 1.9.0:** Beim ersten Start ordnet die App jeden bisherigen Eintrag seinem Ordner zu, auch wenn sich der Laufwerksbuchstabe inzwischen geändert hat. Das kann bei großen Sammlungen etwas dauern, ein Fortschrittsbalken zeigt den Stand. Vor der ersten Änderung sichert sie die alte Liste als `downloaded.json.before-1.9.0` neben `downloaded.json` (unter Windows in `%LOCALAPPDATA%\ultrastar-cli\Cache`). Einträge, zu denen kein Ordner gefunden wird, werden nicht gelöscht. Liegen sie auf einer Festplatte, die gerade fehlt, füge deren Ordner hinzu; die App ordnet sie dann zu.

Zeigen mehrere Einträge auf denselben Ordner, meldet **„Gültigkeit & Duplikate prüfen"** einen „Doppelten Eintrag". **„Eintrag vergessen"** entfernt nur den überzähligen Listeneintrag, nie Dateien; **„Alle bereinigen"** tut das nach einer Rückfrage für alle betroffenen Ordner auf einmal; Ordner mit verschiedenen USDB-Nummern bleiben dabei stehen.

## 3. Bestehende Sammlung importieren

Du hast schon Songs auf der Platte? Dann zuerst importieren — sonst kennt die App deinen Bestand nicht und würde Songs doppelt herunterladen.

1. Stelle sicher, dass deine Sammlung unter **Einstellungen → Bibliothek** eingetragen ist (Kapitel 2).
2. Öffne **Heruntergeladen** in der Seitenleiste → klicke **„Archiv importieren"**.
3. Die App scannt alle Song-Ordner (auch eine Ebene verschachtelt, z.B. `ABBA\ABBA - Waterloo\`) und übernimmt jeden Ordner mit einer Songdatei (meist `song.txt`, es geht aber [jeder Name](#songdateien-mit-beliebigem-namen)) — **ohne irgendetwas herunterzuladen**. Bei großen Sammlungen (10.000+) dauert das einige Minuten; ein Fortschrittsbalken zeigt den Stand.
4. Ergebnis-Meldung lesen: „N Songs importiert (davon X ohne Video — Reparatur ausführen) · M bereits vorhanden". Songs **ohne Video** erscheinen erst nach einer [Reparatur](#8-videos-reparieren) in der Liste, sind aber bereits gegen Doppel-Downloads geschützt.

**Gut zu wissen:**
- Der Import liest Sprache, Genre, Jahr & Co. direkt aus den song.txt-Dateien — deine Filter funktionieren sofort.
- Ein **erneuter** Klick auf „Archiv importieren" schadet nie: Er findet neue Ordner und ergänzt fehlende Metadaten bei bereits importierten Einträgen.
- Hast du Ordner außerhalb der App gelöscht oder geändert: **„Aktualisieren"** klicken — die App prüft den Bestand neu.

## 4. Songs suchen und herunterladen

1. Öffne **Suche** (Lupe). Gib Interpret und/oder Titel ein, `Enter` oder „Suchen".
2. Die Tabelle zeigt Cover, Interpret, Titel, Sprachen, Bewertung (★) und Views. Bereits vorhandene Songs tragen ein grünes **✓** — bei ihnen gibt es nichts zu tun.

![Suchergebnisse](screenshots/de/search.png)

3. **Filter** aufklappen (Schieberegler-Symbol) für mehr Kontrolle:
   - **Sprache, Genre, Jahr** — filtern serverseitig über die *gesamte* Datenbank, nicht nur die aktuelle Seite.
   - **Sortierung** + Richtung (z.B. „Bewertung absteigend" für die beliebtesten zuerst).
   - **Nur Golden Notes / Nur Songcheck** — Qualitätsmerkmale der Datenbank.
   - **Bestand:** „Nur fehlende" blendet aus, was du schon hast — perfekt zum Stöbern nach Neuem.
   - Filteränderungen suchen automatisch neu (ein kleiner Zähler am Filter-Knopf zeigt aktive Filter).

![Suchfilter](screenshots/de/search-filters.png)

4. **Herunterladen:** Der ⬇-Knopf an der Zeile lädt den Song sofort. Unten erscheint die Download-Leiste mit Fortschritt. Ein kompletter Song (Text + Cover + Video) dauert je nach Video meist unter einer Minute.

Der fertige Song liegt danach als Ordner in deinem Download-Ordner — mit `song.txt`, `cover.jpg` und `video.mp4` — und ist sofort in UltraStar Deluxe singbar (dort ggf. „Songs neu einlesen").

## 5. Massen-Downloads mit der Queue

Für alles, was mehr als ein paar Songs sind:

1. In der Suche sammeln:
   - **„＋ Queue"** an der Zeile: einzelner Song.
   - **„＋ Seite in Queue"**: alle (sichtbaren) Treffer der aktuellen Seite.
   - **„＋ Alle N Seiten"**: *jede* Seite der aktuellen Suche — z.B. „Sprache: German, Genre: Schlager" komplett. Respektiert alle aktiven Filter.
   - **„Ganze Datenbank in Queue"**: wirklich alles (zehntausende Songs — Bestätigungsdialog).
   Bereits vorhandene oder schon eingereihte Songs werden automatisch übersprungen; der Zähler an „Queue" in der Seitenleiste wächst entsprechend.
2. Öffne **Queue** → **„▶ N Songs herunterladen"**. Die App arbeitet die Liste mit der eingestellten Parallelität ab.

![Queue mit Fehlgeschlagenen](screenshots/de/queue.png)

3. Du kannst jederzeit **abbrechen** (nach dem laufenden Schwung) — die Queue bleibt gespeichert, auch über App-Neustarts und Abstürze hinweg. „▶" macht später einfach weiter.
4. **Fehlgeschlagene Downloads** landen im aufklappbaren Bereich darunter (häufigste Ursache: YouTube-Bot-Schutz → siehe [Problemlösung](#13-problemlösung)). „↻ Erneut" legt sie wieder in die Queue; zusätzlich liegt im Songs-Ordner eine `failed-downloads.xlsx` mit allen Details.

Unter den Downloads steht der Bereich **Erstellungen** für selbst gebaute Songs — mehr dazu in [Kapitel 9](#9-songs-selbst-erstellen).

## 6. Die Bibliothek: filtern, sortieren, finden

**Heruntergeladen** ist deine Bestandsansicht:

![Bibliothek](screenshots/de/library.png)

- **Textfilter** sucht in Interpret und Titel.
- **Sprache/Genre-Dropdowns** zeigen nur Werte, die zur restlichen Auswahl passen — inklusive Trefferzahlen. Songs mit mehreren Sprachen („Japanese, German") erscheinen unter beiden.
- **Jahr von/bis** grenzt Zeiträume ein („nur 80er": 1980–1989).
- **Sortierung:** Neueste zuerst, Interpret A–Z, Titel A–Z, Jahr aufsteigend.
- Die Liste lädt beim Scrollen automatisch nach („X von Y angezeigt").
- **„Bearbeiten"** an jeder Zeile öffnet den Song im [Korrektur-Editor](#10-noten-korrigieren-der-korrektur-editor), **„Ordner"** öffnet ihn im Explorer.
- **„Aktualisieren"** gleicht die Liste mit dem tatsächlichen Plattenbestand ab (z.B. nach manuellem Löschen).
- **USDB-Qualitätsdaten:** Die Spalte **USDB** zeigt die USDB-Bewertung (★ 4,5; die Aufrufe stehen im Tooltip), ein Häkchen-Symbol für Songs mit **Songcheck** (vom USDB-Team geprüft) und ein Funkel-Symbol für **Golden Notes**. Sortieren kannst du zusätzlich nach **Beste Bewertung** und **Meiste Aufrufe**, filtern mit **Bewertung ab ★ 3 / 4 / 4,5**, **Nur Songcheck** und **Nur Golden Notes**. Songs ohne Daten bleiben sichtbar, solange keiner dieser Filter aktiv ist.
- **„USDB-Qualitätsdaten aktualisieren"** holt diese Angaben für die ganze Bibliothek nach: Die App liest dazu die USDB-Listen seitenweise (100 Songs pro Anfrage, höchstens eine Anfrage pro Sekunde — bei einer großen Bibliothek einige Minuten) und fragt nicht jeden Song einzeln ab. Du musst bei USDB angemeldet sein; Downloads lassen sich währenddessen nicht starten. Abbrechen ist jederzeit möglich: Was bis dahin gelesen wurde, bleibt gespeichert, und kein Song wird fälschlich als „nicht geprüft" markiert. Neue Downloads bringen Bewertung, Aufrufe und Golden Notes gleich aus der Suche mit.

## 7. Genres automatisch nachtragen

Viele USDB-Songs kommen ohne Genre — entsprechend leer bleiben deine Filter. Die App kann fehlende Genres (und Jahre) aus Online-Musikdatenbanken nachtragen:

1. **Einstellungen → Genre-Quelle** wählen und speichern:
   - **Deezer** (empfohlen): ohne Anmeldung, gute Trefferquote, ~1–2 Stunden für 10.000 Songs.
   - **Last.fm**: beste Genre-Vielfalt, braucht einen kostenlosen [API-Key](https://www.last.fm/api/account/create) (Feld erscheint bei Auswahl).
   - **MusicBrainz**: offene Datenbank, findet teils andere Songs — aber limitiert auf 1 Anfrage/Sekunde (entsprechend langsam).
2. **Heruntergeladen → „Genres nachtragen"**. Fortschritt: „Suche Genres… (x/y · z gefunden)".
3. Du kannst **jederzeit abbrechen** — der Stand ist gespeichert, der nächste Lauf überspringt bereits angereicherte Songs. Downloads parallel zum Lauf sind kein Problem.
4. Gefundene Genres werden normalisiert (einheitlich „Hip-Hop" statt „rap/hip hop" etc.), in die Bibliothek **und** als `#GENRE:` in die jeweilige song.txt geschrieben — sie sind also auch in UltraStar Deluxe sichtbar.

**Tipp für maximale Abdeckung:** Erst ein Deezer-Volllauf, danach die Quelle auf MusicBrainz stellen und erneut laufen lassen — der zweite Lauf probiert nur die übrig gebliebenen Songs und findet oft weitere. Was dann noch fehlt, existiert in den Datenbanken meist schlicht nicht (Remixe, Nischen-Titel) — das kannst du bei Bedarf von Hand in der song.txt ergänzen.

## 8. Videos reparieren

Wenn Videos fehlen oder defekt sind (abgebrochene Downloads, gelöschte Dateien, importierte Bestände ohne Video):

1. **Reparatur** in der Seitenleiste → **„Scan starten"**.
2. Die App durchsucht alle erreichbaren Bibliotheksordner nach Songs mit fehlendem oder verdächtig kleinem `video.mp4` und lädt **nur die Videos** neu — Texte und Cover bleiben unberührt. Songs ohne Tracking-Eintrag werden dabei rekonstruiert.
3. Der Abschlussbericht zeigt repariert / rekonstruiert / nicht reparierbar. Nicht reparierbare Songs sind nach Ursache gruppiert, jeweils mit einem Hinweis, was hilft. Frisch reparierte Songs erscheinen danach in der Bibliothek.

![Reparatur-Bericht](screenshots/de/repair.png)

Auch hier gilt: Steht in den USDB-Kommentaren eine VIDEOGAP-Korrektur zum Video, übernimmt die App sie automatisch in die song.txt.

## 9. Songs selbst erstellen

Ein Song fehlt auf USDB? Die App baut ihn dir selbst — aus einer Aufnahme und dem Liedtext. Eine KI trennt die Stimme ab, erkennt den gesungenen Text, legt ihn auf die richtigen Zeitpunkte und bestimmt die Tonhöhen. Heraus kommt ein normaler Song-Ordner mit `song.txt`, Audio und Cover.

**Einmalig: die KI-Umgebung einrichten**
1. **Einstellungen → KI-Umgebung (Song-Erstellung) → „KI-Umgebung einrichten (~8 GB)"**. Die App lädt Python, Torch und die Modelle selbst herunter und erkennt dabei, ob eine Grafikkarte genutzt werden kann. Das dauert je nach Leitung eine Weile — der Fortschritt steht daneben. Fehlt unter Windows die **Microsoft Visual C++ Runtime**, lädt die App sie von Microsoft und installiert sie; Windows fragt dafür einmal nach Administratorrechten.
2. Der Punkt **„KI"** unten links in der Seitenleiste wird grün, sobald alles steht. Ohne Grafikkarte funktioniert es auch, nur deutlich langsamer.

**Ein Song in fünf Schritten** — **Erstellen** in der Seitenleiste:

1. **Song:** Interpret, Titel und Sprache (Pflicht), dazu optional Genre, Jahr und BPM. BPM leer lassen, wenn du es nicht weißt — die Pipeline ermittelt das Tempo selbst.

   ![Schritt 1: Song](screenshots/de/create-song.png)

2. **Quelle:** „Bei YouTube suchen" zeigt fünf Treffer mit Dauer. „Wählen" übernimmt einen davon. Alternativ einen YouTube-Link einfügen und „Übernehmen" klicken oder eine **lokale Audiodatei** wählen.

   ![Schritt 2: Quelle](screenshots/de/create-source.png)

3. **Liedtext:** „Bei LRCLIB nachsehen" holt den Text samt Zeitstempeln, wenn es ihn gibt — das verbessert das Timing spürbar. Sonst den Text von Hand einfügen: eine Zeile pro gesungener Phrase, Leerzeilen trennen Blöcke. Die App fragt nach, wenn etwas unklar ist (z.B. „2x" am Zeilenende oder ein bloßer Refrain-Verweis).

   ![Schritt 3: Liedtext](screenshots/de/create-lyrics.png)

4. **Bild:** Album-Cover, YouTube-Bild, eigene Datei — oder bewusst „Kein Bild".

   ![Schritt 4: Bild](screenshots/de/create-cover.png)

5. **Prüfen:** Zusammenfassung ansehen, **„Zur Queue"**. Liegt ein Song mit gleichem Namen schon in der Bibliothek, weist die App darauf hin; der neue Ordner landet dann daneben, der alte bleibt unberührt.

   ![Schritt 5: Prüfen](screenshots/de/create-review.png)

Gestartet wird in der **Queue**, Abschnitt **„Erstellungen"**: **„▶ N Songs erstellen"**. Dort läuft immer nur ein Song zur Zeit, mit Fortschritt je Stufe (trennen, erkennen, ausrichten, Tonhöhe …). „Laufenden Song abbrechen" stoppt nur den aktuellen, die Queue macht mit dem nächsten weiter. Ist ein Song fertig, klappt der Pfeil an der Zeile die Details auf: Cover, **„Bearbeiten"** im Korrektur-Editor und **„Ordner öffnen"**.

![Erstellungen in der Queue](screenshots/de/queue-creations.png)

> **Ehrlich gesagt:** Eine KI-Erstellung ist ein guter Rohbau, kein fertiges USDB-Niveau. Meldet die App *„Der Sync ist unsicher"*, war die Erkennung an mehreren Stellen unschlüssig — dann lohnt ein Blick in den [Korrektur-Editor](#10-noten-korrigieren-der-korrektur-editor).

## 10. Noten korrigieren: der Korrektur-Editor

Mit dem Editor ziehst du Timing, Tonhöhen und Silben eines Songs gerade — egal ob selbst erstellt oder heruntergeladen. Öffnen: **„Bearbeiten"** an einer Zeile in **Heruntergeladen** oder in den Details einer fertigen Erstellung.

![Korrektur-Editor](screenshots/de/editor.png)

**Was du siehst:** Oben die Werkzeugleiste (Rückgängig, Abspielen, Zeile anspielen, Töne mitspielen, Einsingen, Zoom, GAP), in der Mitte die Noten als Balken — links nach rechts die Zeit, unten nach oben die Tonhöhe, darunter die Silben. Gestrichelte Linien sind Zeilenumbrüche, die grüne Linie ist die Abspielposition. Rechts stehen die Werte der gewählten Note (Silbe, Beat, Länge, Ton, Art, Zeit) und die ganze Textzeile mit der gewählten Silbe hervorgehoben.

**So korrigierst du typische Fehler:**
- **Alles ab einer Stelle zu früh oder zu spät:** Note wählen, **Strg + Umschalt + ← / →** verschiebt sie und alles danach. Mit der Maus: Note mit gedrückter **Umschalt**-Taste ziehen.
- **Der ganze Song ist versetzt:** Den **GAP** oben anpassen (in Millisekunden). Er verschiebt alle Noten gleichzeitig.
- **Ein Ton stimmt nicht:** **↑ / ↓** (mit Umschalt um eine Oktave). Mit **„Töne mitspielen"** (Noten-Symbol oder **T**) hörst du beim Abspielen die Notentöne über dem Original — so fällt ein falscher Ton sofort auf. Oder du [singst die Zeile ein](#einsingen).
- **Silbe falsch:** **E** drücken, tippen, **Enter**.
- **Note zu lang oder zu kurz:** **Strg + ← / →** oder die rechte Kante mit der Maus ziehen.
- **Zwei Silben auf einer Note / eine Silbe auf zwei Noten:** **S** teilt, **M** verbindet mit der nächsten.

Zum Prüfen: **P** spielt die Zeile der gewählten Note an, die **Leertaste** spielt ab der Abspielposition (Klick ins Leere setzt sie). Rot umrandete Noten überlappen ihre Vorgängerin — meist ein Versehen. Alle Tastenkürzel stehen im Editor unter **„Tastenkürzel"**.

**Speichern** mit dem Knopf oder **Strg + S**. Beim ersten Speichern legt der Editor die ursprüngliche Fassung als `song.txt.bak` in den Song-Ordner; spätere Speichervorgänge überschreiben sie nicht. Willst du zurück zum Original, benennst du sie einfach zurück.

**Datei inzwischen anderweitig geändert?** Hat ein anderes Programm (oder das Nachtragen von Genres) die `song.txt` geändert, während der Editor offen war, speichert der Editor nicht einfach drüber. Stattdessen erscheint eine Leiste mit drei Wegen:

![Konflikt beim Speichern](screenshots/de/editor-conflict.png)

- **„Von der Festplatte neu laden"** übernimmt die neuere Fassung von der Platte. Deine ungespeicherten Änderungen im Editor gehen dabei verloren.
- **„Trotzdem überschreiben"** schreibt deine Fassung über die neuere Datei. Die Änderungen des anderen Programms gehen verloren.
- **„Weiter bearbeiten"** schließt die Leiste, ohne etwas zu tun — z.B. um erst nachzusehen, was sich geändert hat.

**Unsichere Stellen (nur bei selbst erstellten Songs):** Wo die Erkennung gezweifelt hat, liegt ein orangefarbenes Band hinter den Noten — kräftig, wo das Timing nur geschätzt ist, blass, wo die Messung schwach war. Oben zeigt ein Knopf, wie viele Stellen offen sind. **U** springt zur nächsten, **K** hakt sie als geprüft ab. Abgehakte Stellen verschwinden dauerhaft. Diese Markierungen gibt es nur für Songs, die mit Version 1.5 oder neuer erstellt wurden.

![Unsichere Stelle](screenshots/de/editor-uncertain.png)

<a id="einsingen"></a>**Einsingen:** Note wählen, **I** drücken (oder das Mikrofon-Symbol) und die Zeile mitsingen. Nach einem kurzen Vorlauf spielt der Editor die Zeile ab und hört über das Mikrofon zu. Danach zeigt er deine gesungene Linie (grün) und die vorgeschlagenen Töne gestrichelt. **Enter** übernimmt sie in einem Schritt, **Esc** verwirft sie, „Nochmal" startet neu.

![Einsingen](screenshots/de/editor-singin.png)

Gut zu wissen:
- Singst du in einer anderen Lage als das Original (z. B. eine Oktave tiefer), gleicht der Editor das aus — die Melodie zählt, nicht die Oktave.
- **Verzögerung:** Mikrofon, Lautsprecher und deine eigene Reaktion lassen deinen Gesang etwas später ankommen, als die Noten stehen. Der Editor misst diesen Versatz aus deiner Aufnahme selbst und gleicht ihn aus. Wenn er einen gefunden hat, steht er in der Leiste, z. B. „Dein Einsatz lag 120 ms hinter der Musik — ausgeglichen."
- Nur Noten, die du deutlich gesungen hast, werden geändert; der Rest bleibt, wie er ist.
- **Kopfhörer** verwenden, sonst hört das Mikrofon das Original mit.

**Duette:** Bei Songs mit zwei Stimmen (`P1`/`P2`) erscheinen über den Noten Reiter mit den Sängernamen; **Tab** wechselt die Stimme. Die jeweils andere Stimme ist blass im Hintergrund zu sehen.

**Gut zu wissen:** Dateien im `RELATIVE`-Format werden im selben Format zurückgeschrieben. Ältere Dateien in Windows-1252-Kodierung werden beim Speichern in UTF-8 umgewandelt.

### Orientierung und Abhören im Editor

Links zeigt die **Klaviatur** die Tonhöhen. Die **Zeitleiste** darüber nennt Beats und die Position in Sekunden. Die Legende erklärt normale, goldene, Rap- und Freestyle-Noten sowie Überlappungen und unsichere Abschnitte. Eine ausgewählte Note behält ihre Typfarbe und bekommt einen Rahmen.

Mit **Tempo** spielst du bei 100 %, 75 % oder 50 % ab; die Tonhöhe bleibt erhalten. Einsingen ist bei 100 % möglich. Das langsamere Abspielen eignet sich besonders zum Prüfen von Silbenanfängen und Notenlängen.

Neu selbst erstellte Songs enthalten zusätzlich `originalPitch.json` und `vocals.wav`. **Originalgesang** blendet den gemessenen Tonhöhenverlauf als dünne türkise Linie hinter den Noten ein. **Nur Gesang** wechselt zur getrennten Gesangsspur; anschließend kannst du an derselben Position weiter abspielen. Beide Funktionen erscheinen nur, wenn die entsprechenden Dateien vorhanden sind.

Neue Erstellungen verwenden ein feines Zeitraster. Deshalb kann der BPM-Wert in der Datei deutlich höher als das musikalische Tempo sein; die Abspielgeschwindigkeit bleibt korrekt. Die Erzeugung verschiebt einen Noteneinsatz höchstens um 20 ms. Größere Zeitkonflikte oder Wörter ohne gültige Dauer werden als Fehler gemeldet und müssen in der Ausrichtung behoben werden.

Ohne gemessene Tonhöhe wird eine Stelle als **Freestyle** gespeichert und zur Prüfung markiert. Sie wird beim Spielen nicht bewertet und erzeugt keinen künstlichen Vergleichston. Der Editor unterscheidet fehlende Tonhöhe von zusätzlich unsicherem Timing. Nach der Korrektur von Tonhöhe und Timing kannst du den Notentyp auf „Normal“ setzen und die Stelle abhaken. Neue KI-Erstellungen verwenden den Standard-Tonhöhenbezug C4 = 0; vorhandene Songs werden nicht automatisch transponiert.

Für ältere oder heruntergeladene Songs ergänzt **Originalgesang analysieren** die Daten aus der vorhandenen Audiodatei. Dabei werden nur Stimme und Tonhöhe berechnet. Deine Noten, Texte, Sicherungen und ungespeicherten Korrekturen bleiben erhalten. Du kannst die Analyse abbrechen; die letzte fertige Analyse bleibt dann bestehen. Passende Ergebnisse werden wiederverwendet, bei geändertem Audio oder einer neuen Analyseversion neu berechnet. Unter **Tonhöhenbezug** gilt für übliche USDB-Songs „Standard“, für ältere KI-Erstellungen dieser App „KI-Erstellung“. Bei Instrumentalversionen oder mehreren gleichzeitig singenden Stimmen kann die Messung unzuverlässig sein.

Nach dem App-Update die **KI-Umgebung in den Einstellungen aktualisieren**. Das ersetzt auch die alten Modellabhängigkeiten. Die neue GPU-Installation verwendet Torch mit CUDA 13.2 und benötigt einen passenden NVIDIA-Treiber; CTranslate2 erhält zusätzlich seine CUDA-12-Bibliotheken. Ohne nutzbare GPU bleibt die CPU-Verarbeitung verfügbar.

### Vorschau in der Suche

In der Suche öffnet **Anhören** eine Audio-Vorschau des zugeordneten YouTube-Videos. Die Vorschau wird gestreamt und legt keinen Songordner an. Sie benötigt ein funktionierendes yt-dlp und ein erreichbares Video; YouTube kann einzelne Vorschauen blockieren.

## 11. Bibliothek prüfen, USDB-Updates und Papierkorb

### Bibliothek prüfen

Die Bibliotheksprüfung hat einen eigenen Reiter in der Seitenleiste. Unter **Bibliothek prüfen → Gültigkeit & Duplikate prüfen** durchsucht die App auch verschachtelte Künstler- und Buchstabenordner. Geprüft werden die Songdatei, Pflichtangaben, Notenwerte, Überlappungen je Stimme, das abschließende `E` und referenzierte Medien. Auch reine Audio-Songs erscheinen in der Bibliothek. Die Prüfung findet häufige Importfehler; sie ersetzt keinen vollständigen Test in UltraStar Deluxe.

Die Hinweise erscheinen nach Art gruppiert, Fehler zuerst; jede Gruppe ist zunächst zugeklappt und zeigt im Kopf ihre Anzahl. Ein fehlendes Hintergrundbild wird nur gemeldet, wenn der Song kein Video hat – die Spiele zeigen sonst das Video. Bei **Überlappenden Noten** kürzt **Einfache Überlappungen korrigieren** nach einer Rückfrage jede Note, die in eine später beginnende nächste Note hineinragt. Der Song wird dabei wie beim Speichern im Editor neu geschrieben; die bisherige Fassung bleibt als Sicherung (`.bak`) neben der Songdatei erhalten. **USDB-Updates prüfen** sieht den Song danach als lokal geändert. Noten, die gleichzeitig oder früher beginnen, bleiben stehen: Sie, ungültige Noten und nicht lesbare Dateien öffnest du mit **Im Editor öffnen**. Fehlt die Audiodatei, stellt **Neu herunterladen** die Songs erneut in die Warteschlange; der Download landet in einem neuen Ordner, der alte bleibt unverändert. Ordner, die nicht in der Bibliotheksliste stehen, kennt die App ohne USDB-Nummer nicht; solche Songs lädst du über die Suche neu. Bei fehlenden Medien hilft außerdem **Ordner öffnen**.

Auf USDB ist das Timing der Noten auf eine MP3 ohne Video-Vorspann abgestimmt. `#VIDEOGAP` sagt, um wie viele Sekunden das Video dagegen verschoben ist. Die App spielt Ton und Bild aus derselben Videodatei; deshalb rechnet sie diesen Versatz beim Download direkt in das Timing ein (`#GAP`, `#START`, `#END`, `#PREVIEWSTART`) und vermerkt ihn als `#DLHVIDEOGAP`. So bleibt erkennbar, was geändert wurde, und die Änderung lässt sich zurücknehmen. Ältere Downloads haben den Versatz noch nicht eingerechnet: Die Prüfung zeigt sie unter **Video-Versatz nicht eingerechnet**. **Versatz korrigieren** repariert einen Song, **Alle korrigieren** nach einer Rückfrage die ganze Gruppe. Die bisherige Songdatei landet dabei im [Papierkorb](#papierkorb) der App und lässt sich von dort zurückholen; die korrigierte Fassung wandert beim Zurückholen ihrerseits in den Papierkorb, geht also nicht verloren. Beginnt das Video später als der Gesang, ginge das nicht, ohne `#GAP` unter 0 zu drücken; solche Songs stehen unter **Video-Versatz nicht einrechenbar** und brauchen eine Anpassung von Hand im Editor. Die Prüfung auf den Video-Versatz gilt für jeden Song, dessen Ton und Bild aus derselben Datei kommen.

Mögliche Duplikate werden nach Künstler und Titel gruppiert. Verschiedene Versionen oder Duette können denselben Namen tragen. Die Prüfung öffnet bei Bedarf die Ordner und löscht nichts automatisch.

### Songdateien mit beliebigem Namen

Die Songdatei muss nicht `song.txt` heißen: Die App findet sie auch unter einem Namen wie `Interpret - Titel.txt`. Liegt eine `song.txt` im Ordner, gilt diese. Die App ändert den Namen nie; neue Downloads heißen weiterhin `song.txt`.

Enthält ein Ordner mehrere gültige Songdateien und keine davon heißt `song.txt`, meldet die Bibliotheksprüfung **Mehrere Songdateien im Ordner**. Die App weiß dann nicht, welche gilt, und lässt den Ordner aus, bis du das geklärt hast: Benenne die richtige in `song.txt` um oder entferne die anderen.

### USDB-Updates

Auf USDB werden Songs nachträglich verbessert. Unterhalb der Prüfwerkzeuge im Reiter **Bibliothek prüfen** vergleicht der Bereich **USDB-Updates** deine Songs mit der aktuellen Fassung: **USDB-Updates prüfen** nimmt alle Songs mit USDB-ID, oder nur die, die zum Suchfeld passen. Die Prüfung läuft im Hintergrund weiter, auch wenn du den Bereich verlässt.

- **Dauer:** Die App fragt etwa einmal pro Sekunde bei USDB an; bei 29.000 Songs sind das rund 8 Stunden. Bittet USDB um weniger Anfragen, wird sie von selbst langsamer.
- **Unterbrechen:** **Abbrechen** hält nach dem laufenden Abruf an, **Fortsetzen** macht dort weiter. Nach einem Neustart der App startest du die Prüfung mit demselben Knopf, demselben Suchfeld-Inhalt und demselben Haken; sie beginnt an der gespeicherten Stelle.
- **Schon geprüft:** Songs, die in den letzten 30 Tagen geprüft wurden, lässt die Prüfung aus. Mit dem Haken **Auch kürzlich geprüfte Songs** nimmt sie sie wieder mit.
- **Anmeldung abgelaufen:** Die Prüfung hält an. Der Punkt **USDB** in der Seitenleiste zeigt den Stand; starte die App neu, damit sie sich anmeldet, und mach dann weiter.
- **Keine Verbindung:** Schlagen fünf Anfragen hintereinander fehl (kein Internet, USDB nicht erreichbar), hält die Prüfung an und sagt das. Bisherige Ergebnisse der betroffenen Songs bleiben stehen; **Fortsetzen** prüft sie erneut.
- **Gleichzeitig nicht möglich:** Spuren trennen, Downloads (auch „Ganze Datenbank laden“) und die Video-Reparatur laufen nicht neben der Prüfung oder dem Übernehmen. So bleibt es bei einer USDB-Anfrage pro Sekunde, und keine Reparatur lädt in einen Ordner, den ein Update gerade umbaut. Die App sagt jeweils, worauf sie wartet.

**Das Ergebnis.** Eine Zeile fasst zusammen, zum Beispiel „13 Songs geprüft · 8 aktuell · 5 mit Änderungen auf USDB“. Hat sich nichts geändert, steht dort „Alles aktuell“. Darunter sind die Songs danach sortiert, was du tun musst. Jeder Song sagt in einem Satz, was USDB geändert hat, etwa „USDB hat das Erscheinungsjahr von 1974 auf 1975 geändert.“ oder „USDB hat den Gesangseinsatz um 0,25 s vorverlegt.“ Solange du nichts drückst, bleibt dein Song, wie er ist.

| Gruppe | Was drin ist | Knöpfe |
| :--- | :--- | :--- |
| **Kann übernommen werden** | Kleine Korrekturen, die nichts von dir überschreiben: ergänzte oder korrigierte Angaben wie Jahr oder Genre, ein behobener Fehler in der Datei. | **Übernehmen**, **So lassen**; für die ganze Gruppe **Alle übernehmen** |
| **Bitte kurz ansehen** | Größere Änderungen: anderes Timing, korrigierter Text, geänderte Töne, oder eine Angabe, bei der die App nicht sicher weiß, ob du sie selbst geändert hast. Eine zweite Zeile sagt, wann sich das Übernehmen lohnt, etwa „Nur nötig, wenn der Song bei dir nicht synchron läuft.“ | **Übernehmen**, **So lassen** |
| **Du hast den Song selbst geändert** | Du hast Noten oder Timing verändert, etwa im Editor, oder dieselbe Angabe anders als USDB. Der Satz nennt beide Seiten, etwa „Du hast 1 Ton geändert. USDB hat den Gesangseinsatz um 0,25 s vorverlegt.“ oder „Erscheinungsjahr: bei dir 2001, auf USDB 2010.“ | **USDB-Fassung nehmen** (mit Rückfrage: deine Änderungen landen im Papierkorb), **Meine behalten** |
| **Konnte nicht geprüft werden** (eingeklappt) | Songs, die USDB nicht liefert oder deren Ordner gerade nicht erreichbar ist, jeweils mit dem Grund. | – |
| **Zuletzt übernommen** (eingeklappt) | Was übernommen wurde, mit **Rückgängig**. | **Rückgängig**, **Alle rückgängig machen** |

Ändert USDB nur, wie die Noten aufs Zeitraster gelegt sind, klingt der Song gleich. Die App merkt sich dann nur die neue USDB-Fassung, ändert deine Datei nicht und zählt den Song als aktuell.

**Automatisch übernehmen** (standardmäßig aus) findest du in den **Einstellungen** unter **Bibliothek**: „Updates, die bedenkenlos übernommen werden können, automatisch übernehmen“. Ist es an, übernimmt die Prüfung die Songs aus **Kann übernommen werden** sofort, und die Gruppe zeigt statt **Alle übernehmen** den Hinweis „Wird automatisch übernommen“. Ausgeschaltet, also auch beim ersten Lauf, ändert die Prüfung keine Datei.

Eigene Änderungen überschreibt die App nie von selbst. Hast du Noten oder Timing geändert, landet der Song in **Du hast den Song selbst geändert** und wird nie automatisch übernommen. Eine Angabe, die du geändert hast (Genre, Jahr, Titel …), bleibt stehen, solange USDB genau diese Angabe nicht geändert hat; haben beide sie unterschiedlich geändert, wartet der Song auf deine Entscheidung. Auch ein Song, der gerade im Editor offen ist, wird nicht angefasst. Dieser Schutz braucht die gespeicherte USDB-Ausgangsfassung. Ältere Downloads ohne sie vergleicht die App direkt mit USDB und kann eigene Änderungen nicht sicher erkennen. Ersetzt USDB dort eine vorhandene Angabe durch eine andere (etwa ein anderes Genre), landet der Song unter **Bitte kurz ansehen**. Von selbst übernommen werden bei solchen Songs nur Angaben, die in deiner Datei fehlen und USDB ergänzt, und behobene Fehler.

**Entscheiden.** **Übernehmen** ersetzt die Noten und die Angaben, die USDB hat; deine zusätzlichen Zeilen und Angaben, die nur du geändert hast, bleiben. Die alte Songdatei kommt in den Papierkorb der App. **So lassen** und **Meine behalten** ändern nichts an den Dateien. Der Song wird nicht erneut angeboten, solange USDB ihn nicht ändert. Ändert USDB ihn erneut, wird er wieder geprüft, und deine Änderungen sind wie oben beschrieben geschützt. **Details** an einem Song zeigt die genauen Unterschiede, die gespeicherte USDB-Ausgangsfassung, deine Fassung und den Vorschlag.

**Video und Ton auch neu laden.** Übernehmen ersetzt immer nur den Text, auch wenn sich das Timing geändert hat. Der Text wird dabei auf das Video abgestimmt, das schon im Ordner liegt (sein eingerechneter Versatz bleibt). Verschiebt ein Update den Gesang gegen den Ton, zeigen die **Details** des Songs zusätzlich den Haken **Video und Ton auch neu laden**. Nur mit diesem Haken lädt die App beim **Übernehmen** dieses Songs das auf USDB verlinkte Video neu; **Alle übernehmen** übernimmt immer nur den Text. Die App prüft dann, ob das neue Video lang genug ist; sonst bleibt alles beim Alten. Werden Video und Ton neu geladen, wandern die alten Medien und getrennte Gesangs- und Instrumentalspuren in den Papierkorb; erzeuge die Spuren bei Bedarf mit [Spuren trennen](#spuren-trennen) neu. Nutzt eine andere Songdatei im selben Ordner (etwa ein Duett) dieselben Medien, lädt die App nichts neu und sagt das am Song; übernimm dann nur den Text oder teile den Ordner zuerst auf.

**Rückgängig.** Unter **Zuletzt übernommen** steht, was übernommen wurde. **Rückgängig** stellt bei einem Song die alte Songdatei und ersetzte Medien wieder her, **Alle rückgängig machen** bei allen. Das geht nur, wenn der Song seitdem nicht geändert wurde und die alten Dateien noch im Papierkorb liegen.

### Papierkorb

Ersetzte Dateien löscht die App nicht, sondern legt sie in ihren Papierkorb: in jedem Bibliotheksordner im Unterordner `.dlh-papierkorb`. Du findest alles unter **Papierkorb** in der Seitenleiste, mit Song, Dateien, Größe, Datum, Grund und Bibliotheksordner. Die Dateien belegen Platz, bis du sie endgültig löschst.

- **Wiederherstellen** holt einen Vorgang zurück, **Auswahl wiederherstellen** mehrere. Liegt am alten Platz schon eine Datei mit diesem Namen, wird nichts überschrieben und der Eintrag bleibt im Papierkorb. Ausnahmen: Ein Eintrag von einem USDB-Update, das noch nicht zurückgenommen ist, macht beim Wiederherstellen dieses Update rückgängig, genau wie **Rückgängig** unter **USDB-Updates** (alle Dateien des Updates kommen zurück, und der Song wird wieder als Update angeboten). Bei Einträgen vom eingerechneten Video-Versatz tauscht das Wiederherstellen die Plätze, und die aktuelle Songdatei wandert in den Papierkorb.
- **Endgültig löschen** entfernt die ausgewählten Einträge, **Papierkorb leeren** alle. Vorher fragt die App nach und nennt Anzahl und Größe. Danach lassen sich die betroffenen Übernahmen nicht mehr rückgängig machen.
- Nicht erreichbare Bibliotheksordner (abgesteckte Festplatte) werden nicht angezeigt und bleiben unberührt.

## 12. Live-Vocals in Melody Mania

Beim Singen in Melody Mania kannst du die Originalstimme live leiser, lauter oder ganz weg regeln: per Tastatur oder mit einem MIDI-Controller. Dafür braucht der Song getrennte Spuren, und im Spiel müssen zwei kleine Mods eingeschaltet sein. Beides erledigt die App.

### Spuren trennen

**Spuren trennen** (Bibliothekswerkzeuge unter **Heruntergeladen**) erzeugt für jeden Song eine Gesangs- und eine Instrumentalspur als OGG und trägt sie als `#VOCALS` und `#INSTRUMENTAL` in die song.txt ein. **Umfang prüfen** zeigt vorher, wie viele Songs offen sind und wie viel Platz die Spuren etwa brauchen (rund 25 MB pro Song). Die Trennung läuft in höchster Qualität und braucht dafür ihre Zeit, ohne Grafikkarte deutlich länger. Sie setzt die eingerichtete KI-Umgebung voraus, arbeitet Song für Song und belegt dabei vorübergehend ca. 150 MB auf dem Systemlaufwerk. Du kannst jederzeit abbrechen; der nächste Lauf setzt dort fort. Songs, die schon Spuren haben, bleiben unberührt, und fehlgeschlagene Songs werden am Ende mit Grund aufgelistet. Beim Übernehmen eines [USDB-Updates](#usdb-updates) bleiben die Spuren zugeordnet, solange Video und Ton nicht neu geladen werden.

### Mods installieren und mit Tasten regeln

Unter **Einstellungen → Melody Mania** installiert **Vocals-Tasten installieren** zwei kleine Mods in Melody Mania: „Vocals per Taste“ und „Vocals per MIDI“. Ist das Spiel dabei geschlossen, werden sie gleich eingeschaltet; läuft es, schaltest du beide im Spiel unter Optionen → Mods ein. Während eines Songs mit getrennten Spuren macht **F5** die Originalstimme leiser, **F6** lauter, und **F9** blendet sie sanft aus und wieder ein: frei singen oder mitsingen. Gedrückt halten regelt stufenlos. Melody Mania nutzt die getrennten Spuren nur, solange die Vocals-Lautstärke unter 100 % liegt; die Mod setzt sie dafür beim Songstart auf 99 %.

### Mit einem MIDI-Controller (Windows)

Ein Fader regelt die Vocals stufenlos: ganz unten aus, ganz oben 99 %. Ein Knopf blendet sie wie F9 aus und wieder ein. Fader, Knopf und Tasten lassen sich mischen; was zuletzt bewegt wurde, gilt.

Für den **Korg nanoKONTROL Studio** ist schon alles eingestellt: Fader 1 regelt die Vocals, die **M**-Taste darüber blendet sie aus und ein. Alle Einstellungen liegen bei „Vocals per Taste“; „Vocals per MIDI“ hat keine eigenen, es reicht nur die Signale des Controllers weiter.

So richtest du den Controller ein:
1. Controller einstecken, bevor du den Song startest. Er darf nicht gleichzeitig von einem anderen Programm belegt sein, etwa einer DAW oder der Software des Herstellers.
2. Im Spiel unter **Optionen → Mods → Vocals per Taste** die Einstellung **Empfangene MIDI-Regler anzeigen** einschalten.
3. Einen Song starten und den gewünschten Fader bewegen. Das Spiel zeigt dann zum Beispiel „MIDI-Regler 2: 64“, also Nummer 2. Genauso mit dem Knopf.
4. Die Nummern bei **Fader für Vocals (CC-Nummer)** und **Knopf Ein/Aus (CC-Nummer, -1 = keiner)** eintragen und die Anzeige wieder ausschalten.

Wer nur die Tasten nutzen will, schaltet **MIDI-Regler nutzen** aus.

## 13. Problemlösung

**„YouTube bot protection blocked the download" / viele Fehlschläge hintereinander**
YouTube blockiert anonyme Downloads. Lösung: In den Einstellungen den Browser wählen, in dem du bei YouTube **eingeloggt** bist, den Browser **schließen**, dann erneut versuchen (Fehlgeschlagene per „↻ Erneut"). Hartnäckige Fälle: eine `cookies.txt` (Browser-Erweiterung „Get cookies.txt") in den Songs-Ordner legen.

**Status-Punkt yt-dlp/ffmpeg/Deno bleibt rot**
Einstellungen → Tools → „Fehlende Tools automatisch installieren". Schlägt auch das fehl (Firmen-Proxy o.ä.): [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), [ffmpeg](https://www.gyan.dev/ffmpeg/builds/) und [Deno](https://docs.deno.com/runtime/getting_started/installation/) (ab 2.3, unter Windows `winget install DenoLand.Deno`) manuell installieren, in den PATH aufnehmen, App neu starten.

**Status-Punkt KI ist rot oder gelb**
Rot heißt: nicht eingerichtet oder defekt. Nicht eingerichtet ist normal, solange du keine Songs selbst erstellen willst ([Kapitel 9](#9-songs-selbst-erstellen)). Ist die Einrichtung an einem Schritt gescheitert, zeigt Einstellungen → KI-Umgebung den letzten Fehler; „Erneut versuchen" oder „Neu installieren" setzt sie neu auf. Gelb heißt: veraltet — nach einem App-Update braucht die Umgebung eine Aktualisierung: Einstellungen → KI-Umgebung → „Jetzt aktualisieren". Unter dem Fehler steht **„Was du tun kannst“**, wenn die App die Ursache erkennt (kein Netz, Datenträger voll, fehlende Visual C++ Runtime, gesperrte Datei). Kommst du nicht weiter: **Einstellungen → App → „Fehler melden“** öffnet ein vorausgefülltes Formular auf GitHub.

**Song heruntergeladen, aber Video läuft versetzt zum Text**
Song-Ordner löschen, in der Bibliothek „Aktualisieren", Song neu herunterladen — die App übernimmt VIDEOGAP-Korrekturen aus den USDB-Kommentaren automatisch. Liegt der Versatz am Text selbst, hilft der **GAP** im [Korrektur-Editor](#10-noten-korrigieren-der-korrektur-editor).

**Bibliothek zeigt gelöschte Songs noch an / neue Ordner fehlen**
Erfasste Songs bleiben sichtbar, damit „Gültigkeit & Duplikate prüfen“ fehlende Dateien und Ordner melden kann. „Archiv importieren“ nimmt neue Ordner auf, „Aktualisieren“ liest die gespeicherten Bibliothekseinträge erneut ein.

**Import meldet „X ohne Video"**
Das ist bei reinen Audio-Songs normal. Sie erscheinen ebenfalls in der Liste. Die Gültigkeitsprüfung zeigt, ob die in `#AUDIO` oder `#MP3` genannte Audiodatei vorhanden ist. Tatsächlich fehlende Medien können eine [Reparatur](#8-videos-reparieren) erfordern.

**Einsingen: „Kein Mikrofon verfügbar"**
Prüfe, ob ein Mikrofon angeschlossen ist und Windows den Zugriff erlaubt: Windows-Einstellungen → Datenschutz → Mikrofon.

**Die App fragt nach einem Last.fm-Key**
Nur die Quelle Last.fm braucht einen — kostenlos unter [last.fm/api/account/create](https://www.last.fm/api/account/create), oder einfach bei Deezer bleiben.

**Melody Mania: Fader oder Knopf tun nichts**
Hat der Song getrennte Spuren? Ohne sie meldet das Spiel das einmal beim Songstart. Sonst: Controller vor dem Songstart einstecken, andere Programme schließen, die ihn belegen, und mit **Empfangene MIDI-Regler anzeigen** die CC-Nummern prüfen (siehe [Kapitel 12](#12-live-vocals-in-melody-mania)). Unter **Einstellungen → Melody Mania** zeigt die App, ob beide Mods installiert und eingeschaltet sind.

---

Fragen, Fehler, Wünsche? → [GitHub Issues](https://github.com/normannormalmann/ultrastar-dlh/issues)
