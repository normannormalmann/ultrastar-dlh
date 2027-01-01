import { rm, writeFile } from "node:fs/promises";
import { afterAll, describe, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  appendDownloadedEntry,
  type DownloadedEntry,
  keepUsdbQuality,
  loadDownloadedEntries,
  qualityOfSong,
  saveDownloadedEntries,
} from "./downloaded.ts";
import { getCacheDir, resolveDataFilePath } from "./paths.ts";

process.env.ULTRASTAR_APP_NAME = `ultrastar-cli-downloaded-test-${process.pid}`;

afterAll(async () => {
  const cache = await Effect.runPromise(getCacheDir());
  await rm(cache, { recursive: true, force: true });
});

const AT = "2026-12-31T12:00:00.000Z";

const entry = (over: Partial<DownloadedEntry> = {}): DownloadedEntry => ({
  apiId: 42,
  artist: "ABBA",
  title: "Waterloo",
  dirName: "ABBA - Waterloo",
  songDir: "J:/songs/ABBA - Waterloo",
  downloadedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const writeRaw = async (value: unknown): Promise<void> => {
  const path = await Effect.runPromise(resolveDataFilePath("downloaded.json"));
  await writeFile(path, JSON.stringify(value), "utf8");
};

describe("USDB quality fields in downloaded.json", () => {
  test("a file from before the fields existed stays valid", async () => {
    await writeRaw([entry()]);
    expect(await Effect.runPromise(loadDownloadedEntries)).toEqual([entry()]);
  });

  test("the fields survive a save and a load", async () => {
    const full = entry({
      rating: 4.5,
      views: 1234,
      goldenNotes: true,
      songcheck: false,
      usdbQualityAt: AT,
    });
    await Effect.runPromise(saveDownloadedEntries([full]));
    expect(await Effect.runPromise(loadDownloadedEntries)).toEqual([full]);
  });

  test.each([
    ["rating as text", { rating: "5" }],
    ["rating above five stars", { rating: 6 }],
    ["negative rating", { rating: -1 }],
    ["fractional views", { views: 1.5 }],
    ["negative views", { views: -3 }],
    ["goldenNotes as text", { goldenNotes: "yes" }],
    ["songcheck as number", { songcheck: 1 }],
    ["usdbQualityAt as number", { usdbQualityAt: 5 }],
  ])("refuses a file with %s", async (_name, bad) => {
    await writeRaw([{ ...entry(), ...bad }]);
    await expect(Effect.runPromise(loadDownloadedEntries)).rejects.toThrow(
      "Invalid downloaded.json",
    );
  });
});

describe("qualityOfSong", () => {
  test("takes over what a search row says, dated", () => {
    expect(
      qualityOfSong({ rating: 3.5, views: 10, goldenNotes: false }, AT),
    ).toEqual({ rating: 3.5, views: 10, goldenNotes: false, usdbQualityAt: AT });
  });

  test("songcheck is true for a row of a songcheck search and unknown otherwise", () => {
    expect(qualityOfSong({ songcheck: true }, AT)).toEqual({
      songcheck: true,
      usdbQualityAt: AT,
    });
    expect("songcheck" in qualityOfSong({ rating: 1 }, AT)).toBe(false);
    // The queue travels through the renderer: false is not a known answer.
    expect("songcheck" in qualityOfSong({ rating: 1, songcheck: false }, AT)).toBe(false);
  });

  test("a row without quality data yields nothing, also no date", () => {
    expect(qualityOfSong({}, AT)).toEqual({});
  });

  test("drops values USDB cannot have sent", () => {
    expect(
      qualityOfSong({ rating: 9, views: -1, goldenNotes: "yes" }, AT),
    ).toEqual({});
  });
});

describe("keepUsdbQuality", () => {
  const known = entry({
    rating: 4,
    views: 9,
    goldenNotes: true,
    songcheck: false,
    usdbQualityAt: AT,
  });

  test("fills the missing fields from an entry of the same USDB song", () => {
    const next = entry({ songDir: "J:/songs/ABBA - Waterloo (2)", rating: 5 });
    expect(keepUsdbQuality(next, known)).toEqual({
      ...next,
      rating: 5,
      views: 9,
      goldenNotes: true,
      songcheck: false,
      usdbQualityAt: AT,
    });
  });

  test("another song gives nothing", () => {
    const next = entry({ apiId: 43 });
    expect(keepUsdbQuality(next, known)).toBe(next);
    expect(keepUsdbQuality(next, undefined)).toBe(next);
  });
});

test("appendDownloadedEntry keeps the quality of the entry it replaces", async () => {
  await Effect.runPromise(
    saveDownloadedEntries([
      entry({ rating: 4, songcheck: true, usdbQualityAt: AT, rootId: "r1", relDir: "x" }),
      entry({ apiId: 7, songDir: "J:/songs/other", rating: 1 }),
    ]),
  );
  // What the video repair writes: the bare entry again.
  const updated = await Effect.runPromise(appendDownloadedEntry(entry()));
  expect(updated[0]).toEqual(
    entry({ rating: 4, songcheck: true, usdbQualityAt: AT, rootId: "r1", relDir: "x" }),
  );
  expect(updated).toHaveLength(2);

  // The same folder under another USDB id is another song.
  const other = await Effect.runPromise(appendDownloadedEntry(entry({ apiId: 99 })));
  expect(other[0]?.rating).toBeUndefined();
});
