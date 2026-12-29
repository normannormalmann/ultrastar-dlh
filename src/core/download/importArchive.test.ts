import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { Effect } from "effect";
import {
  loadDownloadedEntries,
  saveDownloadedEntries,
} from "../storage/downloaded.ts";
import { getCacheDir } from "../storage/paths.ts";
import { importArchive } from "./importArchive.ts";
import { scanAndRepairVideos } from "./repairSongs.ts";

// Isoliertes Datenverzeichnis (gleiche Technik wie queue.test.ts)
process.env.ULTRASTAR_APP_NAME = `ultrastar-cli-import-test-${process.pid}`;

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
  const cache = await Effect.runPromise(getCacheDir());
  await rm(cache, { recursive: true, force: true });
});

/** A single library root, as the TUI and older callers had it. */
const one = (path: string) => [{ id: "r1", path }];

const makeArchive = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-archive-"));
  dirs.push(root);
  return root;
};

test("repair tracks nested audio-only songs without downloading video", async () => {
  const root = await makeArchive();
  const songDir = join(root, "A", "Artist", "Title");
  await mkdir(songDir, { recursive: true });
  await writeFile(join(songDir, "audio.wav"), "local-audio");
  await writeFile(
    join(songDir, "song.txt"),
    "#ARTIST:Artist\n#TITLE:Title\n#MP3:audio.wav\n#BPM:120\n: 0 4 0 La\nE\n",
  );
  const result = await Effect.runPromise(scanAndRepairVideos([root], ""));
  expect(result.total).toBe(0);
  expect(result.rebuilt).toBe(1);
  const entry = (await Effect.runPromise(loadDownloadedEntries)).find(
    (item) => item.songDir === songDir,
  );
  expect(entry?.dirName).toBe("Title");
});

const makeSong = async (
  root: string,
  dirName: string,
  opts: { txt?: string | null; video?: boolean },
): Promise<void> => {
  const dir = join(root, dirName);
  await mkdir(dir, { recursive: true });
  if (opts.txt !== null) {
    await writeFile(
      join(dir, "song.txt"),
      opts.txt ?? `#ARTIST:${dirName}-Artist\n#TITLE:${dirName}-Title\n`,
      "utf8",
    );
  }
  if (opts.video) {
    await writeFile(join(dir, "video.mp4"), "fake-video-bytes", "utf8");
  }
};

test("imports songs, counts missing videos, skips tracked, ignores non-song folders", async () => {
  const root = await makeArchive();
  await makeSong(root, "ABBA - Waterloo", { video: true });
  await makeSong(root, "Toto - Africa", { video: false });
  await makeSong(root, "Kein Song", { txt: null, video: false });
  await makeSong(root, "Bereits Da", { video: true });

  // Mark "Bereits Da" as already tracked upfront
  await Effect.runPromise(
    saveDownloadedEntries([
      {
        apiId: -1,
        artist: "x",
        title: "y",
        dirName: "Bereits Da",
        songDir: join(root, "Bereits Da"),
        downloadedAt: "2026-01-01T00:00:00.000Z",
        language: "x",
      },
    ]),
  );

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result).toEqual({
    imported: 2,
    importedWithoutVideo: 1,
    skipped: 1,
    refreshed: 0,
  });

  const entries = await Effect.runPromise(loadDownloadedEntries);
  expect(entries).toHaveLength(3);
  const abba = entries.find((e) => e.dirName === "ABBA - Waterloo");
  expect(abba?.artist).toBe("ABBA - Waterloo-Artist");
  expect(abba?.title).toBe("ABBA - Waterloo-Title");
  expect(abba?.apiId).toBeLessThan(0);
  expect(abba?.songDir).toBe(join(root, "ABBA - Waterloo"));
});

test("falls back to folder name when headers are missing", async () => {
  const root = await makeArchive();
  await makeSong(root, "Nur Noten", { txt: ": 0 4 0 La\n", video: true });

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.imported).toBe(1);
  const entries = await Effect.runPromise(loadDownloadedEntries);
  const e = entries.find((x) => x.dirName === "Nur Noten");
  expect(e?.artist).toBe("Nur Noten");
  expect(e?.title).toBe("Nur Noten");
});

test("fails with Error when the directory does not exist", async () => {
  await expect(
    Effect.runPromise(importArchive([{ id: "gone", path: join(tmpdir(), "does-not-exist-xyz") }])),
  ).rejects.toThrow();
});

test("reports progress and finishes with current === total", async () => {
  const root = await makeArchive();
  await makeSong(root, "P1", { video: true });
  await makeSong(root, "P2", { video: true });
  await makeSong(root, "P3", { video: false });

  const calls: Array<{ current: number; total: number }> = [];
  await Effect.runPromise(importArchive(one(root), (p) => calls.push({ ...p })));

  expect(calls.length).toBeGreaterThan(0);
  const last = calls[calls.length - 1];
  expect(last?.total).toBe(3);
  expect(last?.current).toBe(3);
});

test("finds songs recursively (artist/letter layouts)", async () => {
  const root = await makeArchive();
  await makeSong(root, "Flat_-_Song", { video: true });
  await makeSong(root, join("ABBA", "ABBA_-_Nested"), { video: true });
  await makeSong(root, join("A", "Deep", "Too_-_Deep"), { video: true });

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.imported).toBe(3);

  const entries = await Effect.runPromise(loadDownloadedEntries);
  const nested = entries.find((e) => e.dirName === "ABBA_-_Nested");
  expect(nested?.songDir).toBe(join(root, "ABBA", "ABBA_-_Nested"));
  expect(entries.find((e) => e.dirName === "Too_-_Deep")?.songDir).toBe(
    join(root, "A", "Deep", "Too_-_Deep"),
  );
});

test("stores metadata and backfills tracked entries missing language", async () => {
  const root = await makeArchive();
  await makeSong(root, "Meta Song", {
    txt: "#ARTIST:Meta\n#TITLE:Song\n#LANGUAGE:German\n#GENRE:Pop\n#YEAR:1999\n",
    video: true,
  });
  await makeSong(root, "Old Tracked", {
    txt: "#ARTIST:Old\n#TITLE:Tracked\n#LANGUAGE:English\n",
    video: true,
  });
  await Effect.runPromise(
    saveDownloadedEntries([
      {
        apiId: -5,
        artist: "Old",
        title: "Tracked",
        dirName: "Old Tracked",
        songDir: join(root, "Old Tracked"),
        downloadedAt: "2026-01-01T00:00:00.000Z",
      },
    ]),
  );

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.imported).toBe(1);
  expect(result.refreshed).toBe(1);
  expect(result.skipped).toBe(0);

  const entries = await Effect.runPromise(loadDownloadedEntries);
  const meta = entries.find((e) => e.dirName === "Meta Song");
  expect(meta?.language).toBe("German");
  expect(meta?.genre).toBe("Pop");
  expect(meta?.year).toBe(1999);
  const old = entries.find((e) => e.dirName === "Old Tracked");
  expect(old?.language).toBe("English");
  expect(old?.artist).toBe("Old"); // existing fields are not overwritten
});

test("a refreshed tracked entry keeps its rootId and relDir", async () => {
  const root = await makeArchive();
  await makeSong(root, "Rooted Song", { video: true });
  await Effect.runPromise(
    saveDownloadedEntries([
      {
        apiId: -5,
        artist: "x",
        title: "y",
        dirName: "Rooted Song",
        songDir: join(root, "Rooted Song"),
        downloadedAt: "2026-01-01T00:00:00.000Z",
        rootId: "r1",
        relDir: "Rooted Song",
      },
    ]),
  );
  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.refreshed).toBe(1);
  const [entry] = await Effect.runPromise(loadDownloadedEntries);
  expect(entry?.rootId).toBe("r1");
  expect(entry?.relDir).toBe("Rooted Song");
});

test("repair re-tracking a folder keeps the replaced entry's root fields", async () => {
  const { appendDownloadedEntry } = await import("../storage/downloaded.ts");
  const root = await makeArchive();
  const songDir = join(root, "Rooted Song");
  await Effect.runPromise(
    saveDownloadedEntries([
      {
        apiId: 3,
        artist: "a",
        title: "t",
        dirName: "Rooted Song",
        songDir,
        downloadedAt: "2026-01-01T00:00:00.000Z",
        rootId: "r1",
        relDir: "Rooted Song",
      },
    ]),
  );
  // Same shape as the entry repairSongs.ts appends after a video repair.
  await Effect.runPromise(
    appendDownloadedEntry({
      apiId: 3,
      artist: "a",
      title: "t",
      dirName: "Rooted Song",
      songDir,
      downloadedAt: "2026-02-01T00:00:00.000Z",
    }),
  );
  const entries = await Effect.runPromise(loadDownloadedEntries);
  expect(entries).toHaveLength(1);
  expect(entries[0]?.rootId).toBe("r1");
  expect(entries[0]?.relDir).toBe("Rooted Song");
  expect(entries[0]?.downloadedAt).toBe("2026-02-01T00:00:00.000Z");
});

test("a song in the second root gets that root's id and relative folder", async () => {
  const first = await makeArchive();
  const second = await makeArchive();
  await makeSong(first, "Erster", { video: true });
  await makeSong(join(second, "B"), "Zweiter", { video: true });

  const result = await Effect.runPromise(
    importArchive([
      { id: "r1", path: first },
      { id: "r2", path: second },
    ]),
  );
  expect(result.imported).toBe(2);
  const entries = await Effect.runPromise(loadDownloadedEntries);
  const zweiter = entries.find((e) => e.songDir === join(second, "B", "Zweiter"));
  expect(zweiter?.rootId).toBe("r2");
  expect(zweiter?.relDir).toBe("B/Zweiter");
  const erster = entries.find((e) => e.songDir === join(first, "Erster"));
  expect(erster?.rootId).toBe("r1");
  expect(erster?.relDir).toBe("Erster");
});

test("an entry stored under an old path counts as tracked through its root", async () => {
  const root = await makeArchive();
  await makeSong(root, "Umgezogen", { video: true });
  await Effect.runPromise(
    saveDownloadedEntries([
      {
        apiId: 5,
        artist: "a",
        title: "b",
        dirName: "Umgezogen",
        songDir: "J:\\Alt\\Umgezogen",
        rootId: "r1",
        relDir: "Umgezogen",
        downloadedAt: "2026-01-01T00:00:00.000Z",
        language: "x",
      },
    ]),
  );
  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result).toMatchObject({ imported: 0, skipped: 1 });
});

test("repair sees a song in the second root", async () => {
  const first = await makeArchive();
  const second = await makeArchive();
  const songDir = join(second, "Artist", "Title2");
  await mkdir(songDir, { recursive: true });
  await writeFile(join(songDir, "audio.wav"), "local-audio");
  await writeFile(
    join(songDir, "song.txt"),
    "#ARTIST:Artist\n#TITLE:Title2\n#MP3:audio.wav\n#BPM:120\n: 0 4 0 La\nE\n",
  );
  const result = await Effect.runPromise(
    scanAndRepairVideos([first, second], ""),
  );
  expect(result.total).toBe(0);
  expect(result.rebuilt).toBe(1);
  const entry = (await Effect.runPromise(loadDownloadedEntries)).find(
    (item) => item.songDir === songDir,
  );
  expect(entry?.dirName).toBe("Title2");
});

test("a folder an interrupted download left behind is not imported", async () => {
  const root = await makeArchive();
  await makeSong(root, "Halb Fertig", { txt: "#ARTIST:A\n#TITLE:B\n: 0 4 0 La\n", video: false });
  await writeFile(join(root, "Halb Fertig", ".download-incomplete"), "");

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.imported).toBe(0);
  const entries = await Effect.runPromise(loadDownloadedEntries);
  expect(entries.some((x) => x.dirName === "Halb Fertig")).toBe(false);
});

test("imports a folder whose song file has another name, in Windows-1252 too (#56)", async () => {
  const root = await makeArchive();
  const songDir = join(root, "Aerzte - Junge");
  await mkdir(songDir, { recursive: true });
  await writeFile(
    join(songDir, "Die \u00c4rzte - Junge.txt"),
    Buffer.from("#ARTIST:Die \u00c4rzte\n#TITLE:Junge\n#BPM:300\n#MP3:x.mp3\n: 0 4 5 x\nE\n", "latin1"),
  );
  await writeFile(join(songDir, "readme.txt"), "not a song\n");
  const ambiguous = join(root, "Zwei");
  await mkdir(ambiguous, { recursive: true });
  for (const name of ["a.txt", "b.txt"])
    await writeFile(join(ambiguous, name), "#ARTIST:Z\n#TITLE:Z\n: 0 4 5 x\nE\n");

  const result = await Effect.runPromise(importArchive(one(root)));
  expect(result.imported).toBe(1);
  const entries = await Effect.runPromise(loadDownloadedEntries);
  const entry = entries.find((e) => e.songDir === songDir);
  expect(entry?.artist).toBe("Die \u00c4rzte");
  expect(entry?.title).toBe("Junge");
  expect(entries.some((e) => e.songDir === ambiguous)).toBe(false);
});
