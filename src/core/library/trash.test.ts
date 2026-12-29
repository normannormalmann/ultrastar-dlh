import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { scanSongFiles } from "./inspect.ts";
import { scanUltraStarSongs } from "./songScan.ts";
import {
  TRASH_DIR,
  deleteTrash,
  isTrashDir,
  listTrash,
  moveToTrash,
  restoreTrash,
} from "./trash.ts";

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

const song = { artist: "A", title: "T", relDir: "A - T" };
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** A library root with one song folder holding song.txt, audio.mp3, video.mp4. */
const library = async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-trash-"));
  roots.push(root);
  const dir = join(root, "A - T");
  await mkdir(dir);
  await writeFile(join(dir, "song.txt"), "#ARTIST:A\n#TITLE:T\n");
  await writeFile(join(dir, "audio.mp3"), "audio-bytes");
  await writeFile(join(dir, "video.mp4"), "video");
  return { root, dir };
};

const readIndex = async (root: string) =>
  JSON.parse(await readFile(join(root, TRASH_DIR, "trash.json"), "utf8"));

test("isTrashDir matches the trash folder name case-insensitively", () => {
  expect(isTrashDir(".dlh-papierkorb")).toBe(true);
  expect(isTrashDir(".DLH-Papierkorb")).toBe(true);
  expect(isTrashDir("papierkorb")).toBe(false);
});

test("moveToTrash writes an entry and stores song.txt as song.txt.trashed", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "song.txt"),
    join(dir, "audio.mp3"),
  ]);
  expect(op.reason).toBe("usdbMedia");
  expect(op.song).toEqual(song);
  expect(op.items).toEqual([
    {
      from: "A - T/song.txt",
      stored: `${TRASH_DIR}/${op.id}/song.txt.trashed`,
      size: 19,
    },
    {
      from: "A - T/audio.mp3",
      stored: `${TRASH_DIR}/${op.id}/audio.mp3`,
      size: 11,
    },
  ]);
  expect(await exists(join(dir, "song.txt"))).toBe(false);
  expect(await exists(join(dir, "audio.mp3"))).toBe(false);
  expect(await exists(join(dir, "video.mp4"))).toBe(true);
  expect(await readFile(join(root, TRASH_DIR, op.id, "song.txt.trashed"), "utf8")).toBe(
    "#ARTIST:A\n#TITLE:T\n",
  );
  const index = await readIndex(root);
  expect(index).toHaveLength(1);
  expect(index[0].status).toBe("done");
  expect(await listTrash(root)).toEqual([op]);
  // No .txt anywhere in the trash, so no player reads it as songs.
  const names = await readdir(join(root, TRASH_DIR, op.id));
  expect(names.some((name) => name.toLowerCase().endsWith(".txt"))).toBe(false);
});

test("moveToTrash records a temporary copy under its origin name", async () => {
  const { root, dir } = await library();
  await writeFile(join(dir, "song.txt.123.old"), "old text");
  const op = await moveToTrash(root, { reason: "usdbText", song }, [
    { file: join(dir, "song.txt.123.old"), from: "A - T/song.txt" },
  ]);
  expect(op.items[0]).toEqual({
    from: "A - T/song.txt",
    stored: `${TRASH_DIR}/${op.id}/song.txt.trashed`,
    size: 8,
  });
  await rm(join(dir, "song.txt"));
  expect(await restoreTrash(root, op.id)).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("old text");
});

test("moveToTrash rejects files outside the root", async () => {
  const { root } = await library();
  const outside = await mkdtemp(join(tmpdir(), "ultrastar-trash-outside-"));
  roots.push(outside);
  await writeFile(join(outside, "x.mp3"), "x");
  await expect(
    moveToTrash(root, { reason: "usdbMedia", song }, [join(outside, "x.mp3")]),
  ).rejects.toThrow();
  expect(await exists(join(outside, "x.mp3"))).toBe(true);
});

test("restoreTrash puts every file of the operation back", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "song.txt"),
    join(dir, "audio.mp3"),
  ]);
  expect(await restoreTrash(root, op.id)).toEqual({ restored: 2, blocked: [] });
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await listTrash(root)).toEqual([]);
  expect(await exists(join(root, TRASH_DIR, op.id))).toBe(false);
});

test("restoreTrash recreates a missing song folder", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "audio.mp3"),
  ]);
  await rm(dir, { recursive: true });
  expect(await restoreTrash(root, op.id)).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
});

test("restoreTrash refuses the whole operation if an origin is taken", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "song.txt"),
    join(dir, "audio.mp3"),
  ]);
  await writeFile(join(dir, "audio.mp3"), "new audio");
  expect(await restoreTrash(root, op.id)).toEqual({
    restored: 0,
    blocked: ["A - T/audio.mp3"],
  });
  // Nothing moved: song.txt stays in the trash, the new audio stays put.
  expect(await exists(join(dir, "song.txt"))).toBe(false);
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("new audio");
  expect(await listTrash(root)).toEqual([op]);
});

test("restoreTrash rejects an unknown operation", async () => {
  const { root } = await library();
  await expect(restoreTrash(root, "nope")).rejects.toThrow();
});

test("deleteTrash removes the chosen operations, then all", async () => {
  const { root, dir } = await library();
  const first = await moveToTrash(root, { reason: "usdbText", song }, [
    join(dir, "song.txt"),
  ]);
  const second = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "audio.mp3"),
  ]);
  const third = await moveToTrash(root, { reason: "usdbStems", song }, [
    join(dir, "video.mp4"),
  ]);
  await deleteTrash(root, [second.id]);
  expect((await listTrash(root)).map((op) => op.id)).toEqual([first.id, third.id]);
  expect(await exists(join(root, TRASH_DIR, second.id))).toBe(false);
  expect(await exists(join(root, TRASH_DIR, first.id))).toBe(true);
  await deleteTrash(root, "all");
  expect(await listTrash(root)).toEqual([]);
  expect(await exists(join(root, TRASH_DIR, first.id))).toBe(false);
  expect(await exists(join(root, TRASH_DIR, third.id))).toBe(false);
});

test("a locked file rolls the whole move back and throws fileLocked", async () => {
  const { root, dir } = await library();
  const { rename } = await import("node:fs/promises");
  let calls = 0;
  const lockedSecond = async (from: string, to: string) => {
    if (++calls === 2) {
      const error = new Error("busy") as NodeJS.ErrnoException;
      error.code = "EBUSY";
      throw error;
    }
    await rename(from, to);
  };
  await expect(
    moveToTrash(
      root,
      { reason: "usdbMedia", song },
      [join(dir, "song.txt"), join(dir, "audio.mp3")],
      { rename: lockedSecond },
    ),
  ).rejects.toThrow("US_ERR:fileLocked");
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await listTrash(root)).toEqual([]);
  expect(await readIndex(root)).toEqual([]);
});

test("listTrash puts files of an interrupted move back", async () => {
  const { root, dir } = await library();
  // Simulate a crash after the first rename: entry still pending.
  const id = "crashed";
  await mkdir(join(root, TRASH_DIR, id), { recursive: true });
  const { rename } = await import("node:fs/promises");
  await rename(join(dir, "song.txt"), join(root, TRASH_DIR, id, "song.txt.trashed"));
  await writeFile(
    join(root, TRASH_DIR, "trash.json"),
    JSON.stringify([
      {
        id,
        at: "2026-12-29T00:00:00.000Z",
        reason: "usdbText",
        song,
        status: "pending",
        items: [
          { from: "A - T/song.txt", stored: `${TRASH_DIR}/${id}/song.txt.trashed`, size: 19 },
          { from: "A - T/audio.mp3", stored: `${TRASH_DIR}/${id}/audio.mp3`, size: 11 },
        ],
      },
    ]),
  );
  expect(await listTrash(root)).toEqual([]);
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await readIndex(root)).toEqual([]);
  expect(await exists(join(root, TRASH_DIR, id))).toBe(false);
});

test("concurrent moves into one trash keep both entries", async () => {
  const { root, dir } = await library();
  const [a, b] = await Promise.all([
    moveToTrash(root, { reason: "usdbText", song }, [join(dir, "song.txt")]),
    moveToTrash(root, { reason: "usdbMedia", song }, [join(dir, "audio.mp3")]),
  ]);
  expect((await listTrash(root)).map((op) => op.id).sort()).toEqual([a.id, b.id].sort());
});

test("library scans skip songs inside the trash folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-trash-scan-"));
  roots.push(root);
  for (const folder of ["Real", `${TRASH_DIR}/op1`, ".DLH-Papierkorb/op2"]) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(
      join(root, folder, "song.txt"),
      "#ARTIST:A\n#TITLE:T\n#BPM:120\n#MP3:a.mp3\n: 0 4 5 la\nE\n",
    );
    await writeFile(join(root, folder, "a.mp3"), "audio");
  }
  expect(await scanSongFiles(root)).toEqual([join(root, "Real", "song.txt")]);
  const { songs } = await Effect.runPromise(scanUltraStarSongs(root));
  expect(songs.map((s) => s.songDir)).toEqual([join(root, "Real")]);
});
