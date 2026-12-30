// src/desktop/renderer/components/usdbUpdatesView.ts
// Pure helpers of the USDB update panel: groups by what the user has to do,
// the summary counts, the applied log as the panel shows it, and the
// detailed wording of the stored facts (the row sentence: usdbUpdateText.ts).
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import type { UsdbFact } from "../../../core/library/usdbClassify.ts";
import {
  openAppliedEntries,
  resultKey,
} from "../../../core/library/usdbKeys.ts";
import type { UsdbAppliedEntry } from "../../../core/library/usdbStore.ts";
import type { UsdbResultRow } from "../../shared/ipcContract.ts";
import type { Katalog } from "../i18n/index.tsx";

/** What the user has to do with a result: the panel's groups, in order. */
export type UsdbGroup = "takeable" | "review" | "ownEdits" | "failed";

export const GROUP_ORDER: readonly UsdbGroup[] = [
  "takeable",
  "review",
  "ownEdits",
  "failed",
];

/**
 * The group of a listed result. A refused action (fileLocked, ...) keeps the
 * song where it was, with its error in the row; a song whose baseline could
 * not be stored (identical, gridOnly) or that was never classified failed.
 */
export const groupOf = (row: UsdbResultRow): UsdbGroup => {
  const category = row.category;
  if (
    row.outcome === "error" &&
    (!category || category === "identical" || category === "gridOnly")
  )
    return "failed";
  if (category === "localEdited") return "ownEdits";
  return row.unambiguous === true ? "takeable" : "review";
};

/** The rows of every group, sorted by artist and title. */
export const groupRows = (
  rows: readonly UsdbResultRow[],
  collator: Intl.Collator,
): Record<UsdbGroup, UsdbResultRow[]> => {
  const groups: Record<UsdbGroup, UsdbResultRow[]> = {
    takeable: [],
    review: [],
    ownEdits: [],
    failed: [],
  };
  const sorted = [...rows].sort(
    (a, b) =>
      collator.compare(a.artist, b.artist) ||
      collator.compare(a.title, b.title) ||
      collator.compare(a.key, b.key),
  );
  for (const row of sorted) groups[groupOf(row)].push(row);
  return groups;
};

/**
 * The summary line's numbers: every checked song is current (nothing open)
 * or listed; `changed` are the listed ones with an update to decide on.
 * Null while a run is paused: the stored results are not that run's progress,
 * so their count would contradict the "paused at x of y" line.
 */
export const summaryOf = (
  rows: readonly UsdbResultRow[],
  current: number,
  paused = false,
): { checked: number; current: number; changed: number; failed: number } | null => {
  if (paused) return null;
  const failed = rows.filter((row) => groupOf(row) === "failed").length;
  return {
    checked: current + rows.length,
    current,
    changed: rows.length - failed,
    failed,
  };
};

/** The entry's result key; null without a root assignment or USDB id. */
export const keyOfEntry = (e: ResolvedEntry): string | null =>
  e.rootId && e.relDir && e.apiId > 0
    ? resultKey(e.rootId, e.relDir, e.apiId)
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
  return openAppliedEntries(log).sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
  );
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
      return f.localHeaderRemoved(fact.key, fact.to);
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
