# Vocals per Taste (Melody-Mania-Mod) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Singers lower/raise the original vocals live in Melody Mania via F5/F6/F7 with smooth ramps, and the app installs and enables that mod with one click.

**Architecture:** A Melody Mania mod (C# sources + `modinfo.yml`, compiled by the game at runtime) lives in `melody-mania-mod/VocalsHotkeys/` and ships as an Electron `extraResource`. Pure install logic (paths, status, `EnabledMods` edit) lives in `src/core/melodyMania/`; `src/desktop/main/melodyMania.ts` wires it to two IPC channels; the Settings view gets a "Melody Mania" section.

**Tech Stack:** C# (Unity, UnityEngine.InputSystem, UniInject) for the mod; Bun + TypeScript + Effect (core), Electron + React (desktop), i18n de/en/es.

**Spec:** `docs/superpowers/specs/2026-12-22-vocals-hotkeys-design.md`

## Global Constraints

- Mod name / folder: `VocalsHotkeys`. Keys F5 (−10 %), F6 (+10 %), F7 (toggle 0 ↔ last value > 0, else 99). Hold: 25 %/s after 300 ms.
- Ramp: F5/F6 ≈ 150 ms, F7 ≈ 400 ms. Range 0–99, never 100 (at ≥ 100 the game switches to the original audio and the downward switch can click).
- At sing-scene start: if the value is 100 and the song has both stems, set it to 99 silently; then show the current value once.
- Notifications stack in the game: one notification per press/hold, when the ramp has settled. Copy: `Vocals: {n} %`, at 0: `Vocals aus (frei singen)`; no stems: `Keine getrennten Spuren für diesen Song`.
- Every mod callback catches exceptions and logs them with `Debug.LogException`; nothing may abort a song.
- Data dir: Windows `%USERPROFILE%\AppData\LocalLow\melodymania\Melody Mania`, Linux `~/.config/unity3d/melodymania/Melody Mania`. Mods in `Mods/VocalsHotkeys/`.
- `EnabledMods` in `Settings.json` is edited only while Melody Mania is not running, as a minimal text edit of that one array (everything else byte-identical), with a one-time backup `Settings.json.bak-dlh`.
- Project rules: comments in English; UI strings only in i18n (de is the source of truth, en/es typed by it); `camelCase.ts` modules, tests next to the file; `src/core` uses Effect for I/O; never run `bun run lint`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. `Settings.json` with `"EnabledMods": []`, with other entries, already containing `VocalsHotkeys`, or with no `EnabledMods` key: the add is idempotent, keeps the other bytes, and returns `null` (manual hint) when the key is missing. Tests in Task 2.
2. Melody Mania running during install: files are copied, `Settings.json` stays untouched, and the result says "enable in game". Test in Task 3.
3. Melody Mania not installed (no data dir): status `gameMissing`, the install button is hidden, nothing gets created. Tests in Tasks 2 and 3.
4. An older mod version installed: status `outdated`; install overwrites the files and leaves the rest of the `Mods` folder alone. Test in Task 2.
5. Key held across a song end or scene change: the behaviour is destroyed with the scene and no exception escapes. Verified by reading the code in Task 1 (`OnDestroy` and null checks).

---

### Task 1: The mod

**Files:**
- Create: `melody-mania-mod/VocalsHotkeys/modinfo.yml`
- Create: `melody-mania-mod/VocalsHotkeys/VocalsHotkeysSceneMod.cs`
- Modify: `electron-builder.yml` (extraResources: `from: melody-mania-mod`, `to: melody-mania-mod`)

**Interfaces:**
- Produces: folder `melody-mania-mod/VocalsHotkeys/` whose `modinfo.yml` has `version: 1.0.0` (Task 2 reads the `version:` line).

- [ ] **Step 1: `modinfo.yml`**: `name: Vocals per Taste`, `version: 1.0.0`, description naming F5/F6/F7, `authors: [UltraStar - Dirty Little Helper]`, `requiredAssemblies: [Unity.InputSystem]`.
- [ ] **Step 2: `VocalsHotkeysSceneMod.cs`**: Follow the bundled example `StreamingAssets/Mods/GapQuickFixer/GapQuickFixerSceneMod.cs`. `VocalsHotkeysSceneMod : ISceneMod` creates a GameObject with `VocalsHotkeysBehaviour : MonoBehaviour, INeedInjection` on `EScene.SingScene` and injects it via `sceneEnteredContext.SceneInjector.Inject`. The behaviour has `[Inject] Settings settings` and `[Inject] SingSceneControl singSceneControl`. Stems check: `SongMetaUtils.VocalsAudioResourceExists(songMeta) && SongMetaUtils.InstrumentalAudioResourceExists(songMeta)`. State:
  - `float current` (actual value as float), `int target`, `float rampPerSecond`, `int lastNonZero = 99`, `float holdTime`.
  - Each frame: `current` moves toward `target` at `rampPerSecond`. `settings.VocalsAudioVolumePercent = Mathf.RoundToInt(current)`, written only when the rounded value changes.
  - The ramp rate is chosen when a target is set: the distance divided by 0.15 s for F5/F6, divided by 0.4 s for F7.
  - Pressing F5/F6: target ±10, clamped to 0–99. Holding past 300 ms: target moves at 25 %/s.
  - F7: if `target > 0`, store `lastNonZero = target` and set target 0; otherwise target = `lastNonZero`.
  - Notification when `current == target` after a key event, at most once per press/hold.
  - Start: apply the 100 → 99 rule, then notify the value. If the song has no stems, a key press shows only the no-stems notification.
  - Wrap `Start` and `Update` in try/catch with `Debug.LogException`, and null-check `Keyboard.current`.
- [ ] **Step 3: Verify it compiles in the game**:
  - Copy the folder to `%USERPROFILE%\AppData\LocalLow\melodymania\Melody Mania\Mods\VocalsHotkeys`.
  - With Melody Mania closed, back up `Settings.json` and add `"VocalsHotkeys"` to `EnabledMods`.
  - Start `C:\Program Files (x86)\Steam\steamapps\common\Melody Mania\Melody Mania.exe`, wait about 30 s, and close it.
  - Expected: the newest `Logs\Melody Mania<date>.log` has no `error CS` line mentioning `VocalsHotkeys`, and does show the mod being loaded (grep `VocalsHotkeys`).
  - If the mod name the game uses differs from the folder name, note it for Task 2's `MOD_NAME`.
- [ ] **Step 4: Commit**: `feat(mod): Melody Mania mod for live vocals volume via F5/F6/F7`.

### Task 2: Core install logic

**Files:**
- Create: `src/core/melodyMania/modInstall.ts`
- Test: `src/core/melodyMania/modInstall.test.ts`

**Interfaces:**
- Produces:
  - `MOD_NAME = "VocalsHotkeys"`
  - `melodyManiaDataDir(platform: NodeJS.Platform, home: string): string | null`
  - `type ModStatus = { state: "gameMissing" | "notInstalled" | "outdated" | "installed"; enabled: boolean }`
  - `modStatus(dataDir: string, bundledModDir: string): Effect.Effect<ModStatus>` (never fails)
  - `withModEnabled(settingsJson: string, name: string): string | null` (pure)
  - `installMod(dataDir: string, bundledModDir: string): Effect.Effect<void, { code: "copyFailed" }>`
  - `enableMod(dataDir: string): Effect.Effect<boolean>`: true if `Settings.json` now lists the mod; false if the key is missing or the file is unreadable. Writes the backup once and writes atomically.

- [ ] **Step 1: Write failing tests**:
  - `withModEnabled('{\n  "EnabledMods": [],\n  "X": 1\n}', "VocalsHotkeys")` returns the same text with `"EnabledMods": ["VocalsHotkeys"]`; all other bytes are equal.
  - With `["Other"]` it returns `["Other", "VocalsHotkeys"]`.
  - It is idempotent: an input that already contains the name comes back unchanged.
  - Without an `EnabledMods` key it returns `null`.
  - A multi-line array (Newtonsoft indented) gets the entry added in the same style.
  - `melodyManiaDataDir("win32", "C:/Users/u")` returns `…/AppData/LocalLow/melodymania/Melody Mania`; `"linux"` returns `…/.config/unity3d/melodymania/Melody Mania`; `"darwin"` returns `null`.
  - `modStatus` on temp dirs:
    - data dir missing: `gameMissing`;
    - no mod folder: `notInstalled`;
    - installed `version: 0.9.0` against bundled `1.0.0`: `outdated`;
    - equal versions: `installed`;
    - `enabled` reflects `Settings.json`.
  - `installMod` copies all bundled files, overwrites an older version, and leaves a sibling `Mods/Other/` untouched.
  - `enableMod` writes `Settings.json.bak-dlh` only once.
- [ ] **Step 2: Run** `bun test src/core/melodyMania`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** with `node:fs/promises` inside `Effect.tryPromise`. Version comes from the `^version:\s*(\S+)` line of `modinfo.yml`. Use the existing `atomicWrite` from `src/core/storage/atomicFile.ts` for `Settings.json`.
- [ ] **Step 4: Run** `bun test src/core/melodyMania`. Expected: PASS. Then `bun x tsc --noEmit -p .` is clean.
- [ ] **Step 5: Commit**: `feat(core): install and enable the Melody Mania vocals mod`.

### Task 3: Main process and IPC

**Files:**
- Create: `src/desktop/main/melodyMania.ts`
- Test: `src/desktop/main/melodyMania.test.ts`
- Modify: `src/desktop/shared/ipcContract.ts`, `src/desktop/shared/validateIpc.ts`, `src/desktop/preload/index.ts`, `src/desktop/main/ipc.ts`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces:
  - Invoke channels `melodyMania:status`, which returns `ModStatus`, and `melodyMania:installMod`, which returns `{ enabled: boolean; gameRunning: boolean }`.
  - Preload methods `melodyManiaStatus()` and `melodyManiaInstallMod()`. Neither takes arguments, so validateIpc accepts an empty argument list only.
  - `bundledModDir()`: `app.isPackaged ? join(process.resourcesPath, "melody-mania-mod", "VocalsHotkeys") : join(app.getAppPath(), "melody-mania-mod", "VocalsHotkeys")`, the same pattern as `sidecarDir()` in `environment.ts`.
  - `isMelodyManiaRunning(): Promise<boolean>`: on win32, `tasklist /FI "IMAGENAME eq Melody Mania.exe" /NH` output contains `Melody Mania.exe`; on linux, `pgrep -f "Melody Mania"` exits with 0. It returns false on error.
- [ ] **Step 1: Failing test** for `installModForApp(deps)`, using injected `isRunning`, `dataDir` and `bundledDir`:
  - running: files are copied, `enableMod` is not called, and the result is `{ enabled: false, gameRunning: true }`;
  - not running: `enableMod` is called and the result is `{ enabled: true, gameRunning: false }`;
  - `gameMissing`: it rejects with `CodedError("melodyManiaMissing")`, and the error code is added to `appErrors.ts`.
- [ ] **Step 2: Run, see it fail. Implement. Run, see it pass.**
- [ ] **Step 3: Wire the channels.** Add them to the contract, validateIpc, preload and `ipc.ts`, mirroring `stems:plan`.
- [ ] **Step 4:** `bun run test` and `bun x tsc --noEmit -p .` are green.
- [ ] **Step 5: Commit**: `feat(desktop): IPC to install the Melody Mania vocals mod`.

### Task 4: Settings section, i18n, docs

**Files:**
- Modify: `src/desktop/renderer/views/SettingsView.tsx` (new `<h3>` section after the AI environment)
- Modify: `src/desktop/renderer/i18n/de.ts`, `en.ts`, `es.ts` (`settings.melodyMania.*`), `src/desktop/renderer/i18n/*` error text for `melodyManiaMissing`
- Modify: `README.md`, `README.en.md`, `README.es.md`, `docs/TUTORIAL.md`, `.en.md`, `.es.md`

- [ ] **Step 1: Section**:
  - Heading "Melody Mania".
  - Status line:
    - `gameMissing`: "Melody Mania wurde nicht gefunden." (the button is hidden);
    - `notInstalled`: "Vocals-Tasten nicht installiert";
    - `outdated`: "Vocals-Tasten veraltet";
    - `installed` and enabled: "Vocals-Tasten installiert und aktiv";
    - `installed` but not enabled: "installiert, aber im Spiel nicht eingeschaltet".
  - Button: "Vocals-Tasten installieren" or "aktualisieren", with a lucide icon, no emoji.
  - After the install, the hint depends on the result:
    - enabled: "Fertig. Beim nächsten Start von Melody Mania aktiv.";
    - `gameRunning`: "Melody Mania läuft gerade: im Spiel unter Optionen → Mods ‚Vocals per Taste' einschalten oder das Spiel schließen und erneut auf Installieren klicken."
  - Fixed key help: "F5 leiser · F6 lauter · F7 frei singen ↔ mitsingen (während des Songs)".
  - Load the status on mount and after an install.
- [ ] **Step 2: i18n**: de is the source; write the en and es equivalents. Run `bun x tsc --noEmit -p .`. Expected: clean, which proves the catalogs are complete.
- [ ] **Step 3: Docs**: one README bullet per language and one short TUTORIAL paragraph per language: what the keys do, and that Melody Mania only uses the stems below 100 % vocals.
- [ ] **Step 4: Manual check**:
  - `bun x electron-vite build`, then launch with Playwright `args: ["."]` (never `out/main/index.js`).
  - Open Einstellungen, screenshot the section, click install with Melody Mania closed.
  - Expected: the mod folder exists, `Settings.json` lists `VocalsHotkeys` and has a backup, and the status reads "installiert und aktiv".
  - Afterwards restore `Settings.json` from the backup only if the user asks.
- [ ] **Step 5:** `bun run test` and `bun x tsc --noEmit -p .` are green. **Commit**: `feat(settings): install Melody Mania vocals hotkeys from the app`.

### Task 5: User test (manual, by the user)

- [ ] In Melody Mania, sing "ABBA – Mamma Mia", which has stems:
  - At song start the overlay shows "Vocals: 99 %".
  - F7 fades the vocals out smoothly (about 0.4 s) and shows "Vocals aus (frei singen)".
  - F7 again fades back in.
  - F5/F6 step by 10 % without clicks; holding F5 glides down.
  - No audible glitch at any point.
- [ ] Sing a song without stems: a key press shows "Keine getrennten Spuren für diesen Song".
