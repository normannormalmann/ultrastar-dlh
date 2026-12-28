import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { resolveEntries } from "../../core/library/migrateEntries.ts";
import { getCacheDir } from "../../core/storage/paths.ts";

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

const { state } = await import("./state.ts");
const { processQueue } = await import("./downloads.ts");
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

const configure = (): void => {
  state.config = {
    downloadDir: join(base, "library"),
    browser: "edge",
    libraryRoots: [{ id: "r1", path: join(base, "library") }],
    downloadRootId: "r1",
  };
};

test("queueRefusesWhenDownloadRootOffline", async () => {
  configure();
  state.cookie = "c";
  state.queue = [song(1, "Tiger")];
  // Marked as running: if the queue did start, no network call would follow.
  state.activeDownloads = [
    { ...song(1, "Tiger"), progress: 0, status: "downloading" },
  ];

  await processQueue();

  expect(sent.map((e) => e.channel)).toEqual(["event:error"]);
  expect(sent[0]?.payload).toMatchObject({ code: "downloadRootOffline" });
  expect(state.queue).toHaveLength(1);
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
