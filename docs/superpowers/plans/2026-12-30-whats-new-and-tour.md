# What's New and Guided Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A welcome + basic tour for fresh installs and a "Neu in <version>" message + mini tour after updates, in de/en/es, reopenable from Settings.

**Architecture:** Main decides once per start which screen to show (pure function `decideStartScreen`, inputs gathered before main's startup config write) and sends it in `InitialState`. The renderer shows a modal (welcome / what's new) and an own spotlight tour driven by step lists (`data-tour` targets, view switch per step). Closing reports back through one IPC call that persists `lastSeenVersion` / `welcomePending` / `tourDone` in config.json.

**Tech Stack:** Electron + React 19 renderer, TypeScript, Bun tests, lucide-react, existing i18n catalogs.

**Spec:** docs/superpowers/specs/2026-12-30-whats-new-and-tour-design.md

## Global Constraints

- No new dependency. Icons lucide-react, never emojis. Styles via theme.css variables.
- Every user-facing string in `src/desktop/renderer/i18n/{de,en,es}.ts`, de.ts is the source; values with arguments are functions; formatting through `t.locale`.
- Plain words, no technical terms in texts.
- Never run `bun run lint`. Tests: `bun run test`; typecheck `bun x tsc --noEmit -p .`; build `bun run desktop:build`.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never stage `.claude/settings.local.json` or `src/core/library/stemRun.test.ts`.
- Tour always skippable (button + Escape), never reappears by itself once finished/skipped. Users updating from 1.9.x get what's new, not the welcome.
- Config fields (in `AppConfig`, src/core/storage/config.ts): `lastSeenVersion?: string`, `welcomePending?: boolean`, `tourDone?: boolean`.

## Review Focus

1. Upgrade from 1.9.x (config.json exists, no `lastSeenVersion`) → `whatsNew` for 1.10.0, never `welcome`. (Task 1 test.)
2. Fresh profile, app quit while welcome open → next start shows `welcome` again. (Task 1 test.)
3. Patch release 1.10.1 without own entry after seeing 1.10.0 → nothing; 1.9.x user jumping straight to 1.10.1 → the 1.10.0 entry. (Task 1 test.)
4. Tour step whose target element is not rendered → bubble centered, tour continues, no crash. (Task 2 test on the pure step resolver.)
5. Escape during the tour → closes and is persisted as done; reload does not restart it. (Task 2 wiring + app check by controller.)

---

### Task 1: Start decision and persistence (main)

**Files:**
- Create: `src/desktop/main/startScreen.ts`, `src/desktop/main/startScreen.test.ts`
- Modify: `src/core/storage/config.ts` (three optional fields), `src/desktop/main/state.ts` (capture "profile existed" before the first config write in startup), `src/desktop/main/ipc.ts` + `src/desktop/shared/ipcContract.ts` (InitialState field, new invoke channel), `src/desktop/preload/index.ts`

**Interfaces:**
- Produces:
  - `type StartScreen = { kind: "welcome" } | { kind: "whatsNew"; version: string } | null` (export from ipcContract.ts)
  - `decideStartScreen(input: { appVersion: string; profileExisted: boolean; config: Pick<AppConfig, "lastSeenVersion" | "welcomePending"> | null; whatsNewVersions: readonly string[] }): StartScreen` — `whatsNewVersions` are the version keys that have an entry (the renderer catalog keys; main imports `de.whatsNew.versions` keys, type-only safe like the close-dialog texts in index.ts).
  - `InitialState.startScreen: StartScreen`
  - IPC invoke `onboarding:seen` with `(what: "welcome" | "whatsNew" | "tour") => Promise<void>`; preload `onboardingSeen(what)`. welcome → `welcomePending=false`, `lastSeenVersion=appVersion`; whatsNew → `lastSeenVersion=appVersion`; tour → `tourDone=true`. Saved through the existing config save path under the config lock.
  - When `decideStartScreen` returns welcome, main writes `welcomePending: true` immediately.

Rules (spec "Start logic"): fresh profile or `welcomePending` → welcome. Else the entry to show is the newest key in `whatsNewVersions` that is `<= appVersion` (semver) and `> lastSeenVersion` (missing lastSeenVersion counts as older than everything) → whatsNew with that key. Else null.

- [ ] **Step 1: Failing tests** in startScreen.test.ts:
  - `fresh profile → welcome`: `{appVersion:"1.10.0", profileExisted:false, config:null, whatsNewVersions:["1.10.0"]}` → `{kind:"welcome"}`
  - `welcome pending survives a quit`: profileExisted true, config `{welcomePending:true}` → welcome
  - `upgrade from 1.9 without lastSeenVersion → whats new`: profileExisted true, config `{}` → `{kind:"whatsNew",version:"1.10.0"}`
  - `already seen → nothing`: lastSeenVersion "1.10.0" → null
  - `patch without entry after seeing minor → nothing`: appVersion "1.10.1", lastSeenVersion "1.10.0", versions ["1.10.0"] → null
  - `jump to patch shows the minor entry`: appVersion "1.10.1", lastSeenVersion "1.9.0" → whatsNew "1.10.0"
  - `entry newer than the app is ignored`: appVersion "1.10.0", versions ["1.10.0","1.11.0"], lastSeenVersion "1.9.0" → "1.10.0"
  - `semver not string compare`: lastSeenVersion "1.9.0", versions ["1.10.0"], app "1.10.0" → whatsNew (would fail with string compare)
- [ ] **Step 2:** `bun test src/desktop/main/startScreen.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `decideStartScreen`; wire profileExisted (captured before `normalizeConfig`/first save: config.json absent AND downloaded.json absent or empty → false), InitialState, `onboarding:seen`, welcomePending write. Test for the IPC handler's persistence if main IPC tests exist for similar handlers (follow their pattern); otherwise unit-test a small `applyOnboardingSeen(config, what, appVersion): AppConfig` helper.
- [ ] **Step 4:** tests pass, `bun x tsc --noEmit -p .` clean.
- [ ] **Step 5:** Commit `feat(desktop): decide welcome or what's new at start`.

### Task 2: Catalog texts, spotlight tour, modals, Settings entries (renderer)

**Files:**
- Create: `src/desktop/renderer/components/Tour.tsx`, `src/desktop/renderer/components/tourSteps.ts`, `src/desktop/renderer/components/tourSteps.test.ts`, `src/desktop/renderer/components/StartModal.tsx`
- Modify: `src/desktop/renderer/i18n/{de,en,es}.ts`, `src/desktop/renderer/App.tsx` (render modal/tour, drive `setView`), `src/desktop/renderer/components/Sidebar.tsx` (+ StatusDots: `data-tour` attributes), `src/desktop/renderer/views/SettingsView.tsx` (two buttons), the USDB panel / auto-apply switch / trash view root (`data-tour` attributes), `src/desktop/renderer/theme.css`

**Interfaces:**
- Consumes: `InitialState.startScreen`, `window.ultrastar.onboardingSeen(what)` (Task 1).
- Produces:
  - Catalog: `tour: { next, back, skip, done, step: (n: number, total: number) => string, start, later, welcomeTitle, welcomeText, basic: TourStepText[], again, showNews }`; `whatsNew: { title: (v: string) => string, showMe, close, versions: { "1.10.0": { points: string[]; tour: TourStepText[] } } }` with `type TourStepText = { title: string; text: string }`. en/es typed by de (missing key = compile error).
  - `type TourStep = { target: string; view?: ViewId; title: string; text: string }`
  - `basicTourSteps(t: Katalog): TourStep[]` — 9 steps in spec order (search, queue, downloaded, library, trash, create, repair, settings, status) with targets `nav-search`, `nav-queue`, `nav-downloaded`, `nav-library`, `nav-trash`, `nav-create`, `nav-repair`, `nav-settings`, `status-dots` and the matching `view`.
  - `newsTourSteps(t: Katalog, version: string): TourStep[]` — 1.10.0: `usdb-panel` (view library), `nav-trash` (view trash), `auto-apply` (view settings).
  - `resolveTarget(step: TourStep, doc: Pick<Document, "querySelector">): DOMRect | null` — null when `[data-tour="<target>"]` is absent or has zero size.
- Texts: basic steps and 1.10.0 points as listed in the spec sections "Basic tour" and "What's new"; the library step explains the three USDB groups in one sentence each and that every update can be undone. German first, then en/es.

- [ ] **Step 1: Failing tests** in tourSteps.test.ts:
  - `basic tour has 9 steps in order` (targets array equals the list above) for de, en, es catalogs, each step title/text non-empty.
  - `news tour for 1.10.0 targets usdb-panel, nav-trash, auto-apply`.
  - `unknown version → empty news tour`.
  - `resolveTarget returns null for a missing element` (fake doc whose querySelector returns null) and `null for a zero-size element`; returns the rect otherwise.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement catalogs, `tourSteps.ts`, `Tour.tsx` (fixed overlay; cut-out around the rect via box-shadow or SVG mask; bubble next to it, flipped when no room; centered when rect null; Zurück/Weiter/Überspringen/Fertig; Escape = skip; focus on bubble; recompute rect on view change and window resize; `prefers-reduced-motion` respected), `StartModal.tsx` (welcome: "Kurze Tour starten"/"Später"; whatsNew: title, points list, "Zeig mir's"/"Schließen"; Escape closes), App wiring (show per `startScreen`; any close calls `onboardingSeen("welcome"|"whatsNew")`; tour end or skip calls `onboardingSeen("tour")` for the basic tour), Settings buttons ("Tour noch einmal ansehen" starts the basic tour; "Neuigkeiten anzeigen" opens the current version's what's new — the newest catalog key <= app version), `data-tour` attributes.
- [ ] **Step 4:** tests pass, tsc clean, `bun run desktop:build` exit 0.
- [ ] **Step 5:** Commit `feat(desktop): welcome, what's new and a guided tour`.

### Task 3: Docs, release rule, screenshots, paused-run count

**Files:**
- Modify: `CLAUDE.md` (release rule line), `README.md`/`README.en.md`/`README.es.md` and `docs/TUTORIAL.md`/`.en.md`/`.es.md` (one line each about the tour and "Neuigkeiten anzeigen"), `e2e/screenshots.spec.ts` (demo config gets `lastSeenVersion` = app version and `tourDone: true` so nothing overlays the shots), the USDB panel summary line (`src/desktop/renderer/components/UsdbUpdatesPanel.tsx` / `usdbUpdatesView.ts`)

- [ ] **Step 1: Failing test** in usdbUpdatesView.test.ts (or the module that builds the summary): while a run is paused at 3 of 8, the summary must not claim "8 Songs geprüft" next to "Angehalten bei 3 von 8" — the checked count shows the stored results' count only when no run is paused, otherwise the paused line alone (or the counts of the current run). Name: `paused run summary does not double count`.
- [ ] **Step 2:** run → FAIL. **Step 3:** fix. **Step 4:** full `bun run test` green, tsc clean.
- [ ] **Step 5:** CLAUDE.md line under Language: "Every release adds `whatsNew.versions["x.y.z"]` (points and mini tour) in de/en/es, or deliberately none for a silent patch." Docs lines in all six files. Screenshot spec config change.
- [ ] **Step 6:** Commit `docs: tour and what's new in the docs; release rule` (and a separate `fix(usdb): ...` commit for the summary).
