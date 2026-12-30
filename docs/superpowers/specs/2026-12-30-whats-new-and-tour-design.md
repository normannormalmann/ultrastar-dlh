# What's new and guided tour — design

Date: 2026-12-30. Target: ships with 1.10.0.

## Intent and why

People who update the app don't learn what changed; the only notes are English GitHub
release notes. New users open a window with eight sidebar sections and no guidance. The
user (project owner) wants, in German, English and Spanish:

- after every update a message that says what changed, from now on for every release;
- a small tour, for both audiences: new users get the basic functions plus a plain
  explanation of how the library is kept up to date (library check, USDB updates and what
  their groups mean, everything reversible via the trash); existing users get a short tour
  of what is new in this version.

Success: a new user knows after the tour where to find songs, how to download them, where
the library and its check live, and that nothing the app changes is final. An updated user
knows in under a minute what is new and where it sits.

## Goals

1. **Welcome + basic tour** on the first start of a fresh install.
2. **What's new** on the first start after an update: "Neu in <version>" with 3–5 short
   points, and a button "Zeig mir's" that starts a mini tour over the new places only.
3. Both can be reopened later: Settings gets "Tour noch einmal ansehen" and "Neuigkeiten
   anzeigen".
4. All texts in de/en/es through the existing catalogs (`src/desktop/renderer/i18n/`), de.ts
   the source; a missing translation is a compile error. Every future release must add its
   what's-new entry in all three languages (documented in CLAUDE.md as a release rule).

## Non-goals

- No remote fetching of notes (works offline; no GitHub calls).
- No per-feature analytics, no "don't show tips" granular settings.
- The terminal version (src/tui) gets nothing.
- No history browser of all old versions; "Neuigkeiten anzeigen" shows the current
  version's entry (older entries may stay in the catalog but are not listed).

## Anti-goals

- The tour must never block work: always skippable (button and Escape), never reappears by
  itself once finished or skipped.
- Existing users updating from 1.9.x must NOT get the new-user welcome; they get the
  1.10.0 what's-new.
- Nothing pops up over an open editor with unsaved notes or during a running dialog; if
  the app starts directly into such state (it doesn't today), defer.
- No technical words in texts (same rule as the USDB panel: plain sentences).

## Constraints

- Electron + React renderer, no new dependency (Approach 1). Icons from lucide-react,
  never emojis. Styles in the existing theme.css variables.
- Persisted state lives in main's config (config.json) so it survives reinstalls of the
  renderer and is per profile: `lastSeenVersion?: string`, `tourDone?: boolean`.
- Tests with `bun run test`; pure logic (which screen to show on start, step resolution)
  as testable modules next to the code.

## Approaches

1. **Own spotlight tour (chosen — the user handed the how to me).** A dimmed overlay over
   the app with a cut-out around the target element, a bubble with text, step counter,
   Zurück / Weiter / Überspringen. Targets are marked with `data-tour="<id>"` attributes.
   About 150–250 lines, no dependency, texts through the catalogs, look matches the app.
2. Library (driver.js / react-joyride): faster to start, but a new dependency, its own
   look to override and its own button texts to translate.
3. Image carousel in a modal: simplest, but doesn't show where things sit in the UI, which
   is the point of the tour.

## How it works (decided)

### Start logic (pure function, tested)

Input: current app version, config (`lastSeenVersion`, `tourDone`), whether this profile
existed before this start (config.json present before startup, or downloaded.json
non-empty). Output: `"welcome" | "whatsNew" | null`.

- Fresh profile (no prior config, no library entries) → `welcome`. Afterwards
  `lastSeenVersion` = current, regardless of whether the tour was taken.
- Existing profile, `lastSeenVersion` missing or older than current, and a what's-new
  entry exists for the current version → `whatsNew`.
- Otherwise `null`. After showing whatsNew (closed in any way) → `lastSeenVersion` =
  current.
- (My call, after the builder check.) "Profile existed" is determined before main's
  startup write of config.json. The welcome is persisted as pending
  (`welcomePending: true` written when it is decided) so quitting while it is open shows
  the welcome again on the next start, not the what's-new; it is cleared, and
  `lastSeenVersion` set, when the welcome is closed in any way.
- `tourDone` is informational only (Settings may show "Tour ansehen" vs. "noch einmal");
  it is not an input of the start decision.
- Version compare by semver (major.minor.patch); a patch release without its own entry
  shows nothing (entries are per minor or per patch as the release author decides; the key
  is the exact version string, falling back to `<major>.<minor>.0` for patch releases if
  that entry was never seen — builder's call, documented).

### Welcome

Modal: app name, one sentence what the app does, buttons "Kurze Tour starten" and "Später"
(later = closes; Settings offers the tour).

### Basic tour (new users), steps

Each step: target `data-tour` id, the view to switch to before the step (the tour drives
the sidebar view), title, 1–2 sentences.

1. Suche — find songs on USDB, filters, add to the queue.
2. Queue — download the queued songs; failed downloads can be retried.
3. Heruntergeladen — your library: edit notes, open the folder, add genres.
4. Bibliothek prüfen — finds problems (missing video, broken files) and checks for
   **USDB updates**: what the groups mean in one sentence each ("Kann übernommen werden",
   "Bitte kurz ansehen", "Du hast den Song selbst geändert"), and that every update can be
   undone.
5. Papierkorb — nothing the app replaces or deletes is gone: restore from here.
6. Erstellen — make a song from audio with the assistant.
7. Reparatur — re-download missing or broken videos.
8. Einstellungen — library folders (several drives), the browser for YouTube cookies, the
   switch for automatic safe updates.
9. Status dots (bottom left) — green means USDB login, yt-dlp, ffmpeg and AI are ready.

If a target element is missing (e.g. hidden), the bubble shows centered without cut-out.

### What's new (existing users)

Modal "Neu in 1.10.0" with the version's points, buttons "Zeig mir's" (starts the
version's mini tour) and "Schließen". 1.10.0 points:

- USDB-Updates: Bibliothek prüfen vergleicht deine Songs mit USDB und sortiert, was zu tun ist.
- Papierkorb: alles, was die App ersetzt oder löscht, lässt sich zurückholen.
- Automatisch übernehmen (Einstellungen): kleine, eindeutige Korrekturen übernimmt die App selbst.
- Video-Versatz: Songs, bei denen Bild und Ton versetzt sind, lassen sich korrigieren.
- Song-Dateien dürfen jetzt beliebig heißen.

1.10.0 mini tour: Bibliothek prüfen (USDB updates panel and its groups) → Papierkorb →
Einstellungen (auto-apply switch).

### Catalog shape

- `tour.*` for buttons (Zurück, Weiter, Überspringen, Fertig, step counter `(n, total) =>`),
  welcome texts, basic steps.
- `whatsNew.versions: Record<string, { points: string[]; tour: TourStepText[] }>` — de.ts
  defines the keys; en/es typed by it, so a missing version or point is a compile error.
- Settings: "Tour noch einmal ansehen", "Neuigkeiten anzeigen".

### Release rule

CLAUDE.md gets a line: every release adds `whatsNew.versions["x.y.z"]` in de/en/es (or
deliberately none for a silent patch). The README/TUTORIAL mention the tour in one line
each per language.

## Left to the builder

- Overlay rendering technique (SVG mask vs. box-shadow cut-out), bubble placement
  (prefer right of sidebar items, flip when no room), focus handling (focus the bubble,
  Escape = skip, Tab stays inside), reduced-motion respect.
- Exact component split (e.g. `Tour.tsx`, `tourSteps.ts`, `startScreen.ts`), IPC for
  reading/writing the two config fields (likely through the existing settings save path).
- Exact German wording beyond the points above, then en/es; keep sentences short.
- Screenshot script: keep the tour/what's-new from appearing in docs screenshots (mark the
  demo profile as seen).
