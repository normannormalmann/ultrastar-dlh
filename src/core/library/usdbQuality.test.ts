import { rm } from "node:fs/promises";
import { afterAll, describe, expect, test } from "bun:test";
import { Effect } from "effect";
import type { Page, SearchParams, Song } from "../api/usdb/search.ts";
import {
  type DownloadedEntry,
  loadDownloadedEntries,
  saveDownloadedEntries,
} from "../storage/downloaded.ts";
import { getCacheDir } from "../storage/paths.ts";
import {
  applyUsdbQuality,
  collectUsdbQuality,
  QUALITY_PAGE_SIZE,
  type QualityProgress,
  type QualitySearch,
  storeUsdbQuality,
} from "./usdbQuality.ts";

process.env.ULTRASTAR_APP_NAME = `ultrastar-cli-quality-test-${process.pid}`;

afterAll(async () => {
  const cache = await Effect.runPromise(getCacheDir());
  await rm(cache, { recursive: true, force: true });
});

const AT = "2026-12-31T12:00:00.000Z";

const song = (apiId: number, over: Partial<Song> = {}): Song => ({
  apiId,
  artist: `A${apiId}`,
  title: `T${apiId}`,
  languages: ["english"],
  goldenNotes: false,
  ...over,
});

/** USDB ids 1..n; every third one is songchecked. */
const database = (n: number): { all: Song[]; checked: Song[] } => {
  const all = Array.from({ length: n }, (_, i) =>
    song(i + 1, {
      rating: (i % 5) + 1,
      views: 100 + i,
      goldenNotes: i % 2 === 0,
    }),
  );
  return { all, checked: all.filter((s) => s.apiId % 3 === 0) };
};

/** A USDB stand-in: pages of the list the params ask for, and a call log. */
const fakeUsdb = (
  db: { all: Song[]; checked: Song[] },
  fail?: (params: SearchParams, call: number) => Error | null,
) => {
  const calls: SearchParams[] = [];
  const search: QualitySearch = (params) => {
    calls.push(params);
    const error = fail?.(params, calls.length) ?? null;
    if (error) return Effect.fail(error);
    const list = params.songcheck === true ? db.checked : db.all;
    const limit = params.limit ?? 0;
    const start = params.start ?? 0;
    const page: Page = {
      totalPages: Math.ceil(list.length / limit),
      totalSongs: list.length,
      songs: list.slice(start, start + limit),
    };
    return Effect.succeed(page);
  };
  return { search, calls };
};

const noSleep = () => Effect.void;

const entry = (apiId: number, over: Partial<DownloadedEntry> = {}): DownloadedEntry => ({
  apiId,
  artist: `A${apiId}`,
  title: `T${apiId}`,
  dirName: `dir${apiId}`,
  songDir: `J:/songs/dir${apiId}`,
  downloadedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

describe("collectUsdbQuality", () => {
  test("pages through the songcheck list, then the whole list, 100 rows a request", async () => {
    const db = database(250);
    const usdb = fakeUsdb(db);
    const progress: QualityProgress[] = [];
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, { onProgress: (p) => progress.push(p) }),
    );

    expect(data.stopped).toBe("done");
    expect(data.songcheckComplete).toBe(true);
    expect(data.ratingsComplete).toBe(true);
    expect(data.songchecked.size).toBe(83);
    expect(data.rows.size).toBe(250);
    expect(data.rows.get(7)).toEqual({ rating: 2, views: 106, goldenNotes: true });
    // 83 songchecked songs are one page, 250 songs are three.
    expect(data.pages).toBe(4);
    expect(usdb.calls).toHaveLength(4);
    expect(usdb.calls.map((c) => [c.songcheck === true, c.start, c.limit])).toEqual([
      [true, 0, QUALITY_PAGE_SIZE],
      [false, 0, QUALITY_PAGE_SIZE],
      [false, 100, QUALITY_PAGE_SIZE],
      [false, 200, QUALITY_PAGE_SIZE],
    ]);
    // A stable order, so a song edited meanwhile does not shift the pages.
    expect(usdb.calls.every((c) => c.order === "interpret" && c.ud === "asc")).toBe(true);
    expect(progress).toEqual([
      { phase: "songcheck", done: 1, total: 1 },
      { phase: "ratings", done: 1, total: 3 },
      { phase: "ratings", done: 2, total: 3 },
      { phase: "ratings", done: 3, total: 3 },
    ]);
  });

  test("a cancel during the songcheck list leaves it incomplete and skips the ratings", async () => {
    const db = database(900);
    const usdb = fakeUsdb(db);
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, {
        shouldCancel: () => usdb.calls.length >= 2,
      }),
    );
    expect(data.stopped).toBe("cancelled");
    expect(data.songcheckComplete).toBe(false);
    expect(data.songchecked.size).toBe(200);
    expect(data.rows.size).toBe(0);
    expect(usdb.calls.every((c) => c.songcheck === true)).toBe(true);
  });

  test("a cancel during the ratings keeps the complete songcheck list and the pages read", async () => {
    const db = database(900);
    const usdb = fakeUsdb(db);
    // 300 songchecked songs are three pages; stop after two rating pages.
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, {
        shouldCancel: () => usdb.calls.length >= 5,
      }),
    );
    expect(data.stopped).toBe("cancelled");
    expect(data.songcheckComplete).toBe(true);
    expect(data.ratingsComplete).toBe(false);
    expect(data.rows.size).toBe(200);
  });

  test("a failing page is asked for three times, then the read ends with what it has", async () => {
    const db = database(300);
    const boom = new Error("offline");
    const usdb = fakeUsdb(db, (params) =>
      params.songcheck !== true && params.start === 100 ? boom : null,
    );
    const data = await Effect.runPromise(collectUsdbQuality(usdb.search));
    expect(data.stopped).toBe("failed");
    expect(data.error).toBe(boom);
    expect(data.songcheckComplete).toBe(true);
    expect(data.ratingsComplete).toBe(false);
    expect(data.rows.size).toBe(100);
    expect(usdb.calls.filter((c) => c.start === 100 && !c.songcheck)).toHaveLength(3);
  });

  test("one failed attempt is retried and the read goes on", async () => {
    const db = database(150);
    const usdb = fakeUsdb(db, (_params, call) => (call === 2 ? new Error("hiccup") : null));
    const data = await Effect.runPromise(collectUsdbQuality(usdb.search));
    expect(data.stopped).toBe("done");
    expect(data.rows.size).toBe(150);
    expect(data.ratingsComplete).toBe(true);
  });

  test("a pause USDB asks for is waited out and the same page asked again", async () => {
    const db = database(150);
    const pause = new Error("US_ERR:usdbPause|2");
    const usdb = fakeUsdb(db, (_params, call) => (call === 2 ? pause : null));
    const slept: number[] = [];
    const progress: QualityProgress[] = [];
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, {
        pauseMsOf: (error) => (error === pause ? 120_000 : null),
        sleep: (ms) => Effect.sync(() => void slept.push(ms)),
        onProgress: (p) => progress.push(p),
      }),
    );
    expect(data.stopped).toBe("done");
    expect(data.rows.size).toBe(150);
    expect(slept.reduce((sum, ms) => sum + ms, 0)).toBe(120_000);
    expect(progress.find((p) => p.pauseMinutes !== undefined)).toEqual({
      phase: "ratings",
      done: 0,
      total: 1,
      pauseMinutes: 2,
    });
    // songcheck page, refused page, the same page again, second page.
    expect(usdb.calls.map((c) => c.start)).toEqual([0, 0, 0, 100]);
  });

  test("a cancel ends a pause early", async () => {
    const db = database(150);
    const pause = new Error("pause");
    const usdb = fakeUsdb(db, (_params, call) => (call === 2 ? pause : null));
    let slices = 0;
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, {
        pauseMsOf: () => 600_000,
        sleep: () => Effect.sync(() => void slices++),
        shouldCancel: () => slices >= 3,
      }),
    );
    expect(data.stopped).toBe("cancelled");
    expect(slices).toBe(3);
  });

  test("gives up when USDB keeps asking for pauses", async () => {
    const db = database(150);
    const pause = new Error("pause");
    const usdb = fakeUsdb(db, (params) => (params.songcheck ? null : pause));
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, { pauseMsOf: () => 1000, sleep: noSleep }),
    );
    expect(data.stopped).toBe("failed");
    expect(data.error).toBe(pause);
    // The songcheck page, then the first try and one more after each of three pauses.
    expect(usdb.calls).toHaveLength(5);
  });

  test("an empty first page (logged out) is no complete songcheck list", async () => {
    const usdb = fakeUsdb({ all: [], checked: [] });
    const data = await Effect.runPromise(collectUsdbQuality(usdb.search));
    expect(data.stopped).toBe("empty");
    expect(data.songcheckComplete).toBe(false);
    expect(usdb.calls).toHaveLength(1);
  });

  test("a list that shifted while it was read is not complete", async () => {
    // USDB counts 150 songchecked songs, but the second page repeats rows of
    // the first: fewer distinct songs than counted.
    const checked = Array.from({ length: 150 }, (_, i) => song(i + 1));
    const all = database(150).all;
    const search: QualitySearch = (params) => {
      const list = params.songcheck ? checked : all;
      const start = params.songcheck && params.start === 100 ? 0 : (params.start ?? 0);
      return Effect.succeed({
        totalPages: 2,
        totalSongs: 150,
        songs: list.slice(start, start + 100),
      });
    };
    const data = await Effect.runPromise(collectUsdbQuality(search));
    expect(data.stopped).toBe("done");
    expect(data.songcheckComplete).toBe(false);
    expect(data.ratingsComplete).toBe(true);
  });

  test("without USDB's result count a list never counts as complete", async () => {
    const search: QualitySearch = () =>
      Effect.succeed({ totalPages: 0, songs: [song(1)] });
    const data = await Effect.runPromise(collectUsdbQuality(search));
    expect(data.stopped).toBe("done");
    expect(data.songcheckComplete).toBe(false);
    expect(data.ratingsComplete).toBe(false);
  });
});

describe("applyUsdbQuality", () => {
  const rows = new Map([
    [1, { rating: 4.5, views: 1200, goldenNotes: true }],
    [2, { rating: undefined, views: 3, goldenNotes: false }],
  ]);

  test("lays rating, views, golden notes and the songcheck over the seen entries", () => {
    const entries = [entry(1), entry(2, { rating: 3 }), entry(3), entry(-77)];
    const applied = applyUsdbQuality(
      entries,
      { rows, songchecked: new Set([1]), songcheckComplete: true },
      AT,
    );
    expect(applied.updated).toBe(2);
    expect(applied.entries[0]).toEqual({
      ...entry(1),
      rating: 4.5,
      views: 1200,
      goldenNotes: true,
      songcheck: true,
      usdbQualityAt: AT,
    });
    // Seen without stars: unrated now, and known not to be songchecked.
    expect(applied.entries[1]).toEqual({
      ...entry(2),
      views: 3,
      goldenNotes: false,
      songcheck: false,
      usdbQualityAt: AT,
    });
    // Not on USDB's list, and a song without a USDB id: untouched.
    expect(applied.entries[2]).toBe(entries[2] as DownloadedEntry);
    expect(applied.entries[3]).toBe(entries[3] as DownloadedEntry);
  });

  test("an incomplete songcheck list never says \"not songchecked\"", () => {
    const entries = [entry(1), entry(2), entry(2, { songcheck: true, songDir: "J:/other" })];
    const applied = applyUsdbQuality(
      entries,
      { rows, songchecked: new Set([1]), songcheckComplete: false },
      AT,
    );
    expect(applied.entries[0]?.songcheck).toBe(true);
    expect(applied.entries[1]?.rating).toBeUndefined();
    expect("songcheck" in (applied.entries[1] ?? {})).toBe(false);
    // What an earlier complete run found out stays.
    expect(applied.entries[2]?.songcheck).toBe(true);
  });

  test("values the reader of downloaded.json would reject are never stored", () => {
    // What a changed page layout could produce: six stars, a negative or
    // fractional count, text where a flag belongs.
    const odd = new Map([
      [1, { rating: 6, views: -3, goldenNotes: "yes" }],
      [2, { rating: Number.NaN, views: 1.5, goldenNotes: true }],
      [3, { rating: "5", views: Number.POSITIVE_INFINITY, goldenNotes: false }],
    ]) as unknown as Parameters<typeof applyUsdbQuality>[1]["rows"];
    const first = entry(1, { rating: 3, views: 10, goldenNotes: false });
    const applied = applyUsdbQuality(
      [first, entry(2), entry(3)],
      { rows: odd, songchecked: new Set(), songcheckComplete: true },
      AT,
    );
    // A bad value is treated as not sent: what was stored stays.
    expect(applied.entries[0]).toEqual({
      ...first,
      songcheck: false,
      usdbQualityAt: AT,
    });
    expect(applied.entries[1]).toEqual({
      ...entry(2),
      goldenNotes: true,
      songcheck: false,
      usdbQualityAt: AT,
    });
    expect(applied.entries[2]).toEqual({
      ...entry(3),
      goldenNotes: false,
      songcheck: false,
      usdbQualityAt: AT,
    });
  });

  test("a songchecked id without a rating row is still marked", () => {
    const applied = applyUsdbQuality(
      [entry(9, { rating: 4 })],
      { rows: new Map(), songchecked: new Set([9]), songcheckComplete: false },
      AT,
    );
    expect(applied.entries[0]).toEqual({
      ...entry(9, { rating: 4 }),
      songcheck: true,
      usdbQualityAt: AT,
    });
  });
});

describe("storeUsdbQuality", () => {
  test("a full refresh writes the library file and keeps every other field", async () => {
    const db = database(250);
    await Effect.runPromise(
      saveDownloadedEntries([
        entry(3, { genre: "Pop", rootId: "r1", relDir: "dir3" }),
        entry(4),
        entry(9999),
        entry(-5),
      ]),
    );
    const data = await Effect.runPromise(collectUsdbQuality(fakeUsdb(db).search));
    expect(await Effect.runPromise(storeUsdbQuality(data, AT))).toBe(2);

    const stored = await Effect.runPromise(loadDownloadedEntries);
    expect(stored[0]).toEqual({
      ...entry(3, { genre: "Pop", rootId: "r1", relDir: "dir3" }),
      rating: 3,
      views: 102,
      goldenNotes: true,
      songcheck: true,
      usdbQualityAt: AT,
    });
    expect(stored[1]).toMatchObject({ rating: 4, songcheck: false, goldenNotes: false });
    expect(stored[2]).toEqual(entry(9999));
    expect(stored[3]).toEqual(entry(-5));
  });

  test("a run cancelled in the songcheck list marks no song as not songchecked", async () => {
    const db = database(900);
    await Effect.runPromise(
      saveDownloadedEntries([entry(3), entry(4), entry(897)]),
    );
    const usdb = fakeUsdb(db);
    const data = await Effect.runPromise(
      collectUsdbQuality(usdb.search, { shouldCancel: () => usdb.calls.length >= 1 }),
    );
    expect(await Effect.runPromise(storeUsdbQuality(data, AT))).toBe(1);
    const stored = await Effect.runPromise(loadDownloadedEntries);
    expect(stored[0]).toEqual({ ...entry(3), songcheck: true, usdbQualityAt: AT });
    // 4 is not songchecked and 897 is, on a page that was never read:
    // neither is touched.
    expect(stored[1]).toEqual(entry(4));
    expect(stored[2]).toEqual(entry(897));
  });

  test("a run that failed in the ratings stores the pages it read", async () => {
    const db = database(300);
    await Effect.runPromise(saveDownloadedEntries([entry(4), entry(250)]));
    const usdb = fakeUsdb(db, (params) =>
      params.songcheck !== true && params.start === 200 ? new Error("offline") : null,
    );
    const data = await Effect.runPromise(collectUsdbQuality(usdb.search));
    expect(data.stopped).toBe("failed");
    expect(await Effect.runPromise(storeUsdbQuality(data, AT))).toBe(1);
    const stored = await Effect.runPromise(loadDownloadedEntries);
    expect(stored[0]).toMatchObject({ rating: 4, views: 103, songcheck: false });
    expect(stored[1]).toEqual(entry(250));
  });

  test("nothing read: the file is not written", async () => {
    await Effect.runPromise(saveDownloadedEntries([entry(1)]));
    const data = await Effect.runPromise(
      collectUsdbQuality(fakeUsdb({ all: [], checked: [] }).search),
    );
    expect(await Effect.runPromise(storeUsdbQuality(data, AT))).toBe(0);
    expect(await Effect.runPromise(loadDownloadedEntries)).toEqual([entry(1)]);
  });
});
