# Spurtrennung Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every UltraStar song in the library (and every newly created song) gets an OGG vocals and an OGG instrumental track, referenced by `#VOCALS:` and `#INSTRUMENTAL:`.

**Architecture:** The Python sidecar gains a `stems` worker job that runs Demucs once and encodes both tracks with ffmpeg. `src/core/library/` gains song discovery for any UltraStar `.txt`, byte-preserving header insertion, and a resumable library run. The desktop main process drives the run over IPC; `LibraryTools.tsx` shows it.

**Tech Stack:** Python (Demucs `htdemucs`, ffmpeg), Bun + TypeScript + Effect (core), Electron + React (desktop), bun test, pytest.

**Spec:** `docs/superpowers/specs/2026-12-21-spurtrennung-design.md`

## Global Constraints

- Separator stays `htdemucs` (`modellwahl.SEPARATOR`); no new model.
- Two tracks only: vocals and instrumental = `drums + bass + other` (not mix minus vocals).
- Format OGG Vorbis, quality q5, sample rate = source sample rate.
- File names: `<Artist> - <Title> [Vocals].ogg`, `<Artist> - <Title> [Instrumental].ogg`, sanitized like existing names; on a name clash with a file not referenced by the txt, append ` (2)`, ` (3)` …
- Never change `#AUDIO:`/`#MP3:`, notes, or any byte other than the two inserted/replaced header lines.
- Never overwrite stems a song already references with an existing file.
- Order per song: both audio files complete → then txt written atomically in the song folder (library on J:, app data on C:; no cross-drive rename).
- Do not touch `song.txt.bak` or the editor's `vocals.wav`.
- One GPU job at a time across stems, song creation and vocal analysis.
- UI strings only in `src/desktop/renderer/i18n/{de,en,es}.ts` (de is source of truth); numbers via `t.locale`.
- `src/core/` uses Effect; `src/desktop/main/` plain async; camelCase.ts / PascalCase.tsx; tests next to the module.
- Python tests: `PYTHONPATH="python-sidecar;.exp-pydeps" "$APPDATA/ultrastar/python-env/Scripts/python.exe" -m pytest python-sidecar/tests -q -p no:cacheprovider`. TS tests: `bun run test` (not bare `bun test`, which picks up Playwright files).

## Review Focus

1. Windows-1252 txt with umlauts in artist/title → stem file names must be representable in that encoding, else the song is skipped with reason `encoding` (Task 4 test `cp1252WithUnrepresentableNameIsSkipped`).
2. Two txts in one folder sharing one audio file → one separation, both txts get headers (Task 6 test `sharedAudioSeparatesOnce`).
3. App killed between writing the OGGs and the txt → next run detects the orphan stems by exact name and only writes the headers, no re-separation (Task 6 test `orphanStemsAreAdoptedWithoutSeparation`).
4. txt with CRLF line endings and BOM → inserted lines use CRLF, BOM kept (Task 4 test `keepsCrlfAndBom`).
5. `#VOCALS:` present but pointing to a missing file → line replaced, not duplicated (Task 4 test `replacesDanglingStemHeader`).

---

### Task 1: Sidecar keeps the instrumental

**Files:**
- Modify: `python-sidecar/ultrastar_pipeline/separate.py`
- Test: `python-sidecar/tests/test_separate_stems.py`

**Interfaces:**
- Produces: `separate_stems(audio: Path, work_dir: Path, audio_hash: str, device: str) -> tuple[Path, Path]` (vocals.wav, instrumental.wav, both cached). `separate()` keeps its signature and returns `separate_stems(...)[0]`; the vocals cache key is unchanged. Instrumental path = vocals cache path with suffix `.instrumental.wav`. If vocals is cached but instrumental missing, separate again.

- [ ] **Step 1:** Write tests with a fake Demucs model injected via `monkeypatch.setattr(modelle, "hole_demucs", ...)` returning sources `["drums","bass","other","vocals"]` with constant signals 1,2,3,10:
  - `test_instrumental_is_sum_of_non_vocal_sources`: instrumental samples ≈ 6, vocals ≈ 10 (after denormalisation).
  - `test_vocals_cache_key_unchanged`: `separate()` path equals `stage_path(work_dir, h, "separate", {"model": MODELL}, STAGE_VERSION, ".wav")`.
  - `test_missing_instrumental_triggers_reseparation`: vocals file exists, instrumental not → model is called once.
- [ ] **Step 2:** Run, expect FAIL (`separate_stems` missing).
- [ ] **Step 3:** Implement; save both with `save_audio`, write via `atomic_write_bytes` as today.
- [ ] **Step 4:** Run full Python suite, expect PASS.
- [ ] **Step 5:** Commit `feat(pipeline): keep the instrumental when separating`.

### Task 2: Sidecar `stems` job

**Files:**
- Create: `python-sidecar/ultrastar_pipeline/stems.py`
- Modify: `python-sidecar/ultrastar_pipeline/worker.py`
- Test: `python-sidecar/tests/test_stems.py`

**Interfaces:**
- Consumes: `separate_stems` (Task 1), `cache.audio_fingerprint`, `verarbeitung._waehle_device`, `progress.emit_progress/emit_error`.
- Produces: worker accepts `{"id", "kind": "stems", "audio", "outDir", "vocalsName", "instrumentalName", "workDir", "device"}`; a job without `kind` stays the pipeline job. `export_stems(audio: Path, out_dir: Path, vocals_name: str, instrumental_name: str, work_dir: Path, device: str) -> int` returns 0/1 like `verarbeite_auftrag`. Encodes each wav with `ffmpeg -nostdin -loglevel error -i <wav> -ar <source rate> -c:a libvorbis -q:a 5 <tmp>` where tmp = `<out_dir>/.<name>.part.ogg`, then `os.replace` to the final name inside `out_dir`. Source rate from `ffprobe -v error -select_streams a:0 -show_entries stream=sample_rate -of csv=p=0`. Progress stages: `separate`, `encode`. Errors: decode/ffmpeg → `audio_unreadable` (with ffmpeg's last stderr line), OOM → `device_error`, missing module → `env_missing`, rest → `pipeline_failed`. On any failure remove `.part.ogg` files.

- [ ] **Step 1:** Tests (stub `separate_stems` to return two short generated WAVs; real ffmpeg, skip if not on PATH):
  - `test_export_writes_two_ogg_files_at_source_rate`: source 44100 Hz → both outputs exist, `ffprobe` reports 44100 and codec `vorbis`.
  - `test_failure_leaves_no_part_files`: stub ffmpeg failure → return 1, `@@ERROR` kind `audio_unreadable`, no `*.part.ogg` left.
  - `test_worker_dispatches_stems_kind`: feed one stems line and one pipeline line into `run_worker(io.StringIO(...))` with both handlers stubbed → each called once, two `@@JOB` lines.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run full Python suite, expect PASS.
- [ ] **Step 5:** Commit `feat(pipeline): stems worker job`.

### Task 3: Find every UltraStar song in the library

**Files:**
- Create: `src/core/library/songScan.ts`
- Test: `src/core/library/songScan.test.ts`

**Interfaces:**
- Consumes: `parseSongTxt`, `headerValue` (`src/core/edit/songTxt.ts`), `decodeSongBytes` (`src/core/edit/songFile.ts`), `safeSongFile` (`src/core/library/inspect.ts`).
- Produces:
  ```ts
  export type ScannedSong = { file: string; songDir: string; artist: string; title: string; audioPath: string };
  export type ScanSkip = { file: string; reason: "unparsable" | "noAudioHeader" | "audioMissing" };
  export const scanUltraStarSongs: (root: string) => Effect.Effect<{ songs: ScannedSong[]; skipped: ScanSkip[] }, never>;
  ```
  Walks like `scanSongFiles` (no directory symlinks) but takes every `*.txt`. A txt that does not parse or lacks `#TITLE`/`#ARTIST` is ignored silently (not in `skipped`). `#AUDIO` wins over `#MP3`; path resolved through `safeSongFile`.

- [ ] **Step 1:** Tests on a temp tree: `findsSongTxtAndForeignNames` (`song.txt` + `A - B.txt` both found), `ignoresReadme` (`readme.txt` absent from both lists), `audioWinsOverMp3`, `reportsMissingAudio` (reason `audioMissing`), `rejectsAudioOutsideFolder` (`#AUDIO:../x.mp3` → `audioMissing`).
- [ ] **Step 2:** Run `bun run test`, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(library): scan every UltraStar txt`.

### Task 4: Byte-preserving stem headers

**Files:**
- Create: `src/core/library/stemHeaders.ts`
- Test: `src/core/library/stemHeaders.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type StemFiles = { vocals: string; instrumental: string }; // bare file names
  export type StemState = "done" | "open";
  export const stemState: (bytes: Uint8Array, songDir: string) => Promise<StemState>; // done = both headers point to existing files
  export const encodeWindows1252: (text: string) => Uint8Array | null; // null if a char is not representable
  export const withStemHeaders: (bytes: Uint8Array, files: StemFiles) =>
    { ok: true; bytes: Uint8Array } | { ok: false; reason: "encoding" };
  ```
  Works on bytes, never via `serializeSongTxt`: detect encoding with `decodeSongBytes`, detect line ending from the first line break (default `\n`). Replace an existing `#VOCALS:`/`#INSTRUMENTAL:` line in place (case-insensitive key); otherwise insert both lines after the last header line (`#…` before the first note line). Encode the new lines in the file's encoding (UTF-8, or `encodeWindows1252` when `converted`).

- [ ] **Step 1:** Tests: `onlyTwoLinesChange` (compare byte arrays outside the inserted range), `keepsCrlfAndBom`, `replacesDanglingStemHeader` (one `#VOCALS:` line afterwards), `cp1252KeepsEncoding` (umlaut in title stays one byte 0xFC), `cp1252WithUnrepresentableNameIsSkipped` (name with `€` OK, with `ł` → `{ok:false, reason:"encoding"}`), `stemStateDoneOnlyWhenFilesExist`.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, expect PASS.
- [ ] **Step 5:** Commit `feat(library): insert stem headers without touching other bytes`.

### Task 5: Worker client knows the stems job

**Files:**
- Modify: `src/core/create/worker.ts`
- Test: `src/core/create/worker.test.ts`

**Interfaces:**
- Produces: `WorkerJob` becomes a union: existing shape (unchanged, serialized without `kind`) | `StemsJob = { kind: "stems"; id: string; audioPath: string; outDir: string; vocalsName: string; instrumentalName: string; workDir?: string; device?: "auto"|"cuda"|"cpu" }`, serialized to the Task 2 JSON keys.

- [ ] **Step 1:** Test `serializesStemsJob` with the fake `spawnFn` the existing tests use: the written stdin line equals the Task 2 JSON; existing tests unchanged.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(worker): stems job`.

### Task 6: Resumable library run

**Files:**
- Create: `src/core/library/stemRun.ts`
- Test: `src/core/library/stemRun.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5; `writeJson`/`atomicWrite` (`src/core/storage/atomicFile.ts`).
- Produces:
  ```ts
  export type StemFailure = { file: string; reason: string };
  export type StemRunState = { root: string; done: string[]; failed: StemFailure[] }; // txt paths
  export type StemSeparator = (job: { audioPath: string; outDir: string; vocalsName: string; instrumentalName: string },
    onProgress: (stage: string, percent: number) => void) => Promise<void>;
  export const planStemRun: (root: string, state: StemRunState | null) =>
    Effect.Effect<{ groups: { audioPath: string; songs: ScannedSong[] }[]; alreadyDone: number }, never>;
  export const runStemGroups: (opts: { groups: ...; state: StemRunState; separate: StemSeparator;
    saveState: (s: StemRunState) => Promise<void>; signal: AbortSignal;
    onSong: (index: number, total: number, song: ScannedSong) => void }) => Promise<StemRunState>;
  export const estimateBytes: (songs: number) => number; // 10 MB per song
  ```
  Groups by resolved `audioPath`. A group is skipped if every txt is `done`. Names from the first song's artist/title, sanitized with the existing filename sanitizer; clash → suffix. If both target files already exist and are referenced by nobody (orphans from a crash), skip separation and only write headers. Per txt: `withStemHeaders` → `atomicWrite` in its folder; `{ok:false}` → `failed` with reason `encoding`. Separator errors → every txt of the group to `failed`, run continues. State saved after every group; abort stops before the next group.

- [ ] **Step 1:** Tests with a fake separator writing dummy files: `sharedAudioSeparatesOnce`, `orphanStemsAreAdoptedWithoutSeparation`, `existingStemsAreNotTouched` (txt bytes unchanged, separator not called), `failureDoesNotStopRun`, `abortStopsBeforeNextGroupAndResumes` (second run handles only the rest), `nameClashGetsSuffix`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(library): resumable stem run`.

### Task 7: Desktop main process and GPU lock

**Files:**
- Create: `src/desktop/main/stems.ts`, `src/desktop/main/gpuLock.ts`
- Modify: `src/desktop/shared/ipcContract.ts`, `src/desktop/shared/validateIpc.ts`, `src/desktop/main/ipc.ts`, `src/desktop/preload/index.ts`, `src/desktop/main/creations.ts`, `src/desktop/main/vocalAnalysis.ts`
- Test: `src/desktop/main/gpuLock.test.ts`, `src/desktop/main/stems.test.ts`

**Interfaces:**
- Consumes: Task 6, `SidecarWorker` (Task 5), library root from the existing config.
- Produces: `withGpu<T>(label: "stems" | "create" | "vocalAnalysis", fn: () => Promise<T>): Promise<T>` (FIFO, one at a time). IPC: `stems:plan` → `{ open: number; alreadyDone: number; estimateBytes: number }`, `stems:start`, `stems:cancel`, event `stems:progress` `{ index; total; artist; title; stage; percent }`, event `stems:finished` `{ done: number; failed: StemFailure[] }`. State file `stemRun.json` in app data; a finished run deletes it.

- [ ] **Step 1:** Tests: `gpuLockSerializes` (second fn starts after first resolves), `startResumesFromStateFile`, `cancelAbortsAndKeepsState`, `validateIpc` rejects unknown payloads for the new channels.
- [ ] **Step 2–4:** FAIL → implement (wrap existing create and vocal-analysis runs in `withGpu`) → PASS.
- [ ] **Step 5:** Commit `feat(desktop): stem run over IPC with GPU lock`.

### Task 8: Library tools UI

**Files:**
- Modify: `src/desktop/renderer/components/LibraryTools.tsx`, `src/desktop/renderer/i18n/de.ts`, `en.ts`, `es.ts`
- Test: e2e only if `e2e/` already covers LibraryTools; otherwise manual (Task 10).

**Interfaces:**
- Consumes: Task 7 IPC.

- [ ] **Step 1:** Section „Spuren trennen“ under `library` in `de.ts` with function values for counts: button, plan line (`open`, `alreadyDone`, size via `t.locale` in GB), progress line „Song {i} von {n}: {artist} – {title}“, cancel, result with failure list (reason codes `encoding`, `audioMissing`, `audio_unreadable`, `device_error`, `env_missing`, `pipeline_failed` worded). Mirror in `en.ts`/`es.ts`; `bun x tsc --noEmit -p .` must pass.
- [ ] **Step 2:** Component: lucide-react icons, no emojis; buttons disabled while running.
- [ ] **Step 3:** `bun x tsc --noEmit -p .` and `bun run test` PASS.
- [ ] **Step 4:** Commit `feat(desktop): stem separation in library tools`.

### Task 9: New songs get stems

**Files:**
- Modify: `python-sidecar/ultrastar_pipeline/verarbeitung.py` (write `instrumental.wav` next to `vocals.wav` from `separate_stems`), `src/core/create/packageSong.ts`, `src/core/create/writeSongTxt.ts`
- Test: `src/core/create/packageSong.test.ts`, `src/core/create/writeSongTxt.test.ts`, `python-sidecar/tests/test_verarbeitung.py`

**Interfaces:**
- `TxtHeaderInput` gains optional `vocals?: string; instrumental?: string`, rendered as `#VOCALS:`/`#INSTRUMENTAL:` after `#MP3`. `packageSong` encodes both WAVs to OGG with the Task 2 names (reuse ffmpeg spawn in `media.ts`) and passes the names on.

- [ ] **Step 1:** Tests: `writesStemHeadersWhenGiven`, `omitsStemHeadersWhenAbsent`, `packageSongCopiesBothStems` (fake ffmpeg), Python happy-path asserts `instrumental.wav` exists.
- [ ] **Step 2–4:** FAIL → implement → PASS (both suites).
- [ ] **Step 5:** Commit `feat(create): new songs ship vocals and instrumental`.

### Task 10: Verification in the games

- [ ] **Step 1:** Check Melody Mania plays OGG for `#VOCALS`/`#INSTRUMENTAL` (source: `SongMetaUtils.GetVocalsAudioUri` / audio loading in UltraStar-Deluxe/Play). If not, stop and report before release.
- [ ] **Step 2:** Run the library tool on a copy of 3 songs (one `song.txt`, one foreign cp1252 txt, one duet pair sharing audio). Cancel after the first, restart app, finish. Expect: all 4 txts carry headers, `git diff --no-index` against originals shows only the two lines.
- [ ] **Step 3:** USDX: Vocals-Volume slider and key K on one song; Melody Mania: vocals volume below 100 %. Both in sync with the original.
- [ ] **Step 4:** `bun run test`, Python suite, `bun x tsc --noEmit -p .` green; push branch.
