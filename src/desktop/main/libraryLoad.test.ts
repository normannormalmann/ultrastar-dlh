import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import type { AppConfig } from "../../core/storage/config.ts";
import type { DownloadedEntry } from "../../core/storage/downloaded.ts";
import { getCacheDir, resolveDataFilePath } from "../../core/storage/paths.ts";
import {
  type MigrateFs,
  nodeMigrateFs,
} from "../../core/library/migrateEntries.ts";
import { loadLibrary } from "./libraryLoad.ts";

/** A MigrateFs that holds every call until open() is called. */
const gatedFs = (): { fs: MigrateFs; reached: Promise<void>; open: () => void } => {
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
  return {
    fs: {
      readText: async (path) => {
        await wait();
        return nodeMigrateFs.readText(path);
      },
      listTxt: async (dir) => {
        await wait();
        return nodeMigrateFs.listTxt(dir);
      },
    },
    reached,
    open,
  };
};

const previous = {
  root: process.env.ULTRASTAR_DATA_ROOT,
  name: process.env.ULTRASTAR_APP_NAME,
};
let base = "";

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "library-load-"));
  process.env.ULTRASTAR_DATA_ROOT = join(base, "data");
  process.env.ULTRASTAR_APP_NAME = "library-load-test";
});

afterAll(async () => {
  if (previous.root === undefined) delete process.env.ULTRASTAR_DATA_ROOT;
  else process.env.ULTRASTAR_DATA_ROOT = previous.root;
  if (previous.name === undefined) delete process.env.ULTRASTAR_APP_NAME;
  else process.env.ULTRASTAR_APP_NAME = previous.name;
  await rm(base, { recursive: true, force: true });
});

beforeEach(async () => {
  await rm(await Effect.runPromise(getCacheDir()), {
    recursive: true,
    force: true,
  });
  await Effect.runPromise(getCacheDir());
});

const dataFile = (name: string): Promise<string> =>
  Effect.runPromise(resolveDataFilePath(name));

const writeEntries = async (entries: DownloadedEntry[]): Promise<string> => {
  const text = JSON.stringify(entries, null, 2);
  await writeFile(await dataFile("downloaded.json"), text);
  return text;
};

const readEntries = async (): Promise<DownloadedEntry[]> =>
  JSON.parse(await readFile(await dataFile("downloaded.json"), "utf8"));

const entry = (over: Partial<DownloadedEntry> = {}): DownloadedEntry => ({
  apiId: 1,
  artist: "Abba",
  title: "Tiger",
  dirName: "Abba - Tiger",
  songDir: "J:\\Nowhere\\Abba - Tiger",
  downloadedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

/** A library root on disk with one song folder below it. */
const libraryWithSong = async (name: string): Promise<string> => {
  const root = join(base, name);
  await mkdir(join(root, "Abba - Tiger"), { recursive: true });
  await writeFile(
    join(root, "Abba - Tiger", "song.txt"),
    "#ARTIST:Abba\n#TITLE:Tiger\nE\n",
  );
  return root;
};

const config = (downloadDir: string): AppConfig => ({
  downloadDir,
  browser: "edge",
});

const NOW = () => new Date(2026, 11, 28, 14, 5);

test("first load migrates once: backup before the write, log, saved config", async () => {
  const root = await libraryWithSong("lib-first");
  const original = await writeEntries([
    entry({ songDir: join(root, "Abba - Tiger") }),
    entry({ apiId: 2, songDir: "J:\\Nowhere\\Lost - Song", dirName: "Lost - Song" }),
  ]);
  const logDir = join(base, "logs-first");
  const progress: ({ current: number; total: number } | null)[] = [];

  const loaded = await loadLibrary(config(root), {
    logDir,
    now: NOW,
    onProgress: (p) => progress.push(p),
  });

  // Config: one root, saved to disk.
  expect(loaded.config?.libraryRoots?.length).toBe(1);
  const rootId = loaded.config?.libraryRoots?.[0]?.id;
  const savedConfig = JSON.parse(
    await readFile(await dataFile("config.json"), "utf8"),
  ) as AppConfig;
  expect(savedConfig.libraryRoots?.[0]?.id).toBe(rootId);
  expect(savedConfig.downloadRootId).toBe(rootId);

  // Backup holds the bytes from before the migration.
  expect(
    await readFile(`${await dataFile("downloaded.json")}.before-1.9.0`, "utf8"),
  ).toBe(original);

  // Migrated file: the found entry has its root, the lost one is kept as is.
  const stored = await readEntries();
  expect(stored).toHaveLength(2);
  expect(stored[0]?.rootId).toBe(rootId);
  expect(stored[0]?.relDir).toBe("Abba - Tiger");
  expect(stored[1]?.rootId).toBeUndefined();
  expect(stored[1]?.songDir).toBe("J:\\Nowhere\\Lost - Song");

  // Resolved entries: the lost one is missing, the other one online.
  expect(loaded.online.has(rootId ?? "")).toBe(true);
  expect(loaded.entries[0]?.missing).toBeUndefined();
  expect(loaded.entries[0]?.offline).toBeUndefined();
  expect(loaded.entries[1]?.missing).toBe(true);

  expect(loaded.migration?.wrote).toBe(true);
  expect(loaded.migration?.report.assigned).toBe(1);
  expect(loaded.migration?.report.notFound).toBe(1);
  expect(progress.at(-1)).toEqual({ current: 2, total: 2 });

  const logs = await readdir(logDir);
  expect(logs).toEqual(["library-migration-2026-12-28.log"]);
  const log = await readFile(join(logDir, logs[0] ?? ""), "utf8");
  expect(log).toContain("assigned 1");
  expect(log).toContain("not found 1");
  expect(log).toContain("J:\\Nowhere\\Lost - Song");
});

test("a second load writes nothing and keeps the first backup", async () => {
  const root = await libraryWithSong("lib-second");
  const original = await writeEntries([
    entry({ songDir: join(root, "Abba - Tiger") }),
  ]);
  const first = await loadLibrary(config(root), {
    logDir: join(base, "logs-second"),
    now: NOW,
  });
  const afterFirst = await readFile(await dataFile("downloaded.json"), "utf8");

  const second = await loadLibrary(first.config, {
    logDir: join(base, "logs-second"),
    now: NOW,
  });
  expect(second.migration).toBeNull();
  expect(second.config).toEqual(first.config);
  expect(await readFile(await dataFile("downloaded.json"), "utf8")).toBe(
    afterFirst,
  );
  expect(
    await readFile(`${await dataFile("downloaded.json")}.before-1.9.0`, "utf8"),
  ).toBe(original);
});

test("nothing found: no write, no backup, file unchanged", async () => {
  const root = await libraryWithSong("lib-none");
  const original = await writeEntries([
    entry({ songDir: "J:\\Nowhere\\Other - Song", dirName: "Other - Song" }),
  ]);
  const loaded = await loadLibrary(config(root), {
    logDir: join(base, "logs-none"),
    now: NOW,
  });
  expect(loaded.migration?.wrote).toBe(false);
  expect(await readFile(await dataFile("downloaded.json"), "utf8")).toBe(
    original,
  );
  await expect(
    readFile(`${await dataFile("downloaded.json")}.before-1.9.0`),
  ).rejects.toThrow();
});

test("a second load that only finds nothing again writes no log", async () => {
  const root = await libraryWithSong("lib-rerun");
  await writeEntries([
    entry({ songDir: join(root, "Abba - Tiger") }),
    entry({ apiId: 2, songDir: "J:\\Nowhere\\Lost - Song", dirName: "Lost - Song" }),
  ]);
  const firstLogs = join(base, "logs-rerun-first");
  const first = await loadLibrary(config(root), { logDir: firstLogs, now: NOW });
  expect(await readdir(firstLogs)).toHaveLength(1);

  const secondLogs = join(base, "logs-rerun-second");
  const second = await loadLibrary(first.config, {
    logDir: secondLogs,
    now: NOW,
  });
  // The lost entry still lacks a root, so the migration ran, but changed nothing.
  expect(second.migration?.wrote).toBe(false);
  expect(second.migration?.report.notFound).toBe(1);
  await expect(readdir(secondLogs)).rejects.toThrow();
});

test("an unplugged root keeps its entries, offline", async () => {
  const root = join(base, "unplugged-drive");
  await writeEntries([entry({ songDir: join(root, "Abba - Tiger") })]);
  const loaded = await loadLibrary(config(root), {
    logDir: join(base, "logs-offline"),
    now: NOW,
  });
  expect(loaded.online.size).toBe(0);
  expect(loaded.entries).toHaveLength(1);
  expect(loaded.entries[0]?.offline).toBe(true);
  expect(loaded.entries[0]?.missing).toBeUndefined();
  expect((await readEntries())[0]?.rootId).toBe(
    loaded.config?.libraryRoots?.[0]?.id,
  );
});

test("without a config nothing is migrated or written", async () => {
  const original = await writeEntries([entry()]);
  const loaded = await loadLibrary(null, {
    logDir: join(base, "logs-null"),
    now: NOW,
  });
  expect(loaded.config).toBeNull();
  expect(loaded.roots).toEqual([]);
  expect(loaded.migration).toBeNull();
  expect(loaded.entries[0]?.missing).toBe(true);
  expect(await readFile(await dataFile("downloaded.json"), "utf8")).toBe(
    original,
  );
});

test("an unreadable downloaded.json fails the load and writes nothing", async () => {
  const root = await libraryWithSong("lib-broken");
  await writeFile(await dataFile("downloaded.json"), "{ not json");
  await expect(
    loadLibrary(config(root), { logDir: join(base, "logs-broken"), now: NOW }),
  ).rejects.toThrow();
  expect(await readFile(await dataFile("downloaded.json"), "utf8")).toBe(
    "{ not json",
  );
});

test("a writer that changes the file during the migration keeps its changes", async () => {
  const root = await libraryWithSong("lib-concurrent");
  await writeEntries([entry({ songDir: "J:\\Old\\Abba - Tiger" })]);
  const gated = gatedFs();
  const loading = loadLibrary(config(root), {
    logDir: join(base, "logs-concurrent"),
    now: NOW,
    migrateFs: gated.fs,
  });
  await gated.reached;
  // Meanwhile an import adds an entry and a genre run tags the old one.
  const onDisk = await readEntries();
  await writeEntries([
    { ...(onDisk[0] as DownloadedEntry), genre: "Pop" },
    entry({ apiId: 7, songDir: join(root, "Imported"), dirName: "Imported" }),
  ]);
  gated.open();
  const loaded = await loading;

  const stored = await readEntries();
  expect(stored.map((e) => e.apiId)).toEqual([1, 7]);
  expect(stored[0]?.genre).toBe("Pop");
  expect(stored[0]?.rootId).toBe(loaded.config?.libraryRoots?.[0]?.id);
  expect(stored[0]?.relDir).toBe("Abba - Tiger");
  // Not migrated by this run (it was not in the snapshot): next load does.
  expect(stored[1]?.rootId).toBeUndefined();
  expect(loaded.entries.map((e) => e.apiId)).toEqual([1, 7]);
});
