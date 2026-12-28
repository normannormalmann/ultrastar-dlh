import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
