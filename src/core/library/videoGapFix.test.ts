import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  rename as fsRename,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listTrash, placeBack, replaceWithCopy } from "./trash.ts";
import { fixVideoGap, restoreVideoGapFix } from "./videoGapFix.ts";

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

const fixOp = async () => {
  const op = (await listTrash(root)).find((o) => o.reason === "videoGapFix");
  if (!op) throw new Error("no videoGapFix op");
  return op;
};
const storedText = (stored: string) => readFile(join(root, ...stored.split("/")), "utf8");

test("restoring the fix brings the old bytes back and trashes the fixed text", async () => {
  const before = song("1000", "2.5");
  await writeFile(songFile(), before);
  await fixVideoGap({ root, songDir, now });
  const fixed = await readFile(songFile(), "utf8");
  const op = await fixOp();

  expect(await restoreVideoGapFix(root, op.id)).toEqual({ restored: 1, blocked: [] });

  expect(await readFile(songFile(), "utf8")).toBe(before);
  const left = await listTrash(root);
  expect(left.map((o) => o.reason)).toEqual(["videoGapFix"]);
  expect(left[0]?.id).not.toBe(op.id);
  expect(await storedText(left[0]?.items[0]?.stored ?? "")).toBe(fixed);
  expect(await readdir(songDir)).toEqual(["song.txt"]);
});

test("a user edit made after the fix is kept in the trash on restore", async () => {
  await writeFile(songFile(), song("1000", "2.5"));
  await fixVideoGap({ root, songDir, now });
  const op = await fixOp();
  await writeFile(songFile(), "edited by hand");

  await restoreVideoGapFix(root, op.id);

  expect(await readFile(songFile(), "utf8")).toBe(song("1000", "2.5"));
  const [kept] = await listTrash(root);
  expect(await storedText(kept?.items[0]?.stored ?? "")).toBe("edited by hand");
});

test("the folder is never without its song file during a restore (crash safety)", async () => {
  await writeFile(songFile(), song("1000", "2.5"));
  await fixVideoGap({ root, songDir, now });
  const op = await fixOp();
  const missing: string[] = [];
  const check = async (step: string) => {
    if (!(await readFile(songFile()).then(() => true, () => false))) missing.push(step);
  };
  const fs = {
    rename: async (from: string, to: string) => {
      await check("rename");
      await fsRename(from, to);
    },
    place: async (from: string, to: string) => {
      await check("place");
      await placeBack(from, to);
    },
    replace: async (from: string, to: string) => {
      await check("replace");
      await replaceWithCopy(from, to);
    },
  };

  expect(await restoreVideoGapFix(root, op.id, fs)).toEqual({ restored: 1, blocked: [] });

  expect(missing).toEqual([]);
  expect(await readFile(songFile(), "utf8")).toBe(song("1000", "2.5"));
});

test("a failed restore leaves the current song.txt in place", async () => {
  await writeFile(songFile(), song("1000", "2.5"));
  await fixVideoGap({ root, songDir, now });
  const fixed = await readFile(songFile(), "utf8");
  const op = await fixOp();
  const fs = {
    rename: async () => {},
    place: async () => {
      throw new Error("disk gone");
    },
    replace: async () => {
      throw new Error("disk gone");
    },
  };

  await expect(restoreVideoGapFix(root, op.id, fs)).rejects.toThrow("disk gone");

  expect(await readFile(songFile(), "utf8")).toBe(fixed);
  expect((await listTrash(root)).map((o) => o.id)).toEqual([op.id]);
});

test("a restore that fails after overwriting keeps the copy of the replaced text", async () => {
  await writeFile(songFile(), song("1000", "2.5"));
  await fixVideoGap({ root, songDir, now });
  const fixed = await readFile(songFile(), "utf8");
  const op = await fixOp();
  const fs = {
    rename: fsRename,
    replace: async (from: string, to: string) => {
      await replaceWithCopy(from, to);
      throw new Error("failed after the overwrite");
    },
  };

  await expect(restoreVideoGapFix(root, op.id, fs)).rejects.toThrow("failed after the overwrite");

  expect(await readFile(songFile(), "utf8")).toBe(song("1000", "2.5"));
  const kept: string[] = [];
  for (const o of await listTrash(root)) kept.push(await storedText(o.items[0]?.stored ?? ""));
  expect(kept).toContain(fixed);
});

test("a BOM in front of a Windows-1252 body is kept", async () => {
  const bytes = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(song("1000", "1").replace("Tiger", "T\u00e4ger"), "latin1"),
  ]);
  await writeFile(songFile(), bytes);

  await fixVideoGap({ root, songDir, now });

  const expected = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(
      song("2000", "1").replace("Tiger", "T\u00e4ger").replace("#VIDEOGAP:1", "#DLHVIDEOGAP:1"),
      "latin1",
    ),
  ]);
  expect((await readFile(songFile())).equals(expected)).toBe(true);
});

test("a song file by any name keeps its name, and the restore swaps it back (#56)", async () => {
  const named = join(songDir, "Abba - Tiger.txt");
  const before = Buffer.from(song("1000", "2.5"));
  await writeFile(named, before);

  expect(await fixVideoGap({ root, songDir, now })).toBe("fixed");
  expect(await readdir(songDir)).toEqual(["Abba - Tiger.txt"]);
  expect(await readFile(named, "utf8")).toContain("#GAP:3500\r\n");
  const [op] = await listTrash(root);
  expect(op?.items.map((item) => item.from)).toEqual(["Abba/Tiger/Abba - Tiger.txt"]);

  const result = await restoreVideoGapFix(root, op?.id ?? "");
  expect(result.blocked).toEqual([]);
  expect(await readdir(songDir)).toEqual(["Abba - Tiger.txt"]);
  expect((await readFile(named)).equals(before)).toBe(true);
});

test("a folder with two song files is unavailable (#56)", async () => {
  await writeFile(join(songDir, "One.txt"), song("1000", "2.5"));
  await writeFile(join(songDir, "Two.txt"), song("1000", "2.5"));
  await expect(fixVideoGap({ root, songDir, now })).rejects.toThrow("usdbSongUnavailable");
});
