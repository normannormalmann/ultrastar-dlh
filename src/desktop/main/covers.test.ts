import { afterAll, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

mock.module("electron", () => ({
  app: { getVersion: () => "0.0.0-test", getPath: () => "C:\\tmp-test" },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => "" },
  BrowserWindow: { getAllWindows: () => [] },
}));

const { selectEvictions, createCovers, verifiedCoverFolder } = await import(
  "./covers.ts"
);

const temp: string[] = [];
afterAll(async () => {
  for (const dir of temp) await rm(dir, { recursive: true, force: true });
});

/** A covers instance on a temp dir; `fetched` records the network calls. */
const setup = async (
  extra: Partial<Parameters<typeof createCovers>[0]> = {},
) => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "ultrastar-covers-")));
  temp.push(base);
  const library = join(base, "lib");
  const song = join(library, "Song");
  await mkdir(song, { recursive: true });
  const fetched: number[] = [];
  const covers = createCovers({
    cacheDir: () => join(base, "cache"),
    fetchCover: async (apiId) => {
      fetched.push(apiId);
      return new TextEncoder().encode("net");
    },
    songFolder: (songDir) => verifiedCoverFolder([library], songDir),
    ...extra,
  });
  return { base, library, song, covers, fetched };
};

const dataUrl = (text: string) =>
  `data:image/jpeg;base64,${Buffer.from(text).toString("base64")}`;

test("coverPrefersLocalFile", async () => {
  const { song, covers, fetched } = await setup();
  await writeFile(join(song, "cover.jpg"), "local");
  expect(await covers.get(1, song)).toBe(dataUrl("local"));
  expect(await covers.getLocal(song)).toBe(dataUrl("local"));
  expect(fetched).toEqual([]);
});

test("an invalid or missing song folder falls back to the USDB cover", async () => {
  const { base, library, song, covers, fetched } = await setup();
  const outside = join(base, "outside");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "cover.jpg"), "secret");
  expect(await covers.get(1, outside)).toBe(dataUrl("net"));
  expect(await covers.get(2, join(library, "missing"))).toBe(dataUrl("net"));
  expect(await covers.get(3, song)).toBe(dataUrl("net"));
  expect(await covers.getLocal(outside)).toBeNull();
  expect(fetched).toEqual([1, 2, 3]);
});

test("coverFetchesAtMostFourAtOnce", async () => {
  let running = 0;
  let peak = 0;
  const { covers } = await setup({
    fetchCover: async (apiId) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      if (apiId === 2) throw new Error("offline");
      return new TextEncoder().encode("net");
    },
  });
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) => covers.get(i + 1)),
  );
  expect(peak).toBe(4);
  // A failed fetch frees its slot: everything after it still arrives.
  expect(results.filter((r) => r === null)).toHaveLength(1);
});

test("diskLimitRunsAtMostOncePerMinute", async () => {
  let time = 1_000_000;
  let runs = 0;
  const { covers } = await setup({
    now: () => time,
    enforceLimit: async () => {
      runs++;
    },
  });
  await covers.get(1);
  await covers.get(2);
  time += 59_999;
  await covers.get(3);
  expect(runs).toBe(1);
  time += 1;
  await covers.get(4);
  expect(runs).toBe(2);
});

test("returns empty list when under the limit", () => {
  const files = [
    { path: "a.jpg", size: 100, mtimeMs: 1 },
    { path: "b.jpg", size: 100, mtimeMs: 2 },
  ];
  expect(selectEvictions(files, 1000)).toEqual([]);
});

test("evicts oldest files first until under the limit", () => {
  const files = [
    { path: "old.jpg", size: 400, mtimeMs: 1 },
    { path: "mid.jpg", size: 400, mtimeMs: 2 },
    { path: "new.jpg", size: 400, mtimeMs: 3 },
  ];
  // total 1200, limit 800 → oldest (old.jpg) gets evicted
  expect(selectEvictions(files, 800)).toEqual(["old.jpg"]);
});

test("evicts multiple when one is not enough", () => {
  const files = [
    { path: "a.jpg", size: 500, mtimeMs: 1 },
    { path: "b.jpg", size: 500, mtimeMs: 2 },
    { path: "c.jpg", size: 500, mtimeMs: 3 },
  ];
  expect(selectEvictions(files, 600)).toEqual(["a.jpg", "b.jpg"]);
});
