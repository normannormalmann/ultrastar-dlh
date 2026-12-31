import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { watch } from "node:fs";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import type { DownloadedEntry } from "../../core/storage/downloaded.ts";
import { getCacheDir, resolveDataFilePath } from "../../core/storage/paths.ts";

const sent: { channel: string; payload: unknown }[] = [];
let base = "";

mock.module("electron", () => ({
  app: {
    getVersion: () => "0.0.0-test",
    getPath: () => join(base, "userData"),
  },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => "" },
  BrowserWindow: {
    getAllWindows: () => [
      {
        webContents: {
          send: (channel: string, payload: unknown) =>
            sent.push({ channel, payload }),
        },
      },
    ],
  },
}));

const { state, reloadDownloadedEntries } = await import("./state.ts");
const { loadConfig } = await import("../../core/storage/config.ts");
const { nodeMigrateFs } = await import("../../core/library/migrateEntries.ts");
const { handlers } = await import("./ipc.ts");
type MigrateFs = import("../../core/library/migrateEntries.ts").MigrateFs;
type AppConfig = import("../../core/storage/config.ts").AppConfig;

/** A MigrateFs that holds every call until open() is called. */
const gatedFs = () => {
  let open = () => {};
  let reach = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const wait = async () => {
    reach();
    await gate;
  };
  const fs: MigrateFs = {
    readText: async (path) => {
      await wait();
      return nodeMigrateFs.readText(path);
    },
    listTxt: async (dir) => {
      await wait();
      return nodeMigrateFs.listTxt(dir);
    },
  };
  return { fs, reached, open };
};

const previous = {
  root: process.env.ULTRASTAR_DATA_ROOT,
  name: process.env.ULTRASTAR_APP_NAME,
};
let root = "";

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "main-state-"));
  process.env.ULTRASTAR_DATA_ROOT = join(base, "data");
  process.env.ULTRASTAR_APP_NAME = "main-state-test";
});

afterAll(async () => {
  if (previous.root === undefined) delete process.env.ULTRASTAR_DATA_ROOT;
  else process.env.ULTRASTAR_DATA_ROOT = previous.root;
  if (previous.name === undefined) delete process.env.ULTRASTAR_APP_NAME;
  else process.env.ULTRASTAR_APP_NAME = previous.name;
  await rm(base, { recursive: true, force: true });
});

const dataFile = (name: string): Promise<string> =>
  Effect.runPromise(resolveDataFilePath(name));

const entry = (over: Partial<DownloadedEntry> = {}): DownloadedEntry => ({
  apiId: 1,
  artist: "Abba",
  title: "Tiger",
  dirName: "Abba_-_Tiger",
  songDir: join(root, "Abba_-_Tiger"),
  downloadedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const lost = (): DownloadedEntry =>
  entry({
    apiId: 2,
    artist: "Lost",
    title: "Song",
    dirName: "Lost_-_Song",
    songDir: "J:\\Nowhere\\Lost_-_Song",
  });

const readEntries = async (): Promise<DownloadedEntry[]> =>
  JSON.parse(await readFile(await dataFile("downloaded.json"), "utf8"));

beforeEach(async () => {
  await rm(await Effect.runPromise(getCacheDir()), {
    recursive: true,
    force: true,
  });
  await Effect.runPromise(getCacheDir());
  root = join(base, `library-${crypto.randomUUID().slice(0, 8)}`);
  await mkdir(join(root, "Abba_-_Tiger"), { recursive: true });
  await writeFile(
    await dataFile("config.json"),
    JSON.stringify({ downloadDir: root, browser: "edge" }),
  );
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([entry(), lost()]),
  );
  state.config = await Effect.runPromise(loadConfig);
  await reloadDownloadedEntries();
  sent.length = 0;
});

const fresh = (): DownloadedEntry =>
  entry({
    apiId: 3,
    artist: "Queen",
    title: "Bohemian",
    dirName: "Queen_-_Bohemian",
    songDir: join(root, "Queen_-_Bohemian"),
    downloadedAt: "2026-06-01T00:00:00.000Z",
  });

test("a download sends a delta, not the full list", async () => {
  await state.upsertDownloaded(fresh());
  expect(sent.map((s) => s.channel)).toEqual(["event:downloadedDelta"]);
  const delta = sent[0]?.payload as {
    upsert: DownloadedEntry[];
    remove: string[];
  };
  expect(delta.remove).toEqual([]);
  expect(delta.upsert).toHaveLength(1);
  expect(delta.upsert[0]?.rootId).toBe(state.downloadRoot?.id);
  expect(delta.upsert[0]?.relDir).toBe("Queen_-_Bohemian");
  expect(state.isDownloadedSong({ apiId: 3, artist: "x", title: "y" })).toBe(
    true,
  );
});

test("upsert writes every entry compactly, the missing one included", async () => {
  await state.upsertDownloaded(fresh());
  const text = await readFile(await dataFile("downloaded.json"), "utf8");
  expect(text).not.toContain("\n");
  expect(text).not.toContain('"missing"');
  expect(text).not.toContain('"offline"');
  const stored = await readEntries();
  expect(stored.map((e) => e.apiId)).toEqual([3, 1, 2]);
  expect(stored[2]?.songDir).toBe("J:\\Nowhere\\Lost_-_Song");
  expect(state.downloaded.map((e) => e.apiId)).toEqual([3, 1]);
});

test("while another writer runs, upsert keeps that writer's changes", async () => {
  await state.withDirectWriter(async () => {
    const onDisk = await readEntries();
    await writeFile(
      await dataFile("downloaded.json"),
      JSON.stringify([...onDisk, entry({ apiId: 9, songDir: join(root, "Imported") })]),
    );
    await state.upsertDownloaded(fresh());
  });
  expect((await readEntries()).map((e) => e.apiId).sort()).toEqual([1, 2, 3, 9]);
});

test("after a failed load, upsert never writes the stale copy", async () => {
  await writeFile(await dataFile("downloaded.json"), "{ broken");
  await expect(reloadDownloadedEntries()).rejects.toThrow();
  await expect(state.upsertDownloaded(fresh())).rejects.toThrow();
  expect(await readFile(await dataFile("downloaded.json"), "utf8")).toBe(
    "{ broken",
  );
});

/**
 * First start of 1.9.0: config without roots, one entry on the old drive
 * letter that the migration finds below the root by its suffix.
 */
const firstStart = async (): Promise<void> => {
  await mkdir(join(root, "Abba_-_Tiger"), { recursive: true });
  await writeFile(
    join(root, "Abba_-_Tiger", "song.txt"),
    "#ARTIST:Abba\n#TITLE:Tiger\nE\n",
  );
  await writeFile(
    await dataFile("config.json"),
    JSON.stringify({ downloadDir: root, browser: "edge" }),
  );
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([entry({ songDir: "J:\\Old\\Abba_-_Tiger" })]),
  );
  state.config = await Effect.runPromise(loadConfig);
};

const savedConfig = async (): Promise<AppConfig> =>
  JSON.parse(await readFile(await dataFile("config.json"), "utf8"));

test("a Settings save during the first migration keeps the migrated root id", async () => {
  await firstStart();
  const gated = gatedFs();
  const loading = reloadDownloadedEntries(undefined, { migrateFs: gated.fs });
  await gated.reached;
  // A language switch while the migration runs; the renderer sends no roots.
  // Not awaited before open(): a save that reloads would wait for the lock.
  const saving = state.saveConfigAndApply({
    downloadDir: root,
    browser: "edge",
    uiLanguage: "en",
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  gated.open();
  await Promise.all([loading, saving]);

  const config = await savedConfig();
  const stored = await readEntries();
  expect(config.libraryRoots).toHaveLength(1);
  expect(config.uiLanguage).toBe("en");
  expect(stored[0]?.rootId).toBe(config.libraryRoots?.[0]?.id);
  expect(state.config?.libraryRoots).toEqual(config.libraryRoots);
  expect(state.downloaded).toHaveLength(1);
});

test("a downloadDir saved during a reload is not reverted", async () => {
  await firstStart();
  const other = join(base, `other-${crypto.randomUUID().slice(0, 8)}`);
  await mkdir(other, { recursive: true });
  const gated = gatedFs();
  const loading = reloadDownloadedEntries(undefined, { migrateFs: gated.fs });
  await gated.reached;
  // Not awaited: its own reload queues behind the held one.
  const saving = state.saveConfigAndApply({ downloadDir: other, browser: "edge" });
  await new Promise((resolve) => setTimeout(resolve, 50));
  gated.open();
  await Promise.all([loading, saving]);

  const config = await savedConfig();
  expect(config.downloadDir).toBe(other);
  expect(state.config?.downloadDir).toBe(other);
  expect(state.downloadRoot?.path).toBe(other);
  expect(config.libraryRoots?.map((r) => r.path)).toEqual([root, other]);
  // The migrated entry still points at the first root, which is kept.
  expect((await readEntries())[0]?.rootId).toBe(config.libraryRoots?.[0]?.id);
  expect(state.downloaded).toHaveLength(1);
});

test("archive import and genre runs are refused while a library load runs", async () => {
  await firstStart();
  const gated = gatedFs();
  const loading = reloadDownloadedEntries(undefined, { migrateFs: gated.fs });
  await gated.reached;
  expect(state.libraryLoading).toBe(true);
  await expect(handlers["archive:import"]()).rejects.toMatchObject({
    code: "archiveImportBusy",
  });
  await expect(handlers["genres:enrich"]()).rejects.toMatchObject({
    code: "genreEnrichBusy",
  });
  gated.open();
  await loading;
  expect(state.libraryLoading).toBe(false);
});

test("writing a song's entry again keeps its USDB quality fields", async () => {
  const at = "2026-12-31T12:00:00.000Z";
  await state.upsertDownloaded({
    ...fresh(),
    rating: 4.5,
    views: 77,
    goldenNotes: true,
    songcheck: true,
    usdbQualityAt: at,
  });
  // What an applied USDB update or a repair writes: no quality fields.
  await state.upsertDownloaded({ ...fresh(), title: "Bohemian Rhapsody" });
  const quality = {
    rating: 4.5,
    views: 77,
    goldenNotes: true,
    songcheck: true,
    usdbQualityAt: at,
  };
  expect((await readEntries())[0]).toMatchObject({
    title: "Bohemian Rhapsody",
    ...quality,
  });
  expect(state.downloaded[0]).toMatchObject(quality);
  // The read-modify-write fallback keeps them as well.
  await state.withDirectWriter(() => state.upsertDownloaded(fresh()));
  expect((await readEntries())[0]).toMatchObject({ title: "Bohemian", ...quality });
  // Another USDB song in the same folder starts without them.
  await state.upsertDownloaded({ ...fresh(), apiId: 4 });
  expect((await readEntries())[0]?.rating).toBeUndefined();
});

test("the USDB quality refresh needs a login and no running library load", async () => {
  const cookie = state.cookie;
  try {
    state.cookie = "";
    await expect(handlers["usdbQuality:refresh"]()).rejects.toMatchObject({
      code: "usdbLoginRequired",
    });
    state.cookie = "PHPSESSID=test";
    await firstStart();
    const gated = gatedFs();
    const loading = reloadDownloadedEntries(undefined, { migrateFs: gated.fs });
    await gated.reached;
    await expect(handlers["usdbQuality:refresh"]()).rejects.toMatchObject({
      code: "usdbQualityBusy",
    });
    gated.open();
    await loading;
  } finally {
    state.cookie = cookie;
  }
});

test("forgetEntry leaves a folder's only entry alone", async () => {
  const dir = join(root, "Abba_-_Tiger");
  const path = await dataFile("downloaded.json");
  const before = await readFile(path, "utf8");
  await state.forgetEntry(dir);
  await state.withDirectWriter(() => state.forgetEntry(dir));
  expect(sent).toEqual([]);
  expect(await readFile(path, "utf8")).toBe(before);
  expect(state.downloaded.map((e) => e.apiId)).toEqual([1]);
  expect((await stat(dir)).isDirectory()).toBe(true);
});

/** Two entries for the Abba folder: apiId 1 (older) and 7 (newer). */
const doubled = async (): Promise<void> => {
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([
      entry(),
      lost(),
      entry({ apiId: 7, downloadedAt: "2026-05-01T00:00:00.000Z" }),
    ]),
  );
  await reloadDownloadedEntries();
  sent.length = 0;
};

test("forgetEntry on a doubled folder keeps the newest entry", async () => {
  await doubled();
  const dir = join(root, "Abba_-_Tiger");
  expect(state.libraryIndex.duplicates()).toHaveLength(1);
  await state.forgetEntry(dir);
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7]);
  expect(state.libraryIndex.duplicates()).toEqual([]);
  expect(state.downloaded.map((e) => e.apiId)).toEqual([7]);
  const delta = sent[0]?.payload as { upsert: DownloadedEntry[]; remove: string[] };
  expect(delta.remove).toEqual([dir]);
  expect(delta.upsert.map((e) => e.apiId)).toEqual([7]);
  expect((await stat(dir)).isDirectory()).toBe(true);
});

test("forgetTwiceKeepsTheLastEntry", async () => {
  await doubled();
  const dir = join(root, "Abba_-_Tiger");
  await Promise.all([state.forgetEntry(dir), state.forgetEntry(dir)]);
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7]);
  expect(state.downloaded.map((e) => e.apiId)).toEqual([7]);
  expect(sent).toHaveLength(1);
});

test("forgetTwiceKeepsTheLastEntry while another writer runs", async () => {
  await doubled();
  const dir = join(root, "Abba_-_Tiger");
  await state.withDirectWriter(async () => {
    await state.forgetEntry(dir);
    await state.forgetEntry(dir);
  });
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7]);
});

test("forgetEntry while another writer runs keeps that writer's changes", async () => {
  await doubled();
  await state.withDirectWriter(async () => {
    const onDisk = await readEntries();
    await writeFile(
      await dataFile("downloaded.json"),
      JSON.stringify([...onDisk, entry({ apiId: 9, songDir: join(root, "Imported") })]),
    );
    await state.forgetEntry(join(root, "Abba_-_Tiger"));
  });
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7, 9]);
});

test("the forgetEntry handler and the inspection report doubled entries", async () => {
  await doubled();
  const dir = join(root, "Abba_-_Tiger");
  const report = await handlers["library:inspect"]();
  expect(
    report.issues.filter((i: { code: string }) => i.code === "duplicateEntry"),
  ).toEqual([
    {
      file: join(dir, "song.txt"),
      severity: "warning",
      code: "duplicateEntry",
      songDir: dir,
      entries: 2,
      conflictIds: [1, 7],
    },
  ]);
  await handlers["library:forgetEntry"](dir);
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7]);
  const after = await handlers["library:inspect"]();
  expect(
    after.issues.filter((i: { code: string }) => i.code === "duplicateEntry"),
  ).toEqual([]);
});

test("a library reload discards the remembered stem plan", async () => {
  await handlers["stems:plan"]();
  expect(await handlers["stems:lastPlan"]()).not.toBeNull();
  await reloadDownloadedEntries();
  expect(await handlers["stems:lastPlan"]()).toBeNull();
});

/** Three folders: two doubled (one with a newer local id), one single. */
const manyDoubled = async (): Promise<void> => {
  const queen = join(root, "Queen_-_Bohemian");
  await mkdir(queen, { recursive: true });
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([
      entry(),
      lost(),
      entry({ apiId: -7, genre: "Pop", downloadedAt: "2026-05-01T00:00:00.000Z" }),
      fresh(),
      entry({ ...fresh(), downloadedAt: "2026-07-01T00:00:00.000Z" }),
    ]),
  );
  await reloadDownloadedEntries();
  sent.length = 0;
};

test("forgetDuplicatesWritesOnce", async () => {
  await manyDoubled();
  const path = await dataFile("downloaded.json");
  let writes = 0;
  const watcher = watch(dirname(path), (_event, file) => {
    // atomicWrite renames its temp file onto the target: one event per write.
    if (file === "downloaded.json") writes++;
  });
  let changes: string[] = [];
  try {
    const result = await handlers["library:forgetDuplicates"]();
    expect(result).toEqual({ folders: 2, removed: 2, skippedConflicts: 0 });
    changes = sent.map((s) => s.channel);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    watcher.close();
  }
  expect(changes).toEqual(["event:downloadedChanged"]);
  expect(writes).toBeGreaterThan(0);
  expect(writes).toBeLessThanOrEqual(2);
});

test("forgetDuplicatesKeepsOneEntryPerFolder", async () => {
  await manyDoubled();
  await state.forgetDuplicates();
  const stored = await readEntries();
  expect(stored.map((e) => e.apiId)).toEqual([1, 2, 3]);
  expect(stored[0]?.genre).toBe("Pop");
  expect(state.libraryIndex.duplicates()).toEqual([]);
  expect(state.downloaded.map((e) => e.apiId)).toEqual([1, 3]);
});

test("forgetDuplicatesInFallbackPath", async () => {
  await manyDoubled();
  await state.withDirectWriter(async () => {
    const onDisk = await readEntries();
    await writeFile(
      await dataFile("downloaded.json"),
      JSON.stringify([...onDisk, entry({ apiId: 9, songDir: join(root, "Imported") })]),
    );
    expect(await state.forgetDuplicates()).toEqual({ folders: 2, removed: 2, skippedConflicts: 0 });
  });
  const stored = await readEntries();
  expect(stored.map((e) => e.apiId)).toEqual([1, 2, 3, 9]);
  expect(stored[0]?.genre).toBe("Pop");
  expect(stored[0]).not.toHaveProperty("missing");
});

test("a library load announces itself before any counts are known", async () => {
  const seen: { current: number; total: number }[] = [];
  await reloadDownloadedEntries((p) => seen.push(p));
  expect(seen[0]).toEqual({ current: 0, total: 0 });
});

test("the inspect handler reports progress and ends with null", async () => {
  await handlers["library:inspect"]();
  const events = sent
    .filter((s) => s.channel === "event:inspectProgress")
    .map((s) => s.payload as { phase: string; current: number } | null);
  expect(events[0]).toEqual({ phase: "walking", current: 0 });
  expect(events.at(-1)).toBeNull();
});

const recordSource = (content: string): Promise<void> =>
  writeFile(join(root, "Abba_-_Tiger", "usdbSource.json"), content);

test("keepsTheIdRecordedInUsdbSource", async () => {
  // apiId 1 is the older entry, 7 the newer one.
  await doubled();
  await recordSource(JSON.stringify({ apiId: 1 }));
  await state.forgetEntry(join(root, "Abba_-_Tiger"));
  expect((await readEntries()).map((e) => e.apiId)).toEqual([1, 2]);
  expect(state.downloaded.map((e) => e.apiId)).toEqual([1]);

  await doubled();
  expect(await state.forgetDuplicates()).toEqual({ folders: 1, removed: 1, skippedConflicts: 0 });
  expect((await readEntries()).map((e) => e.apiId)).toEqual([1, 2]);

  await doubled();
  await state.withDirectWriter(() => state.forgetDuplicates());
  expect((await readEntries()).map((e) => e.apiId)).toEqual([1, 2]);

  await doubled();
  await state.withDirectWriter(() =>
    state.forgetEntry(join(root, "Abba_-_Tiger")),
  );
  expect((await readEntries()).map((e) => e.apiId)).toEqual([1, 2]);
});

test("an unreadable usdbSource.json leaves the usual order", async () => {
  await doubled();
  await recordSource("{ broken");
  await state.forgetEntry(join(root, "Abba_-_Tiger"));
  expect((await readEntries()).map((e) => e.apiId)).toEqual([2, 7]);
});

test("forgetDuplicatesSkipsConflictingUsdbIds", async () => {
  await doubled();
  const path = await dataFile("downloaded.json");
  const before = await readFile(path, "utf8");
  const skipped = { folders: 0, removed: 0, skippedConflicts: 1 };
  expect(await handlers["library:forgetDuplicates"]()).toEqual(skipped);
  expect(
    await state.withDirectWriter(() => state.forgetDuplicates()),
  ).toEqual(skipped);
  expect(sent).toEqual([]);
  expect(await readFile(path, "utf8")).toBe(before);
});

test("conflictRowsAreMarked", async () => {
  type Issue = { code: string; conflictIds?: number[] };
  const marks = async () =>
    (await handlers["library:inspect"]()).issues
      .filter((i: Issue) => i.code === "duplicateEntry")
      .map((i: Issue) => i.conflictIds);
  await doubled();
  expect(await marks()).toEqual([[1, 7]]);
  await recordSource(JSON.stringify({ apiId: 7 }));
  expect(await marks()).toEqual([undefined]);
});

test("forgetDuplicatesSkipsAllMissingFolders", async () => {
  const gone = [lost(), { ...lost(), apiId: 8 }];
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([entry(), ...gone]),
  );
  await reloadDownloadedEntries();
  sent.length = 0;
  expect(await state.forgetDuplicates()).toEqual({ folders: 0, removed: 0, skippedConflicts: 0 });
  expect(
    await state.withDirectWriter(() => state.forgetDuplicates()),
  ).toEqual({ folders: 0, removed: 0, skippedConflicts: 0 });
  expect(sent).toEqual([]);
  expect((await readEntries()).map((e) => e.apiId)).toEqual([1, 2, 8]);
});

test("without any download folder the old default becomes the download root", async () => {
  // Before 1.9.0 an empty config downloaded into <cwd>/songs. Without a
  // root every download would now be refused as unreachable.
  await writeFile(await dataFile("config.json"), JSON.stringify({ browser: "edge" }));
  state.config = await Effect.runPromise(loadConfig);
  await state.normalizeConfig();
  const fallback = join(process.cwd(), "songs");
  expect(state.roots.map((r) => r.path)).toEqual([fallback]);
  expect(state.downloadRoot?.path).toBe(fallback);
  expect((await Effect.runPromise(loadConfig))?.downloadDir).toBe(fallback);

  // No config file at all: the same default.
  state.config = null;
  await state.normalizeConfig();
  expect(state.downloadRoot?.path).toBe(fallback);
});

test("main's dialogs follow the language the window shows, saved or not", async () => {
  const saved = state.config;
  try {
    state.config = { ...(saved as AppConfig), uiLanguage: "de" };
    expect(state.uiLanguage()).toBe("de");
    await handlers["ui:language"]("en");
    expect(state.uiLanguage()).toBe("en");
  } finally {
    state.config = saved;
    state.shownUiLanguage = null;
  }
});

test("fresh profile: the welcome is decided and stored as pending before the first window", async () => {
  const { loadStartConfig } = await import("./state.ts");
  await rm(await dataFile("config.json"));
  await rm(await dataFile("downloaded.json"));
  state.config = null;
  await loadStartConfig();
  expect(state.startScreen).toEqual({ kind: "welcome" });
  const stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
  expect(stored.welcomePending).toBe(true);
  // A second start (quit while the welcome was open) shows it again.
  state.startScreen = null;
  await loadStartConfig();
  // Read through a cast: TypeScript keeps the null from the line above.
  expect(state.startScreen as unknown).toEqual({ kind: "welcome" });
  const initial = await handlers["app:getInitialState"]();
  expect(initial.startScreen).toEqual({ kind: "welcome" });
});

test("existing profile without an entry for this version: no start screen", async () => {
  const { loadStartConfig } = await import("./state.ts");
  await loadStartConfig();
  // The test app reports version 0.0.0-test, older than every entry.
  expect(state.startScreen).toBeNull();
  const stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
  expect(stored.welcomePending).toBeUndefined();
});

test("onboarding:seen persists under the config lock and ends the start screen", async () => {
  state.startScreen = { kind: "welcome" };
  state.config = { ...state.config!, welcomePending: true };
  await handlers["onboarding:seen"]("welcome");
  expect(state.startScreen).toBeNull();
  let stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
  expect(stored.welcomePending).toBe(false);
  expect(stored.lastSeenVersion).toBe("0.0.0-test");
  expect(stored.downloadDir).toBe(root);
  expect(sent.some((m) => m.channel === "event:config")).toBe(true);

  state.startScreen = { kind: "whatsNew", version: "1.10.0" };
  await handlers["onboarding:seen"]("tour");
  // The tour does not close a start screen.
  expect(state.startScreen).toEqual({ kind: "whatsNew", version: "1.10.0" });
  stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
  expect(stored.tourDone).toBe(true);
});

test("settings:save cannot undo the onboarding fields", async () => {
  await handlers["onboarding:seen"]("welcome");
  await handlers["settings:save"]({
    ...state.config!,
    lastSeenVersion: "0.0.1",
    welcomePending: true,
    tourDone: true,
  });
  const stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
  expect(stored.welcomePending).toBe(false);
  expect(stored.lastSeenVersion).toBe("0.0.0-test");
  expect(stored.tourDone).toBeUndefined();
});

test("existing profile updating to a version with an entry: what's new, no pending welcome", async () => {
  const { loadStartConfig } = await import("./state.ts");
  const { app } = await import("electron");
  const original = app.getVersion;
  app.getVersion = () => "1.10.0";
  try {
    await loadStartConfig();
    expect(state.startScreen).toEqual({ kind: "whatsNew", version: "1.10.0" });
    const stored = JSON.parse(await readFile(await dataFile("config.json"), "utf8"));
    expect(stored.welcomePending).toBeUndefined();
  } finally {
    app.getVersion = original;
    state.startScreen = null;
  }
});

test("a malformed lastSeenVersion in config.json does not stop the start", async () => {
  const { loadStartConfig } = await import("./state.ts");
  const { app } = await import("electron");
  const original = app.getVersion;
  app.getVersion = () => "1.10.0";
  await writeFile(
    await dataFile("config.json"),
    JSON.stringify({ downloadDir: root, browser: "edge", lastSeenVersion: 42 }),
  );
  try {
    await loadStartConfig();
    expect(state.startScreen).toEqual({ kind: "whatsNew", version: "1.10.0" });
  } finally {
    app.getVersion = original;
    state.startScreen = null;
  }
});
