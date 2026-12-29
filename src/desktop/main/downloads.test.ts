import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { resolveEntries } from "../../core/library/migrateEntries.ts";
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
const { processQueue, downloadSingle, setDownloadGuard } = await import("./downloads.ts");
const { handlers } = await import("./ipc.ts");

const previous = {
  root: process.env.ULTRASTAR_DATA_ROOT,
  name: process.env.ULTRASTAR_APP_NAME,
};

const song = (apiId: number, title: string) => ({
  apiId,
  artist: "Abba",
  title,
  languages: [],
});

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "main-downloads-"));
  process.env.ULTRASTAR_DATA_ROOT = join(base, "data");
  process.env.ULTRASTAR_APP_NAME = "main-downloads-test";
  await Effect.runPromise(getCacheDir());
});

// The state is a singleton shared with other test files: leave it empty.
const reset = (): void => {
  state.cookie = "";
  state.config = null;
  state.queue = [];
  state.queueRunning = false;
  state.activeDownloads = [];
  state.setLibrary(new Set(), []);
  sent.length = 0;
};

beforeEach(reset);

afterAll(async () => {
  await state.flushQueue();
  reset();
  if (previous.root === undefined) delete process.env.ULTRASTAR_DATA_ROOT;
  else process.env.ULTRASTAR_DATA_ROOT = previous.root;
  if (previous.name === undefined) delete process.env.ULTRASTAR_APP_NAME;
  else process.env.ULTRASTAR_APP_NAME = previous.name;
  await rm(base, { recursive: true, force: true });
});

const configure = (path = join(base, "library")): void => {
  state.config = {
    downloadDir: path,
    browser: "edge",
    libraryRoots: [{ id: "r1", path }],
    downloadRootId: "r1",
  };
};

/** One queued song, marked as running: a started queue makes no network call. */
const queueOneSong = (): void => {
  state.cookie = "c";
  state.queue = [song(1, "Tiger")];
  state.activeDownloads = [
    { ...song(1, "Tiger"), progress: 0, status: "downloading" },
  ];
};

const isDir = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

const channels = (): string[] => sent.map((e) => e.channel);

/** Refused: the error, and the queue (marked running meanwhile) stops again. */
const expectRefused = (): void => {
  const errors = sent.filter((e) => e.channel === "event:error");
  expect(errors.map((e) => e.payload)).toMatchObject([
    { code: "downloadRootOffline" },
  ]);
  expect(channels()).not.toContain("event:queueChanged");
  expect(state.queueRunning).toBe(false);
};

test("queueRefusesWhenDownloadRootOffline: the parent is gone too", async () => {
  const path = join(base, "no-such-drive", "library");
  configure(path);
  state.onlineRoots = new Set(["r1"]); // a stale cache must not count
  queueOneSong();

  await processQueue();

  expectRefused();
  expect(state.queue).toHaveLength(1);
  expect(await isDir(path)).toBe(false);
});

test("the queue refuses without a configured download root", async () => {
  queueOneSong();

  await processQueue();

  expectRefused();
});

test("a missing download folder under an existing parent is created and the queue starts", async () => {
  const path = join(base, "freshly-chosen");
  configure(path);
  queueOneSong();

  await processQueue();

  expect(await isDir(path)).toBe(true);
  expect(channels()).toContain("event:queueChanged");
  expect(channels()).not.toContain("event:error");
});

test("the queue starts while onlineRoots is empty but the folder exists", async () => {
  const path = join(base, "library");
  await mkdir(path, { recursive: true });
  configure(path);
  queueOneSong();
  expect(state.onlineRoots.size).toBe(0);

  await processQueue();

  expect(channels()).toContain("event:queueChanged");
  expect(channels()).not.toContain("event:error");
  // So the new entry is not stored as offline.
  expect(state.onlineRoots.has("r1")).toBe(true);
});

test("download:single is refused when the download root is gone", async () => {
  configure(join(base, "no-such-drive", "library"));
  state.cookie = "c";

  await handlers["download:single"](song(1, "Tiger"));
  await new Promise((r) => setTimeout(r, 50));

  expect(channels()).toEqual(["event:error"]);
  expect(sent[0]?.payload).toMatchObject({ code: "downloadRootOffline" });
});

test("addToQueueReportsSkippedExisting", async () => {
  configure();
  const roots = state.roots;
  const online = new Set(["r1"]);
  state.setLibrary(
    online,
    resolveEntries(
      [
        {
          apiId: 1,
          artist: "Abba",
          title: "Tiger",
          dirName: "Abba_-_Tiger",
          songDir: join(base, "library", "Abba_-_Tiger"),
          rootId: "r1",
          relDir: "Abba_-_Tiger",
          downloadedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      roots,
      online,
    ),
  );
  state.queue = [song(2, "Waterloo")];

  const result = await handlers["queue:add"]([
    song(1, "Tiger"),
    song(1, "Tiger"),
    song(2, "Waterloo"),
    song(3, "Fernando"),
  ]);

  expect(result).toEqual({ added: 1, skippedExisting: 1 });
  expect(state.queue.map((s) => s.apiId)).toEqual([2, 3]);
});

/** A real library load, held at the reachability check of its root. */
const slowLoad = async (): Promise<{
  loading: Promise<void>;
  open: () => void;
}> => {
  const path = join(base, "library");
  await mkdir(join(path, "Abba_-_Tiger"), { recursive: true });
  configure(path);
  await writeFile(
    await Effect.runPromise(resolveDataFilePath("downloaded.json")),
    JSON.stringify([
      {
        apiId: 1,
        artist: "Abba",
        title: "Tiger",
        dirName: "Abba_-_Tiger",
        songDir: join(path, "Abba_-_Tiger"),
        rootId: "r1",
        relDir: "Abba_-_Tiger",
        downloadedAt: "2026-01-01T00:00:00.000Z",
      },
    ]),
  );
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const loading = reloadDownloadedEntries(undefined, {
    isOnline: async () => {
      await gate;
      return true;
    },
  });
  return { loading, open };
};

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

test("a queue start waits for the library load and skips what it provides", async () => {
  const { loading, open } = await slowLoad();
  // Marked as running: should the queue not wait, no network call follows.
  queueOneSong();

  const run = processQueue();
  await tick();
  expect(state.queueRunning).toBe(true);
  expect(state.queue).toHaveLength(1);

  open();
  await Promise.all([loading, run]);

  expect(state.queue).toEqual([]);
  expect(state.queueRunning).toBe(false);
});

test("download:single waits for the library load", async () => {
  const { loading, open } = await slowLoad();
  queueOneSong();
  let done = false;

  const run = downloadSingle(song(1, "Tiger")).then(() => {
    done = true;
  });
  await tick();
  expect(done).toBe(false);

  open();
  await Promise.all([loading, run]);
  expect(done).toBe(true);
});

const tigerEntry = (songDir: string, apiId = 1) => ({
  apiId,
  artist: "Abba",
  title: "Tiger",
  dirName: "Abba_-_Tiger",
  songDir,
  rootId: "r1",
  relDir: "Abba_-_Tiger",
  downloadedAt: "2026-01-01T00:00:00.000Z",
});

test("library:redownload queues downloaded songs again and counts what it skips", async () => {
  configure();
  const online = new Set(["r1"]);
  const tiger = join(base, "library", "Abba_-_Tiger");
  const own = join(base, "library", "Own_-_Song");
  const queued = join(base, "library", "Abba_-_Waterloo");
  state.setLibrary(
    online,
    resolveEntries(
      [
        tigerEntry(tiger),
        { ...tigerEntry(own, 0), title: "Own", dirName: "Own_-_Song", relDir: "Own_-_Song" },
        { ...tigerEntry(queued, 2), title: "Waterloo", dirName: "Abba_-_Waterloo", relDir: "Abba_-_Waterloo" },
      ],
      state.roots,
      online,
    ),
  );
  state.queue = [song(2, "Waterloo")];

  const result = await handlers["library:redownload"]([
    tiger,
    own,
    queued,
    join(base, "library", "Unknown"),
  ]);

  expect(result).toEqual({ added: 1, skippedExisting: 1, notFound: 2 });
  // The queued copy is marked too: unmarked, the queue would drop it as
  // already downloaded and the audio would never come back.
  expect(state.queue).toEqual([
    { ...song(2, "Waterloo"), redownload: true },
    { ...song(1, "Tiger"), redownload: true },
  ]);
});

test("a redownload stays queued although the library has the song", async () => {
  configure();
  const online = new Set(["r1"]);
  state.setLibrary(
    online,
    resolveEntries(
      [tigerEntry(join(base, "library", "Abba_-_Tiger"))],
      state.roots,
      online,
    ),
  );
  queueOneSong();
  state.queue = [{ ...song(1, "Tiger"), redownload: true }];

  await processQueue();

  expect(state.queue).toHaveLength(1);
});

test("a single download re-checks the USDB run right before it starts", async () => {
  const path = join(base, "library");
  await mkdir(path, { recursive: true });
  configure(path);
  state.cookie = "c";
  // The run starts while the download still waits for the library.
  const previous = setDownloadGuard(() => "usdbUpdatesRunning");
  try {
    expect(await downloadSingle(song(7, "Fernando"))).toBe(false);
  } finally {
    setDownloadGuard(previous);
  }
  expect(state.activeDownloads).toEqual([]);
  expect(sent.filter((e) => e.channel === "event:error").map((e) => e.payload)).toMatchObject([
    { code: "usdbUpdatesRunning" },
  ]);
});
