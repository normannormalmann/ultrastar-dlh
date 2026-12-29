# Mehrplatten-Bibliothek und 29k-Tempo (1.9.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Bibliothek besteht aus mehreren Ordnern auf beliebigen Laufwerken. Die 27.865 Einträge unter `J:\Ultrastar` werden einmalig wiedergefunden, kein Download überschreibt mehr einen Ordner, und die Bibliotheksansicht bleibt bei 29.000 Songs flüssig.

**Architecture:**
- **Ordner und Pfade:** Die Config bekommt `libraryRoots` mit stabilen Kennungen. Einträge tragen `rootId` + `relDir`; `songDir` wird beim Laden daraus abgeleitet.
- **Pure Kernlogik in `src/core/library/`:** Ordnerauflösung, Umstellung, Ordner-Regeln.
- **Main hält die Liste im Speicher:** sichtbare Einträge plus inkrementelle „schon da“-Mengen, schickt Deltas statt der ganzen Liste. Alle Suchläufe nehmen eine Liste von Ordnern.
- **Renderer:** Filter/Sortierung wandern in eine pure, memoisierte Funktion.

**Tech Stack:** Bun, TypeScript, Effect (core), Electron + React, i18n de/en/es.

**Spec:** `docs/superpowers/specs/2026-12-28-mehrplatten-bibliothek-design.md`. Der Abschnitt „Entscheidungen nach der Gegenprüfung“ geht dem übrigen Text vor.

## Global Constraints

- Kommentare englisch. Jede sichtbare Zeichenkette in `src/desktop/renderer/i18n/` (de ist die Quelle, en/es typgeprüft); Zahlen über `t.locale`.
- Dateinamen: Module `camelCase.ts`, Komponenten `PascalCase.tsx`, Tests `<modul>.test.ts` daneben.
- `src/core/` nutzt Effect für I/O; `src/desktop/main/` ist plain async.
- Die Terminal-Version (`src/tui/`) bleibt bei einem Ordner (`downloadDir`) und bleibt deutsch.
- Nie `bun run lint`. Tests: `bun run test`. Typen: `bun x tsc --noEmit -p .`
- Dateien nie im Bibliotheksordner löschen. Die Umstellung löscht und verschmilzt keine Einträge.
- `.claude/settings.local.json` nie committen. Commit-Trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Version 1.9.0 in `package.json` und im User-Agent in `src/core/api/genres/musicbrainz.ts`.

## Review Focus

1. **Groß-/Kleinschreibung und Trenner:** Windows-Pfade mit abweichender Schreibweise (`d:\ultrastar` vs. `D:\Ultrastar`) und `/` vs. `\`. Erwartung: gleicher Ordner, gleiche Zuordnung. Test in Task 1 (`rootForPath`).
2. **Abgestecktes Laufwerk beim Start:** Ein Ordner ist offline, während die App startet. Erwartung: Einträge bleiben, werden offline markiert, die Umstellung lässt sie unangetastet. Test in Task 2.
3. **Zweiter Start nach der Umstellung:** Erwartung: keine weitere Umstellung, kein zweites Backup. Test in Task 2.
4. **Pfadflucht über Links:** Junction/Symlink in einem Ordner, der aus allen Ordnern hinauszeigt. Erwartung: `realSongDir` lehnt ab. Test in Task 4.
5. **Zwei Fassungen desselben Songs in einem Batch:** Erwartung: zwei Ordner, `Name` und `Name (2)`. Test in Task 5.

---

### Task 1: Ordnerliste in der Config und Ordnerauflösung

**Files:**
- Modify: `src/core/storage/config.ts` (Typ `AppConfig`)
- Create: `src/core/library/libraryRoots.ts`, `src/core/library/libraryRoots.test.ts`

**Interfaces:**
- Produces:
  - `type LibraryRoot = { id: string; path: string }`
  - `AppConfig` bekommt `libraryRoots?: LibraryRoot[]`, `downloadRootId?: string`.
  - `normalizeLibraryConfig(config: AppConfig, newId?: () => string): { config: AppConfig; changed: boolean }`:
    - Fehlt `libraryRoots`, wird es aus `downloadDir` gebaut.
    - Weicht `downloadDir` vom Pfad des Download-Ziels ab, wird `downloadDir` als neuer Ordner angehängt (falls kein Ordner mit gleichem `pathKey`) und Download-Ziel (Entscheidung 5).
    - `downloadDir` ist immer der Pfad des Download-Ziels.
  - `rootForPath(roots: LibraryRoot[], absPath: string): { root: LibraryRoot; relDir: string } | null`: `relDir` mit `/`, Vergleich über `pathKey`; der längste passende Ordner gewinnt.
  - `entryDir(root: LibraryRoot, relDir: string): string`
  - `validateNewRoot(roots: LibraryRoot[], path: string): "ok" | "nested" | "duplicate"`
  - `newRootId(): string` (8 Zeichen, `crypto.randomUUID().slice(0, 8)`).

- [ ] **Step 1: Tests schreiben** in `libraryRoots.test.ts`:
  - `normalizeLibraryConfig({downloadDir:"D:\\Ultrastar",browser:"chrome"}, () => "r1")`:
    - liefert `libraryRoots: [{id:"r1",path:"D:\\Ultrastar"}]`, `downloadRootId:"r1"`, `changed:true`;
    - ein zweiter Aufruf mit dem Ergebnis liefert `changed:false`.
  - Config mit Ordnern `r1 = D:\Ultrastar` (Ziel) und `downloadDir:"E:\\Neu"` liefert drei Felder geändert: Ordner `E:\Neu` angehängt, `downloadRootId` zeigt darauf, `r1.path` unverändert `D:\Ultrastar`.
  - `rootForPath([{id:"r1",path:"D:\\Ultrastar"}], "d:/ultrastar/A/B")` liefert `{root.id:"r1", relDir:"A/B"}`; `"D:\\Ultrastar2\\X"` liefert `null`; der Ordner selbst liefert `null`.
  - `validateNewRoot`: `D:\Ultrastar\Sub` gegen `D:\Ultrastar` liefert `"nested"`, `D:\` liefert `"nested"`, `d:\ultrastar` liefert `"duplicate"`, `E:\X` liefert `"ok"`.
- [ ] **Step 2:** `bun test src/core/library/libraryRoots.test.ts`. Expected: FAIL (Modul fehlt).
- [ ] **Step 3:** Implementieren. `pathKey` aus dem bestehenden Helfer wiederverwenden (`rtk proxy grep -rn "export const pathKey" src`).
- [ ] **Step 4:** Test erneut ausführen. Expected: PASS.
- [ ] **Step 5:** Commit `feat(library): library roots with stable ids in the config`.

### Task 2: Einträge mit Ordner plus Pfad, einmalige Umstellung

**Files:**
- Modify: `src/core/storage/downloaded.ts` (Typ, Validierung, kompaktes Schreiben)
- Create: `src/core/library/migrateEntries.ts`, `src/core/library/migrateEntries.test.ts`

**Interfaces:**
- Consumes: `LibraryRoot`, `rootForPath`, `entryDir` (Task 1).
- Produces:
  - `DownloadedEntry` bekommt `rootId?: string`, `relDir?: string`.
  - `resolveEntries(entries, roots, online: Set<string>): ResolvedEntry[]`
    - `ResolvedEntry = DownloadedEntry & { offline?: boolean; missing?: boolean }`
    - `songDir` wird bei bekanntem `rootId` neu aus Ordner + `relDir` abgeleitet.
    - `offline`: Ordner nicht in `online`. `missing`: kein `rootId` oder Ordner nicht in `roots`.
  - `migrateEntries(entries, roots, online, fs?: MigrateFs): Effect<{ entries: DownloadedEntry[]; report: MigrationReport }, never>`
    - `MigrationReport = { assigned: number; found: number; notFound: number; notFoundSamples: string[] }`, höchstens 50 Beispiele.
    - `MigrateFs = { readText(path): Promise<Buffer | null>; listTxt(dir): Promise<string[]> }` zum Testen; Standard ist `node:fs`.
  - `writeDownloadedCompact(entries: DownloadedEntry[]): Effect<void, Error>`: schreibt ohne Einrückung, ohne Neulesen, über `serializeFile` + `atomicWrite`.
  - `backupDownloadedOnce(suffix: "before-1.9.0"): Effect<boolean, Error>`: legt `downloaded.json.before-1.9.0` nur an, wenn es fehlt.
  - Pretty-Print in `updateDownloadedEntries` und `saveDownloadedEntries` wird auch kompakt.

Algorithmus `migrateEntries`. Er gilt nur für Einträge ohne `rootId`; Einträge mit `rootId` bleiben unverändert.
1. `rootForPath(roots, songDir)` trifft: `rootId` und `relDir` setzen (`assigned`).
2. Sonst sind die Kandidaten die letzten 3, 2 und 1 Pfadteile von `songDir`. Ein einzelner Teil zählt nur, wenn er gleich `dirName` ist (ohne Groß-/Kleinschreibung). Kandidaten werden in dieser Reihenfolge über alle Ordner in `online` probiert. Ein Treffer braucht:
   - einen Ordner mit mindestens einer `.txt`;
   - einen passenden Inhalt: `usdbSource.json`-`apiId` gleich `entry.apiId`, falls die Datei existiert, sonst `#ARTIST`/`#TITLE` der ersten `.txt` (dekodiert mit `decodeSongBytes`, getrimmt, ohne Groß-/Kleinschreibung) gleich `entry.artist`/`entry.title`.
   - Trifft der Kandidat: `found`.
3. Ohne Treffer bleibt der Eintrag unverändert (`notFound`).

- [ ] **Step 1: Tests schreiben** in `migrateEntries.test.ts` mit echten Temp-Ordnern (`mkdtemp`):
  - `assignsEntryInsideRoot`
  - `findsJDriveEntryUnderNewRootBySuffix` mit den Layouts flat (`A - T`), `artist` (`A/A - T`) und `letter` (`A/Abba/Abba - T`)
  - `longerSuffixWins`
  - `rejectsSuffixWhenUsdbSourceApiIdDiffers`
  - `acceptsSuffixByArtistTitleWithoutUsdbSource`
  - `singleSegmentNeedsDirName`
  - `keepsUnmatchedEntryUnchanged`
  - `leavesEntriesWithRootIdAlone`
  - `skipsOfflineRoots`: Ordner nicht in `online` → `notFound`, Eintrag unverändert
  - `resolveEntries` markiert `offline` und `missing` und leitet `songDir` neu ab
  - `backupDownloadedOnce` legt die Datei beim ersten Aufruf an (`true`) und beim zweiten nicht (`false`, Inhalt unverändert)
  - `writeDownloadedCompact` schreibt eine Datei ohne `\n  `
- [ ] **Step 2:** `bun test src/core/library/migrateEntries.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementieren. Validierung in `readEntriesFromDisk` lässt `rootId`/`relDir` optional, prüft sie aber auf `string`, wenn vorhanden.
- [ ] **Step 4:** Test plus `bun run test`. Expected: PASS, keine Regression.
- [ ] **Step 5:** Commit `feat(library): entries as root plus relative path, one-time migration`.

### Task 3: Main-Zustand: Ordner, Start-Umstellung, Delta-Events, „schon da“

**Files:**
- Modify: `src/desktop/main/state.ts`, `src/desktop/shared/ipcContract.ts`, `src/desktop/main/ipc.ts` (`getInitialState`, Config-Speichern), `src/desktop/main/index.ts` (Startreihenfolge)
- Create: `src/desktop/main/libraryIndex.ts`, `src/desktop/main/libraryIndex.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `class LibraryIndex` in `libraryIndex.ts`:
    - `constructor(entries: ResolvedEntry[])`
    - `upsert(e: ResolvedEntry): void`, `remove(songDirKey: string): void`
    - `visible(): ResolvedEntry[]`: pro `pathKey(songDir)` der Eintrag mit neuestem `downloadedAt`; ohne `missing`.
    - `isDownloaded(song: Pick<Song,"apiId"|"artist"|"title">): boolean`: zählt Einträge erreichbarer und offline Ordner, nicht `missing`.
    - `duplicates(): ResolvedEntry[][]`
  - `state.roots: LibraryRoot[]`, `state.onlineRoots: Set<string>`, `state.downloadRoot: LibraryRoot | null`
  - `state.downloadDir` bleibt der Pfad des Download-Ziels.
  - `state.downloaded` ist künftig `index.visible()`.
  - `makeIsDownloadedSong()` gibt `index.isDownloaded` zurück, ohne Mengen neu zu bauen.
  - `upsertDownloaded(entry)` aktualisiert den Index, schreibt mit `writeDownloadedCompact` aus der Speicherkopie und sendet `event:downloadedDelta`.
  - Event `"event:downloadedDelta": { upsert: ResolvedEntry[]; remove: string[] }` (remove = `songDir`).
  - `event:downloadedChanged` bleibt für Start und Neuladen, mit Payload `ResolvedEntry[]`.
  - `reloadDownloadedEntries()`:
    - `normalizeLibraryConfig` (bei `changed` speichern);
    - `online` per `stat` der Ordner;
    - einmalig `migrateEntries` mit Backup vorher, wenn mindestens ein Eintrag kein `rootId` hat;
    - Bericht nach `userData/logs/library-migration-<datum>.log`;
    - `resolveEntries`, neuer `LibraryIndex`, Broadcast.
  - Fortschritt über `event:libraryRefreshProgress`. Das Fenster öffnet vor der Umstellung (in `index.ts` prüfen).

- [ ] **Step 1: Tests schreiben** in `libraryIndex.test.ts`:
  - `visibleShowsOneRowPerFolderNewestWins`
  - `isDownloadedCountsOfflineButNotMissing`
  - `isDownloadedMatchesDerivedFolderNameCaseInsensitive`
  - `upsertReplacesBySongDir`
  - `duplicatesListsSharedFolders`
  - Performance-Wache: 30.000 Einträge, 10.000 `isDownloaded`-Aufrufe unter 200 ms
- [ ] **Step 2:** `bun test src/desktop/main/libraryIndex.test.ts`. Expected: FAIL.
- [ ] **Step 3:** `LibraryIndex` implementieren, dann `state.ts`/`ipcContract.ts`/`ipc.ts` umstellen.
  - Die Queue (`downloads.ts:164-177`) prüft nach einem Batch nur noch die gerade fertigen Songs gegen `isDownloaded`, nicht die ganze Restliste.
  - `library:inspect` nutzt `state.downloaded` statt erneut von Platte zu laden.
- [ ] **Step 4:** `bun run test` und `bun x tsc --noEmit -p .`. Expected: PASS, 0 Fehler.
- [ ] **Step 5:** Commit `feat(desktop): multi-root state, startup migration and delta events`.

### Task 4: Pfadprüfung und Suchläufe über alle Ordner

**Files:**
- Modify: `src/desktop/main/editor.ts` (`realSongDir`), alle Aufrufer in `src/desktop/main/ipc.ts`
- Modify: `src/core/library/inspect.ts` (`inspectLibrary`), `src/core/library/stemRun.ts` (`planStemRun`, `StemRunState`), `src/desktop/main/stems.ts` (`libraryRoot` → `libraryRoots`), `src/core/download/importArchive.ts`, `src/core/download/repairSongs.ts` (`scanAndRepairVideos`)
- Test: `src/desktop/main/editor.test.ts`, `inspect.test.ts`, `stemRun.test.ts`, `stems.test.ts`, die Tests von `importArchive` und `repairSongs`

**Interfaces:**
- Consumes: `state.roots`, `state.onlineRoots`, `rootForPath`.
- Produces:
  - `realSongDir(roots: string[], songDir: unknown): Promise<string | null>`: gültig, wenn innerhalb eines Ordners, auch nach `realpath`.
  - `inspectLibrary(roots: string[], trackedDirs: string[] = [], trackedDuplicates: string[][] = [])`:
    - Duplikatgruppen über Ordner hinweg.
    - Neuer Code `"duplicateEntry"` für `trackedDuplicates`.
  - `planStemRun(roots: string[], state, onProgress?)`:
    - `StemRunState.roots: string[]`; ein alter Zustand mit `root: string` wird als `[root]` gelesen.
    - Fortsetzen nur bei gleicher Ordnerliste.
  - `importArchive(roots: LibraryRoot[], onProgress?)`: neue Einträge bekommen `rootId`/`relDir`.
  - `scanAndRepairVideos(roots: string[], ...)`: übrige Parameter unverändert.
  - Alle Aufrufer übergeben nur erreichbare Ordner.
  - Neue IPC `library:forgetEntry(songDir: string)`: entfernt nur den Eintrag (validiert in `validateIpc.ts`).

- [ ] **Step 1: Tests schreiben:**
  - `realSongDir` akzeptiert Pfade unter Ordner 1 und Ordner 2 und lehnt einen Pfad außerhalb ab.
  - `realSongDir` lehnt eine Junction ab, die aus dem Ordner herauszeigt (Windows `symlink(..., "junction")`; der Test wird übersprungen, wenn das Anlegen scheitert).
  - `inspectLibrary` findet ein Duplikat, dessen zwei Hälften in zwei Ordnern liegen.
  - `planStemRun` zählt Songs aus zwei Ordnern; ein alter Zustand mit `root` wird fortgesetzt.
  - `importArchive` setzt `rootId` für einen Song im zweiten Ordner.
  - `scanAndRepairVideos` sieht einen Song im zweiten Ordner.
  - `library:forgetEntry` entfernt den Eintrag und lässt den Ordner unberührt.
- [ ] **Step 2:** Tests ausführen. Expected: FAIL (Signaturen).
- [ ] **Step 3:** Implementieren; jeder Suchlauf läuft nacheinander über die Ordner.
- [ ] **Step 4:** `bun run test` und `bun x tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(library): validation and scans span every library root`.

### Task 5: Kein Download in einen vorhandenen Ordner, Ziel offline, Queue meldet Übersprungene

**Files:**
- Modify: `src/core/download/downloadSong.ts`, `src/desktop/main/downloads.ts`, `src/desktop/main/ipc.ts` (`addToQueue`), i18n de/en/es
- Move: `freierZielpfad` aus `src/core/create/packageSong.ts` nach `src/core/library/freePath.ts`, re-exportiert (Name bleibt).
- Test: `src/core/download/downloadSong.test.ts` (neu oder vorhanden), `src/desktop/main/downloads.test.ts` (neu)

**Interfaces:**
- Produces:
  - `downloadSong` wählt bei existierendem `songDir` per `freierZielpfad` einen freien Namen und gibt den genutzten `dirName`/`songDir` zurück.
  - Die Auswahl und `mkdir` geschehen atomar mit `mkdir(songDir)` ohne `recursive` (EEXIST → nächster Name). So bekommen parallele Downloads zwei Ordner.
  - Die Queue startet nicht, wenn das Download-Ziel offline ist: `event:error` mit `code: "downloadRootOffline"`.
  - `addToQueue` liefert `{ added: number; skippedExisting: number }`; der Renderer zeigt `t.queue.skippedExisting(n)` bei n > 0.

- [ ] **Step 1: Tests schreiben:**
  - `downloadSongNeverWritesIntoExistingFolder`: Ordner mit `song.txt` vorhanden → neuer Ordner `… (2)`, alte `song.txt` unverändert. Netzaufrufe über die vorhandenen Mocks (`rtk proxy grep -rn "getYoutubeLinksById" src --include=*.test.ts`) abfangen.
  - `twoVersionsInOneBatchGetTwoFolders`: zwei parallele `downloadSong`-Aufrufe für dasselbe Interpret/Titel → zwei verschiedene Ordner.
  - `queueRefusesWhenDownloadRootOffline`
  - `addToQueueReportsSkippedExisting`
- [ ] **Step 2:** Ausführen. Expected: FAIL.
- [ ] **Step 3:** Implementieren, i18n-Texte in de/en/es.
- [ ] **Step 4:** `bun run test`, `bun x tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5:** Commit `fix(download): never write into an existing song folder`.

### Task 6: Bibliotheksansicht für 29.000 Songs

**Files:**
- Create: `src/desktop/renderer/views/libraryView.ts`, `libraryView.test.ts`
- Modify: `src/desktop/renderer/views/DownloadedView.tsx`, `src/desktop/renderer/App.tsx`, `src/desktop/renderer/components/DownloadBar.tsx` (Abo `event:activeDownloads`), `src/desktop/renderer/components/LibraryTools.tsx`, `src/desktop/renderer/hooks.ts`, i18n

**Interfaces:**
- Consumes: `event:downloadedDelta`, `ResolvedEntry`.
- Produces:
  - `prepareEntries(entries: ResolvedEntry[]): PreparedEntry[]`: gesplittete Sprach-/Genrewerte und kleingeschriebener Suchtext einmal pro Eintrag.
  - `buildLibraryView(prepared: PreparedEntry[], q: LibraryQuery, collator: Intl.Collator): { rows: ResolvedEntry[]; facets: Facets }`: `LibraryQuery` = heutige Filter + Sortierung; „Neueste zuerst“ vergleicht ISO-Strings mit `<`/`>`.
  - `useDownloadedEntries(initial)` in `hooks.ts`: wendet Deltas auf die Liste an.
  - `DownloadedView` nutzt `useMemo` für `prepareEntries` (`[entries]`) und `buildLibraryView` (`[prepared, deferredQuery, sort]`), dazu `useDeferredValue` für den Text.
  - Fortschritts-Abos (Import, Refresh, Genres) stecken in kleinen Kindkomponenten. `Shell` abonniert `event:activeDownloads` nicht mehr.
  - Offline-Zeilen bekommen eine Klasse `is-offline` und `t.library.offline`; Bearbeiten/Ordner-Aktionen sind dort deaktiviert.
  - Die fest deutsche Überschrift in `DownloadedView.tsx` (`<h2>Heruntergeladen (...)`) kommt über i18n.

- [ ] **Step 1: Tests schreiben** in `libraryView.test.ts`:
  - Gleiche Ergebnisse wie die heutige Logik für Textfilter, Sprache, Genre und alle Sortierungen; die heutigen Fälle aus `DownloadedView.tsx:132-197` werden als Testdaten nachgebaut.
  - `newestFirstSortsByIsoTimestamp`
  - Performance-Wache: 30.000 Einträge, `buildLibraryView` unter 150 ms
  - Delta-Anwenden (pure Funktion `applyDelta(list, delta)` in `libraryView.ts`): upsert ersetzt per `songDir`, remove entfernt.
- [ ] **Step 2:** `bun test src/desktop/renderer/views/libraryView.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementieren und `DownloadedView`/`App`/`DownloadBar`/`LibraryTools` umstellen.
- [ ] **Step 4:** `bun run test`, `bun x tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5:** Commit `perf(library): memoised library view, delta updates, isolated progress`.

### Task 7: Spuren-Trennen plant nur auf Knopfdruck, Cover lokal

**Files:**
- Modify: `src/desktop/renderer/components/StemTools.tsx`, `src/desktop/main/stems.ts`, `src/desktop/shared/ipcContract.ts`, `src/desktop/main/covers.ts`, `src/desktop/renderer/components/CoverThumb.tsx`, i18n
- Test: `src/desktop/main/stems.test.ts`, `src/desktop/main/covers.test.ts`

**Interfaces:**
- Produces:
  - `stems:lastPlan` (invoke) liefert `{ plan: StemPlanSummary; at: string } | null` aus dem Speicher von main.
  - `StemTools` ruft beim Einblenden nur `stemsLastPlan()` auf und zeigt „Stand: …“ (`t.stems.planAt(time)`). Geplant wird nur per Knopf.
  - Nach Laufende oder Neuladen der Bibliothek wird der gemerkte Plan verworfen.
  - Cover:
    - `covers:get` nimmt künftig `(apiId, songDir?)`. Liegt eine `cover.jpg` im (per `realSongDir` geprüften) Ordner, gewinnt sie.
    - Netzabrufe laufen über eine Warteschlange mit höchstens 4 gleichzeitig.
    - `enforceDiskLimit` läuft höchstens einmal pro 60 s.

- [ ] **Step 1: Tests schreiben:**
  - `lastPlanIsNullUntilPlannedThenReturnsSummary`
  - `lastPlanIsClearedAfterRun`
  - `coverPrefersLocalFile` (Netzfunktion als Spion, wird nicht aufgerufen)
  - `coverFetchesAtMostFourAtOnce`
  - `diskLimitRunsAtMostOncePerMinute` (Uhr injizierbar)
- [ ] **Step 2:** Ausführen. Expected: FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** `bun run test`, `bun x tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5:** Commit `perf(library): plan stems on demand, local covers first`.

### Task 8: Einstellungen „Bibliothek“, Gültigkeitsprüfung „Eintrag vergessen“, Doku, Version

**Files:**
- Modify: `src/desktop/renderer/views/SettingsView.tsx`, `src/desktop/renderer/components/LibraryTools.tsx`, `src/desktop/shared/validateIpc.ts`, `src/desktop/main/ipc.ts`, i18n de/en/es
- Modify: `README.md`, `README.en.md`, `README.es.md`, `docs/TUTORIAL.md`, `.en.md`, `.es.md`
- Modify: `package.json`, `src/core/api/genres/musicbrainz.ts`

**Interfaces:**
- Consumes: `validateNewRoot`, `newRootId`, `library:forgetEntry`.
- Produces:
  - IPC `library:roots` (liefert `{ id; path; online; songCount }[]`).
  - IPC `library:addRoot(path)`, `library:setRootPath(id, path)`, `library:setDownloadRoot(id)`, `library:removeRoot(id)`. Fehlercodes: `nested`, `duplicate`, `lastRoot`.
  - Jede Änderung speichert die Config und lädt die Einträge neu (`reloadDownloadedEntries`).
  - `validateIpc.ts` prüft `libraryRoots` als Array aus `{id: string, path: string}`.
  - Der Einstellungsabschnitt „Bibliothek“ ersetzt das Feld „Download-Ordner“, mit dem Funktionsumfang aus der Spec (Abschnitt „Einstellungen“). Das Beispielpfad-Feld nutzt das Download-Ziel.
  - Die Gültigkeitsprüfung zeigt `duplicateEntry`-Funde mit Knopf „Eintrag vergessen“ (`t.library.forgetEntry`), ohne Rückfrage, weil keine Dateien betroffen sind.

- [ ] **Step 1: Tests schreiben** (`src/desktop/main/libraryRootsIpc.test.ts`, Handler als exportierte Funktionen mit injiziertem Zustand):
  - `addRootRejectsNested`, `addRootRejectsDuplicate`
  - `removeLastRootIsRefused`
  - `removeRootKeepsEntriesInFile`
  - `setRootPathKeepsEntriesAttached`: `rootId` bleibt, `songDir` folgt dem neuen Pfad
  - `validateIpc` akzeptiert eine Config mit `libraryRoots` und lehnt `libraryRoots: [{}]` ab
- [ ] **Step 2:** Ausführen. Expected: FAIL.
- [ ] **Step 3:** Implementieren:
  - In README und Tutorial (alle drei Sprachen) einen Abschnitt „Bibliothek über mehrere Festplatten“ ergänzen: Ordner hinzufügen, Download-Ziel, Laufwerksbuchstabe geändert, offline.
  - Version auf 1.9.0 setzen.
- [ ] **Step 4:**
  - `bun run test`, `bun x tsc --noEmit -p .`.
  - Prüfen, dass die drei Tutorials dieselbe Überschriftenzahl haben.
  - Expected: PASS, gleiche Zahl.
- [ ] **Step 5:** Commit `feat(settings): manage library roots; docs and 1.9.0`.

### Task 9: Probe an der echten Bibliothek (nur lesend)

**Files:**
- Create: `scripts/migrationDryRun.ts` (nicht ins Release, Aufruf `bun scripts/migrationDryRun.ts`)

- [ ] **Step 1:** Skript bauen:
  - liest eine **Kopie** von `%LOCALAPPDATA%\ultrastar-cli\Cache\downloaded.json` und `config.json`;
  - führt `normalizeLibraryConfig` und `migrateEntries` aus und gibt nur den `MigrationReport` aus;
  - schreibt nichts in die echten Dateien.
- [ ] **Step 2:** Ausführen. Expected: `found` ≥ 27.000 von 27.865 `J:`-Einträgen, `notFound` mit Beispielen. Ergebnis ins Ledger.
- [ ] **Step 3:** Liegt `notFound` über 5 %, die Beispiele untersuchen und vor dem Release klären.
- [ ] **Step 4:** Commit `chore(scripts): read-only migration dry run`.
