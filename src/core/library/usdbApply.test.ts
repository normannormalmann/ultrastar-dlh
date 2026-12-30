import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import * as fsPromises from "node:fs/promises";
import {
  chmod,
  rename as fsRename,
  mkdir,
  rmdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseLyrics } from "../api/usdb/lyrics.ts";
import { resolveSongFile } from "../edit/songFile.ts";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
import {
  listTrash,
  moveToTrash,
  placeBack,
  replaceWithCopy,
  type TrashFs,
} from "./trash.ts";
import {
  applyUsdbUpdate,
  recoverJournal,
  undoUsdbApply,
  type ApplyDeps,
  type ApplyJournalEntry,
  type ApplyRequest,
} from "./usdbApply.ts";
import type { UsdbAppliedEntry } from "./usdbStore.ts";
import {
  revisionOf,
  sourceSnapshot,
  USDB_SOURCE_FILE,
} from "./usdbUpdates.ts";

const lines = (...l: string[]) => `${l.join("\n")}\n`;

const ARCHIVE_SONG = lines(
  "#ARTIST:A",
  "#TITLE:T",
  "#MP3:song.mp3",
  "#COVER:cover.jpg",
  "#BPM:120",
  "#GAP:9800",
  ": 0 4 12 old",
  "E",
);

const remote = parseLyrics(
  `<textarea>${lines(
    "#ARTIST:A",
    "#TITLE:T",
    "#MP3:remote.mp3",
    "#BPM:120",
    "#GAP:9800",
    ": 0 8 12 new",
    ": 10 4 12 two",
    "E",
  )}</textarea>`,
)!;

let root: string;
let songDir: string;
let journalFile: string;
const relDir = "A - T";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "usdb-apply-"));
  songDir = join(root, relDir);
  await mkdir(songDir);
  journalFile = join(root, "..", `${root.split(/[\\/]/).pop()}-journal.json`);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(journalFile, { force: true });
});

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

const writeSong = async (text: string, extra: Record<string, string> = {}) => {
  await writeFile(join(songDir, "song.txt"), text);
  for (const [name, content] of Object.entries(extra))
    await writeFile(join(songDir, name), content);
  return revisionOf(await readFile(join(songDir, "song.txt")));
};

const deps = (over: Partial<ApplyDeps> = {}): ApplyDeps => ({
  downloadVideo: async (_link, target) => {
    await writeFile(target, "NEW VIDEO");
  },
  probeDuration: async () => 300,
  freeBytes: async () => null,
  journalFile,
  now: () => new Date(1_700_000_000_000),
  ...over,
});

const request = (
  expectedLocalRevision: string,
  over: Partial<ApplyRequest> = {},
): ApplyRequest => ({
  root,
  songDir,
  songFile: "song.txt",
  apiId: 42,
  artist: "A",
  title: "T",
  expectedLocalRevision,
  remote,
  ...over,
});

const readJournal = async (): Promise<unknown[]> => {
  try {
    return JSON.parse(await readFile(journalFile, "utf8"));
  } catch {
    return [];
  }
};

/** Everything in the song folder (names and bytes), for "nothing changed" checks. */
const snapshotDir = async (): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const name of (await readdir(songDir)).sort())
    out[name] = await readFile(join(songDir, name), "utf8");
  return out;
};

const appliedEntry = (
  result: Awaited<ReturnType<typeof applyUsdbUpdate>>,
): UsdbAppliedEntry => ({
  at: new Date().toISOString(),
  key: "root/a - t#42",
  category: "timing",
  auto: false,
  trashOpIds: result.trashOpIds,
  rootId: "root",
  writtenRevision: result.writtenRevision,
  baselineBefore: result.baselineBefore,
  songFile: "song.txt",
});

describe("applyUsdbUpdate", () => {
  test("text only: old song.txt goes to the trash, no backup in the folder", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const result = await applyUsdbUpdate(request(rev), deps());

    const written = await readFile(join(songDir, "song.txt"), "utf8");
    const song = parseSongTxt(written);
    expect(song.tracks[0]?.notes.map((n) => n.syllable)).toEqual(["new", "two"]);
    expect(headerValue(song, "MP3")).toBe("song.mp3");
    expect(result.writtenRevision).toBe(revisionOf(written));
    expect(result.baselineBefore).toBeNull();
    expect((await readdir(songDir)).sort()).toEqual([
      "song.mp3",
      "song.txt",
      USDB_SOURCE_FILE,
    ]);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.id)).toEqual(result.trashOpIds);
    expect(ops[0]?.reason).toBe("usdbText");
    expect(ops[0]?.items.map((i) => i.from)).toEqual([`${relDir}/song.txt`]);
    expect(await readFile(join(root, ops[0]!.items[0]!.stored), "utf8")).toBe(
      ARCHIVE_SONG,
    );
    expect(ops[0]!.items[0]!.stored.endsWith("song.txt.trashed")).toBe(true);
    const source = JSON.parse(
      await readFile(join(songDir, USDB_SOURCE_FILE), "utf8"),
    );
    expect(source.apiId).toBe(42);
    expect(await readJournal()).toEqual([]);
  });

  test("remembers the baseline it replaces", async () => {
    const rev = await writeSong(ARCHIVE_SONG);
    await writeFile(join(songDir, USDB_SOURCE_FILE), '{"old":true}');
    const result = await applyUsdbUpdate(request(rev), deps());
    expect(result.baselineBefore).toBe('{"old":true}');
  });

  test("media reload on an archive song: video.mp4 replaces song.mp3, offset folded in", async () => {
    const rev = await writeSong(ARCHIVE_SONG, {
      "song.mp3": "OLD AUDIO",
      "cover.jpg": "COVER",
    });
    let target = "";
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x", videoGap: "148.2" } }),
      deps({
        downloadVideo: async (_link, t) => {
          target = t;
          await writeFile(t, "NEW VIDEO");
        },
      }),
    );
    expect(target).toBe(join(songDir, "video.1700000000000.part.mp4"));
    const song = parseSongTxt(await readFile(join(songDir, "song.txt"), "utf8"));
    expect(headerValue(song, "MP3")).toBe("video.mp4");
    expect(headerValue(song, "VIDEO")).toBe("video.mp4");
    expect(headerValue(song, "AUDIO")).toBeUndefined();
    expect(headerValue(song, "COVER")).toBe("cover.jpg");
    expect(headerValue(song, "GAP")).toBe("158000");
    expect(headerValue(song, "DLHVIDEOGAP")).toBe("148.2");
    expect(headerValue(song, "VIDEOGAP")).toBeUndefined();
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect((await readdir(songDir)).sort()).toEqual([
      "cover.jpg",
      "song.txt",
      USDB_SOURCE_FILE,
      "video.mp4",
    ]);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.id).sort()).toEqual([...result.trashOpIds].sort());
    const media = ops.find((o) => o.reason === "usdbMedia");
    expect(media?.items.map((i) => i.from)).toEqual([`${relDir}/song.mp3`]);
    expect(ops.some((o) => o.reason === "usdbText")).toBe(true);
  });

  test("media reload moves the stems along and drops their headers", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    );
    const song = parseSongTxt(await readFile(join(songDir, "song.txt"), "utf8"));
    expect(headerValue(song, "VOCALS")).toBeUndefined();
    expect(headerValue(song, "INSTRUMENTAL")).toBeUndefined();
    expect(await exists(join(songDir, "vocals.ogg"))).toBe(false);
    expect(await exists(join(songDir, "inst.ogg"))).toBe(false);
    const stems = (await listTrash(root)).find((o) => o.reason === "usdbStems");
    expect(stems?.items.map((i) => i.from).sort()).toEqual([
      `${relDir}/inst.ogg`,
      `${relDir}/vocals.ogg`,
    ]);
  });

  test("an old video.mp4 is trashed before the new one takes its name", async () => {
    const text = ARCHIVE_SONG.replace("#MP3:song.mp3", "#MP3:video.mp4\n#VIDEO:video.mp4");
    const rev = await writeSong(text, { "video.mp4": "OLD VIDEO" });
    await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    );
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    const media = (await listTrash(root)).find((o) => o.reason === "usdbMedia");
    expect(await readFile(join(root, media!.items[0]!.stored), "utf8")).toBe(
      "OLD VIDEO",
    );
  });

  test("a video shorter than the song changes nothing", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const before = await snapshotDir();
    // Last note ends at 158000 + 14 beats * 125 ms = 159.75 s.
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x", videoGap: "148.2" } }),
        deps({ probeDuration: async () => 159.7 }),
      ),
    ).rejects.toThrow("US_ERR:usdbVideoTooShort");
    expect(await snapshotDir()).toEqual(before);
    expect(await listTrash(root)).toEqual([]);
    expect(await readJournal()).toEqual([]);
  });

  test("#END counts towards the required length", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const withEnd = parseLyrics(
      `<textarea>${lines("#ARTIST:A", "#TITLE:T", "#BPM:120", "#GAP:0", "#END:250000", ": 0 4 12 x", "E")}</textarea>`,
    )!;
    await expect(
      applyUsdbUpdate(
        request(rev, { remote: withEnd, media: { link: "https://youtu.be/x" } }),
        deps({ probeDuration: async () => 249 }),
      ),
    ).rejects.toThrow("US_ERR:usdbVideoTooShort");
  });

  test("a failed download changes nothing", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const before = await snapshotDir();
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({
          downloadVideo: async (_l, t) => {
            await writeFile(t, "PARTIAL");
            throw new Error("network down");
          },
        }),
      ),
    ).rejects.toThrow("network down");
    expect(await snapshotDir()).toEqual(before);
    expect(await readJournal()).toEqual([]);
  });

  test("a failed download removes every yt-dlp leftover of its temporary video", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const before = await snapshotDir();
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({
          downloadVideo: async (_l, t) => {
            await writeFile(t.replace(/mp4$/, "f137.mp4"), "FORMAT");
            await writeFile(`${t}.part`, "PART");
            await writeFile(`${t}.ytdl`, "STATE");
            throw new Error("network down");
          },
        }),
      ),
    ).rejects.toThrow("network down");
    expect(await snapshotDir()).toEqual(before);
  });

  test("a successful reload removes every yt-dlp leftover next to the new video", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps({
        downloadVideo: async (_l, t) => {
          await writeFile(t.replace(/mp4$/, "f137.mp4"), "FORMAT");
          await writeFile(`${t}.part`, "PART");
          await writeFile(`${t}.ytdl`, "STATE");
          await writeFile(t, "NEW VIDEO");
        },
      }),
    );
    expect((await readdir(songDir)).sort()).toEqual(["song.txt", USDB_SOURCE_FILE, "video.mp4"]);
  });

  test.skipIf(process.platform !== "win32")(
    "a song file that cannot be replaced reports fileLocked and changes nothing",
    async () => {
      const rev = await writeSong(ARCHIVE_SONG);
      const songPath = join(songDir, "song.txt");
      // A read-only target makes the replacing rename fail with EPERM.
      await chmod(songPath, 0o444);
      try {
        const before = await snapshotDir();
        await expect(applyUsdbUpdate(request(rev), deps())).rejects.toThrow(
          "US_ERR:fileLocked",
        );
        expect(await snapshotDir()).toEqual(before);
        expect(await listTrash(root)).toEqual([]);
        expect(await readJournal()).toEqual([]);
      } finally {
        await chmod(songPath, 0o666);
      }
    },
  );

  test("too little free space stops before the download", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    let downloaded = false;
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({
          freeBytes: async () => 400 * 1024 * 1024,
          downloadVideo: async () => {
            downloaded = true;
          },
        }),
      ),
    ).rejects.toThrow("US_ERR:diskFull");
    expect(downloaded).toBe(false);
  });

  test("a media request without a link is refused", async () => {
    const rev = await writeSong(ARCHIVE_SONG);
    await expect(
      applyUsdbUpdate(request(rev, { media: { link: " " } }), deps()),
    ).rejects.toThrow("US_ERR:usdbNoVideoLink");
  });

  test("a locked old file changes nothing and reports fileLocked", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    const before = await snapshotDir();
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        if (from.endsWith("inst.ogg"))
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        await fsRename(from, to);
      },
    };
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({ trashFs }),
      ),
    ).rejects.toThrow("US_ERR:fileLocked");
    expect(await snapshotDir()).toEqual(before);
    expect(await listTrash(root)).toEqual([]);
    expect(await readJournal()).toEqual([]);
  });

  test("a locally changed file is refused", async () => {
    await writeSong(ARCHIVE_SONG);
    await expect(
      applyUsdbUpdate(request("not-the-revision"), deps()),
    ).rejects.toThrow("US_ERR:usdbLocalChanged");
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe(ARCHIVE_SONG);
  });
});

describe("applyUsdbUpdate keeps user edits and records incomplete states", () => {
  const EDIT = ARCHIVE_SONG.replace("old", "USER-EDIT");
  const editDuringDownload = (): Partial<ApplyDeps> => ({
    downloadVideo: async (_l, target) => {
      // An external editor saves while the video downloads.
      await writeFile(join(songDir, "song.txt"), EDIT);
      await writeFile(target, "NEW VIDEO");
    },
  });
  const busy = () => Object.assign(new Error("busy"), { code: "EBUSY" });

  test("an edit made during the download survives when the swap would fail", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        if (from.endsWith("song.mp3")) throw busy();
        await fsRename(from, to);
      },
    };
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({ ...editDuringDownload(), trashFs }),
      ),
    ).rejects.toThrow("US_ERR:usdbLocalChanged");
    expect(await snapshotDir()).toEqual({ "song.mp3": "OLD AUDIO", "song.txt": EDIT });
    expect(await listTrash(root)).toEqual([]);
    expect(await readJournal()).toEqual([]);
  });

  test("an edit made during the download is not overwritten when the swap would succeed", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps(editDuringDownload()),
      ),
    ).rejects.toThrow("US_ERR:usdbLocalChanged");
    expect(await snapshotDir()).toEqual({ "song.mp3": "OLD AUDIO", "song.txt": EDIT });
    expect(await listTrash(root)).toEqual([]);
  });

  test("a rollback that cannot put the old media back keeps the journal entry", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        if (from.endsWith("inst.ogg")) throw busy();
        await fsRename(from, to);
      },
      place: async (from, to) => {
        if (to.endsWith("song.mp3")) throw busy();
        await placeBack(from, to);
      },
    };
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({ trashFs }),
      ),
    ).rejects.toThrow("US_ERR:usdbRollbackIncomplete");
    expect(await readJournal()).toHaveLength(1);
    const media = (await listTrash(root)).find((o) => o.reason === "usdbMedia");
    expect(await readFile(join(root, media!.items[0]!.stored), "utf8")).toBe(
      "OLD AUDIO",
    );
    // The next start finishes the update.
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["finished"]);
    expect(recovered[0]?.trashOpIds).toContain(media!.id);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect(await exists(join(songDir, "vocals.ogg"))).toBe(false);
    expect(await readJournal()).toEqual([]);
  });

  test("a failed cleanup after the commit point returns cleanupPending", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        if (from.endsWith(".old")) throw busy();
        await fsRename(from, to);
      },
    };
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps({ trashFs }),
    );
    expect(result.cleanupPending).toBe(true);
    expect(result.trashOpIds).toHaveLength(1);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect(await exists(join(songDir, "song.txt.1700000000000.old"))).toBe(true);
    expect(await readJournal()).toHaveLength(1);

    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered[0]?.outcome).toBe("finished");
    expect(recovered[0]?.trashOpIds).toHaveLength(2);
    expect(recovered[0]?.trashOpIds).toContain(result.trashOpIds[0]!);
    expect(await exists(join(songDir, "song.txt.1700000000000.old"))).toBe(false);
    expect(await exists(join(songDir, USDB_SOURCE_FILE))).toBe(true);
  });
});

describe("applyUsdbUpdate in the swap window and with a broken journal", () => {
  const busy = () => Object.assign(new Error("busy"), { code: "EBUSY" });

  test("an edit saved during the swap keeps the old text in the trash", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const EDIT = "EDITED DURING SWAP";
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        if (from.endsWith("song.mp3")) {
          await writeFile(join(songDir, "song.txt"), EDIT);
          throw busy();
        }
        await fsRename(from, to);
      },
    };
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({ trashFs }),
      ),
    ).rejects.toThrow("US_ERR:fileLocked");
    expect(await snapshotDir()).toEqual({ "song.mp3": "OLD AUDIO", "song.txt": EDIT });
    const ops = await listTrash(root);
    expect(ops.map((o) => o.reason)).toEqual(["usdbText"]);
    expect(await readFile(join(root, ops[0]!.items[0]!.stored), "utf8")).toBe(
      ARCHIVE_SONG,
    );
    expect(await readJournal()).toEqual([]);
  });

  test("a journal that fails after the old text was trashed still lets recovery report it", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    let saved = "";
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        await fsRename(from, to);
        if (from.endsWith(".old")) {
          // The journal becomes unwritable right after the copy moved.
          saved = await readFile(journalFile, "utf8");
          await rm(journalFile, { force: true });
          await mkdir(journalFile);
        }
      },
    };
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps({ trashFs }),
    );
    expect(result.cleanupPending).toBe(true);
    expect(result.trashOpIds).toHaveLength(2);
    await rmdir(journalFile);
    await writeFile(journalFile, saved);
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered[0]?.outcome).toBe("finished");
    expect([...recovered[0]!.trashOpIds].sort()).toEqual([...result.trashOpIds].sort());
    expect(await exists(join(songDir, USDB_SOURCE_FILE))).toBe(true);
  });
});

describe("applyUsdbUpdate records every trash op id", () => {
  test("media and stems both stay in the journal when the rename fails", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    // A folder named video.mp4 makes the final rename fail.
    await mkdir(join(songDir, "video.mp4"));
    let atCrash = "";
    const trashFs: TrashFs = {
      rename: fsRename,
      place: async (from, to) => {
        // The journal as a crash between the stems move and the rename leaves it.
        if (!atCrash) atCrash = await readFile(journalFile, "utf8");
        if (to.endsWith("song.mp3"))
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        await placeBack(from, to);
      },
    };
    await expect(
      applyUsdbUpdate(
        request(rev, { media: { link: "https://youtu.be/x" } }),
        deps({ trashFs }),
      ),
    ).rejects.toThrow("US_ERR:usdbRollbackIncomplete");
    const ids = (entries: unknown) =>
      (entries as { trashOpIds?: string[] }[])[0]?.trashOpIds ?? [];
    expect(ids(JSON.parse(atCrash))).toHaveLength(2);
    const journal = ids(await readJournal());
    expect(journal).toHaveLength(2);
    const media = (await listTrash(root)).find((o) => o.reason === "usdbMedia")!;
    expect(journal).toContain(media.id);

    await rmdir(join(songDir, "video.mp4"));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered[0]?.outcome).toBe("finished");
    expect(recovered[0]?.trashOpIds).toContain(media.id);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
  });
});

describe("recoverJournal", () => {
  const journalEntry = (
    over: Partial<ApplyJournalEntry>,
  ): ApplyJournalEntry => ({
    songDir,
    songFile: "song.txt",
    step: "written",
    artist: "A",
    title: "T",
    oldRevision: revisionOf(ARCHIVE_SONG),
    newRevision: revisionOf("NEW TEXT"),
    oldCopy: "song.txt.1.old",
    tempVideo: "video.1.part.mp4",
    oldMedia: ["song.mp3"],
    oldStems: [],
    snapshot: sourceSnapshot(42, remote),
    baselineBefore: null,
    ...over,
  });

  test("finishes an entry that crashed after writing", async () => {
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["finished"]);
    // Real paths come back (the temp dir may be an 8.3 short name).
    expect(recovered[0]?.root).toBe(realpathSync.native(root));
    expect(recovered[0]?.writtenRevision).toBe(revisionOf("NEW TEXT"));
    expect((await readdir(songDir)).sort()).toEqual([
      "song.txt",
      USDB_SOURCE_FILE,
      "video.mp4",
    ]);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    const ops = await listTrash(root);
    expect(ops.map((o) => o.reason).sort()).toEqual(["usdbMedia", "usdbText"]);
    expect(await readJournal()).toEqual([]);
  });

  test("finishing a swap that had not started leaves media another song file uses", async () => {
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
      "duet.txt": lines("#ARTIST:A", "#TITLE:T (Duet)", "#MP3:song.mp3", "#BPM:120", ": 0 4 1 x", "E"),
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["finished"]);
    expect(await readFile(join(songDir, "song.mp3"), "utf8")).toBe("OLD AUDIO");
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect((await listTrash(root)).map((o) => o.reason)).toEqual(["usdbText"]);
    expect(await readJournal()).toEqual([]);
  });

  test("rolls back an entry that crashed after starting", async () => {
    await writeSong(ARCHIVE_SONG, {
      "video.1.part.mp4": "PARTIAL",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ step: "started" })]),
    );
    expect(
      (await recoverJournal(journalFile, [root])).map((r) => r.outcome),
    ).toEqual(["rolledBack"]);
    expect((await readdir(songDir)).sort()).toEqual(["song.mp3", "song.txt"]);
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe(ARCHIVE_SONG);
    expect(await readJournal()).toEqual([]);
  });

  test("a started entry whose new text was already written gets the old text back", async () => {
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ step: "started", tempVideo: undefined })]),
    );
    expect(
      (await recoverJournal(journalFile, [root])).map((r) => r.outcome),
    ).toEqual(["rolledBack"]);
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe(ARCHIVE_SONG);
    expect((await readdir(songDir)).sort()).toEqual(["song.mp3", "song.txt"]);
  });

  test("a written entry whose song.txt changed since is a conflict and moves no media", async () => {
    await writeSong("EDITED BY USER", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["conflict"]);
    expect(await exists(join(songDir, "video.1.part.mp4"))).toBe(false);
    expect(await exists(join(songDir, "video.mp4"))).toBe(false);
    expect(await readFile(join(songDir, "song.mp3"), "utf8")).toBe("OLD AUDIO");
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe("EDITED BY USER");
    expect(await exists(join(songDir, "song.txt.1.old"))).toBe(false);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.reason)).toEqual(["usdbText"]);
    expect(recovered[0]?.trashOpIds).toEqual([ops[0]!.id]);
    expect(await readJournal()).toEqual([]);
  });

  test("a conflict after a partly done swap finishes the swap and keeps the edit", async () => {
    await writeSong("EDITED BY USER", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
    });
    const mediaOp = await moveToTrash(
      root,
      { reason: "usdbMedia", song: { artist: "A", title: "T", relDir } },
      [join(songDir, "song.mp3")],
    );
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ trashOpIds: [mediaOp.id] })]),
    );
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["conflict"]);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe("EDITED BY USER");
    expect((await readdir(songDir)).sort()).toEqual(["song.txt", "video.mp4"]);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.reason).sort()).toEqual(["usdbMedia", "usdbText"]);
    expect([...recovered[0]!.trashOpIds].sort()).toEqual(ops.map((o) => o.id).sort());
    expect(await readJournal()).toEqual([]);
  });

  test("a conflict whose edit names video.mp4 only gets the new video, old media stay", async () => {
    const edited = ARCHIVE_SONG.replace(
      "#MP3:song.mp3",
      "#MP3:song.mp3\n#VIDEO:video.mp4",
    ).replace("old", "EDIT");
    await writeSong(edited, {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => r.outcome)).toEqual(["conflict"]);
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    expect(await readFile(join(songDir, "song.mp3"), "utf8")).toBe("OLD AUDIO");
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe(edited);
    expect((await listTrash(root)).map((o) => o.reason)).toEqual(["usdbText"]);
  });

  test("leaves entries outside the given roots alone", async () => {
    await writeSong(ARCHIVE_SONG, { "video.1.part.mp4": "PARTIAL" });
    const entry = journalEntry({ step: "started" });
    await writeFile(journalFile, JSON.stringify([entry]));
    const other = await mkdtemp(join(tmpdir(), "usdb-apply-other-"));
    try {
      expect(await recoverJournal(journalFile, [other])).toEqual([]);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
    expect(await exists(join(songDir, "video.1.part.mp4"))).toBe(true);
    expect(await readJournal()).toEqual([entry]);
  });

  test("never touches paths that leave the song folder", async () => {
    await writeSong(ARCHIVE_SONG);
    await writeFile(join(root, "victim.mp4"), "KEEP");
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ step: "started", tempVideo: "../victim.mp4" })]),
    );
    await recoverJournal(journalFile, [root]);
    expect(await readFile(join(root, "victim.mp4"), "utf8")).toBe("KEEP");
  });

  test("finishes an entry whose root is listed by a junction or symlink", async () => {
    const realDir = await realpath(songDir);
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ songDir: realDir })]),
    );
    const listed = `${root}-listed`;
    await symlink(root, listed, "junction");
    try {
      const recovered = await recoverJournal(journalFile, [listed]);
      expect(recovered.map((r) => r.outcome)).toEqual(["finished"]);
      expect(recovered[0]?.root).toBe(await realpath(root));
      expect((await readdir(songDir)).sort()).toEqual([
        "song.txt",
        USDB_SOURCE_FILE,
        "video.mp4",
      ]);
      const ops = await listTrash(root);
      expect(ops.map((o) => o.reason).sort()).toEqual(["usdbMedia", "usdbText"]);
      expect(ops.every((o) => o.song.relDir === relDir)).toBe(true);
      expect(await readJournal()).toEqual([]);
    } finally {
      if (process.platform === "win32") await rmdir(listed);
      else await unlink(listed);
    }
  });

  test("a started entry whose song file was edited since keeps the old text in the trash", async () => {
    await writeSong("EDITED BY USER", { "song.txt.1.old": ARCHIVE_SONG });
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ step: "started", tempVideo: undefined })]),
    );
    expect(
      (await recoverJournal(journalFile, [root])).map((r) => r.outcome),
    ).toEqual(["rolledBack"]);
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe("EDITED BY USER");
    expect(await readdir(songDir)).toEqual(["song.txt"]);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.reason)).toEqual(["usdbText"]);
    const stored = ops[0]!.items[0]!.stored;
    expect(await readFile(join(root, ...stored.split("/")), "utf8")).toBe(ARCHIVE_SONG);
    expect(await readJournal()).toEqual([]);
  });

  test("finishing a written entry removes the yt-dlp leftovers, on every path", async () => {
    const leftovers = {
      "video.1.part.f137.mp4": "FORMAT",
      "video.1.part.mp4.part": "PART",
      "video.1.part.mp4.ytdl": "STATE",
    };
    // Swap finished by recovery.
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "song.mp3": "OLD AUDIO",
      ...leftovers,
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    await recoverJournal(journalFile, [root]);
    expect((await readdir(songDir)).sort()).toEqual(["song.txt", USDB_SOURCE_FILE, "video.mp4"]);

    // An edit names the missing video.mp4 (needsNewVideo): only the video arrives.
    await rm(songDir, { recursive: true, force: true });
    await mkdir(songDir);
    await writeSong("#MP3:video.mp4\n#VIDEO:video.mp4\n#BPM:120\n: 0 4 1 x\nE\n", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      ...leftovers,
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({ oldMedia: [] })]));
    expect((await recoverJournal(journalFile, [root])).map((r) => r.outcome)).toEqual(["conflict"]);
    expect((await readdir(songDir)).sort()).toEqual(["song.txt", "video.mp4"]);

    // The temporary video already took its name before the crash.
    await rm(songDir, { recursive: true, force: true });
    await mkdir(songDir);
    await writeSong("NEW TEXT", { "song.txt.1.old": ARCHIVE_SONG, "video.mp4": "NEW VIDEO", ...leftovers });
    await writeFile(journalFile, JSON.stringify([journalEntry({ oldMedia: [] })]));
    await recoverJournal(journalFile, [root]);
    expect((await readdir(songDir)).sort()).toEqual(["song.txt", USDB_SOURCE_FILE, "video.mp4"]);
  });

  test("a leftover that cannot be removed does not block recovery", async () => {
    await writeSong("NEW TEXT", {
      "song.txt.1.old": ARCHIVE_SONG,
      "video.1.part.mp4": "NEW VIDEO",
      "video.1.part.mp4.part": "LOCKED",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(journalFile, JSON.stringify([journalEntry({})]));
    const realRm = fsPromises.rm;
    const spy = spyOn(fsPromises, "rm").mockImplementation(async (path, options) => {
      if (String(path).endsWith("video.1.part.mp4.part"))
        throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
      return realRm(path, options);
    });
    try {
      const recovered = await recoverJournal(journalFile, [root]);
      expect(recovered.map((r) => r.outcome)).toEqual(["finished"]);
      expect(recovered[0]?.writtenRevision).toBe(revisionOf("NEW TEXT"));
    } finally {
      spy.mockRestore();
    }
    expect((await readdir(songDir)).sort()).toEqual([
      "song.txt",
      USDB_SOURCE_FILE,
      "video.1.part.mp4.part",
      "video.mp4",
    ]);
    expect((await listTrash(root)).map((o) => o.reason).sort()).toEqual(["usdbMedia", "usdbText"]);
    expect(await readJournal()).toEqual([]);
  });

  test("an interrupted reload removes every yt-dlp leftover of its temporary video", async () => {
    await writeSong(ARCHIVE_SONG, {
      "video.1.part.mp4": "PARTIAL",
      "video.1.part.f137.mp4": "FORMAT",
      "video.1.part.mp4.part": "PART",
      "video.1.part.mp4.ytdl": "STATE",
      "video.12.part.mp4": "OTHER RUN",
      "video.1.partial.mp4": "NOT OURS",
      "song.mp3": "OLD AUDIO",
    });
    await writeFile(
      journalFile,
      JSON.stringify([journalEntry({ step: "started" })]),
    );
    await recoverJournal(journalFile, [root]);
    expect((await readdir(songDir)).sort()).toEqual([
      "song.mp3",
      "song.txt",
      "video.1.partial.mp4",
      "video.12.part.mp4",
    ]);
  });
});

describe("undoUsdbApply", () => {
  test("puts text and media back and removes the new baseline", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    const before = await snapshotDir();
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x", videoGap: "148.2" } }),
      deps(),
    );
    expect(await undoUsdbApply(root, songDir, appliedEntry(result))).toBe(
      "undone",
    );
    expect(await snapshotDir()).toEqual(before);
    // The undone update itself stays recoverable in the trash.
    const reasons = (await listTrash(root)).map((o) => o.reason).sort();
    expect(reasons).toEqual(["usdbMedia", "usdbText"]);
  });

  test("restores the previous baseline", async () => {
    const rev = await writeSong(ARCHIVE_SONG);
    await writeFile(join(songDir, USDB_SOURCE_FILE), '{"old":true}');
    const result = await applyUsdbUpdate(request(rev), deps());
    expect(await undoUsdbApply(root, songDir, appliedEntry(result))).toBe(
      "undone",
    );
    expect(await readFile(join(songDir, USDB_SOURCE_FILE), "utf8")).toBe(
      '{"old":true}',
    );
    expect(await readFile(join(songDir, "song.txt"), "utf8")).toBe(ARCHIVE_SONG);
  });

  test("an undo that cannot restore puts the newer state back", async () => {
    const text = ARCHIVE_SONG.replace(
      "#BPM:120",
      "#VOCALS:vocals.ogg\n#INSTRUMENTAL:inst.ogg\n#BPM:120",
    );
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "inst.ogg": "I",
    });
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    );
    const after = await snapshotDir();
    const trashFs: TrashFs = {
      rename: fsRename,
      place: async (from, to) => {
        if (to.endsWith("vocals.ogg"))
          throw Object.assign(new Error("busy"), { code: "EBUSY" });
        await placeBack(from, to);
      },
    };
    await expect(
      undoUsdbApply(root, songDir, appliedEntry(result), trashFs),
    ).rejects.toThrow("US_ERR:fileLocked");
    expect(await snapshotDir()).toEqual(after);
    const stored: string[] = [];
    for (const op of await listTrash(root))
      for (const item of op.items)
        stored.push(await readFile(join(root, item.stored), "utf8"));
    expect(stored.sort()).toEqual(["I", "OLD AUDIO", "V", text].sort());
  });

  test("the folder is never without its song file during an undo (crash safety)", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    );
    const songPath = join(songDir, "song.txt");
    const missing: string[] = [];
    const check = async (step: string) => {
      if (!(await exists(songPath))) missing.push(step);
    };
    const trashFs: TrashFs = {
      rename: async (from, to) => {
        await check("rename");
        await fsRename(from, to);
      },
      place: async (from, to) => {
        await check("place");
        await placeBack(from, to);
      },
      replace: async (from, to) => {
        await check("replace");
        await replaceWithCopy(from, to);
      },
    };
    expect(await undoUsdbApply(root, songDir, appliedEntry(result), trashFs)).toBe("undone");
    expect(missing).toEqual([]);
    expect(await readFile(songPath, "utf8")).toBe(ARCHIVE_SONG);
    expect((await readdir(songDir)).sort()).toEqual(["song.mp3", "song.txt"]);
  });

  test("an undo that fails after overwriting the song file keeps the copy of the written text", async () => {
    const rev = await writeSong(ARCHIVE_SONG);
    const result = await applyUsdbUpdate(request(rev), deps());
    const written = await readFile(join(songDir, "song.txt"), "utf8");
    const trashFs: TrashFs = {
      rename: fsRename,
      replace: async (from, to) => {
        await replaceWithCopy(from, to);
        throw new Error("failed after the overwrite");
      },
    };
    await expect(undoUsdbApply(root, songDir, appliedEntry(result), trashFs)).rejects.toThrow(
      "failed after the overwrite",
    );
    const stored: string[] = [];
    for (const op of await listTrash(root))
      for (const item of op.items) stored.push(await readFile(join(root, item.stored), "utf8"));
    expect([await readFile(join(songDir, "song.txt"), "utf8"), ...stored]).toContain(written);
  });

  test("a file changed since is left alone", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const result = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    );
    await writeFile(join(songDir, "song.txt"), "EDITED");
    const before = await snapshotDir();
    const trashBefore = await listTrash(root);
    expect(await undoUsdbApply(root, songDir, appliedEntry(result))).toBe(
      "changedSince",
    );
    expect(await snapshotDir()).toEqual(before);
    expect(await listTrash(root)).toEqual(trashBefore);
  });
});


describe("a song file by any name (#56)", () => {
  const NAMED = "A - T.txt";

  const writeNamed = async (text: string, extra: Record<string, string> = {}) => {
    await writeFile(join(songDir, NAMED), text);
    for (const [name, content] of Object.entries(extra))
      await writeFile(join(songDir, name), content);
    return revisionOf(await readFile(join(songDir, NAMED)));
  };

  test("apply keeps the name, its copy and trash origin follow it, undo puts it back", async () => {
    const rev = await writeNamed(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    const before = await snapshotDir();
    const result = await applyUsdbUpdate(
      request(rev, { songFile: NAMED }),
      deps({ now: () => new Date(7) }),
    );
    expect((await readdir(songDir)).sort()).toEqual([
      NAMED,
      "song.mp3",
      USDB_SOURCE_FILE,
    ]);
    const written = await readFile(join(songDir, NAMED), "utf8");
    expect(written).toContain(": 0 8 12 new");
    const ops = await listTrash(root);
    expect(ops.map((o) => o.items.map((i) => i.from))).toEqual([[`${relDir}/${NAMED}`]]);
    expect(await readJournal()).toEqual([]);

    const undone = await undoUsdbApply(root, songDir, {
      ...appliedEntry(result),
      songFile: NAMED,
    });
    expect(undone).toBe("undone");
    expect(await snapshotDir()).toEqual(before);
  });

  test("the journal stores the name and a copy named after it", async () => {
    const rev = await writeNamed(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    let entry: Record<string, unknown> | undefined;
    await expect(
      applyUsdbUpdate(
        request(rev, { songFile: NAMED, media: { link: "https://youtu.be/x" } }),
        deps({
          now: () => new Date(5),
          downloadVideo: async (_link, target) => {
            entry = ((await readJournal()) as Record<string, unknown>[])[0];
            await writeFile(target, "NEW VIDEO");
          },
          probeDuration: async () => 1,
        }),
      ),
    ).rejects.toThrow();
    expect(entry?.songFile).toBe(NAMED);
    expect(entry?.oldCopy).toBe(`${NAMED}.5.old`);
    // Rolled back: the folder is as before, under its own name.
    expect((await readdir(songDir)).sort()).toEqual([NAMED, "song.mp3"]);
  });

  test("an entry for song.txt is written with its name", async () => {
    const rev = await writeSong(ARCHIVE_SONG, { "song.mp3": "OLD AUDIO" });
    let entry: Record<string, unknown> | undefined;
    await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps({
        now: () => new Date(5),
        downloadVideo: async (_link, target) => {
          entry = ((await readJournal()) as Record<string, unknown>[])[0];
          await writeFile(target, "NEW VIDEO");
        },
      }),
    );
    expect(entry?.songFile).toBe("song.txt");
    expect(entry?.oldCopy).toBe("song.txt.5.old");
  });

  test("recovery finishes a named entry and trashes the old text under its name", async () => {
    await writeNamed("NEW TEXT", {
      [`${NAMED}.1.old`]: ARCHIVE_SONG,
      "song.mp3": "OLD AUDIO",
    });
    const entry: ApplyJournalEntry = {
      songDir,
      songFile: NAMED,
      step: "written",
      artist: "A",
      title: "T",
      oldRevision: revisionOf(ARCHIVE_SONG),
      newRevision: revisionOf("NEW TEXT"),
      oldCopy: `${NAMED}.1.old`,
      oldMedia: [],
      oldStems: [],
      snapshot: sourceSnapshot(42, remote),
      baselineBefore: null,
    };
    await writeFile(journalFile, JSON.stringify([entry]));
    const recovered = await recoverJournal(journalFile, [root]);
    expect(recovered.map((r) => [r.outcome, r.songFile])).toEqual([["finished", NAMED]]);
    expect((await readdir(songDir)).sort()).toEqual([NAMED, "song.mp3", USDB_SOURCE_FILE]);
    const ops = await listTrash(root);
    expect(ops.map((o) => o.items[0]?.from)).toEqual([`${relDir}/${NAMED}`]);
  });

  test("a journal copy name that does not belong to the song file is not acted on", async () => {
    await writeNamed("NEW TEXT", { "song.txt.1.old": ARCHIVE_SONG, "other.txt.1.old": "X" });
    const base = {
      songDir,
      step: "started" as const,
      artist: "A",
      title: "T",
      oldRevision: revisionOf(ARCHIVE_SONG),
      newRevision: revisionOf("NEW TEXT"),
      oldMedia: [],
      oldStems: [],
      snapshot: sourceSnapshot(42, remote),
      baselineBefore: null,
    };
    await writeFile(
      journalFile,
      JSON.stringify([
        { ...base, songFile: NAMED, oldCopy: "song.txt.1.old" },
        { ...base, songFile: NAMED, oldCopy: "other.txt.1.old" },
        { ...base, songFile: "../escape.txt", oldCopy: "../escape.txt.1.old" },
        { ...base, songFile: "notes.md", oldCopy: "notes.md.1.old" },
      ]),
    );
    expect(await recoverJournal(journalFile, [root])).toEqual([]);
    expect(await readFile(join(songDir, NAMED), "utf8")).toBe("NEW TEXT");
  });
});

describe("song file names exactly as on disk", () => {
  test("a USDB apply keeps SONG.TXT in its case", async () => {
    await writeFile(join(songDir, "SONG.TXT"), ARCHIVE_SONG);
    await writeFile(join(songDir, "song.mp3"), "OLD AUDIO");
    const found = await resolveSongFile(songDir);
    expect(found).toEqual({ kind: "found", name: "SONG.TXT" });
    const rev = revisionOf(await readFile(join(songDir, "SONG.TXT")));
    await applyUsdbUpdate(request(rev, { songFile: "SONG.TXT" }), deps());
    const names = await readdir(songDir);
    expect(names).toContain("SONG.TXT");
    expect(names).not.toContain("song.txt");
    expect(await readFile(join(songDir, "SONG.TXT"), "utf8")).toContain(": 0 8 12 new");
  });

  test("a name with a leading space is applied, not refused", async () => {
    const name = " A - T.txt";
    await writeFile(join(songDir, name), ARCHIVE_SONG);
    expect(await resolveSongFile(songDir)).toEqual({ kind: "found", name });
    const rev = revisionOf(await readFile(join(songDir, name)));
    await applyUsdbUpdate(request(rev, { songFile: name }), deps());
    expect(await readFile(join(songDir, name), "utf8")).toContain(": 0 8 12 new");
  });
});

describe("applyUsdbUpdate keeps the song file's encoding", () => {
  const umlautRemote = parseLyrics(
    `<textarea>${lines(
      "#ARTIST:\u00c4rzte",
      "#TITLE:Schrei",
      "#BPM:200",
      "#GAP:1000",
      ": 0 4 5 \u00dc",
      ": 4 4 5 ber",
      "E",
    )}</textarea>`,
  )!;
  const writeBytes = async (bytes: Uint8Array) => {
    await writeFile(join(songDir, "song.txt"), bytes);
    return revisionOf(bytes);
  };

  test("a Windows-1252 file stays Windows-1252 with its #ENCODING; undo restores the exact bytes", async () => {
    const old = Buffer.from(
      "#ARTIST:\xc4rzte\n#TITLE:Schrei\n#ENCODING:CP1252\n#BPM:200\n#GAP:1000\n#MP3:a.mp3\n: 0 4 5 \xdc\n: 4 4 5 old\nE\n",
      "latin1",
    );
    const rev = await writeBytes(old);
    const result = await applyUsdbUpdate(request(rev, { remote: umlautRemote }), deps());
    const written = await readFile(join(songDir, "song.txt"));
    expect(written.toString("latin1")).toBe(
      "#ARTIST:\xc4rzte\n#TITLE:Schrei\n#BPM:200\n#GAP:1000\n#ENCODING:CP1252\n#MP3:a.mp3\n: 0 4 5 \xdc\n: 4 4 5 ber\nE\n",
    );
    expect(result.writtenRevision).toBe(revisionOf(written));
    expect(await undoUsdbApply(root, songDir, appliedEntry(result))).toBe("undone");
    expect([...(await readFile(join(songDir, "song.txt")))]).toEqual([...old]);
  });

  test("a UTF-8 file keeps its BOM", async () => {
    const old = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(lines("#ARTIST:\u00c4rzte", "#TITLE:Schrei", "#BPM:200", "#GAP:1000", ": 0 4 5 \u00dc", ": 4 4 5 old", "E")),
    ]);
    const rev = await writeBytes(old);
    const result = await applyUsdbUpdate(request(rev, { remote: umlautRemote }), deps());
    const written = await readFile(join(songDir, "song.txt"));
    expect([...written.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(written.subarray(3).toString("utf8")).toContain(": 4 4 5 ber");
    expect(result.writtenRevision).toBe(revisionOf(written));
  });

  test("a character Windows-1252 cannot hold makes the file UTF-8 with BOM", async () => {
    const cjk = parseLyrics(
      `<textarea>${lines("#ARTIST:\u00c4rzte", "#TITLE:Schrei", "#BPM:200", "#GAP:1000", ": 0 4 5 \u3042", ": 4 4 5 ber", "E")}</textarea>`,
    )!;
    const old = Buffer.from(
      "#ARTIST:\xc4rzte\n#TITLE:Schrei\n#ENCODING:CP1252\n#BPM:200\n#GAP:1000\n: 0 4 5 \xdc\n: 4 4 5 old\nE\n",
      "latin1",
    );
    const rev = await writeBytes(old);
    const result = await applyUsdbUpdate(request(rev, { remote: cjk }), deps());
    const written = await readFile(join(songDir, "song.txt"));
    expect([...written.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = written.subarray(3).toString("utf8");
    expect(text).toContain("\u3042");
    expect(text).toContain("#ARTIST:\u00c4rzte");
    expect(text).not.toContain("#ENCODING");
    expect(result.writtenRevision).toBe(revisionOf(written));
  });
});

describe("applyUsdbUpdate with media another song file uses", () => {
  const DUET = lines(
    "#ARTIST:A",
    "#TITLE:T (Duet)",
    "#MP3:song.mp3",
    "#VOCALS:vocals.ogg",
    "#BPM:120",
    "#GAP:9800",
    "P1",
    ": 0 4 12 x",
    "E",
  );

  test("refuses the reload and changes nothing when another .txt names the audio", async () => {
    const rev = await writeSong(ARCHIVE_SONG, {
      "song.mp3": "OLD AUDIO",
      "A - T (Duet).txt": DUET,
    });
    const before = await snapshotDir();
    let downloaded = false;
    const error = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps({
        downloadVideo: async () => {
          downloaded = true;
        },
      }),
    ).catch((e) => e);
    expect(String(error)).toContain("usdbMediaShared");
    expect(downloaded).toBe(false);
    expect(await snapshotDir()).toEqual(before);
    expect(await listTrash(root)).toEqual([]);
    expect(await readJournal()).toEqual([]);
  });

  test("refuses when another .txt names a stem or the stray video.mp4", async () => {
    const text = ARCHIVE_SONG.replace("#BPM:120", "#VOCALS:vocals.ogg\n#BPM:120");
    const rev = await writeSong(text, {
      "song.mp3": "OLD AUDIO",
      "vocals.ogg": "V",
      "duet.txt": DUET.replace("#MP3:song.mp3", "#MP3:other.mp3"),
    });
    const error = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    ).catch((e) => e);
    expect(String(error)).toContain("usdbMediaShared");
    await writeFile(
      join(songDir, "duet.txt"),
      DUET.replace("#MP3:song.mp3", "#VIDEO:video.mp4").replace("#VOCALS:vocals.ogg\n", ""),
    );
    await writeFile(join(songDir, "video.mp4"), "STRAY");
    const again = await applyUsdbUpdate(
      request(rev, { media: { link: "https://youtu.be/x" } }),
      deps(),
    ).catch((e) => e);
    expect(String(again)).toContain("usdbMediaShared");
  });

  test("a .txt that is no song, or a text-only update, does not block", async () => {
    const rev = await writeSong(ARCHIVE_SONG, {
      "song.mp3": "OLD AUDIO",
      "readme.txt": "#MP3:song.mp3\nnot a song",
    });
    await applyUsdbUpdate(request(rev, { media: { link: "https://youtu.be/x" } }), deps());
    expect(await readFile(join(songDir, "video.mp4"), "utf8")).toBe("NEW VIDEO");
    await rm(root, { recursive: true, force: true });
    await mkdir(songDir, { recursive: true });
    const rev2 = await writeSong(ARCHIVE_SONG, {
      "song.mp3": "OLD AUDIO",
      "A - T (Duet).txt": DUET,
    });
    await applyUsdbUpdate(request(rev2), deps());
    expect(await readFile(join(songDir, "song.mp3"), "utf8")).toBe("OLD AUDIO");
  });
});
