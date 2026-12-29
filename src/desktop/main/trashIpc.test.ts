import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listTrash, moveToTrash } from "../../core/library/trash.ts";
import { fixVideoGap } from "../../core/library/videoGapFix.ts";
import { errorCodeOf } from "../shared/appErrors.ts";
import { codeTrashError, createTrashIpc } from "./trashIpc.ts";

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

const song = { artist: "A", title: "T", relDir: "A - T" };

/** A root with one song folder; song.txt and audio.mp3 moved to the trash. */
const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-trash-ipc-"));
  dirs.push(root);
  const dir = join(root, "A - T");
  await mkdir(dir);
  await writeFile(join(dir, "song.txt"), "#ARTIST:A\n#TITLE:T\n");
  await writeFile(join(dir, "audio.mp3"), "audio");
  const text = await moveToTrash(root, { reason: "usdbText", song }, [
    join(dir, "song.txt"),
  ]);
  const media = await moveToTrash(root, { reason: "usdbMedia", song }, [
    join(dir, "audio.mp3"),
  ]);
  let changed = 0;
  const ipc = createTrashIpc({
    onlineRoots: () => [
      { id: "r1", path: root },
      { id: "gone", path: join(root, "does-not-exist") },
    ],
    changed: () => {
      changed += 1;
    },
  });
  return { root, dir, text, media, ipc, changed: () => changed };
};

test("list names the ops of one online root", async () => {
  const { ipc, text, media } = await setup();
  const all = await ipc.list("r1");
  expect(all.map((l) => l.rootId)).toEqual(["r1"]);
  expect(all[0]?.ops.map((o) => o.id)).toEqual([text.id, media.id]);
});

test("a root that is not online is refused with libraryRootOffline", async () => {
  const { ipc } = await setup();
  for (const call of [
    () => ipc.list("unknown"),
    () => ipc.list("gone"),
    () => ipc.restore("unknown", ["x"]),
    () => ipc.remove("unknown", "all"),
  ]) {
    const error = await call().then(
      () => null,
      (e: unknown) => e,
    );
    expect(errorCodeOf(error)).toBe("libraryRootOffline");
  }
});

test("restore puts the files back and reports blocked origins", async () => {
  const { ipc, dir, text, media, changed } = await setup();
  // Something new took the place of audio.mp3: that op stays in the trash.
  await writeFile(join(dir, "audio.mp3"), "new");
  const results = await ipc.restore("r1", [text.id, media.id, "missing"]);
  expect(results[0]).toEqual({ opId: text.id, restored: 1, blocked: [] });
  expect(results[1]).toEqual({
    opId: media.id,
    restored: 0,
    blocked: ["A - T/audio.mp3"],
  });
  expect(results[2]?.opId).toBe("missing");
  expect(results[2]?.error).toBe("trashRestoreFailed");
  expect(await readFile(join(dir, "song.txt"), "utf8")).toContain("#ARTIST:A");
  expect(await readFile(join(dir, "audio.mp3"), "utf8")).toBe("new");
  expect(changed()).toBe(1);
  expect((await ipc.list("r1"))[0]?.ops.map((o) => o.id)).toEqual([media.id]);
});

test("delete removes the chosen ops or all of them", async () => {
  const { ipc, text, changed } = await setup();
  await ipc.remove("r1", [text.id]);
  expect((await ipc.list("r1"))[0]?.ops).toHaveLength(1);
  await ipc.remove("r1", "all");
  expect((await ipc.list("r1"))[0]?.ops).toHaveLength(0);
  expect(changed()).toBe(2);
});


test("restoring a videoGapFix op swaps it with the current song.txt", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ultrastar-trash-ipc-vg-")));
  dirs.push(root);
  const dir = join(root, "A - T");
  await mkdir(dir);
  const before = "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#VIDEOGAP:2\n#MP3:v.mp4\n#VIDEO:v.mp4\n: 0 1 1 x\nE\n";
  await writeFile(join(dir, "song.txt"), before);
  await fixVideoGap({ root, songDir: dir });
  const [op] = await listTrash(root);
  const ipc = createTrashIpc({ onlineRoots: () => [{ id: "r1", path: root }], changed: () => {} });

  const [result] = await ipc.restore("r1", [op?.id ?? ""]);

  expect(result).toEqual({ opId: op?.id ?? "", restored: 1, blocked: [] });
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe(before);
});

test("raw errnos of a whole trash call become codes", () => {
  const errno = (code: string) => Object.assign(new Error(code), { code });
  expect(errorCodeOf(codeTrashError(errno("EACCES")))).toBe("trashAccessDenied");
  expect(errorCodeOf(codeTrashError(errno("EBUSY")))).toBe("fileLocked");
  expect(errorCodeOf(codeTrashError(errno("EPERM")))).toBe("fileLocked");
  const other = errno("EIO");
  expect(codeTrashError(other)).toBe(other);
});
