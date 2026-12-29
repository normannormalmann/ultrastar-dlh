import { afterAll, afterEach, beforeEach, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";

// The network calls are replaced. mock.module leaks across test files in
// bun, so the real modules are copied first and put back afterwards.
const paths = {
  links: "../api/usdb/youtube.ts",
  cover: "../api/usdb/cover.ts",
  lyrics: "../api/usdb/lyrics.ts",
  video: "../api/youtube/download.ts",
};
const real = {
  links: { ...(await import("../api/usdb/youtube.ts")) },
  cover: { ...(await import("../api/usdb/cover.ts")) },
  lyrics: { ...(await import("../api/usdb/lyrics.ts")) },
  video: { ...(await import("../api/youtube/download.ts")) },
};

let videoFails = false;
let linkVideoGap: string | undefined;
let lyricsGap = "1000";

mock.module(paths.links, () => ({
  ...real.links,
  getYoutubeLinksById: () =>
    Effect.succeed([
      linkVideoGap === undefined
        ? { link: "https://youtu.be/abc" }
        : { link: "https://youtu.be/abc", videoGap: linkVideoGap },
    ]),
}));
mock.module(paths.cover, () => ({
  ...real.cover,
  downloadCoverById: () => Effect.succeed(new Uint8Array([1])),
}));
mock.module(paths.lyrics, () => ({
  ...real.lyrics,
  getLyricsById: (id: number) =>
    Effect.succeed({
      headers: { artist: "Abba", title: "Tiger", bpm: "300", gap: lyricsGap },
      metadata: {},
      lyrics: `: 0 1 1 new${id}`,
    }),
}));
mock.module(paths.video, () => ({
  ...real.video,
  downloadYoutubeVideoWithProgress: (_link: string, path: string) =>
    Effect.tryPromise({
      try: async () => {
        if (videoFails) throw new Error("video failed");
        await writeFile(path, "video");
      },
      catch: (e) => e as Error,
    }),
}));

const { downloadSong } = await import("./downloadSong.ts");

afterAll(() => {
  mock.module(paths.links, () => real.links);
  mock.module(paths.cover, () => real.cover);
  mock.module(paths.lyrics, () => real.lyrics);
  mock.module(paths.video, () => real.video);
});

let base = "";
beforeEach(async () => {
  videoFails = false;
  linkVideoGap = undefined;
  lyricsGap = "1000";
  base = await mkdtemp(join(tmpdir(), "download-song-"));
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const download = (apiId = 1) =>
  Effect.runPromise(
    downloadSong({
      song: { apiId, artist: "Abba", title: "Tiger", languages: [] },
      cookie: "c",
      baseDir: base,
    }),
  );

test("downloadSongNeverWritesIntoExistingFolder", async () => {
  const old = join(base, "Abba_-_Tiger");
  await mkdir(old);
  await writeFile(join(old, "song.txt"), "hand-corrected");

  const result = await download();

  expect(result.dirName).toBe("Abba_-_Tiger (2)");
  expect(result.songDir).toBe(join(base, "Abba_-_Tiger (2)"));
  expect(await readFile(join(old, "song.txt"), "utf8")).toBe("hand-corrected");
  expect(await readdir(old)).toEqual(["song.txt"]);
  expect(await readFile(join(result.songDir, "song.txt"), "utf8")).toContain(
    "new1",
  );
});

test("an existing empty folder is not used either", async () => {
  await mkdir(join(base, "Abba_-_Tiger"));

  expect((await download()).dirName).toBe("Abba_-_Tiger (2)");
  expect(await readdir(join(base, "Abba_-_Tiger"))).toEqual([]);
});

test("twoVersionsInOneBatchGetTwoFolders", async () => {
  const [a, b] = await Promise.all([download(1), download(2)]);

  expect([a.dirName, b.dirName].sort()).toEqual([
    "Abba_-_Tiger",
    "Abba_-_Tiger (2)",
  ]);
  expect(await readFile(join(a.songDir, "song.txt"), "utf8")).toContain("new1");
  expect(await readFile(join(b.songDir, "song.txt"), "utf8")).toContain("new2");
});

test("a failed download removes its own folder, so a retry gets the plain name", async () => {
  videoFails = true;
  await expect(download()).rejects.toThrow("video failed");
  expect(await readdir(base)).toEqual([]);

  videoFails = false;
  expect((await download()).dirName).toBe("Abba_-_Tiger");
});

test("a failed download into a (2) claim leaves the existing folder untouched", async () => {
  const old = join(base, "Abba_-_Tiger");
  await mkdir(old);
  const bytes = Buffer.from("hand-corrected\r\n\u00e4");
  await writeFile(join(old, "song.txt"), bytes);
  videoFails = true;

  await expect(download()).rejects.toThrow("video failed");

  expect(await readdir(base)).toEqual(["Abba_-_Tiger"]);
  expect(await readdir(old)).toEqual(["song.txt"]);
  expect((await readFile(join(old, "song.txt"))).equals(bytes)).toBe(true);
});

test("a finished download leaves no marker; an interrupted one's folder is reused", async () => {
  const left = join(base, "Abba_-_Tiger");
  await mkdir(left);
  await writeFile(join(left, ".download-incomplete"), "");
  await writeFile(join(left, "video.mp4.part"), "half");

  const result = await download();

  expect(result.songDir).toBe(left);
  expect((await readdir(left)).sort()).toEqual(
    ["cover.jpg", "song.txt", "usdbSource.json", "video.mp4"].sort(),
  );
});

const songText = (dir: string) => readFile(join(dir, "song.txt"), "utf8");

test("the link's video offset is folded into GAP and marked", async () => {
  linkVideoGap = "2.5";

  const text = await songText((await download()).songDir);

  expect(text).toContain("#GAP:3500\n");
  expect(text).toContain("#DLHVIDEOGAP:2.5\n");
  expect(text).not.toContain("#VIDEOGAP:");
});

test("a comma offset is folded in as well", async () => {
  linkVideoGap = "1,5";

  const text = await songText((await download()).songDir);

  expect(text).toContain("#GAP:2500\n");
  expect(text).toContain("#DLHVIDEOGAP:1,5\n");
});

test("a video that starts later than the singing keeps the plain #VIDEOGAP", async () => {
  linkVideoGap = "-2";

  const text = await songText((await download()).songDir);

  expect(text).toContain("#GAP:1000\n");
  expect(text).toContain("#VIDEOGAP:-2\n");
  expect(text).not.toContain("DLHVIDEOGAP");
});

test("an offset that cannot be folded in keeps the plain #VIDEOGAP", async () => {
  linkVideoGap = "3";
  lyricsGap = "9800.50";

  const text = await songText((await download()).songDir);

  expect(text).toContain("#GAP:9800.50\n");
  expect(text).toContain("#VIDEOGAP:3\n");
});

test("without an offset the text stays as before", async () => {
  const text = await songText((await download()).songDir);

  expect(text).toContain("#GAP:1000\n");
  expect(text).not.toContain("VIDEOGAP");
});
