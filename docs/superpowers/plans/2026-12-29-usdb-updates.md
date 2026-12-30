# USDB-Updates als Hintergrundauftrag (1.10.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** „USDB-Updates prüfen“ läuft als abbrechbarer, fortsetzbarer Auftrag im Hauptprozess über bis zu 29.000 Songs. Die App ordnet jedes Update ein, übernimmt eindeutige Fälle selbst, lädt bei geändertem Timing Video und Ton neu und legt alles Ersetzte in einen Papierkorb der App.

**Architecture:**
- **Kern (`src/core/library/`):** reine Einordnung (`usdbClassify.ts`), kopfzeilenerhaltendes Zusammenführen (`usdbMerge.ts`), Papierkorb (`trash.ts`), Ergebnis- und Protokolldateien (`usdbStore.ts`), Übernahme mit Journal (`usdbApply.ts`).
- **Hauptprozess (`src/desktop/main/usdbUpdates.ts`):** Auftrag nach dem Muster von `stems.ts` mit Drossel, Fortsetzen, Events. `ipc.ts` verdrahtet ihn und den Papierkorb.
- **Renderer:** Der USDB-Teil von `LibraryTools.tsx` wird ein eigener Abschnitt `UsdbUpdatesPanel.tsx` im Reiter „Bibliothek prüfen“. Der Papierkorb bekommt einen eigenen Reiter `TrashView.tsx`.

**Tech Stack:** Bun, TypeScript, Effect (core), Electron + React, i18n de/en/es.

**Spec:** `docs/superpowers/specs/2026-12-28-usdb-updates-design.md`. Der Abschnitt „Änderungen nach der Gegenprüfung“ geht dem übrigen Text vor. Die Spec ist älter als die Mehrplatten-Bibliothek (1.9.0); die Anpassungen daran stehen unten unter „Anpassung an 1.9.0“ und gelten als Rulings dieses Plans.

## Anpassung an 1.9.0 (Rulings des Plans)

1. **Schlüssel** ist `rootId` + `relDir` + `apiId` (Spec Punkt 9 sagt „Pfad relativ zur Bibliothek“; seit 1.9.0 gibt es mehrere Bibliotheken). Schlüssel-String: `${rootId}/${relDir}#${apiId}`, `relDir` mit `/`, Vergleich in Kleinschreibung.
2. **Papierkorb pro Bibliotheksordner:** `<root>/.dlh-papierkorb/`, mit eigenem `trash.json`. So bleibt jedes Verschieben ein Umbenennen auf demselben Laufwerk. Die Papierkorb-Ansicht fasst alle erreichbaren Ordner zusammen; Ordner offline erscheinen nicht.
3. **Nur erreichbare Ordner:** Ein Lauf prüft nur Einträge, deren Bibliotheksordner online ist. Einträge eines Offline-Ordners zählen als „übersprungen“, nicht als Fehler, und behalten ihr altes Ergebnis.
4. **Pfadprüfung:** Jeder Zugriff auf einen Songordner geht wie heute über `realSongDir(state.onlineRootPaths(), songDir)` und `safeSongFile`.

## Global Constraints

- Kommentare englisch. Jede sichtbare Zeichenkette in `src/desktop/renderer/i18n/` (de ist die Quelle, en/es typgeprüft); Zahlen über `t.locale`.
- Dateinamen: Module `camelCase.ts`, Komponenten `PascalCase.tsx`, Tests `<modul>.test.ts` daneben.
- `src/core/` nutzt Effect für I/O-Einstiegspunkte, die `ipc.ts` aufruft; reine Funktionen bleiben reine Funktionen. `src/desktop/main/` ist plain async.
- Drossel: höchstens **1 USDB-Abruf pro Sekunde** für alle Abrufe des Auftrags zusammen. HTTP 429/503: **60 s** warten, danach Abstand verdoppeln.
- Toleranz Notenvergleich: **halber Beat des gröberen Rasters, höchstens 25 ms**. `gridOnly` zusätzlich: BPM verschieden **und** mittlere Verschiebung **< 5 ms**.
- Spätere Läufe überspringen Songs mit Ergebnis jünger als **30 Tage**; Fehler-Ergebnisse nie.
- Login-Verlust: **5** „Song nicht gefunden“ in Folge → bekannter Song wird geprüft; fehlt auch der, Pause mit `usdbLoginRequired`.
- Freier Platz vor Neudownload: **500 MB + 3 × alte Mediengröße**.
- Papierkorb-Ordner heißt `.dlh-papierkorb`, Verzeichnisdatei `trash.json`, eine alte `song.txt` heißt dort `song.txt.trashed`. Keine `.bak`-Dateien mehr.
- Dateien in `userData`: `usdbUpdates.jsonl` (Ergebnisse), `usdbApplied.jsonl` (Protokoll, nie automatisch verworfen), `usdbJournal.json` (offene Übernahmen), `usdbRun.json` (Lauf-Stand).
- Keine echten USDB- oder YouTube-Abrufe in Tests und Skripten; nie in die echte Bibliothek (`D:\Ultrastar`, `J:\Ultrastar`) oder die echten App-Daten schreiben.
- Nie `bun run lint`. Tests: `bun run test`. Typen: `bun x tsc --noEmit -p .`
- `.claude/settings.local.json` nie committen. Commit-Trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Version **1.10.0** in `package.json` und im User-Agent in `src/core/api/genres/musicbrainz.ts` (Task 12).

## Review Focus

1. **Lokale Kopfzeilen überleben:** `#PREVIEWSTART`, `#MEDLEYSTARTBEAT`, `#P1`/`#P2`, eigene Tags und Text nach `E` dürfen bei keiner Übernahme verschwinden. Test in Task 3.
2. **Absturz mitten in der Übernahme:** Ein offener Journal-Eintrag nach Neustart wird zu Ende geführt oder zurückgerollt; nie zwei `song.txt`, nie fehlende Medien. Test in Task 6.
3. **Gesperrte Datei (EBUSY/EPERM)** beim Verschieben in den Papierkorb: dieser Song bricht ab, nichts ist halb ersetzt, der Lauf geht weiter. Test in Task 6.
4. **Datei zwischen Prüfung und Übernahme geändert** (lokal oder auf USDB): neu einordnen statt übernehmen. Test in Task 7.
5. **Papierkorb wird nie als Songs gelesen:** Bibliotheksprüfung, Laden, Import, Spuren-Trennen überspringen `.dlh-papierkorb`. Test in Task 4.

---

### Task 1: VIDEOGAP bei gemeinsamer Datei klären (kein Code)

Spec Punkt 8 verlangt das vor dem Bauen.

- [ ] **Step 1:** In den Quellen von UltraStar Deluxe und Melody Mania (öffentliche Repos, nur lesen) nachsehen, worauf `#VIDEOGAP` wirkt, wenn `#MP3` und `#VIDEO` dieselbe Datei sind. Erwartung: Es verschiebt nur das Bild gegen den Ton, nicht die Noten.
- [ ] **Step 2:** Ergebnis als `Ruling:` ins Ledger. Bestätigt es die Erwartung, übernimmt Task 6 den Wert aus dem USDB-Link wie `downloadSong` und entfernt `#VIDEOGAP`, wenn der Link keinen hat. Widerlegt es sie, stoppt die Ausführung hier und fragt den User.

### Task 2: Einordnung (`usdbClassify.ts`)

**Files:**
- Create: `src/core/library/usdbClassify.ts`, `src/core/library/usdbClassify.test.ts`

**Interfaces:**
- Consumes: `parseSongTxt`, `beatToMs`, `timingOf`, `headerValue` aus `src/core/edit/songTxt.ts`.
- Produces:
  ```ts
  export type UsdbCategory = "identical" | "localEdited" | "gridOnly" | "metadataOnly" | "fixesErrors" | "timing" | "content";
  export type UsdbFact =
    | { code: "notesAdded" | "notesRemoved" | "pitchChanged" | "syllableChanged" | "breaksMoved"; count: number }
    | { code: "typeChanged"; from: NoteType; to: NoteType; count: number }
    | { code: "gapShift"; ms: number }
    | { code: "onsetShift"; meanMs: number; maxMs: number }
    | { code: "bpm"; from: number; to: number }
    | { code: "metadata"; key: string; from?: string; to?: string }
    | { code: "localHeaderRemoved"; key: string; to: string }
    | { code: "errorFixed" | "errorAdded"; issue: LibraryIssueCode }
    | { code: "localUnreadable" };
  export type UsdbClassification = { category: UsdbCategory; unambiguous: boolean; facts: UsdbFact[] };
  export const MUSICAL_HEADERS: ReadonlySet<string>; // Spec Punkt 2, in Großbuchstaben
  export const TEXT_ERROR_CODES: ReadonlySet<LibraryIssueCode>; // endMarkerMissing, artistTitleMissing, bpmInvalid, gapInvalid, noteInvalid, noteOverlap
  export const classifyUsdbUpdate = (input: { localText: string; remoteText: string; baseText?: string }) => UsdbClassification;
  ```
  `unambiguous` ist true genau für `gridOnly`, `metadataOnly`, `fixesErrors` (auch kombiniert), außer ARTIST/TITLE ändert sich oder eine lokale Kopfzeile würde entfernt.

- [ ] **Step 1: Tests schreiben** (`usdbClassify.test.ts`), je ein kleiner Beispieltext pro Fall:
  - gleiche Datei → `identical`
  - Basis vorhanden, lokal musikalisch von Basis verschieden → `localEdited`, `unambiguous: false`
  - Raster-Fixture (synthetisch nach dem Oops-Muster): lokal `#BPM:328`, remote `#BPM:492`, alle Beats ×1.5, gleiche Silben/Tonhöhen/Typen → `gridOnly`, `unambiguous: true`, Fakt `bpm` 328→492
  - dieselbe Fixture mit zwei zusätzlichen Noten remote → `content`, Fakt `notesAdded` count 2
  - nur `#GENRE` anders → `metadataOnly`, `unambiguous: true`
  - nur `#TITLE` anders → `metadataOnly`, `unambiguous: false`
  - nur `#GAP` +65 ms → `timing`, Fakt `gapShift` 65
  - GAP +4 ms bei gleichem BPM → `timing` (nicht `gridOnly`, weil BPM gleich)
  - Toleranzgrenze: Verschiebung einer Note um 24 ms bei grobem Raster → gleich; 26 ms → `timing`
  - führendes Leerzeichen einer Silbe fehlt → `content`, Fakt `syllableChanged`
  - Zeilenumbruch nach anderer Note → `content`, Fakt `breaksMoved` (nicht eindeutig)
  - RELATIVE-Datei lokal gegen absolute remote mit gleicher Zeitachse → `gridOnly` oder `identical` je nach BPM
  - Duett P1, P2, P1 lokal gegen P1, P2 remote mit gleichen Noten pro Stimme → kein `content`
  - lokal ohne `E` → remote mit `E`, sonst gleich → `fixesErrors`, `unambiguous: true`, Fakt `errorFixed` endMarkerMissing
  - lokal `ARTIST:x` ohne `#` (nicht parsebar) → `content`, Fakt `localUnreadable`, `unambiguous: false`
  - Typwechsel 4 × R → F → `content`, Fakt `typeChanged` count 4
- [ ] **Step 2:** `bun test src/core/library/usdbClassify.test.ts` → FAIL (Modul fehlt).
- [ ] **Step 3:** Implementieren. Ein Zeitachsen-Helfer im selben Modul: pro Stimme (gruppiert nach `track.marker ?? "P1"`) Noten mit `startMs`/`endMs`, bei `relative` aufaddiert. Paarung der Noten nach Reihenfolge pro Stimme; ungleiche Anzahl → `content`. Fehlerprüfung über die reinen Prüffunktionen aus `inspect.ts`; sind sie nicht rein exportiert, die Textprüfung dort als `inspectSongText(text): LibraryIssue[]` herauslösen (gleiches Verhalten, bestehende Tests müssen grün bleiben).
- [ ] **Step 4:** Test → PASS. `bun x tsc --noEmit -p .` sauber.
- [ ] **Step 5: Commit** `feat(usdb): classify USDB updates by what they change`

### Task 3: Zusammenführen ohne Kopfzeilenverlust (`usdbMerge.ts`)

**Files:**
- Create: `src/core/library/usdbMerge.ts`, `src/core/library/usdbMerge.test.ts`
- Modify: `src/core/library/usdbUpdates.ts` (`mergeUsdbText` delegiert, Export bleibt)

**Interfaces:**
- Produces: `export const mergeUsdbUpdate = (localText: string, remoteText: string, media?: { file: string; videoGap?: string }) => { text: string; removedLocalHeaders: string[] }`
  - Noten (alle Stimmen) und alle Kopfzeilen, die remote vorkommen, kommen von remote; jede lokale Kopfzeile, die remote fehlt, bleibt mit Wert und Reihenfolge (hinter den remote-Kopfzeilen). Lokale Medienkopfzeilen (`LOCAL_HEADERS`) gewinnen immer über remote.
  - `media` gesetzt: `#MP3` und `#VIDEO` = `media.file`, `#AUDIO` entfernt, `#VOCALS`/`#INSTRUMENTAL` entfernt, `#VIDEOGAP` = `media.videoGap` oder entfernt.
  - Text nach `E` (`trailer`) bleibt lokal.
  - `removedLocalHeaders` bleibt leer, solange die Regel oben gilt.
  - Nachtrag 30.12.: Der Fakt `localHeaderRemoved` hängt nicht an `removedLocalHeaders`. `classifyUsdbUpdate` setzt ihn nur bei `localEdited`: Die Basis hatte eine Metadaten-Kopfzeile, der User hat sie entfernt, USDB hat sie geändert; `to` ist der neue Wert auf USDB. Die Zeile „Du hast den Song selbst geändert“ sagt dann „Du hast X entfernt; auf USDB: Y“.

- [ ] **Step 1: Tests:** `#PREVIEWSTART`, `#MEDLEYSTARTBEAT`, `#P1`/`#P2`, `#MYTAG` und ein Trailer nach `E` überleben; `#VIDEO`/`#COVER` lokal gewinnen; mit `media` werden `#AUDIO`, `#VOCALS`, `#INSTRUMENTAL` entfernt und `#VIDEOGAP` gesetzt bzw. entfernt; Zeilenende (CRLF) bleibt wie lokal.
- [ ] **Step 2:** FAIL. **Step 3:** implementieren. **Step 4:** neue und bestehende `usdbUpdates.test.ts` grün.
- [ ] **Step 5: Commit** `fix(usdb): keep local headers when merging a USDB version`

### Task 4: Papierkorb im Kern (`trash.ts`)

**Files:**
- Create: `src/core/library/trash.ts`, `src/core/library/trash.test.ts`
- Modify: `src/core/library/inspect.ts` (`scanSongFiles`), `src/core/library/songScan.ts`, `src/core/library/stemRun.ts` (Ordner-Walker), `src/core/download/importArchive.ts` (sofern es selbst walkt) — überspringen `TRASH_DIR`.

**Interfaces:**
- Produces:
  ```ts
  export const TRASH_DIR = ".dlh-papierkorb";
  export type TrashItem = { from: string; stored: string; size: number };
  export type TrashOp = { id: string; at: string; reason: TrashReason; song: { artist: string; title: string; relDir: string }; items: TrashItem[] };
  export type TrashReason = "usdbText" | "usdbMedia" | "usdbStems";
  export const moveToTrash = (root: string, op: Omit<TrashOp, "id" | "at" | "items">, files: string[]) => Promise<TrashOp>;
  export const listTrash = (root: string) => Promise<TrashOp[]>;
  export const restoreTrash = (root: string, opId: string) => Promise<{ restored: number; blocked: string[] }>;
  export const deleteTrash = (root: string, opIds: string[] | "all") => Promise<void>;
  ```
  - `from` und `stored` relativ zum Bibliotheksordner, mit `/`.
  - `moveToTrash`: Eintrag in `trash.json` (über `writeJson`) **vor** dem Verschieben, mit Status `pending`; danach `rename` pro Datei in `<root>/.dlh-papierkorb/<opId>/`; `.txt` bekommt `.trashed` angehängt; danach Status `done`. Ein Fehler (EBUSY/EPERM) bei Datei n verschiebt die schon verschobenen zurück, entfernt den Eintrag und wirft `CodedError`-kompatibel `codedError("fileLocked")`.
  - `restoreTrash` arbeitet pro Vorgang; liegt am Ursprungsort schon eine Datei, kommt sie in `blocked`, und **keine** Datei des Vorgangs wird zurückgelegt.
  - `listTrash` räumt `pending`-Einträge auf (Dateien zurück an den Ursprung, falls dort frei).

- [ ] **Step 1: Tests** (temporäres Verzeichnis): Verschieben schreibt Eintrag und benennt `song.txt` → `song.txt.trashed`; Wiederherstellen legt alles zurück; Weigerung, wenn am Ursprung eine neue Datei liegt (dann nichts verschoben); `deleteTrash` mit Auswahl und `"all"`; simulierte Sperre (Datei durch ein Verzeichnis gleichen Zielnamens blockieren oder `rename` per Injektion fehlschlagen lassen) rollt zurück; `scanSongFiles` und `scanUltraStarSongs` finden einen Song in `.dlh-papierkorb` nicht.
- [ ] **Step 2:** FAIL. **Step 3:** implementieren; `rename` als optionaler Parameter `fs = { rename }` für den Sperr-Test. **Step 4:** grün, auch die bestehenden Scan-Tests.
- [ ] **Step 5: Commit** `feat(library): an app trash per library folder`

### Task 5: Ergebnis-, Protokoll- und Journaldateien (`usdbStore.ts`)

**Files:**
- Create: `src/core/library/usdbStore.ts`, `src/core/library/usdbStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type UsdbResultKey = string; // `${rootId}/${relDir}#${apiId}`, lower-case
  export const resultKey = (rootId: string, relDir: string, apiId: number) => UsdbResultKey;
  export type UsdbResult = {
    key: UsdbResultKey; rootId: string; relDir: string; apiId: number; artist: string; title: string;
    checkedAt: string;
    outcome: "classified" | "error" | "resolved";
    category?: UsdbCategory; unambiguous?: boolean; facts?: UsdbFact[];
    localRevision?: string; remoteRevision?: string;
    errorCode?: string;
  };
  export type UsdbAppliedEntry = { at: string; key: UsdbResultKey; category: UsdbCategory; auto: boolean; trashOpIds: string[]; rootId: string; writtenRevision: string; baselineBefore: string | null; undoneAt?: string };
  export const appendResult = (file: string, result: UsdbResult) => Promise<void>;
  export const loadResults = (file: string) => Promise<Map<UsdbResultKey, UsdbResult>>; // letzte Zeile pro Schlüssel gewinnt; kaputte Zeilen übersprungen
  export const compactResults = (file: string) => Promise<void>;
  export const appendApplied = (file: string, entry: UsdbAppliedEntry) => Promise<void>;
  export const loadApplied = (file: string) => Promise<UsdbAppliedEntry[]>; // spätere Zeile mit gleichem key+at und undoneAt überschreibt
  export const dueForCheck = (result: UsdbResult | undefined, now: Date) => boolean; // undefined/error → true; älter als 30 Tage → true
  ```
  - Anhängen über `appendFile` unter `serializeFile(file, …)`. `compactResults` schreibt über `atomicWrite`.
  - Ist die ganze Ergebnisdatei unlesbar, liefert `loadResults` eine leere Map; die Protokolldatei wird nie verworfen.

- [ ] **Step 1: Tests:** letzte Zeile gewinnt; halbe letzte Zeile (Absturz) wird übersprungen; Verdichten behält genau eine Zeile pro Schlüssel; `dueForCheck` für undefined, error, 29 und 31 Tage, `resolved` jünger als 30 Tage → false.
- [ ] **Step 2–4:** FAIL → implementieren → PASS.
- [ ] **Step 5: Commit** `feat(usdb): append-only result and apply logs`

### Task 6: Übernahme mit Journal (`usdbApply.ts`)

**Files:**
- Create: `src/core/library/usdbApply.ts`, `src/core/library/usdbApply.test.ts`
- Modify: `src/core/create/media.ts` (neu `durationFromBanner(banner): number | null` und `probeDurationStandard(path): Promise<number>` nach dem Muster von `probeSampleRateStandard`)

**Interfaces:**
- Consumes: `mergeUsdbUpdate` (Task 3), `moveToTrash`/`restoreTrash` (Task 4), `revisionOf`, `sourceSnapshot`, `USDB_SOURCE_FILE`, `serializeFile`, `atomicWrite`, `downloadYoutubeVideoWithProgress`.
- Produces:
  ```ts
  export type ApplyDeps = {
    downloadVideo: (link: string, target: string, signal?: AbortSignal) => Promise<void>;
    probeDuration: (path: string) => Promise<number>; // Sekunden
    freeBytes: (dir: string) => Promise<number | null>;
    journalFile: string;
    now?: () => Date;
  };
  export type ApplyRequest = {
    root: string; songDir: string; relDir: string; apiId: number; artist: string; title: string;
    expectedLocalRevision: string;
    remote: NonNullable<ParsedLyrics>;
    media?: { link: string; videoGap?: string }; // nur bei timing mit USDB-Link
  };
  export type ApplyResult = { writtenRevision: string; trashOpIds: string[]; baselineBefore: string | null };
  export const applyUsdbUpdate = (req: ApplyRequest, deps: ApplyDeps) => Promise<ApplyResult>;
  export const undoUsdbApply = (root: string, songDir: string, entry: UsdbAppliedEntry) => Promise<"undone" | "changedSince">;
  export const recoverJournal = (journalFile: string, roots: string[]) => Promise<number>; // abgeschlossene/zurückgerollte Einträge
  ```
  Ablauf nach Spec Punkt 7, alles unter `serializeFile(join(songDir, "song.txt"))`:
  1. Lokale Revision gegen `expectedLocalRevision`; abweichend → `codedError("usdbLocalChanged")`.
  2. Journal-Eintrag schreiben (`writeJson`): Schritt `started`, alte Mediendateien, temporärer Name `video.<ts>.part.mp4`.
  3. Nur mit `media`: freier Platz prüfen (`freeBytes` null → weiter), Video in den temporären Namen laden, Dauer ≥ Ende der letzten Note und ≥ `#END` (aus dem *neuen* Text) — sonst temporäre Datei löschen, Journal entfernen, `codedError("usdbVideoTooShort")`.
  4. Alte `song.txt` nach `song.txt.<ts>.old` kopieren (für den Papierkorb), neuen Text atomar schreiben; mit `media` zeigt er auf `video.mp4`. Journal-Schritt `written`.
  5. Papierkorb: alte `song.txt`-Kopie, bei `media` die alten Dateien hinter `#MP3`/`#AUDIO`/`#VIDEO` und `#VOCALS`/`#INSTRUMENTAL`; danach die temporäre Videodatei in `video.mp4` umbenennen. Ist eine alte Datei gesperrt: Text aus der Kopie zurückschreiben, temporäre Datei löschen, `codedError("fileLocked")`.
  6. `usdbSource.json` mit `sourceSnapshot` schreiben (vorher gelesenen Inhalt als `baselineBefore` merken), Journal-Eintrag entfernen.
  - Beim Medien-Fall liegt eine alte `video.mp4` im Weg der neuen nicht, weil Schritt 5 sie zuerst verschiebt.
  - `undoUsdbApply`: nur wenn `revisionOf(song.txt) === entry.writtenRevision`, dann `restoreTrash` für jede `trashOpId` (song.txt.trashed wird wieder `song.txt`; aktuelle `song.txt` und neue Medien vorher in den Papierkorb mit Grund `usdbText`/`usdbMedia`), `usdbSource.json` aus `baselineBefore` oder löschen.
  - `recoverJournal`: `started` → temporäre Datei löschen, Eintrag entfernen; `written` → Schritte 5–6 nachholen.

- [ ] **Step 1: Tests** mit gefälschten `downloadVideo`/`probeDuration` und temporären Ordnern: reine Text-Übernahme (alte `song.txt` im Papierkorb, keine `.bak`); Medien-Übernahme bei Archiv-Song mit `song.mp3`, ohne Video → danach `video.mp4`, `#MP3`/`#VIDEO` = video.mp4, kein `#AUDIO`, `song.mp3` im Papierkorb; Spuren werden mit verschoben und Kopfzeilen entfernt; zu kurzes Video → nichts geändert; Download-Fehler → nichts geändert; gesperrte alte Datei → nichts geändert, Fehler `fileLocked`; geänderte lokale Datei → `usdbLocalChanged`; Absturz nach `written` (Journal von Hand anlegen) → `recoverJournal` führt zu Ende; Absturz nach `started` → temporäre Datei weg; Undo stellt Text und Medien zurück; Undo nach fremder Änderung → `changedSince`, nichts angefasst.
- [ ] **Step 2–4:** FAIL → implementieren → PASS. Neue Fehlercodes `usdbVideoTooShort`, `fileLocked`, `usdbNoVideoLink`, `diskFull` in `src/desktop/shared/appErrors.ts` und in de/en/es eintragen.
- [ ] **Step 5: Commit** `feat(usdb): apply updates with a journal, trash and media reload`

### Task 7: Hintergrundauftrag (`desktop/main/usdbUpdates.ts`)

**Files:**
- Create: `src/desktop/main/usdbUpdates.ts`, `src/desktop/main/usdbUpdates.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type UsdbUpdatesDeps = {
    entries: () => ResolvedEntry[];          // state.downloaded
    rootPath: (rootId: string) => string | null; // nur online
    resolveDir: (songDir: string) => Promise<string | null>; // realSongDir über online-Roots
    cookie: () => string | null;
    fetchLyrics: (apiId: number, cookie: string) => Promise<ParsedLyrics>;
    fetchLinks: (apiId: number, cookie: string) => Promise<YoutubeLink[]>;
    apply: (req: ApplyRequest) => Promise<ApplyResult>;
    files: { results: string; applied: string; run: string };
    stemsRunning: () => boolean;
    editorOpen: (songDir: string) => boolean;
    broadcast: <C extends EventChannel>(channel: C, payload: EventPayloads[C]) => void;
    sleep?: (ms: number) => Promise<void>; now?: () => Date;
  };
  export const createUsdbUpdates = (deps: UsdbUpdatesDeps) => ({
    start(req: { scope: "all" | string[]; autoApply: boolean; recheck?: boolean }): Promise<void>,
    cancel(): void,
    isRunning(): boolean,
    list(): Promise<UsdbResultRow[]>,           // ohne Volltexte, outcome !== "resolved"
    applied(): Promise<UsdbAppliedEntry[]>,
    detail(key: string): Promise<{ baseText?: string; localText: string; proposedText: string }>,
    apply(keys: string[]): Promise<UsdbBatchResult>,
    keepLocal(keys: string[]): Promise<UsdbBatchResult>,
    undo(target: string | "all"): Promise<UsdbBatchResult>,
    shutdown(): Promise<void>,
  });
  ```
  `UsdbResultRow`, `UsdbBatchResult` (`{ done: number; reclassified: number; failed: { key: string; code: string }[] }`), `UsdbUpdatesProgress` (`{ done; total; autoApplied; needsReview; errors; skipped; current: { artist; title } | null }`) in `src/desktop/shared/ipcContract.ts`.
  - **Drossel:** ein gemeinsamer Takt für `fetchLyrics` und `fetchLinks` (≥ 1000 ms Abstand zwischen Start zweier Abrufe). Fehler mit Status 429/503 (`codedError` mit `status` oder Meldung) → 60 s warten, Abstand ×2, gleicher Song erneut.
  - **Lauf:** Liste = Einträge mit `apiId > 0`, im Umfang, Bibliotheksordner online, `dueForCheck` (bei `recheck` alle). Lauf-Stand (`usdbRun.json`, `writeJson`) mit Umfang und Position; Start mit gleichem Umfang und vorhandenem Stand setzt fort.
  - Pro Song: lesen, `classifyUsdbUpdate`, `identical` → Basis speichern (wie heute) und Ergebnis `resolved`. Eindeutig und `autoApply` und nicht `editorOpen` → `apply`, Protokolleintrag `auto: true`, Ergebnis `resolved`. Sonst Ergebnis `classified`.
  - **Login-Verlust:** 5 × `usdbNoSong` in Folge → den zuletzt erfolgreich geprüften Song erneut holen; fehlt auch der → Lauf endet, `event:error` mit `usdbLoginRequired`, Stand bleibt.
  - Start verweigert, solange `stemsRunning()` → `CodedError("stemsRunning")`; umgekehrt bekommt `stems.start` in `ipc.ts` die Gegenprüfung `CodedError("usdbUpdatesRunning")`.
  - **apply(keys):** frisch holen; `remoteRevision` oder lokale Revision anders → neu einordnen, als `reclassified` zählen. Kategorie `timing` → `fetchLinks`; erster Link → `media`; kein Link → Fehler `usdbNoVideoLink` beim Song, Text wird **nicht** übernommen. ARTIST/TITLE geändert → Bibliothekseintrag aktualisieren (über ein `onEntryChanged`-Callback in deps).
  - **Events:** `event:usdbUpdatesProgress` gedrosselt über `progressThrottle.ts`, am Ende `null` (auch bei Fehler, im `finally`); `event:usdbUpdatesChanged` nach jeder Änderung der Ergebnisliste (gedrosselt).

- [ ] **Step 1: Tests** mit gefälschtem Abruf und `sleep`, der nur Zeit mitschreibt: Drossel (zwei Abrufe ≥ 1000 ms auseinander); 429 → 60 s Pause und doppelter Abstand; Abbruch und Fortsetzen an derselben Position; kaputte `usdbRun.json` → frischer Lauf; Auto-Übernahme schreibt Protokoll und `resolved`; `autoApply: false` lässt eindeutige Fälle als `classified` stehen; 5 × nicht gefunden + Probe fehlt → Ende mit `usdbLoginRequired`, Fehler zählen nicht als geprüft; 30-Tage-Regel überspringt; Offline-Bibliothek → `skipped`; `apply` mit veralteter `remoteRevision` → `reclassified`; `timing` ohne Link → `usdbNoVideoLink`, Datei unverändert; `null`-Fortschritt auch nach einem Fehler; Start während Spuren-Trennen → `stemsRunning`.
- [ ] **Step 2–4:** FAIL → implementieren → PASS.
- [ ] **Step 5: Commit** `feat(usdb): background update run in the main process`

### Task 8: IPC und Verdrahtung

**Files:**
- Modify: `src/desktop/shared/ipcContract.ts`, `src/desktop/shared/validateIpc.ts` (+ Test), `src/desktop/preload/index.ts`, `src/desktop/main/ipc.ts`, `src/desktop/main/index.ts` (Shutdown, Journal-Wiederherstellung beim Start), `src/desktop/main/editor.ts` (offene Ordner merken)

**Interfaces:**
- Neue Invoke-Kanäle: `usdbUpdates:start`, `usdbUpdates:cancel`, `usdbUpdates:list`, `usdbUpdates:applied`, `usdbUpdates:detail`, `usdbUpdates:apply`, `usdbUpdates:keepLocal`, `usdbUpdates:undo`, `trash:list`, `trash:restore`, `trash:delete`.
- Neue Events: `event:usdbUpdatesProgress`, `event:usdbUpdatesChanged`, `event:trashChanged`.
- Entfernt: `library:usdbCheck`, `library:usdbApply`, die Map `usdbCandidates`, `checkUsdbSong`/`applyUsdbCandidate` (samt Tests, soweit nur dafür).
- `trash:*` nehmen `{ rootId, opIds }`; `rootId` muss online sein.
- Editor: `editor:load` merkt den Ordner als offen, ein neuer Kanal `editor:close` (beim Schließen/Wechsel des Editors) gibt ihn frei; `editorOpen(dir)` prüft diese Menge.
- Beim App-Start vor dem ersten Lauf: `recoverJournal` und `compactResults`.

- [ ] **Step 1:** Validator-Tests für jeden neuen Kanal mit Nutzlast (gültig/ungültig); der bestehende Meta-Test (jeder `invoke` mit Nutzlast hat einen `case`) muss grün sein.
- [ ] **Step 2–4:** FAIL → verdrahten → PASS, `tsc` sauber.
- [ ] **Step 5: Commit** `feat(usdb): wire the update run and the trash over IPC`

### Task 9: Oberfläche USDB-Updates (`UsdbUpdatesPanel.tsx`)

**Files:**
- Create: `src/desktop/renderer/components/UsdbUpdatesPanel.tsx`
- Modify: `src/desktop/renderer/components/LibraryTools.tsx` (alte USDB-Schleife, Zustände und Knöpfe raus), `src/desktop/renderer/views/LibraryCheckView.tsx` (Panel unter den Prüfwerkzeugen; das Suchfeld bleibt der Umfang „gefilterte Liste“), i18n de/en/es

- Inhalt nach Spec „Oberfläche“: Knöpfe „USDB-Updates prüfen (n)“, „Fortsetzen“, „Abbrechen“, „Neu prüfen“; Schalter „Automatisch übernehmen“ (an, in `localStorage`); Fortschrittsbalken mit Zeile „x von y · a automatisch übernommen · b zu prüfen · c Fehler“; Zähler pro Kategorie als Filter; Liste mit Nachladen beim Scrollen (Seitengröße 100), Kontrollkästchen, „alle im Filter auswählen“, Aktionen „Übernehmen“ und „Lokale Fassung behalten“; Aufklappen lädt `usdbUpdates:detail` und zeigt Fakten und drei Texte; Protokoll mit „Rückgängig“ pro Zeile und für alle.
- Fakten werden in i18n übersetzt (`t.usdb.fact.*`, Funktionen mit Zahlen); Kategorien `t.usdb.category.*`.
- Das Panel ist immer gemountet (wie der Reiter), damit Fortschritt über einen Reiterwechsel bleibt; Zustand kommt aus den Events, nicht aus lokaler Schleife.

- [ ] **Step 1:** Falls `LibraryTools`-Tests die alte USDB-Schleife abdecken, diese anpassen/entfernen. **Step 2:** bauen. **Step 3:** `bun run test` und `tsc` grün. **Step 4:** In der Dev-App mit einer **Kopie** der Bibliothek ansehen (eigenes `userData` über die vorhandene Dev-Umgebung, keine echten Daten) — nur Optik und Bedienung, ohne USDB-Lauf.
- [ ] **Step 5: Commit** `feat(usdb): update panel with categories, bulk actions and undo`

### Task 10: Papierkorb-Ansicht (`TrashView.tsx`)

**Files:**
- Create: `src/desktop/renderer/views/TrashView.tsx`
- Modify: `Sidebar.tsx` (ViewId `"trash"`, Icon `Trash2`, nach „library“), `App.tsx`, i18n de/en/es

- Tabelle: Song, Dateien, Größe, Datum, Grund, Bibliotheksordner; Gesamtgröße; Kontrollkästchen und „Alle auswählen“; „Wiederherstellen“ (pro Vorgang; blockierte Dateien als Meldung), „Endgültig löschen“ (Auswahl) und „Papierkorb leeren“, beide mit Nachfrage samt Anzahl und Größe (Inline-Bestätigung wie bei „Alle bereinigen“, kein Browser-Dialog).
- Aktualisiert sich über `event:trashChanged`.

- [ ] **Step 1–3:** bauen, `bun run test`, `tsc`. **Step 4:** Commit `feat(library): trash view`

### Task 11: Dokumentation

**Files:** `docs/TUTORIAL.md`, `.en.md`, `.es.md`, `README.md`, `.en.md`, `.es.md`

- Abschnitt USDB-Updates neu: Hintergrundlauf, Kategorien, automatische Übernahme und Schalter, Neudownload bei Timing, Rückgängig, Drossel (~8 h für 29.000 Songs). Abschnitt Papierkorb neu.
- [ ] **Step 1:** schreiben, alle drei Sprachen gleich gegliedert. **Step 2:** Commit `docs: USDB updates and the trash in all languages`

### Task 12: Version 1.10.0

- [ ] `package.json` und User-Agent in `src/core/api/genres/musicbrainz.ts` auf 1.10.0; `bun run test`, `tsc`. Commit `chore(release): 1.10.0`.

---

## Nachtrag 29.12.: VIDEOGAP-Versatz (User-Entscheidung nach Test)

Ein Test mit „Havana“ hat gezeigt: `#GAP` auf USDB bezieht sich auf die MP3 des Erstellers, `#VIDEOGAP` auf die Verschiebung des YouTube-Videos dagegen. Weil die App Ton **und** Bild aus derselben `video.mp4` nimmt, laufen heute Noten und Gesang um `#VIDEOGAP` versetzt (295 Songs in der Bibliothek). **User: Versatz in die Zeitachse einrechnen und in der Datei vermerken, damit es rückgängig zu machen ist; kein zusätzlicher Speicher.**

Regel:
- Vermerk-Kopfzeile `#DLHVIDEOGAP:<Sekunden>` (Wert wie der USDB-`#VIDEOGAP`, Punkt als Dezimaltrenner).
- Einrechnen von v Sekunden: `#GAP` += v·1000; `#START` (s) += v; `#END` (ms) += v·1000; `#PREVIEWSTART` (s) += v; `#VIDEOGAP` entfernt; `#DLHVIDEOGAP:v` gesetzt. Beat-Kopfzeilen (MEDLEY…) bleiben. Fehlende Kopfzeilen bleiben fehlend. Würde `#GAP` < 0, wird nicht eingerechnet (Fehler `usdbVideoStartsLate`).
- Herausrechnen ist die exakte Umkehrung und stellt `#VIDEOGAP:v` wieder her.
- Ein Song mit Vermerk wird **vor jedem Vergleich mit USDB herausgerechnet**; nach jeder Übernahme wird der Versatz wieder eingerechnet (beim Neudownload der des neuen Links).

### Task 13: Versatz-Modul (`videoGapShift.ts`)
**Files:** Create `src/core/library/videoGapShift.ts` + Test; Modify `src/core/library/songHeaders.ts` (`DLHVIDEOGAP` in `LOCAL_HEADERS`).
**Interfaces:**
```ts
export const SHIFT_HEADER = "DLHVIDEOGAP";
export const applyVideoGapShift = (text: string, seconds: number) => string; // wirft codedError("usdbVideoStartsLate") bei GAP < 0
export const removeVideoGapShift = (text: string) => { text: string; seconds: number | null };
export const pendingVideoGap = (text: string) => number | null; // #VIDEOGAP != 0, MP3 == VIDEO, kein Vermerk
```
Tests: Havana-Kopfzeilen (GAP 9800, VIDEOGAP 148.2 → GAP 158000, Vermerk 148.2, kein VIDEOGAP); START/END/PREVIEWSTART verschoben; negativer Versatz; GAP < 0 → Fehler; Hin und zurück ergibt den Ausgangstext byte-gleich (auch CRLF); `pendingVideoGap` null bei getrennten Dateien, bei 0 und bei vorhandenem Vermerk.

### Task 14: Einordnung und Übernahme kennen den Vermerk
**Files:** Modify `usdbClassify.ts` (lokal und Basis vor dem Vergleich mit `removeVideoGapShift`), `usdbMerge.ts`/Task-6-Übernahme (nach dem Zusammenführen Versatz wieder einrechnen; beim Neudownload den des neuen Links). Tests: verschobener lokaler Song gegen unveränderte USDB-Fassung → `identical`; Übernahme einer Metadaten-Änderung behält den Versatz.
Reihenfolge: Task 13 und 14 kommen **vor** Task 5 (Task 6 baut darauf auf).

### Task 15: Download und Reparatur
**Files:** Modify `src/core/download/downloadSong.ts` (Versatz des Links einrechnen statt `#VIDEOGAP` zu schreiben; Test anpassen), `src/core/library/inspect.ts` (neuer Hinweis `videoGapUnshifted`, Schweregrad `warning`, wenn `pendingVideoGap` ≠ null), neuer IPC-Kanal `library:fixVideoGap(songDirs)` (pro Song: alte `song.txt` in den Papierkorb mit Grund `videoGapFix`, neuen Text atomar schreiben; `usdbSource.json` bleibt), Knopf „Versatz korrigieren“ bzw. „alle korrigieren“ in der gruppierten Hinweisliste, i18n de/en/es, Tutorial-Absatz in allen Sprachen.
Reihenfolge: nach Task 10, vor Task 11.

---

## Nachtrag 2: Beliebige Namen der Songdatei (Issue #56)

Entscheidung des Nutzers (29.12.2026): Die App unterstützt jeden Namen der Songdatei. Viele Bibliotheken nennen sie „Interpret - Titel.txt“; der Name bleibt, wie er ist, damit andere Tools weiter funktionieren.

### Task 16: Songdatei pro Ordner auflösen statt `song.txt` anzunehmen
Reihenfolge: nach Task 15, vor Task 11.

**Regel (`resolveSongFile(dir)` in `src/core/edit/songFile.ts`):**
- `song.txt` (Groß-/Kleinschreibung egal) hat immer Vorrang.
- Sonst alle `*.txt` direkt im Ordner, die einen gültigen UltraStar-Kopf haben (`#TITLE` und `#ARTIST`, mindestens eine Notenzeile); Backups und Hilfsdateien (`*.bak`, `*.old`, `*.trashed`, Dateien im Papierkorb) zählen nie.
- Genau eine → diese Datei. Mehrere → mehrdeutig: kein Song, neuer Hinweis `songFileAmbiguous` (Schweregrad `warning`) in „Bibliothek prüfen“ mit den Dateinamen. Keine → kein Song.
- Ergebnis: `{ kind: "found", name } | { kind: "ambiguous", names } | { kind: "none" }`.

**Durchziehen:** Jede Stelle, die heute fest `song.txt` liest oder schreibt, nutzt den aufgelösten Namen: Bibliotheksscan (`scanSongFiles`), Prüfung, Editor (Laden/Speichern, Backup `<name>.bak`), USDB-Prüfung und -Übernahme (Journal speichert den Dateinamen; Kopie `<name>.<ts>.old`; Papierkorb-Herkunft `relDir/<name>`), VIDEOGAP-Korrektur, Reparaturen, Stem-Kopfzeilen, Genres, Paketieren. `safeSongFile(dir, name)` mit dem aufgelösten Namen. Neue Downloads schreiben weiterhin `song.txt`.

**Tests:** Ordner mit nur „Interpret - Titel.txt“ wird gefunden, geprüft, im Editor geladen/gespeichert, per USDB aktualisiert und rückgängig gemacht, ohne dass der Name sich ändert; `song.txt` neben anderer `.txt` gewinnt; zwei gültige `.txt` → `songFileAmbiguous`; `readme.txt` ohne Kopf zählt nicht.

**Commit:** `feat(library): find song files by content, not only song.txt (#56)`

---

## Nachtrag 3 (29.12.): Panel nach Handlungsbedarf (Task 17)

Spec: `docs/superpowers/specs/2026-12-29-usdb-panel-redesign-design.md` (User-Freigabe 29.12., vor dem Release).

### Task 17: USDB-Panel nach Handlungsbedarf

**Files:** `src/desktop/renderer/components/UsdbUpdatesPanel.tsx`, `usdbUpdatesView.ts` (+test), new pure module `usdbUpdateText.ts` (+test) next to it, the settings view that holds other library options, `src/desktop/main/usdbUpdates.ts` (grid-only settled during the check), `i18n/de.ts`/`en.ts`/`es.ts`, `docs/TUTORIAL*.md` chapter 11, README* if they name the old categories.

- [ ] Test first: `groupOf(result)` maps each result to `takeable | review | ownEdits | failed` as in the spec's table; grid-only never reaches the panel (main settles it like identical, regardless of auto-apply), with a main test.
- [ ] Test first: the sentence builder turns facts into one plain sentence per row (header names in words, timing as "Gesangseinsatz um X s früher/später" or "an N Stellen", syllables, pitches, max 3 items + "und N weitere"), self-edited rows split into "Bei dir" / "Auf USDB", header conflicts as "bei dir X, auf USDB Y"; all three languages via `t`.
- [ ] Panel: summary line, empty state, three groups + collapsed failed / recently applied, two buttons per row, confirmation for "USDB-Fassung nehmen", Details toggle holding facts, proposal and the media-reload checkbox, plain error sentences in the row; remove filter chips, select-all and the pending notice.
- [ ] Settings: auto-apply toggle moved there (same stored key, default off); panel shows a quiet line when it is on. "Neu prüfen" becomes the checkbox "Auch kürzlich geprüfte Songs".
- [ ] Docs de/en/es; screenshots if the docs show the panel.
- [ ] `bun run test`, `bun x tsc --noEmit -p .`, `bun run desktop:build`; commit(s) `feat(usdb): panel sorted by what to do`.
