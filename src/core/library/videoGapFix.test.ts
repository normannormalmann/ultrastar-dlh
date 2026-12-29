import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listTrash } from "./trash.ts";
import { fixVideoGap } from "./videoGapFix.ts";

let root = "";
let songDir = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "videogap-fix-"));
  songDir = join(root, "Abba", "Tiger");
  await mkdir(songDir, { recursive: true });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const song = (gap: string, videoGap: string) =>
  `#ARTIST:Abba\r\n#TITLE:Tiger\r\n#BPM:300\r\n#GAP:${gap}\r\n#VIDEOGAP:${videoGap}\r\n#MP3:video.mp4\r\n#VIDEO:video.mp4\r\n: 0 4 12 Hi\r\nE\r\n`;

const songFile = () => join(songDir, "song.txt");
const now = () => new Date(1_700_000_000_000);

test("folds the offset in and puts the old text into the trash", async () => {
  const before = Buffer.from(song("1000", "2.5"));
  await writeFile(songFile(), before);
  await writeFile(join(songDir, "usdbSource.json"), "{}");

  expect(await fixVideoGap({ root, songDir, now })).toBe("fixed");

  const after = await readFile(songFile(), "utf8");
  expect(after).toContain("#GAP:3500\r\n");
  expect(after).toContain("#DLHVIDEOGAP:2.5\r\n");
  expect((await readdir(songDir)).sort()).toEqual(["song.txt", "usdbSource.json"]);
  expect(await readFile(join(songDir, "usdbSource.json"), "utf8")).toBe("{}");
  const [op] = await listTrash(root);
  expect(op?.reason).toBe("videoGapFix");
  expect(op?.song).toEqual({ artist: "Abba", title: "Tiger", relDir: "Abba/Tiger" });
  expect(op?.items.map((item) => item.from)).toEqual(["Abba/Tiger/song.txt"]);
  const stored = await readFile(join(root, ...(op?.items[0]?.stored ?? "").split("/")));
  expect(stored.equals(before)).toBe(true);
});

test("keeps a BOM and a Windows-1252 encoding", async () => {
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(song("1000", "1"))]);
  await writeFile(songFile(), bom);
  await fixVideoGap({ root, songDir, now });
  const withBom = await readFile(songFile());
  expect([...withBom.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(withBom.toString("utf8")).toContain("#GAP:2000\r\n");

  const latin = Buffer.from(song("1000", "1").replace("Tiger", "T\u00e4ger"), "latin1");
  await writeFile(songFile(), latin);
  await fixVideoGap({ root, songDir, now: () => new Date(1_700_000_001_000) });
  const expected = Buffer.from(
    song("2000", "1").replace("Tiger", "T\u00e4ger").replace("#VIDEOGAP:1", "#DLHVIDEOGAP:1"),
    "latin1",
  );
  expect((await readFile(songFile())).equals(expected)).toBe(true);
});

test("a song without a pending offset stays untouched", async () => {
  await writeFile(songFile(), song("1000", "0"));
  expect(await fixVideoGap({ root, songDir, now })).toBe("unchanged");
  expect(await listTrash(root)).toEqual([]);
});

test("an offset that would push GAP below 0 is refused and changes nothing", async () => {
  await writeFile(songFile(), song("1000", "-2"));
  await expect(fixVideoGap({ root, songDir, now })).rejects.toThrow("usdbVideoStartsLate");
  expect(await readFile(songFile(), "utf8")).toBe(song("1000", "-2"));
  expect(await readdir(songDir)).toEqual(["song.txt"]);
});

test("when the trash fails, the old text comes back and no copy is left", async () => {
  await writeFile(songFile(), song("1000", "2.5"));
  const trashFs = {
    rename: async () => {
      throw new Error("disk gone");
    },
  };

  await expect(fixVideoGap({ root, songDir, now, trashFs })).rejects.toThrow("disk gone");

  expect(await readFile(songFile(), "utf8")).toBe(song("1000", "2.5"));
  expect(await readdir(songDir)).toEqual(["song.txt"]);
  expect(await listTrash(root)).toEqual([]);
});

test("a missing song.txt is reported as unavailable", async () => {
  await expect(fixVideoGap({ root, songDir, now })).rejects.toThrow("usdbSongUnavailable");
});
