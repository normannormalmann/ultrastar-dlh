import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { getCacheDir, resolveDataFilePath } from "../storage/paths.ts";
import {
  backupDownloadedOnce,
  type DownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
  writeDownloadedCompact,
} from "../storage/downloaded.ts";
import { entryDir, type LibraryRoot } from "./libraryRoots.ts";
import { migrateEntries, resolveEntries } from "./migrateEntries.ts";

const temps: string[] = [];
const previousAppName = process.env.ULTRASTAR_APP_NAME;

beforeAll(() => {
  process.env.ULTRASTAR_APP_NAME = `ultrastar-cli-migrate-test-${process.pid}`;
});

afterAll(async () => {
  await rm(await Effect.runPromise(getCacheDir()), {
    recursive: true,
    force: true,
  });
  if (previousAppName === undefined) delete process.env.ULTRASTAR_APP_NAME;
  else process.env.ULTRASTAR_APP_NAME = previousAppName;
  await Promise.all(
    temps.map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

const tempDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "migrate-entries-"));
  temps.push(dir);
  return dir;
};

const entry = (over: Partial<DownloadedEntry> = {}): DownloadedEntry => ({
  apiId: 1,
  artist: "Abba",
  title: "Tiger",
  dirName: "Abba - Tiger",
  songDir: "J:\\Ultrastar\\Abba - Tiger",
  downloadedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

/** A song folder below `root` at the "/"-separated `rel`. */
const song = async (
  root: string,
  rel: string,
  options: {
    artist?: string;
    title?: string;
    txt?: Uint8Array | string;
    usdbSource?: string;
  } = {},
): Promise<string> => {
  const dir = join(root, ...rel.split("/"));
  await mkdir(dir, { recursive: true });
  const txt =
    options.txt ??
    `#ARTIST:${options.artist ?? "Abba"}\n#TITLE:${options.title ?? "Tiger"}\n#BPM:100\n: 0 1 0 la\nE\n`;
  await writeFile(join(dir, "song.txt"), txt);
  if (options.usdbSource !== undefined)
    await writeFile(join(dir, "usdbSource.json"), options.usdbSource);
  return dir;
};

const run = (
  entries: DownloadedEntry[],
  roots: LibraryRoot[],
  online: Set<string> = new Set(roots.map((root) => root.id)),
) => Effect.runPromise(migrateEntries(entries, roots, online));

test("assignsEntryInsideRoot", async () => {
  const path = await tempDir();
  const roots = [{ id: "r1", path }];
  const original = entry({ songDir: join(path, "A", "Abba - Tiger") });
  const { entries, report } = await run([original], roots);
  expect(entries).toEqual([
    { ...original, rootId: "r1", relDir: "A/Abba - Tiger" },
  ]);
  expect(report).toEqual({
    assigned: 1,
    found: 0,
    notFound: 0,
    notFoundSamples: [],
  });
});

test("findsJDriveEntryUnderNewRootBySuffix", async () => {
  const layouts = [
    { songDir: "J:\\Ultrastar\\Abba - Tiger", rel: "Abba - Tiger" },
    { songDir: "J:\\Ultrastar\\Abba\\Abba - Tiger", rel: "Abba/Abba - Tiger" },
    {
      songDir: "J:\\Ultrastar\\A\\Abba\\Abba - Tiger",
      rel: "A/Abba/Abba - Tiger",
    },
  ];
  for (const layout of layouts) {
    const path = await tempDir();
    const root = { id: "r1", path };
    await song(path, layout.rel);
    const original = entry({ songDir: layout.songDir });
    const { entries, report } = await run([original], [root]);
    expect(entries).toEqual([
      {
        ...original,
        rootId: "r1",
        relDir: layout.rel,
        songDir: entryDir(root, layout.rel),
      },
    ]);
    expect(report).toEqual({
      assigned: 0,
      found: 1,
      notFound: 0,
      notFoundSamples: [],
    });
  }
});

test("searchesEveryOnlineRoot", async () => {
  const first = await tempDir();
  const second = await tempDir();
  await song(second, "A/Abba/Abba - Tiger");
  const roots = [
    { id: "r1", path: first },
    { id: "r2", path: second },
  ];
  const { entries } = await run(
    [entry({ songDir: "J:\\Ultrastar\\A\\Abba\\Abba - Tiger" })],
    roots,
  );
  expect(entries[0]?.rootId).toBe("r2");
  expect(entries[0]?.relDir).toBe("A/Abba/Abba - Tiger");
});

test("longerSuffixWins", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger");
  await song(path, "Abba/Abba - Tiger");
  await song(path, "A/Abba/Abba - Tiger");
  const { entries } = await run(
    [entry({ songDir: "J:\\Ultrastar\\A\\Abba\\Abba - Tiger" })],
    [{ id: "r1", path }],
  );
  expect(entries[0]?.relDir).toBe("A/Abba/Abba - Tiger");
});

test("rejectsSuffixWhenUsdbSourceApiIdDiffers", async () => {
  const path = await tempDir();
  // Artist and title match, but usdbSource.json names another song.
  await song(path, "Abba - Tiger", {
    usdbSource: JSON.stringify({ schemaVersion: 2, apiId: 999 }),
  });
  const original = entry({ apiId: 1 });
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);
});

test("acceptsSuffixByUsdbSourceApiId", async () => {
  const path = await tempDir();
  // The header was edited locally; the USDB id still identifies the song.
  await song(path, "Abba - Tiger", {
    artist: "ABBA (edited)",
    usdbSource: JSON.stringify({ schemaVersion: 2, apiId: 7 }),
  });
  const { report } = await run([entry({ apiId: 7 })], [{ id: "r1", path }]);
  expect(report.found).toBe(1);
});

test("acceptsSuffixByArtistTitleWithoutUsdbSource", async () => {
  const path = await tempDir();
  // Windows-1252 bytes ("Bj\xf6rk"), padded and in other case.
  const txt = new Uint8Array([
    ...new TextEncoder().encode("#ARTIST:  BJ"),
    0xd6,
    ...new TextEncoder().encode("RK \r\n#TITLE: army of ME\r\n: 0 1 0 la\r\nE\r\n"),
  ]);
  await song(path, "Bjork - Army", { txt });
  const { entries, report } = await run(
    [
      entry({
        artist: "Björk",
        title: "Army of Me",
        dirName: "Bjork - Army",
        songDir: "J:\\Ultrastar\\Bjork - Army",
      }),
    ],
    [{ id: "r1", path }],
  );
  expect(report.found).toBe(1);
  expect(entries[0]?.relDir).toBe("Bjork - Army");
});

test("acceptsMatchingSongTxtBesideOtherTxtFiles", async () => {
  const path = await tempDir();
  const dir = await song(path, "Abba - Tiger");
  await writeFile(join(dir, "aaa-notes.txt"), "license notes, no headers\n");
  await writeFile(
    join(dir, "zzz-duet.txt"),
    "#ARTIST:Someone\n#TITLE:Else\n",
  );
  const { report } = await run([entry()], [{ id: "r1", path }]);
  expect(report.found).toBe(1);
});

test("acceptsMatchingTxtOtherThanSongTxt", async () => {
  const path = await tempDir();
  const dir = join(path, "Abba - Tiger");
  await mkdir(dir);
  await writeFile(join(dir, "aaa-notes.txt"), "no headers\n");
  await writeFile(join(dir, "Abba - Tiger.txt"), "#ARTIST:Abba\n#TITLE:Tiger\n");
  const { report } = await run([entry()], [{ id: "r1", path }]);
  expect(report.found).toBe(1);
});

test("acceptsHeaderTruncatedAtColon", async () => {
  const path = await tempDir();
  // An older writer cut header values at the first ":".
  await song(path, "Bitter - 12", { artist: "Bitter", title: "12" });
  const { report } = await run(
    [
      entry({
        artist: "Bitter:Sweet",
        title: "12:51",
        dirName: "Bitter - 12",
        songDir: "J:\\Ultrastar\\Bitter - 12",
      }),
    ],
    [{ id: "r1", path }],
  );
  expect(report.found).toBe(1);
});

test("rejectsTruncatedHeaderThatDiffersBeforeTheColon", async () => {
  const path = await tempDir();
  await song(path, "Abba - 12", { title: "13" });
  const original = entry({
    title: "12:51",
    dirName: "Abba - 12",
    songDir: "J:\\Ultrastar\\Abba - 12",
  });
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);

  // An empty header never matches a value that starts with ":".
  const emptyPath = await tempDir();
  await song(emptyPath, "Abba - 12", { title: "" });
  const empty = await run(
    [entry({ title: ":51", dirName: "Abba - 12", songDir: "J:\\Ultrastar\\Abba - 12" })],
    [{ id: "r1", path: emptyPath }],
  );
  expect(empty.report.notFound).toBe(1);
});

test("acceptsSongTxtWithMalformedBody", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger", {
    txt: "#ARTIST:Abba\n#TITLE:Tiger\nnot a note line\nE\n",
  });
  const { report } = await run([entry()], [{ id: "r1", path }]);
  expect(report.found).toBe(1);
});

test("reportsProgressForEntriesWithoutRootId", async () => {
  const path = await tempDir();
  const calls: [number, number][] = [];
  await Effect.runPromise(
    migrateEntries(
      [entry(), entry({ rootId: "r1", relDir: "x" }), entry({ apiId: 2 })],
      [{ id: "r1", path }],
      new Set(["r1"]),
      undefined,
      (done, total) => calls.push([done, total]),
    ),
  );
  expect(calls.every(([, total]) => total === 2)).toBe(true);
  expect(calls.map(([done]) => done)).toEqual([1, 2, 2]);

  const empty: [number, number][] = [];
  await Effect.runPromise(
    migrateEntries([], [], new Set(), undefined, (done, total) =>
      empty.push([done, total]),
    ),
  );
  expect(empty).toEqual([[0, 0]]);
});

test("unreadableUsdbSourceFallsBackToArtistTitle", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger", { usdbSource: "{not json" });
  const { report } = await run([entry()], [{ id: "r1", path }]);
  expect(report.found).toBe(1);
});

test("rejectsSuffixWhenArtistTitleDiffer", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger", { title: "Waterloo" });
  const original = entry();
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);
});

test("rejectsFolderWithoutTxt", async () => {
  const path = await tempDir();
  await mkdir(join(path, "Abba - Tiger"));
  const { report } = await run([entry()], [{ id: "r1", path }]);
  expect(report.notFound).toBe(1);
});

test("singleSegmentNeedsDirName", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger");
  const original = entry({ dirName: "Abba - Tiger (2)" });
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);

  // The same folder counts once dirName agrees, case aside.
  const agreed = await run(
    [entry({ dirName: "ABBA - TIGER" })],
    [{ id: "r1", path }],
  );
  expect(agreed.report.found).toBe(1);
});

test("neverLeavesTheRootThroughDotSegments", async () => {
  const outer = await tempDir();
  const path = join(outer, "root");
  await mkdir(path);
  // A matching song one level above the root.
  await song(outer, "Abba - Tiger");
  const original = entry({
    dirName: "other",
    songDir: "J:\\Ultrastar\\..\\Abba - Tiger",
  });
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);
});

test("keepsUnmatchedEntryUnchanged", async () => {
  const path = await tempDir();
  const unmatched = Array.from({ length: 60 }, (_, index) =>
    entry({ apiId: index, songDir: `J:\\Ultrastar\\Gone ${index}` }),
  );
  const { entries, report } = await run(unmatched, [{ id: "r1", path }]);
  expect(entries).toEqual(unmatched);
  expect(report.notFound).toBe(60);
  expect(report.notFoundSamples).toHaveLength(50);
  expect(report.notFoundSamples[0]).toBe("J:\\Ultrastar\\Gone 0");
});

test("leavesEntriesWithRootIdAlone", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger");
  const original = entry({ rootId: "gone", relDir: "x/Abba - Tiger" });
  const { entries, report } = await run([original], [{ id: "r1", path }]);
  expect(entries).toEqual([original]);
  expect(report).toEqual({
    assigned: 0,
    found: 0,
    notFound: 0,
    notFoundSamples: [],
  });
});

test("skipsOfflineRoots", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger");
  const original = entry();
  const { entries, report } = await run(
    [original],
    [{ id: "r1", path }],
    new Set(),
  );
  expect(entries).toEqual([original]);
  expect(report.notFound).toBe(1);
});

test("keepsOrderAndAllEntries", async () => {
  const path = await tempDir();
  await song(path, "Abba - Tiger");
  const list = [
    entry({ apiId: 1, songDir: "J:\\Ultrastar\\Gone" }),
    entry({ apiId: 2 }),
    entry({ apiId: 3, songDir: join(path, "Inside") }),
  ];
  const { entries, report } = await run(list, [{ id: "r1", path }]);
  expect(entries.map((e) => e.apiId)).toEqual([1, 2, 3]);
  expect(report).toMatchObject({ assigned: 1, found: 1, notFound: 1 });
});

test("resolveEntries marks offline and missing and derives songDir", () => {
  const roots = [
    { id: "r1", path: "D:\\Ultrastar" },
    { id: "r2", path: "E:\\Songs" },
  ];
  const online = new Set(["r1"]);
  const onlineEntry = entry({
    rootId: "r1",
    relDir: "A/Abba - Tiger",
    songDir: "J:\\Ultrastar\\A\\Abba - Tiger",
  });
  const offlineEntry = entry({ rootId: "r2", relDir: "Abba - Tiger" });
  const unassigned = entry();
  const removedRoot = entry({ rootId: "r9", relDir: "Abba - Tiger" });
  const resolved = resolveEntries(
    [onlineEntry, offlineEntry, unassigned, removedRoot],
    roots,
    online,
  );
  expect(resolved[0]).toEqual({
    ...onlineEntry,
    songDir: entryDir(roots[0] as LibraryRoot, "A/Abba - Tiger"),
  });
  expect(resolved[0]?.offline).toBeUndefined();
  expect(resolved[0]?.missing).toBeUndefined();
  expect(resolved[1]).toEqual({
    ...offlineEntry,
    songDir: entryDir(roots[1] as LibraryRoot, "Abba - Tiger"),
    offline: true,
  });
  expect(resolved[2]).toEqual({ ...unassigned, missing: true });
  expect(resolved[3]).toEqual({ ...removedRoot, missing: true });
});

test("backupDownloadedOnce copies downloaded.json once", async () => {
  const path = await Effect.runPromise(resolveDataFilePath("downloaded.json"));
  const backup = `${path}.before-1.9.0`;
  await rm(backup, { force: true });
  await writeFile(path, JSON.stringify([entry()]));
  expect(await Effect.runPromise(backupDownloadedOnce("before-1.9.0"))).toBe(
    true,
  );
  const first = await readFile(backup, "utf8");
  expect(JSON.parse(first)).toEqual([entry()]);

  await writeFile(path, JSON.stringify([entry({ apiId: 2 })]));
  expect(await Effect.runPromise(backupDownloadedOnce("before-1.9.0"))).toBe(
    false,
  );
  expect(await readFile(backup, "utf8")).toBe(first);
});

test("writeDownloadedCompact writes without indentation and round-trips", async () => {
  const path = await Effect.runPromise(resolveDataFilePath("downloaded.json"));
  const entries = [
    entry({ rootId: "r1", relDir: "Abba - Tiger" }),
    entry({ apiId: 2 }),
  ];
  // Display-only flags never reach the file.
  await Effect.runPromise(
    writeDownloadedCompact([{ ...entries[0], offline: true } as DownloadedEntry, entries[1] as DownloadedEntry]),
  );
  const text = await readFile(path, "utf8");
  expect(text).not.toContain("\n  ");
  expect(text).not.toContain("offline");
  expect(await Effect.runPromise(loadDownloadedEntries)).toEqual(entries);

  await Effect.runPromise(updateDownloadedEntries((list) => list));
  expect(await readFile(path, "utf8")).not.toContain("\n  ");
});

test("loadDownloadedEntries rejects a non-string rootId", async () => {
  const path = await Effect.runPromise(resolveDataFilePath("downloaded.json"));
  await writeFile(path, JSON.stringify([{ ...entry(), rootId: 5 }]));
  await expect(Effect.runPromise(loadDownloadedEntries)).rejects.toThrow();
  await writeFile(path, JSON.stringify([{ ...entry(), relDir: null }]));
  await expect(Effect.runPromise(loadDownloadedEntries)).rejects.toThrow();
});
