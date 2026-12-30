import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { scanSongFiles } from "./inspect.ts";
import { scanUltraStarSongs } from "./songScan.ts";
import {
  TRASH_DIR,
  copyToTrash,
  deleteTrash,
  isTrashDir,
  listTrash,
  moveToTrash,
  placeBack,
  restoreTrash,
  restoreTrashOver,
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

test("moveToTrash rejects an empty file list", async () => {
  const { root } = await library();
  await expect(moveToTrash(root, { reason: "usdbMedia", song }, [])).rejects.toThrow();
  expect(await exists(join(root, TRASH_DIR))).toBe(false);
});

/** A root inside a parent folder that holds a sentinel the trash must never touch. */
const guardedLibrary = async () => {
  const parent = await mkdtemp(join(tmpdir(), "ultrastar-trash-guard-"));
  roots.push(parent);
  const root = join(parent, "lib");
  const dir = join(root, "A - T");
  await mkdir(dir, { recursive: true });
  await writeFile(join(parent, "sentinel.mp3"), "outside");
  await writeFile(join(dir, "audio.mp3"), "audio-bytes");
  await mkdir(join(root, TRASH_DIR, "good"), { recursive: true });
  await writeFile(join(root, TRASH_DIR, "good", "x.mp3"), "trashed");
  return { parent, root, dir };
};

const badOps: [string, (o: Record<string, unknown>) => Record<string, unknown>][] = [
  ["id ..", (o) => ({ ...o, id: "..", items: [] })],
  ["empty id", (o) => ({ ...o, id: "", items: [] })],
  [
    "from outside the root",
    (o) => ({ ...o, items: [{ from: "../escaped.mp3", stored: `${TRASH_DIR}/good/x.mp3`, size: 7 }] }),
  ],
  [
    "stored outside the trash",
    (o) => ({ ...o, items: [{ from: "A - T/new.mp3", stored: "../sentinel.mp3", size: 7 }] }),
  ],
  [
    "backslash segment",
    (o) => ({ ...o, items: [{ from: "A - T\\..\\..\\escaped.mp3", stored: `${TRASH_DIR}/good/x.mp3`, size: 7 }] }),
  ],
  ["items not an array", (o) => ({ ...o, items: "nope" })],
];

for (const [name, corrupt] of badOps)
  for (const status of ["done", "pending"] as const)
    test(`an invalid index entry (${name}, ${status}) is quarantined, never acted on`, async () => {
      const { parent, root, dir } = await guardedLibrary();
      const bad = corrupt({ id: "good", at: "2026-12-29T00:00:00.000Z", reason: "usdbMedia", song, status });
      await writeFile(join(root, TRASH_DIR, "trash.json"), JSON.stringify([bad]));
      expect(await listTrash(root)).toEqual([]);
      await restoreTrash(root, String(bad.id)).catch(() => {});
      await deleteTrash(root, "all");
      await deleteTrash(root, [String(bad.id)]);
      expect(await readFile(join(parent, "sentinel.mp3"), "utf8")).toBe("outside");
      expect(await exists(join(parent, "escaped.mp3"))).toBe(false);
      expect(await exists(join(dir, "new.mp3"))).toBe(false);
      expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
      expect(await readFile(join(root, TRASH_DIR, "good", "x.mp3"), "utf8")).toBe("trashed");
      expect(await readIndex(root)).toEqual([]);
      const invalid = JSON.parse(await readFile(join(root, TRASH_DIR, "trash.invalid.json"), "utf8"));
      expect(invalid).toEqual([bad]);
    });

test("a failed rollback keeps the stranded file listed and restorable", async () => {
  const { root, dir } = await library();
  const { rename } = await import("node:fs/promises");
  let calls = 0;
  const busy = () => {
    const error = new Error("busy") as NodeJS.ErrnoException;
    error.code = "EBUSY";
    return error;
  };
  // Rename 1: song.txt into the trash, rename 2: audio.mp3 locked; the way back of song.txt is locked too.
  const flaky = async (from: string, to: string) => {
    calls++;
    if (calls === 2) throw busy();
    await rename(from, to);
  };
  const lockedPlace = async () => {
    throw busy();
  };
  await expect(
    moveToTrash(
      root,
      { reason: "usdbMedia", song },
      [join(dir, "song.txt"), join(dir, "audio.mp3")],
      { rename: flaky, place: lockedPlace },
    ),
  ).rejects.toThrow("US_ERR:fileLocked");
  const [op, ...rest] = await listTrash(root);
  expect(rest).toEqual([]);
  expect(op?.items.map((item) => item.from)).toEqual(["A - T/song.txt"]);
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await restoreTrash(root, op?.id ?? "")).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
});

test("deleteTrash all puts files of an interrupted move back first", async () => {
  const { root, dir } = await library();
  const id = "crashed";
  await mkdir(join(root, TRASH_DIR, id), { recursive: true });
  const { rename } = await import("node:fs/promises");
  await rename(join(dir, "audio.mp3"), join(root, TRASH_DIR, id, "audio.mp3"));
  await writeFile(
    join(root, TRASH_DIR, "trash.json"),
    JSON.stringify([
      {
        id,
        at: "2026-12-29T00:00:00.000Z",
        reason: "usdbMedia",
        song,
        status: "pending",
        items: [{ from: "A - T/audio.mp3", stored: `${TRASH_DIR}/${id}/audio.mp3`, size: 11 }],
      },
    ]),
  );
  await deleteTrash(root, "all");
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await readIndex(root)).toEqual([]);
});

test("placeBack never overwrites an existing target", async () => {
  const { root, dir } = await library();
  const source = join(root, "source.mp3");
  await writeFile(source, "old");
  await expect(placeBack(source, join(dir, "audio.mp3"))).rejects.toThrow();
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await readFile(source, "utf8")).toBe("old");
  await placeBack(source, join(dir, "free.mp3"));
  expect(await exists(source)).toBe(false);
  expect(await readFile(join(dir, "free.mp3"), "utf8")).toBe("old");
});

test("placeBack without hard links copies exclusively and never overwrites", async () => {
  const { root, dir } = await library();
  const source = join(root, "source.mp3");
  await writeFile(source, "old");
  const noLinks = async () => {
    const error = new Error("no links") as NodeJS.ErrnoException;
    error.code = "EPERM";
    throw error;
  };
  await expect(placeBack(source, join(dir, "audio.mp3"), noLinks)).rejects.toThrow();
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect(await readFile(source, "utf8")).toBe("old");
  await placeBack(source, join(dir, "free.mp3"), noLinks);
  expect(await exists(source)).toBe(false);
  expect(await readFile(join(dir, "free.mp3"), "utf8")).toBe("old");
});

test("the rollback never replaces a file that appeared at the origin", async () => {
  const { root, dir } = await library();
  const { rename } = await import("node:fs/promises");
  let calls = 0;
  const flaky = async (from: string, to: string) => {
    if (++calls === 2) {
      // Something writes a new song.txt while audio.mp3 is locked.
      await writeFile(join(dir, "song.txt"), "new text");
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
      { rename: flaky },
    ),
  ).rejects.toThrow("US_ERR:fileLocked");
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("new text");
  const [op] = await listTrash(root);
  expect(op?.items.map((item) => item.from)).toEqual(["A - T/song.txt"]);
});

test("restore reports a file that appears mid-restore as blocked", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "song.txt"),
    join(dir, "audio.mp3"),
  ]);
  const { rename } = await import("node:fs/promises");
  let calls = 0;
  const racing = async (from: string, to: string) => {
    if (++calls === 2) {
      const error = new Error("exists") as NodeJS.ErrnoException;
      error.code = "EEXIST";
      throw error;
    }
    await placeBack(from, to);
  };
  expect(await restoreTrash(root, op.id, { rename, place: racing })).toEqual({
    restored: 0,
    blocked: ["A - T/audio.mp3"],
  });
  expect(await exists(join(dir, "song.txt"))).toBe(false);
  expect(await listTrash(root)).toEqual([op]);
});

test("a top-level folder named like ..X can be trashed and restored", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-trash-dots-"));
  roots.push(root);
  await mkdir(join(root, "..X"));
  await writeFile(join(root, "..X", "audio.mp3"), "dots");
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(root, "..X", "audio.mp3"),
  ]);
  expect(op.items[0]?.from).toBe("..X/audio.mp3");
  expect(await listTrash(root)).toEqual([op]);
  expect(await restoreTrash(root, op.id)).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(join(root, "..X", "audio.mp3"), "utf8")).toBe("dots");
});

const invalidList = async (root: string) =>
  JSON.parse(await readFile(join(root, TRASH_DIR, "trash.invalid.json"), "utf8"));

test("an op is quarantined once even when the call that found it fails", async () => {
  const { root } = await library();
  await mkdir(join(root, TRASH_DIR), { recursive: true });
  const bad = { id: "..", at: "x", reason: "usdbMedia", song, status: "done", items: [] };
  await writeFile(join(root, TRASH_DIR, "trash.json"), JSON.stringify([bad]));
  await expect(restoreTrash(root, "unknown")).rejects.toThrow();
  await expect(restoreTrash(root, "unknown")).rejects.toThrow();
  expect(await invalidList(root)).toEqual([bad]);
});

test("a broken trash.invalid.json is set aside, not overwritten", async () => {
  const { root } = await library();
  await mkdir(join(root, TRASH_DIR), { recursive: true });
  await writeFile(join(root, TRASH_DIR, "trash.invalid.json"), "{ not json");
  const bad = { id: "", at: "x", reason: "usdbMedia", song, status: "done", items: [] };
  await writeFile(join(root, TRASH_DIR, "trash.json"), JSON.stringify([bad]));
  await listTrash(root);
  expect(await invalidList(root)).toEqual([bad]);
  const names = await readdir(join(root, TRASH_DIR));
  const broken = names.filter((name) => name.startsWith("trash.invalid.broken-"));
  expect(broken).toHaveLength(1);
  expect(await readFile(join(root, TRASH_DIR, broken[0] ?? ""), "utf8")).toBe("{ not json");
});

test("a duplicate op id is quarantined and its folder only loses the kept op's files", async () => {
  const { root } = await library();
  const id = "shared";
  await mkdir(join(root, TRASH_DIR, id), { recursive: true });
  await writeFile(join(root, TRASH_DIR, id, "a.mp3"), "a");
  await writeFile(join(root, TRASH_DIR, id, "b.mp3"), "b");
  const op = (name: string) => ({
    id,
    at: "2026-12-29T00:00:00.000Z",
    reason: "usdbMedia",
    song,
    status: "done",
    items: [{ from: `A - T/${name}`, stored: `${TRASH_DIR}/${id}/${name}`, size: 1 }],
  });
  await writeFile(join(root, TRASH_DIR, "trash.json"), JSON.stringify([op("a.mp3"), op("b.mp3")]));
  expect((await listTrash(root)).map((o) => o.items[0]?.from)).toEqual(["A - T/a.mp3"]);
  expect(await invalidList(root)).toEqual([op("b.mp3")]);
  await deleteTrash(root, "all");
  expect(await exists(join(root, TRASH_DIR, id, "a.mp3"))).toBe(false);
  expect(await readFile(join(root, TRASH_DIR, id, "b.mp3"), "utf8")).toBe("b");
});

/** Creates a directory link (a junction on Windows); null where links are not permitted. */
const dirLink = async (target: string, path: string): Promise<boolean> => {
  try {
    await symlink(target, path, process.platform === "win32" ? "junction" : "dir");
    return true;
  } catch {
    console.warn("directory links not permitted, skipping link test");
    return false;
  }
};

const outsideFolder = async () => {
  const outside = await mkdtemp(join(tmpdir(), "ultrastar-trash-outside-"));
  roots.push(outside);
  await writeFile(join(outside, "keep.mp3"), "outside");
  return outside;
};

test("a linked trash folder is refused", async () => {
  const { root, dir } = await library();
  const outside = await outsideFolder();
  await writeFile(join(outside, "trash.json"), "[]");
  if (!(await dirLink(outside, join(root, TRASH_DIR)))) return;
  await expect(
    moveToTrash(root, { reason: "usdbMedia", song }, [join(dir, "audio.mp3")]),
  ).rejects.toThrow();
  await expect(listTrash(root)).rejects.toThrow();
  await expect(deleteTrash(root, "all")).rejects.toThrow();
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("audio-bytes");
  expect((await readdir(outside)).sort()).toEqual(["keep.mp3", "trash.json"]);
  expect(await readFile(join(outside, "trash.json"), "utf8")).toBe("[]");
});

test("a linked op folder is quarantined and never emptied", async () => {
  const { root } = await library();
  const outside = await outsideFolder();
  await mkdir(join(root, TRASH_DIR), { recursive: true });
  if (!(await dirLink(outside, join(root, TRASH_DIR, "linked")))) return;
  const op = {
    id: "linked",
    at: "2026-12-29T00:00:00.000Z",
    reason: "usdbMedia",
    song,
    status: "done",
    items: [{ from: "A - T/keep.mp3", stored: `${TRASH_DIR}/linked/keep.mp3`, size: 7 }],
  };
  await writeFile(join(root, TRASH_DIR, "trash.json"), JSON.stringify([op]));
  await restoreTrash(root, "linked").catch(() => {});
  await deleteTrash(root, "all");
  expect(await readFile(join(outside, "keep.mp3"), "utf8")).toBe("outside");
  expect(await exists(join(root, "A - T", "keep.mp3"))).toBe(false);
  expect(await invalidList(root)).toEqual([op]);
});

test("restore through a linked song folder is blocked", async () => {
  const { root, dir } = await library();
  const outside = await outsideFolder();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [join(dir, "audio.mp3")]);
  await rm(dir, { recursive: true });
  if (!(await dirLink(outside, dir))) return;
  expect(await restoreTrash(root, op.id)).toEqual({ restored: 0, blocked: ["A - T/audio.mp3"] });
  expect(await readdir(outside)).toEqual(["keep.mp3"]);
  expect(await listTrash(root)).toEqual([op]);
});

test("a pending op is not put back through a linked song folder", async () => {
  const { root, dir } = await library();
  const outside = await outsideFolder();
  const id = "crashed";
  await mkdir(join(root, TRASH_DIR, id), { recursive: true });
  const { rename } = await import("node:fs/promises");
  await rename(join(dir, "audio.mp3"), join(root, TRASH_DIR, id, "audio.mp3"));
  await rm(dir, { recursive: true });
  if (!(await dirLink(outside, dir))) return;
  await writeFile(
    join(root, TRASH_DIR, "trash.json"),
    JSON.stringify([
      {
        id,
        at: "2026-12-29T00:00:00.000Z",
        reason: "usdbMedia",
        song,
        status: "pending",
        items: [{ from: "A - T/audio.mp3", stored: `${TRASH_DIR}/${id}/audio.mp3`, size: 11 }],
      },
    ]),
  );
  const [op] = await listTrash(root);
  expect(op?.id).toBe(id);
  expect(await readdir(outside)).toEqual(["keep.mp3"]);
  expect(await exists(join(root, TRASH_DIR, id, "audio.mp3"))).toBe(true);
});

test("moveToTrash refuses a file reached through a linked folder", async () => {
  const { root } = await library();
  const outside = await outsideFolder();
  if (!(await dirLink(outside, join(root, "Linked")))) return;
  await expect(
    moveToTrash(root, { reason: "usdbMedia", song }, [join(root, "Linked", "keep.mp3")]),
  ).rejects.toThrow();
  expect(await readFile(join(outside, "keep.mp3"), "utf8")).toBe("outside");
});

test.each([
  ["EBUSY", "US_ERR:fileLocked"],
  ["EACCES", "US_ERR:trashAccessDenied"],
])("a delete failing with %s keeps the index in step with the disk", async (code, message) => {
  const { root, dir } = await library();
  const first = await moveToTrash(root, { reason: "usdbText", song }, [
    join(dir, "song.txt"),
  ]);
  const second = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "audio.mp3"),
    join(dir, "video.mp4"),
  ]);
  const third = await moveToTrash(root, { reason: "usdbText", song }, [
    await writeExtra(dir),
  ]);
  const failing = async (path: string) => {
    if (!path.endsWith(second.id)) return rm(path, { recursive: true, force: true });
    await rm(join(path, "audio.mp3"));
    throw Object.assign(new Error(`${code}: nope`), { code });
  };
  await expect(deleteTrash(root, "all", { removeDir: failing })).rejects.toThrow(message);
  const left = await listTrash(root);
  expect(left.map((op) => op.id)).toEqual([second.id]);
  expect(left[0]?.items.map((item) => item.from)).toEqual(["A - T/video.mp4"]);
  expect(await exists(join(root, TRASH_DIR, first.id))).toBe(false);
  expect(await exists(join(root, TRASH_DIR, third.id))).toBe(false);
});

const writeExtra = async (dir: string) => {
  const path = join(dir, "extra.txt");
  await writeFile(path, "x");
  return path;
};

test("copyToTrash keeps the file; restoreTrashOver copies the old text over it", async () => {
  const { root, dir } = await library();
  const songPath = join(dir, "song.txt");
  const old = await copyToTrash(root, { reason: "usdbText", song }, songPath);
  expect(await readFile(songPath, "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect((await readdir(dir)).sort()).toEqual(["audio.mp3", "song.txt", "video.mp4"]);
  expect(old.items.map((i) => i.from)).toEqual(["A - T/song.txt"]);

  await writeFile(songPath, "NEWER");
  expect(await restoreTrashOver(root, old.id, songPath)).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(songPath, "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect(await listTrash(root)).toEqual([]);
  expect((await readdir(dir)).sort()).toEqual(["audio.mp3", "song.txt", "video.mp4"]);
});

test.skipIf(process.platform !== "win32")(
  "restoreTrashOver writes to the target's spelling, not the stored origin's",
  async () => {
    const { root, dir } = await library();
    const op = await copyToTrash(root, { reason: "usdbText", song }, join(dir, "song.txt"));
    const target = join(dir, "Song.txt");
    const dests: string[] = [];
    const fs = {
      rename: async () => {},
      replace: async (from: string, to: string) => {
        dests.push(to);
        await copyFile(from, to);
      },
    };
    expect(await restoreTrashOver(root, op.id, target, fs)).toEqual({ restored: 1, blocked: [] });
    expect(dests).toEqual([target]);
  },
);

test("restoreTrashOver is blocked when the origin is not a file, and a failed copy changes nothing", async () => {
  const { root, dir } = await library();
  const songPath = join(dir, "song.txt");
  const op = await copyToTrash(root, { reason: "usdbText", song }, songPath);
  await writeFile(songPath, "NEWER");
  const failing = {
    rename: async () => {},
    replace: async () => {
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    },
  };
  await expect(restoreTrashOver(root, op.id, songPath, failing)).rejects.toThrow("US_ERR:fileLocked");
  expect(await readFile(songPath, "utf8")).toBe("NEWER");
  expect((await listTrash(root)).map((o) => o.id)).toEqual([op.id]);

  await rm(songPath);
  expect(await restoreTrashOver(root, op.id, songPath)).toEqual({ restored: 0, blocked: ["A - T/song.txt"] });
  expect((await listTrash(root)).map((o) => o.id)).toEqual([op.id]);
});

test("a denied access on restore and on delete is reported the same way", async () => {
  const { root, dir } = await library();
  const op = await moveToTrash(root, { reason: "usdbMedia", song }, [join(dir, "audio.mp3")]);
  const denied = async () => {
    throw Object.assign(new Error("denied"), { code: "EACCES" });
  };
  await expect(restoreTrash(root, op.id, { rename: denied, place: denied })).rejects.toThrow(
    "US_ERR:trashAccessDenied",
  );
  await expect(deleteTrash(root, [op.id], { removeDir: denied })).rejects.toThrow(
    "US_ERR:trashAccessDenied",
  );
});

test("restoreTrashOver refuses an operation whose origin is not the expected file", async () => {
  const { root, dir } = await library();
  const op = await copyToTrash(root, { reason: "usdbText", song }, join(dir, "audio.mp3"));
  await writeFile(join(dir, "audio.mp3"), "NEWER");
  expect(await restoreTrashOver(root, op.id, join(dir, "song.txt"))).toEqual({
    restored: 0,
    blocked: ["A - T/audio.mp3"],
  });
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("NEWER");
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  expect((await listTrash(root)).map((o) => o.id)).toEqual([op.id]);
});

test("restoreTrashOver reports the restore when only the cleanup after the copy fails", async () => {
  const { root, dir } = await library();
  const songPath = join(dir, "song.txt");
  const op = await copyToTrash(root, { reason: "usdbText", song }, songPath);
  await writeFile(songPath, "NEWER");
  const fs = {
    rename: async () => {},
    removeDir: async () => {
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    },
  };
  expect(await restoreTrashOver(root, op.id, songPath, fs)).toEqual({ restored: 1, blocked: [] });
  expect(await readFile(songPath, "utf8")).toBe("#ARTIST:A\n#TITLE:T\n");
  // The stored copy that could not be removed stays listed: a duplicate, never a loss.
  expect((await listTrash(root)).map((o) => o.id)).toEqual([op.id]);
});
