# Project conventions

## Language
- Code comments (including JSDoc) are written in **English**.
- The desktop UI ships in **German, English and Spanish**. No user-facing string belongs in a component: they all live in `src/desktop/renderer/i18n/`, where the German catalog is the source of truth and its inferred shape types the other two — a missing translation is a compile error, not a blank label. Values that take arguments are functions, so counts and plurals stay correct per language.
- Every release adds its version to `WHATS_NEW_VERSIONS` (`src/desktop/shared/whatsNewVersions.ts`) and its `whatsNew.versions["x.y.z"]` entry (points and mini tour) in de/en/es, or deliberately none for a silent patch.
- Number, date and sort-order formatting goes through `t.locale`, never a hardcoded `de-DE`.
- End-user docs exist per language: `README.md` / `README.en.md` / `README.es.md` and `docs/TUTORIAL.md` / `.en.md` / `.es.md`. Keep them in step.
- The terminal version (`src/tui/`) stays **German** by deliberate choice.
- Values that travel to a server or into a file format are not UI text and stay as they are: the USDB filter values in `SearchView.tsx` and the English `tag` in `core/create/languages.ts` (the `#LANGUAGE` header).

## File naming
- Plain TypeScript modules: `camelCase.ts` (e.g. `failedDownloads.ts`, `ipcContract.ts`).
- React component files: `PascalCase.tsx`, matching the exported component name (e.g. `QueueView.tsx`, `CoverThumb.tsx`).
- Tests: `<module>.test.ts` next to the file under test.
- No kebab-case filenames.

## Effect usage
- `src/core/` uses [Effect](https://effect.website) for all I/O (`Effect.gen`, `Effect.tryPromise`, `Effect.catchAll`, etc.) — this is the shared business-logic layer.
- `src/desktop/main/` and `src/tui/` are plain-async consumers: they call into `core/` via `Effect.runPromise(...)` and are otherwise ordinary `async`/`await` code. This is intentional — Effect's benefits (typed errors, composability) apply to the business-logic layer, not to UI/process glue code.
- Avoid calling `Effect.runPromise` on a sub-Effect from *inside* another `Effect.tryPromise`/`Effect.gen` — use `yield*` to compose Effects directly instead.
- Exception, on purpose: the file-transaction modules in `core/` (trash, the USDB journal/apply, the USDB logs and stores, videoGapFix, song-file resolution) are plain `async` with coded errors (`core/codedError.ts`). Their crash-safety ordering (journal before the first change, revision checks, rollback) is easier to read and verify as straight-line code.

## Recognition changes (python-sidecar)
- A change to what the sidecar produces (alignment, pitch, notes) is measured before it becomes a default, never judged on single songs. New behaviour goes in as a switch in `modellwahl.py` (`USC_*`) first.
- Corpus: songs from the local library that have a USDB songcheck (`scripts/buildSongcheckCorpus.ts`). A development set for trying things, a disjoint test set that is run once, for the final configuration only. Manifests and result files contain titles and local paths and stay untracked (`scripts/*-corpus.json`, `scripts/*-ergebnis.*`).
- `bun run scripts/runArm.ts --arm <name> --env USC_X=value --corpus <manifest> --basis <name>` runs baseline and arm and writes the paired comparison. The decision rule is fixed by its arguments before the run: timing changes `--primaer m.anteilUnter100ms --schwelle 5 --nicht-schlechter singbar.singbarGesamt:1`, pitch and note changes `--primaer singbar.singbarGesamt --schwelle 3 --nicht-schlechter m.anteilUnter100ms:1`. `--basis-env` measures on top of a switch that is not the default yet.
- The singable-time score uses the pitch tracker's own voicing: it cannot credit a note where the tracker heard no voice. Check such changes against the reference as well.
- Release gate: before a tag that changes sidecar output, run the development set once against the previous release's defaults; the share of notes within 100 ms must not drop by more than 1 point. Reference (January 2027, 137 test songs): 63 % within 100 ms, 51 % singable time.

## Dependencies
- Use Bun (`bun install`, `bun run <script>`, `bun test`) — see `.cursor/rules/use-bun-instead-of-node-vite-npm-pnpm.mdc`.
- Pin dependency versions (caret ranges); don't use `"latest"` as a version specifier.
