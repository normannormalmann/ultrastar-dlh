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
  codeText,
  countByFilter,
  createCoalescer,
  factSummary,
  factText,
  folderOfKey,
  keyOfEntry,
  openApplied,
  pruneSelection,
  rowsOf,
  sameRow,
  scopeOf,
  selectableKeys,
  selectedIn,
  unambiguousKeys,
} from "./usdbUpdatesView.ts";
import { needsMediaReload } from "../../../core/library/usdbMediaReload.ts";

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

describe("filters", () => {
  const rows = [
    row({ key: "1", category: "timing", artist: "B" }),
    row({ key: "2", category: "timing", artist: "a" }),
    row({ key: "3", outcome: "error", category: undefined, errorCode: "usdbNoSong" }),
    row({ key: "4", category: "gridOnly", unambiguous: true }),
  ];

  test("counts per category, errors apart, all and the log", () => {
    const counts = countByFilter(rows, 7);
    expect(counts.get("all")).toBe(4);
    expect(counts.get("timing")).toBe(2);
    expect(counts.get("error")).toBe(1);
    expect(counts.get("gridOnly")).toBe(1);
    expect(counts.get("content")).toBeUndefined();
    expect(counts.get("applied")).toBe(7);
  });

  test("an error row with a stored category still counts as error", () => {
    const counts = countByFilter(
      [row({ outcome: "error", category: "timing", errorCode: "fileLocked" })],
      0,
    );
    expect(counts.get("error")).toBe(1);
    expect(counts.get("timing")).toBeUndefined();
  });

  test("rows of a filter, sorted by artist", () => {
    expect(rowsOf(rows, "timing", collator).map((r) => r.key)).toEqual(["2", "1"]);
    expect(rowsOf(rows, "all", collator)).toHaveLength(4);
    expect(rowsOf(rows, "error", collator).map((r) => r.key)).toEqual(["3"]);
  });
});

describe("selection", () => {
  test("keeps only listed keys and the same set if nothing went", () => {
    const rows = [row({ key: "a" }), row({ key: "b" })];
    const same = new Set(["a", "b"]);
    expect(pruneSelection(same, rows)).toBe(same);
    expect([...pruneSelection(new Set(["a", "gone"]), rows)]).toEqual(["a"]);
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
    { code: "localHeaderRemoved", key: "PREVIEWSTART" },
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

  test("the summary line", () => {
    expect(
      factSummary(de, [
        { code: "notesAdded", count: 38 },
        { code: "pitchChanged", count: 12 },
        { code: "gapShift", ms: 65 },
      ]),
    ).toBe("+38 Noten · 12 Tonhöhen · GAP +65 ms");
    expect(factSummary(de, [{ code: "gapShift", ms: -5 }])).toBe("GAP -5 ms");
    expect(factText(de, { code: "typeChanged", from: "R", to: "F", count: 4 })).toBe(
      "4 × Rap → Freestyle",
    );
    expect(factSummary(de, every, 2)).toBe("+38 Noten · −1 Note · +15 weitere");
    expect(factSummary(de, undefined)).toBe("");
  });

  test("error codes are worded, unknown ones get the generic text", () => {
    expect(codeText(de, "usdbUndoChangedSince")).toBe(
      de.errors.code.usdbUndoChangedSince,
    );
    expect(codeText(de, "noSuchCode")).toBe(de.errors.code.usdbSongFailed);
  });
});

describe("bulk selection", () => {
  const shown = [
    row({ key: "a" }),
    row({ key: "b", outcome: "error", category: undefined, errorCode: "usdbNoSong" }),
    row({ key: "c", category: "timing" }),
  ];

  test("error rows cannot be selected for apply or keep", () => {
    expect(selectableKeys(shown)).toEqual(["a", "c"]);
  });

  test("acts only on selected songs of the current filter, without errors", () => {
    // "x" was selected under another filter; "b" is an error row.
    const selected = new Set(["a", "b", "x"]);
    expect(selectedIn(selected, shown)).toEqual(["a"]);
    expect(selectedIn(new Set(["x"]), shown)).toEqual([]);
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

describe("coalesced reloads", () => {
  const fakeTimers = () => {
    let now = 0;
    const queue: { at: number; fn: () => void; id: number }[] = [];
    let nextId = 1;
    return {
      timers: {
        now: () => now,
        setTimeout: (fn: () => void, ms: number) => {
          const id = nextId++;
          queue.push({ at: now + ms, fn, id });
          return id;
        },
        clearTimeout: (handle: unknown) => {
          const i = queue.findIndex((q) => q.id === handle);
          if (i >= 0) queue.splice(i, 1);
        },
      },
      advance: (ms: number) => {
        now += ms;
        for (const due of queue.filter((q) => q.at <= now)) {
          queue.splice(queue.indexOf(due), 1);
          due.fn();
        }
      },
      pending: () => queue.length,
    };
  };

  test("first request runs at once, a burst collapses into one trailing run", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    c.request();
    expect(runs).toBe(1);
    for (let i = 0; i < 10; i++) {
      clock.advance(300);
      c.request();
    }
    expect(runs).toBe(1);
    expect(clock.pending()).toBe(1);
    clock.advance(1000);
    expect(runs).toBe(2);
    // Quiet past the interval: the next request runs at once again.
    clock.advance(5000);
    c.request();
    expect(runs).toBe(3);
  });

  test("about one run per interval under a steady stream", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    for (let s = 0; s < 60; s++) {
      c.request();
      clock.advance(1000);
    }
    expect(runs).toBeGreaterThanOrEqual(14);
    expect(runs).toBeLessThanOrEqual(16);
  });

  test("cancel drops the trailing run", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    c.request();
    c.request();
    c.cancel();
    clock.advance(10000);
    expect(runs).toBe(1);
  });
});

describe("first run reports only", () => {
  test("unambiguousKeys lists open unambiguous results, no errors or resolved ones", () => {
    expect(
      unambiguousKeys([
        row({ key: "1", unambiguous: true }),
        row({ key: "2", unambiguous: false }),
        row({ key: "3", unambiguous: true, outcome: "error" }),
        row({ key: "4", unambiguous: true, outcome: "resolved" }),
      ]),
    ).toEqual(["1"]);
  });

  test("only timing rows that move notes against the audio offer a media reload", () => {
    expect(needsMediaReload(row({ category: "timing", facts: [{ code: "gapShift", ms: 65 }] }))).toBe(true);
    expect(
      needsMediaReload(row({ category: "timing", facts: [{ code: "lengthChanged", count: 2 }] })),
    ).toBe(false);
    expect(needsMediaReload(row({ category: "content", facts: [{ code: "gapShift", ms: 65 }] }))).toBe(false);
  });
});
