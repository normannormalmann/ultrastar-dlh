import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decideFolderChoice,
  isInsideDir,
  moveFolderContents,
} from "./folderChoice.ts";

const INSTALL = "C:\\Users\\erika\\AppData\\Local\\Programs\\ultrastar";
const MUSIC = "C:\\Users\\erika\\Music\\UltraStar";

describe("isInsideDir", () => {
  test("the folder itself and everything below it is inside", () => {
    expect(isInsideDir(INSTALL, INSTALL, "win32")).toBe(true);
    expect(isInsideDir(INSTALL, `${INSTALL}\\songs`, "win32")).toBe(true);
    expect(isInsideDir(INSTALL, `${INSTALL}\\songs\\a\\b`, "win32")).toBe(true);
  });
  test("Windows paths compare without regard to case", () => {
    expect(
      isInsideDir(INSTALL, `${INSTALL.toUpperCase()}\\SONGS`, "win32"),
    ).toBe(true);
  });
  test("a sibling with the same prefix, a parent and another drive are outside", () => {
    expect(isInsideDir(INSTALL, `${INSTALL}-songs`, "win32")).toBe(false);
    expect(isInsideDir(INSTALL, "C:\\Users\\erika", "win32")).toBe(false);
    expect(isInsideDir(INSTALL, "J:\\songs", "win32")).toBe(false);
  });
});

describe("decideFolderChoice", () => {
  test("a configured folder outside the install folder needs no answer", () => {
    expect(
      decideFolderChoice({
        config: { downloadDir: "J:\\songs", libraryRoots: [{ id: "a", path: "J:\\songs" }] },
        installDir: INSTALL,
        suggested: MUSIC,
        platform: "win32",
      }),
    ).toBeNull();
  });

  test("a fresh profile has to confirm its folder", () => {
    expect(
      decideFolderChoice({
        config: { downloadDir: "", libraryChoicePending: true },
        installDir: INSTALL,
        suggested: MUSIC,
        platform: "win32",
      }),
    ).toEqual({ reason: "firstStart", suggested: MUSIC, current: null });
  });

  test("a library folder in the install folder has to move, whoever chose it", () => {
    const songs = `${INSTALL}\\songs`;
    expect(
      decideFolderChoice({
        config: {
          downloadDir: "J:\\songs",
          libraryRoots: [
            { id: "a", path: "J:\\songs" },
            { id: "b", path: songs },
          ],
        },
        installDir: INSTALL,
        suggested: MUSIC,
        platform: "win32",
      }),
    ).toEqual({ reason: "insideInstall", suggested: MUSIC, current: songs });
  });

  test("a config from before the root list is judged by its downloadDir", () => {
    const songs = `${INSTALL}\\songs`;
    expect(
      decideFolderChoice({
        config: { downloadDir: songs },
        installDir: INSTALL,
        suggested: MUSIC,
        platform: "win32",
      })?.reason,
    ).toBe("insideInstall");
  });

  test("an unpackaged run has no install folder to protect", () => {
    expect(
      decideFolderChoice({
        config: { downloadDir: `${INSTALL}\\songs` },
        installDir: null,
        suggested: MUSIC,
        platform: "win32",
      }),
    ).toBeNull();
  });

  test("no config and nothing pending: nothing to ask", () => {
    expect(
      decideFolderChoice({
        config: null,
        installDir: INSTALL,
        suggested: MUSIC,
        platform: "win32",
      }),
    ).toBeNull();
  });
});

describe("moveFolderContents", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "us-folder-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("moves every entry, nested files included, and empties the source", async () => {
    const from = join(dir, "from");
    const to = join(dir, "to", "new");
    await mkdir(join(from, "Artist - Title"), { recursive: true });
    await writeFile(join(from, "Artist - Title", "song.txt"), "#TITLE:x");
    await writeFile(join(from, "loose.txt"), "y");
    expect(await moveFolderContents(from, to)).toBe(2);
    expect(await readFile(join(to, "Artist - Title", "song.txt"), "utf8")).toBe(
      "#TITLE:x",
    );
    expect(await readdir(from)).toEqual([]);
  });

  test("refuses a target that holds something, before moving anything", async () => {
    const from = join(dir, "from");
    const to = join(dir, "to");
    await mkdir(from);
    await mkdir(to);
    await writeFile(join(from, "a.txt"), "a");
    await writeFile(join(to, "other.txt"), "o");
    await expect(moveFolderContents(from, to)).rejects.toMatchObject({
      code: "folderNotEmpty",
    });
    expect(await readdir(from)).toEqual(["a.txt"]);
  });

  test("a source that does not exist moves nothing and creates the target", async () => {
    const to = join(dir, "to");
    expect(await moveFolderContents(join(dir, "missing"), to)).toBe(0);
    expect(await readdir(to)).toEqual([]);
  });
});
