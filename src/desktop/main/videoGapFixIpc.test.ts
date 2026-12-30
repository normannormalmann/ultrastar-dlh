import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listTrash } from "../../core/library/trash.ts";
import { createVideoGapFix, type VideoGapFixDeps } from "./videoGapFixIpc.ts";

let base = "";
let root = "";
let songDir = "";
beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "videogap-ipc-")));
  root = join(base, "Lib");
  songDir = join(root, "Abba - Tiger");
  await mkdir(songDir, { recursive: true });
  await writeFile(
    join(songDir, "song.txt"),
    "#ARTIST:Abba\n#TITLE:Tiger\n#BPM:300\n#GAP:1000\n#VIDEOGAP:2\n#MP3:video.mp4\n#VIDEO:video.mp4\n: 0 4 12 Hi\nE\n",
  );
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const setup = (over: Partial<VideoGapFixDeps> = {}) => {
  let changed = 0;
  const api = createVideoGapFix({
    onlineRoots: () => [{ id: "r1", path: root }],
    usdbBusy: () => false,
    stemsRunning: () => false,
    editorOpen: () => false,
    changed: () => {
      changed += 1;
    },
    ...over,
  });
  return { api, changed: () => changed };
};

test("fixes a song inside a root and reports the trash change", async () => {
  const { api, changed } = setup();

  expect(await api.fix([songDir])).toEqual([{ songDir, ok: true }]);

  expect(await readFile(join(songDir, "song.txt"), "utf8")).toContain("#GAP:3000\n");
  expect((await listTrash(root)).map((op) => op.reason)).toEqual(["videoGapFix"]);
  expect(changed()).toBe(1);
});

test("a song with nothing to fix is reported as unchanged", async () => {
  const { api } = setup();
  await api.fix([songDir]);

  expect(await api.fix([songDir])).toEqual([
    { songDir, ok: true, unchanged: true },
  ]);
});

test("a song open in the editor is skipped", async () => {
  const { api, changed } = setup({ editorOpen: (dir) => dir === songDir });

  expect(await api.fix([songDir])).toEqual([
    { songDir, ok: false, errorCode: "editorOpen" },
  ]);
  expect(await readFile(join(songDir, "song.txt"), "utf8")).toContain("#VIDEOGAP:2\n");
  expect(changed()).toBe(0);
});

test("a folder outside every root, or the root itself, is refused", async () => {
  const outside = join(base, "Elsewhere");
  await mkdir(outside);
  await writeFile(join(outside, "song.txt"), "#GAP:1000\n#VIDEOGAP:2\n#MP3:v.mp4\n#VIDEO:v.mp4\nE\n");
  const { api } = setup();

  expect(await api.fix([outside, root])).toEqual([
    { songDir: outside, ok: false, errorCode: "folderOutsideLibrary" },
    { songDir: root, ok: false, errorCode: "folderOutsideLibrary" },
  ]);
  expect(await readFile(join(outside, "song.txt"), "utf8")).toContain("#VIDEOGAP:2\n");
});

test("a song that cannot be fixed reports its code; the others go on", async () => {
  const late = join(root, "Late");
  await mkdir(late);
  await writeFile(
    join(late, "song.txt"),
    "#ARTIST:A\n#TITLE:B\n#BPM:300\n#GAP:1000\n#VIDEOGAP:-5\n#MP3:video.mp4\n#VIDEO:video.mp4\nE\n",
  );
  const { api } = setup();

  expect(await api.fix([late, songDir])).toEqual([
    { songDir: late, ok: false, errorCode: "usdbVideoStartsLate" },
    { songDir, ok: true },
  ]);
});

test("the whole call is refused while the USDB run or the stems are busy", async () => {
  await expect(setup({ usdbBusy: () => true }).api.fix([songDir])).rejects.toThrow(
    "usdbUpdatesRunning",
  );
  await expect(setup({ stemsRunning: () => true }).api.fix([songDir])).rejects.toThrow(
    "stemsRunning",
  );
  expect(await readFile(join(songDir, "song.txt"), "utf8")).toContain("#VIDEOGAP:2\n");
});

test("a run that turns busy midway stops and reports the remaining songs", async () => {
  const second = join(root, "Second");
  const third = join(root, "Third");
  for (const dir of [second, third]) {
    await mkdir(dir);
    await writeFile(
      join(dir, "song.txt"),
      "#ARTIST:A\n#TITLE:B\n#BPM:300\n#GAP:1000\n#VIDEOGAP:2\n#MP3:video.mp4\n#VIDEO:video.mp4\nE\n",
    );
  }
  let checks = 0;
  const { api } = setup({ stemsRunning: () => ++checks > 2 });

  expect(await api.fix([songDir, second, third])).toEqual([
    { songDir, ok: true },
    { songDir: second, ok: false, errorCode: "stemsRunning" },
    { songDir: third, ok: false, errorCode: "stemsRunning" },
  ]);
  expect(await readFile(join(second, "song.txt"), "utf8")).toContain("#VIDEOGAP:2\n");
});
