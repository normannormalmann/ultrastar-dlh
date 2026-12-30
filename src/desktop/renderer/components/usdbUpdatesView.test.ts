import { describe, expect, test } from "bun:test";
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import type { UsdbFact } from "../../../core/library/usdbClassify.ts";
import {
  resultKey,
  type UsdbAppliedEntry,
} from "../../../core/library/usdbStore.ts";
import type { UsdbResultRow } from "../../shared/ipcContract.ts";
import { de } from "../i18n/de.ts";
import { en } from "../i18n/en.ts";
import { es } from "../i18n/es.ts";
import {
  factText,
  folderOfKey,
  groupOf,
  groupRows,
  keyOfEntry,
  openApplied,
  sameRow,
  scopeOf,
  summaryOf,
} from "./usdbUpdatesView.ts";
import { needsMediaReload } from "../../../core/library/usdbMediaReload.ts";
import { codeText } from "../errorText.ts";

const row = (over: Partial<UsdbResultRow>): UsdbResultRow => ({
  key: "r/a#1",
  rootId: "r",
  relDir: "a",
  apiId: 1,
  artist: "A",
  title: "T",
  checkedAt: "2026-12-29T10:00:00.000Z",
  outcome: "classified",
  category: "content",
  ...over,
});

const entry = (over: Partial<ResolvedEntry>): ResolvedEntry =>
  ({
    apiId: 1,
    artist: "A",
    title: "T",
    songDir: "J:\\Ultrastar\\A - T",
    rootId: "root1",
    relDir: "A - T",
    ...over,
  }) as ResolvedEntry;

const applied = (over: Partial<UsdbAppliedEntry>): UsdbAppliedEntry => ({
  at: "2026-12-29T10:00:00.000Z",
  key: "r/a#1",
  songFile: "song.txt",
  category: "gridOnly",
  auto: true,
  trashOpIds: [],
  rootId: "r",
  writtenRevision: "x",
  baselineBefore: null,
  ...over,
});

const collator = new Intl.Collator("de-DE");

describe("groups", () => {
  test("each result goes to the group of what the user has to do", () => {
    expect(groupOf(row({ category: "metadataOnly", unambiguous: true }))).toBe("takeable");
    expect(groupOf(row({ category: "fixesErrors", unambiguous: true }))).toBe("takeable");
    // Without a baseline a changed header is not unambiguous: a look first.
    expect(groupOf(row({ category: "metadataOnly", unambiguous: false }))).toBe("review");
    expect(groupOf(row({ category: "timing" }))).toBe("review");
    expect(groupOf(row({ category: "content" }))).toBe("review");
    expect(groupOf(row({ category: "localEdited" }))).toBe("ownEdits");
    expect(groupOf(row({ outcome: "error", category: undefined, errorCode: "usdbNoSong" }))).toBe(
      "failed",
    );
  });

  test("a refused action keeps the song in its group; a failed settle is a failure", () => {
    expect(
      groupOf(row({ outcome: "error", category: "timing", errorCode: "fileLocked" })),
    ).toBe("review");
    expect(
      groupOf(row({ outcome: "error", category: "metadataOnly", unambiguous: true, errorCode: "fileLocked" })),
    ).toBe("takeable");
    expect(
      groupOf(row({ outcome: "error", category: "identical", errorCode: "usdbLocalChanged" })),
    ).toBe("failed");
    expect(
      groupOf(row({ outcome: "error", category: "gridOnly", errorCode: "usdbLocalChanged" })),
    ).toBe("failed");
  });

  test("a gridOnly row of an older check can simply be taken over", () => {
    expect(groupOf(row({ category: "gridOnly", unambiguous: true }))).toBe("takeable");
  });

  test("rows per group, sorted by artist and title", () => {
    const grouped = groupRows(
      [
        row({ key: "1", category: "timing", artist: "B" }),
        row({ key: "2", category: "timing", artist: "a" }),
        row({ key: "3", outcome: "error", category: undefined, errorCode: "usdbNoSong" }),
        row({ key: "4", category: "metadataOnly", unambiguous: true }),
      ],
      collator,
    );
    expect(grouped.review.map((r) => r.key)).toEqual(["2", "1"]);
    expect(grouped.failed.map((r) => r.key)).toEqual(["3"]);
    expect(grouped.takeable.map((r) => r.key)).toEqual(["4"]);
    expect(grouped.ownEdits).toEqual([]);
  });

  test("the summary counts checked, current and changed songs", () => {
    const rows = [
      row({ key: "1", category: "timing" }),
      row({ key: "2", category: "localEdited" }),
      row({ key: "3", outcome: "error", category: undefined, errorCode: "usdbNoSong" }),
    ];
    expect(summaryOf(rows, 8)).toEqual({ checked: 11, current: 8, changed: 2, failed: 1 });
  });

  test("paused run summary does not double count", () => {
    // The stored results are not the run's progress: the paused line stands alone.
    expect(summaryOf([row({ category: "timing" })], 7, true)).toBeNull();
    expect(summaryOf([], 8, true)).toBeNull();
  });
});

describe("scope and keys", () => {
  test("no text filter means all; else the folders with a USDB id", () => {
    const entries = [
      entry({ songDir: "x" }),
      entry({ songDir: "y", apiId: 0 }),
    ];
    expect(scopeOf(entries, false)).toEqual({ scope: "all", count: 1 });
    expect(scopeOf(entries, true)).toEqual({ scope: ["x"], count: 1 });
  });

  test("keyOfEntry matches the core resultKey", () => {
    const e = entry({ rootId: "Root-1", relDir: "Sub\\Artist - Title", apiId: 42 });
    expect(keyOfEntry(e)).toBe(resultKey("Root-1", "Sub\\Artist - Title", 42));
    expect(keyOfEntry(entry({ rootId: undefined }))).toBeNull();
    expect(folderOfKey(resultKey("r", "Sub/Artist - Title", 42))).toBe(
      "artist - title",
    );
  });
});

describe("applied log", () => {
  test("latest per song, newest first, undone ones dropped", () => {
    const log = [
      applied({ key: "a", at: "2026-12-01T00:00:00.000Z" }),
      applied({ key: "b", at: "2026-12-02T00:00:00.000Z" }),
      applied({ key: "a", at: "2026-12-01T00:00:00.000Z", undoneAt: "2026-12-03T00:00:00.000Z" }),
      applied({ key: "c", at: "2026-12-04T00:00:00.000Z" }),
    ];
    expect(openApplied(log).map((a) => a.key)).toEqual(["c", "b"]);
  });

  test("a song applied again after an undo is listed again", () => {
    const log = [
      applied({ key: "a", at: "2026-12-01T00:00:00.000Z" }),
      applied({ key: "a", at: "2026-12-01T00:00:00.000Z", undoneAt: "2026-12-02T00:00:00.000Z" }),
      applied({ key: "a", at: "2026-12-05T00:00:00.000Z" }),
    ];
    expect(openApplied(log).map((a) => a.at)).toEqual(["2026-12-05T00:00:00.000Z"]);
  });
});

describe("wording", () => {
  const every: UsdbFact[] = [
    { code: "notesAdded", count: 38 },
    { code: "notesRemoved", count: 1 },
    { code: "pitchChanged", count: 12 },
    { code: "syllableChanged", count: 2 },
    { code: "breaksMoved", count: 3 },
    { code: "lengthChanged", count: 4 },
    { code: "notesMoved", count: 5 },
    { code: "typeChanged", from: "R", to: "F", count: 4 },
    { code: "gapShift", ms: 65 },
    { code: "onsetShift", meanMs: 3, maxMs: 1200 },
    { code: "bpm", from: 492, to: 328 },
    { code: "metadata", key: "YEAR", from: "1999", to: "2000" },
    { code: "timingHeader", key: "START", to: "12.5" },
    { code: "localHeaderRemoved", key: "GENRE", to: "Rock" },
    { code: "errorFixed", issue: "endMarkerMissing" },
    { code: "errorAdded", issue: "noteOverlap" },
    { code: "localUnreadable" },
  ];

  test("every fact has a text in every language", () => {
    for (const t of [de, en, es])
      for (const fact of every) expect(factText(t, fact).length).toBeGreaterThan(0);
  });

  test("numbers go through the catalog's locale", () => {
    expect(factText(de, { code: "onsetShift", meanMs: 3, maxMs: 1200 })).toContain(
      "1.200 ms",
    );
    expect(factText(en, { code: "onsetShift", meanMs: 3, maxMs: 1200 })).toContain(
      "1,200 ms",
    );
  });

  test("error codes are worded, unknown ones get the generic text", () => {
    expect(codeText(de, "usdbUndoChangedSince", "usdbSongFailed")).toBe(
      de.errors.code.usdbUndoChangedSince,
    );
    expect(codeText(de, "noSuchCode", "usdbSongFailed")).toBe(
      de.errors.code.usdbSongFailed,
    );
    expect(codeText(de, "toString", "usdbSongFailed")).toBe(
      de.errors.code.usdbSongFailed,
    );
  });
});

describe("memoised rows", () => {
  test("a reloaded copy is the same row; a new check is not", () => {
    const a = row({ key: "k" });
    expect(sameRow(a, { ...a })).toBe(true);
    expect(sameRow(a, { ...a, checkedAt: "2026-12-30T00:00:00.000Z" })).toBe(false);
    expect(sameRow(a, { ...a, outcome: "error" })).toBe(false);
  });
});

describe("media reload", () => {
  test("only timing rows that move notes against the audio offer a media reload", () => {
    expect(needsMediaReload(row({ category: "timing", facts: [{ code: "gapShift", ms: 65 }] }))).toBe(true);
    expect(
      needsMediaReload(row({ category: "timing", facts: [{ code: "lengthChanged", count: 2 }] })),
    ).toBe(false);
    expect(needsMediaReload(row({ category: "content", facts: [{ code: "gapShift", ms: 65 }] }))).toBe(false);
  });
});
