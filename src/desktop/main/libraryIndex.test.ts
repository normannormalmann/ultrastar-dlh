import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import { pathKey } from "../../core/library/inspect.ts";
import { LibraryIndex } from "./libraryIndex.ts";

const ROOT = resolve("library-index-test-root");

const entry = (over: Partial<ResolvedEntry> = {}): ResolvedEntry => ({
  apiId: 1,
  artist: "Abba",
  title: "Tiger",
  dirName: "Abba_-_Tiger",
  songDir: join(ROOT, "Abba - Tiger"),
  downloadedAt: "2026-01-01T00:00:00.000Z",
  rootId: "r1",
  relDir: "Abba - Tiger",
  ...over,
});

describe("LibraryIndex", () => {
  test("visibleShowsOneRowPerFolderNewestWins", () => {
    const older = entry({ apiId: 1, downloadedAt: "2026-01-01T00:00:00.000Z" });
    const newer = entry({
      apiId: 2,
      // Same folder, spelled with another case: one row on NTFS.
      songDir:
        process.platform === "win32"
          ? join(ROOT, "ABBA - TIGER")
          : join(ROOT, "Abba - Tiger"),
      downloadedAt: "2026-02-01T00:00:00.000Z",
    });
    const other = entry({
      apiId: 3,
      dirName: "Queen - Bohemian",
      songDir: join(ROOT, "Queen - Bohemian"),
    });
    const lost = entry({
      apiId: 4,
      dirName: "Lost - Song",
      songDir: "J:\\Ultrastar\\Lost - Song",
      rootId: undefined,
      relDir: undefined,
      missing: true,
    });
    const index = new LibraryIndex([older, newer, other, lost]);
    expect(index.visible()).toEqual([newer, other]);
  });

  test("isDownloadedCountsOfflineButNotMissing", () => {
    const offline = entry({ apiId: 10, offline: true });
    const missing = entry({
      apiId: 11,
      artist: "Gone",
      title: "Away",
      dirName: "Gone_-_Away",
      songDir: "J:\\Ultrastar\\Gone - Away",
      missing: true,
    });
    const index = new LibraryIndex([offline, missing]);
    expect(index.isDownloaded({ apiId: 10, artist: "x", title: "y" })).toBe(
      true,
    );
    expect(index.isDownloaded({ apiId: 11, artist: "x", title: "y" })).toBe(
      false,
    );
    expect(
      index.isDownloaded({ apiId: 99, artist: "Gone", title: "Away" }),
    ).toBe(false);
  });

  test("isDownloadedMatchesDerivedFolderNameCaseInsensitive", () => {
    const index = new LibraryIndex([entry({ apiId: 5 })]);
    expect(
      index.isDownloaded({ apiId: 77, artist: "ABBA", title: "tiger" }),
    ).toBe(true);
    expect(
      index.isDownloaded({ apiId: 78, artist: "Abba", title: "Lion" }),
    ).toBe(false);
  });

  test("upsertReplacesBySongDir", () => {
    const first = entry({ apiId: 1 });
    const keep = entry({
      apiId: 2,
      dirName: "Queen - Bohemian",
      songDir: join(ROOT, "Queen - Bohemian"),
    });
    const index = new LibraryIndex([first, keep]);
    const replacement = entry({
      apiId: 9,
      artist: "Other",
      title: "Song",
      dirName: "Other - Song",
      downloadedAt: "2026-03-01T00:00:00.000Z",
    });
    index.upsert(replacement);
    expect(index.all()).toEqual([replacement, keep]);
    expect(index.visible()).toEqual([replacement, keep]);
    // The replaced entry no longer counts as downloaded.
    expect(index.isDownloaded({ apiId: 1, artist: "x", title: "y" })).toBe(
      false,
    );
    expect(index.isDownloaded({ apiId: 9, artist: "x", title: "y" })).toBe(
      true,
    );

    index.remove(keep.songDir);
    expect(index.all()).toEqual([replacement]);
    expect(index.isDownloaded({ apiId: 2, artist: "x", title: "y" })).toBe(
      false,
    );
  });

  test("duplicatesListsSharedFolders", () => {
    const a = entry({ apiId: 1, downloadedAt: "2026-01-01T00:00:00.000Z" });
    const b = entry({ apiId: 2, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const single = entry({
      apiId: 3,
      dirName: "Queen - Bohemian",
      songDir: join(ROOT, "Queen - Bohemian"),
    });
    const index = new LibraryIndex([a, b, single]);
    expect(index.duplicates()).toEqual([[b, a]]);
    // Both entries stay stored: nothing is merged.
    expect(index.all()).toEqual([a, b, single]);
  });

  test("entryFor returns the visible entry of a folder", () => {
    const a = entry({ apiId: 1, downloadedAt: "2026-01-01T00:00:00.000Z" });
    const b = entry({ apiId: 2, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const index = new LibraryIndex([a, b]);
    expect(index.entryFor(a.songDir)).toBe(b);
    expect(index.entryFor(join(ROOT, "nothing"))).toBeUndefined();
  });

  test("30,000 entries answer 10,000 isDownloaded calls in under 200 ms", () => {
    const entries = Array.from({ length: 30_000 }, (_, i) =>
      entry({
        apiId: i + 1,
        artist: `Artist ${i}`,
        title: `Title ${i}`,
        dirName: `Artist_${i}_-_Title_${i}`,
        songDir: join(ROOT, `Artist ${i} - Title ${i}`),
        relDir: `Artist ${i} - Title ${i}`,
      }),
    );
    const index = new LibraryIndex(entries);
    const started = performance.now();
    let hits = 0;
    for (let i = 0; i < 10_000; i++) {
      if (
        index.isDownloaded({
          apiId: 100_000 + i,
          artist: `Artist ${i * 3}`,
          title: `Title ${i * 3}`,
        })
      )
        hits++;
    }
    const elapsed = performance.now() - started;
    expect(hits).toBe(10_000);
    expect(elapsed).toBeLessThan(200);
  });

  test("forgetKeepsTheOnlyEntryOrTheNewestOfAFolder", () => {
    const older = entry({ apiId: 1 });
    const newer = entry({ apiId: 2, downloadedAt: "2026-02-01T00:00:00.000Z" });
    const other = entry({
      apiId: 3,
      dirName: "Queen - Bohemian",
      songDir: join(ROOT, "Queen - Bohemian"),
    });
    const index = new LibraryIndex([older, other, newer]);
    expect(index.forget(older.songDir)).toEqual({ kept: newer, removed: 1 });
    expect(index.all()).toEqual([other, newer]);
    expect(index.isDownloaded({ apiId: 1, artist: "x", title: "y" })).toBe(false);
    expect(index.isDownloaded({ apiId: 2, artist: "x", title: "y" })).toBe(true);
    expect(index.forget(newer.songDir)).toEqual({ kept: undefined, removed: 0 });
    expect(index.all()).toEqual([other, newer]);
    expect(index.isDownloaded({ apiId: 2, artist: "x", title: "y" })).toBe(true);
    expect(index.forget(join(ROOT, "nowhere"))).toEqual({ kept: undefined, removed: 0 });
  });
});

describe("forget rule", () => {
  test("keepsTheUsdbIdOverANewerLocalId", () => {
    const usdb = entry({ apiId: 12 });
    const local = entry({ apiId: -5, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const index = new LibraryIndex([local, usdb]);
    expect(index.forget(usdb.songDir)).toEqual({ kept: usdb, removed: 1 });
    expect(index.all()).toEqual([usdb]);
  });

  test("a present entry wins over a missing one with a USDB id", () => {
    const gone = entry({ apiId: 12, missing: true });
    const present = entry({ apiId: -5 });
    const index = new LibraryIndex([gone, present]);
    expect(index.forget(present.songDir).kept).toEqual(present);
  });

  test("fillsMissingFieldsFromDroppedEntries", () => {
    const kept = entry({ apiId: 12, genre: "Pop", language: "", explicit: false });
    const older = entry({
      apiId: -1,
      downloadedAt: "2026-02-01T00:00:00.000Z",
      language: "German",
      year: 1980,
      bpm: 100,
    });
    const newer = entry({
      apiId: -2,
      downloadedAt: "2026-03-01T00:00:00.000Z",
      genre: "Rock",
      year: 1990,
      explicit: true,
    });
    const index = new LibraryIndex([older, kept, newer]);
    const result = index.forget(kept.songDir);
    expect(result.removed).toBe(2);
    expect(index.all()).toEqual([
      { ...kept, language: "German", year: 1990, bpm: 100 },
    ]);
    expect(index.visible()).toEqual(index.all());
    expect(kept.year).toBeUndefined();
  });

  test("keepsTheIdRecordedInUsdbSource", () => {
    const recorded = entry({ apiId: 12 });
    const newer = entry({ apiId: 13, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const index = new LibraryIndex([newer, recorded]);
    expect(index.forget(recorded.songDir, 12).kept).toEqual(recorded);
    // An id no entry has changes nothing about the order.
    const other = new LibraryIndex([newer, recorded]);
    expect(other.forget(recorded.songDir, 99).kept).toEqual(newer);
    const bulk = new LibraryIndex([newer, recorded]);
    bulk.forgetDuplicates(new Map([[pathKey(recorded.songDir), 12]]));
    expect(bulk.all()).toEqual([recorded]);
  });

  test("forgetDuplicatesSkipsConflictingUsdbIds", () => {
    const a = entry({ apiId: 12 });
    const b = entry({ apiId: 13, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const local = entry({ apiId: -1 });
    const index = new LibraryIndex([a, b, local]);
    const skipped = { folders: 0, removed: 0, skippedConflicts: 1 };
    expect(index.forgetDuplicates()).toEqual(skipped);
    // A recorded id that names neither decides nothing.
    expect(
      index.forgetDuplicates(new Map([[pathKey(a.songDir), 99]])),
    ).toEqual(skipped);
    expect(index.all()).toEqual([a, b, local]);
    // The single forget keeps the usual rule.
    expect(index.forget(a.songDir).kept).toEqual(b);
  });

  test("forgetDuplicates collapses every doubled folder, keeping file order", () => {
    const a1 = entry({ apiId: 1 });
    const single = entry({ apiId: 2, songDir: join(ROOT, "B") });
    const a2 = entry({ apiId: -1, downloadedAt: "2026-05-01T00:00:00.000Z" });
    const c1 = entry({ apiId: 3, songDir: join(ROOT, "C"), missing: true });
    const c2 = entry({ apiId: 4, songDir: join(ROOT, "C"), missing: true });
    const index = new LibraryIndex([a1, single, a2, c1, c2]);
    expect(index.forgetDuplicates()).toEqual({ folders: 1, removed: 1, skippedConflicts: 0 });
    expect(index.all()).toEqual([a1, single, c1, c2]);
    expect(index.forgetDuplicates()).toEqual({ folders: 0, removed: 0, skippedConflicts: 0 });
  });
});
