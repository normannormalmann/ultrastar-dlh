// src/desktop/renderer/components/usdbUpdatesView.ts
// Pure helpers of the USDB update panel: filters, counts, selection, the
// applied log as the panel shows it, and the wording of the stored facts.
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import type { UsdbFact } from "../../../core/library/usdbClassify.ts";
import type { UsdbAppliedEntry } from "../../../core/library/usdbStore.ts";
import type { UsdbResultRow } from "../../shared/ipcContract.ts";
import type { Katalog } from "../i18n/index.tsx";

/** A counter of the panel, which is also its filter. */
export type UsdbFilter =
  | "all"
  | "applied"
  | "error"
  | "localEdited"
  | "gridOnly"
  | "metadataOnly"
  | "fixesErrors"
  | "timing"
  | "content"
  | "identical";

/** Counters in the order the panel shows them. */
export const FILTER_ORDER: readonly UsdbFilter[] = [
  "all",
  "timing",
  "content",
  "localEdited",
  "gridOnly",
  "metadataOnly",
  "fixesErrors",
  "identical",
  "error",
  "applied",
];

/** The list filter a stored result falls under. */
export const filterOf = (row: UsdbResultRow): UsdbFilter =>
  row.outcome === "error" ? "error" : (row.category ?? "content");

/** Open results per filter; "all" counts every row, "applied" is the log. */
export const countByFilter = (
  rows: readonly UsdbResultRow[],
  appliedCount: number,
): Map<UsdbFilter, number> => {
  const counts = new Map<UsdbFilter, number>([
    ["all", rows.length],
    ["applied", appliedCount],
  ]);
  for (const row of rows) {
    const f = filterOf(row);
    counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return counts;
};

/** The rows of a filter, sorted by artist and title. */
export const rowsOf = (
  rows: readonly UsdbResultRow[],
  filter: UsdbFilter,
  collator: Intl.Collator,
): UsdbResultRow[] =>
  rows
    .filter((row) => filter === "all" || filterOf(row) === filter)
    .sort(
      (a, b) =>
        collator.compare(a.artist, b.artist) ||
        collator.compare(a.title, b.title) ||
        collator.compare(a.key, b.key),
    );

/** Open results the app could take over by itself, for "apply all unambiguous". */
export const unambiguousKeys = (rows: readonly UsdbResultRow[]): string[] =>
  rows
    .filter((row) => row.outcome === "classified" && row.unambiguous === true)
    .map((row) => row.key);

/** Drops selected keys that are no longer listed (applied, kept, gone). */
export const pruneSelection = (
  selected: ReadonlySet<string>,
  rows: readonly UsdbResultRow[],
): Set<string> => {
  const listed = new Set(rows.map((row) => row.key));
  const kept = new Set([...selected].filter((key) => listed.has(key)));
  return kept.size === selected.size ? (selected as Set<string>) : kept;
};

/** Mirrors resultKey in core/library/usdbStore.ts (which pulls in node:fs). */
export const keyOfEntry = (e: ResolvedEntry): string | null =>
  e.rootId && e.relDir && e.apiId > 0
    ? `${e.rootId}/${e.relDir.replaceAll("\\", "/")}#${e.apiId}`.toLowerCase()
    : null;

/**
 * The songs the check button covers: "all" without a text filter, else the
 * folders of the filtered songs that have a USDB id.
 */
export const scopeOf = (
  entries: readonly ResolvedEntry[],
  filtered: boolean,
): { scope: "all" | string[]; count: number } => {
  const withId = entries.filter((e) => e.apiId > 0);
  return {
    scope: filtered ? withId.map((e) => e.songDir) : "all",
    count: withId.length,
  };
};

/**
 * The applied log as the panel lists it: the latest entry per song, newest
 * first, without the ones already undone (those songs are due again).
 */
export const openApplied = (
  log: readonly UsdbAppliedEntry[],
): UsdbAppliedEntry[] => {
  const last = new Map<string, UsdbAppliedEntry>();
  for (const entry of log) last.set(entry.key, entry);
  return [...last.values()]
    .filter((entry) => entry.undoneAt === undefined)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
};

/** Artist and title of a result key, from the library; null if unknown. */
export const namesByKey = (
  entries: readonly ResolvedEntry[],
): Map<string, { artist: string; title: string }> => {
  const names = new Map<string, { artist: string; title: string }>();
  for (const e of entries) {
    const key = keyOfEntry(e);
    if (key) names.set(key, { artist: e.artist, title: e.title });
  }
  return names;
};

/** The folder part of a result key, for songs no longer in the library. */
export const folderOfKey = (key: string): string => {
  const path = key.replace(/#\d+$/, "");
  return path.split("/").pop() ?? path;
};

/** An error code from main as text; unknown codes get the generic text. */
export const codeText = (t: Katalog, code: string): string =>
  (t.errors.code as Record<string, string>)[code] ?? t.errors.code.usdbSongFailed;

/** One stored fact in the UI language. */
export const factText = (t: Katalog, fact: UsdbFact): string => {
  const f = t.usdb.fact;
  switch (fact.code) {
    case "notesAdded":
    case "notesRemoved":
    case "pitchChanged":
    case "syllableChanged":
    case "breaksMoved":
    case "lengthChanged":
    case "notesMoved":
      return f[fact.code](fact.count);
    case "typeChanged":
      return f.typeChanged(
        fact.count,
        t.usdb.noteType[fact.from],
        t.usdb.noteType[fact.to],
      );
    case "gapShift":
      return f.gapShift(fact.ms);
    case "onsetShift":
      return f.onsetShift(fact.meanMs, fact.maxMs);
    case "bpm":
      return f.bpm(fact.from, fact.to);
    case "metadata":
    case "timingHeader":
      return f[fact.code](fact.key, fact.from, fact.to);
    case "localHeaderRemoved":
      return f.localHeaderRemoved(fact.key);
    case "beatHeaderRounded":
      return f.beatHeaderRounded(fact.key, fact.from, fact.to);
    case "beatHeaderDropped":
      return f.beatHeaderDropped(fact.key, fact.from);
    case "errorFixed":
    case "errorAdded":
      return f[fact.code](t.usdb.issue[fact.issue]);
    case "localUnreadable":
      return f.localUnreadable;
  }
};

/** The short line of a listed song, e.g. "+38 notes · 12 pitches · GAP +65 ms". */
export const factSummary = (
  t: Katalog,
  facts: readonly UsdbFact[] | undefined,
  max = 4,
): string => {
  const texts = (facts ?? []).map((fact) => factText(t, fact));
  return texts.length > max
    ? [...texts.slice(0, max), t.usdb.moreFacts(texts.length - max)].join(" · ")
    : texts.join(" · ");
};

/** Rows the bulk actions may take: error rows have nothing to apply or keep. */
export const selectableKeys = (shown: readonly UsdbResultRow[]): string[] =>
  shown.filter((row) => row.outcome !== "error").map((row) => row.key);

/**
 * The selection the bulk actions act on: only songs of the current filter
 * (all of it, not only the loaded pages), without error rows.
 */
export const selectedIn = (
  selected: ReadonlySet<string>,
  shown: readonly UsdbResultRow[],
): string[] => selectableKeys(shown).filter((key) => selected.has(key));

/** Timer functions, injectable for tests. */
export type Timers = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/**
 * Runs `task` at most once per `intervalMs`: the first request runs at once,
 * later ones within the interval collapse into one trailing run.
 */
export const createCoalescer = (
  task: () => void,
  intervalMs: number,
  timers: Timers,
) => {
  let last = Number.NEGATIVE_INFINITY;
  let pending: unknown = null;
  const run = () => {
    pending = null;
    last = timers.now();
    task();
  };
  return {
    request: (): void => {
      if (pending !== null) return;
      const wait = last + intervalMs - timers.now();
      if (wait <= 0) run();
      else pending = timers.setTimeout(run, wait);
    },
    /** Drops a trailing run that is still waiting. */
    cancel: (): void => {
      if (pending !== null) timers.clearTimeout(pending);
      pending = null;
    },
  };
};

/**
 * Whether a reloaded row would render the same: every reload brings new
 * objects, so the memoised list row compares what it shows instead.
 */
export const sameRow = (a: UsdbResultRow, b: UsdbResultRow): boolean =>
  a === b ||
  (a.key === b.key &&
    a.checkedAt === b.checkedAt &&
    a.outcome === b.outcome &&
    a.errorCode === b.errorCode &&
    a.songDir === b.songDir &&
    a.artist === b.artist &&
    a.title === b.title);
