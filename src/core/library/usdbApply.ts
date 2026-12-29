// src/core/library/usdbApply.ts
// Takes a USDB update over into a song folder of the user's library. Nothing
// is ever deleted: the old song.txt and every replaced media or stem file
// go to the app's trash (trash.ts). A journal entry is written before the
// first change, so a crash in the middle is rolled back or finished on the
// next start (recoverJournal).
//
// Order (spec "Änderungen nach der Gegenprüfung", point 7):
// 1. local revision check, journal entry "started";
// 2. with media: free space, download into a temporary name, duration check;
// 3. copy of the old song.txt, new text written atomically, journal "written";
// 4. old media and stems to the trash, the temporary video takes its name,
//    the old song.txt copy to the trash;
// 5. usdbSource.json, journal entry removed.
// Until step 3 is complete the old files are untouched; a failure in step 4
// puts everything back.

import {
  copyFile,
  lstat,
  readFile,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ParsedLyrics } from "../api/usdb/lyrics.ts";
import { codedError } from "../codedError.ts";
import { decodeSongBytes, mediaInside } from "../edit/songFile.ts";
import {
  beatToMs,
  headerNumber,
  headerValue,
  parseSongTxt,
  timingOf,
  type SongTxt,
} from "../edit/songTxt.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import {
  listTrash,
  moveToTrash,
  restoreTrash,
  type TrashFs,
  type TrashOp,
} from "./trash.ts";
import { mergeUsdbUpdate } from "./usdbMerge.ts";
import type { UsdbAppliedEntry } from "./usdbStore.ts";
import {
  remoteTextOf,
  revisionOf,
  sourceSnapshot,
  USDB_SOURCE_FILE,
} from "./usdbUpdates.ts";

const SONG_FILE = "song.txt";
const VIDEO_FILE = "video.mp4";
const MEDIA_KEYS = ["MP3", "AUDIO", "VIDEO"];
const STEM_KEYS = ["VOCALS", "INSTRUMENTAL"];
const MIN_FREE_BYTES = 500 * 1024 * 1024;

/** Names this module creates; a journal entry naming anything else is not acted on. */
const OLD_COPY = /^song\.txt\.\d+\.old$/;
const TEMP_VIDEO = /^video\.\d+\.part\.mp4$/;

export type ApplyDeps = {
  downloadVideo: (
    link: string,
    target: string,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** Seconds. */
  probeDuration: (path: string) => Promise<number>;
  /** null when unknown; the apply then goes ahead. */
  freeBytes: (dir: string) => Promise<number | null>;
  journalFile: string;
  now?: () => Date;
  /** File moves of the trash (tests inject locked files here). */
  trashFs?: TrashFs;
};

export type ApplyRequest = {
  root: string;
  /** Real path of the song folder, inside `root`. */
  songDir: string;
  relDir: string;
  apiId: number;
  artist: string;
  title: string;
  expectedLocalRevision: string;
  remote: NonNullable<ParsedLyrics>;
  /** Only for timing updates with a USDB video link. */
  media?: { link: string; videoGap?: string };
  signal?: AbortSignal;
};

export type ApplyResult = {
  writtenRevision: string;
  trashOpIds: string[];
  baselineBefore: string | null;
};

/** One open apply. File names are relative to songDir, with "/". */
export type ApplyJournalEntry = {
  songDir: string;
  step: "started" | "written";
  artist: string;
  title: string;
  oldRevision: string;
  newRevision: string;
  oldCopy: string;
  tempVideo?: string;
  oldMedia: string[];
  oldStems: string[];
  snapshot: ReturnType<typeof sourceSnapshot>;
  baselineBefore: string | null;
};

const errnoCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

const isFile = (path: string): Promise<boolean> =>
  lstat(path).then(
    (info) => info.isFile(),
    () => false,
  );

const readOrNull = async (path: string): Promise<Buffer | null> => {
  try {
    return await readFile(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  }
};

const slashed = (path: string) => path.split(sep).join("/");

const relDirOf = (root: string, songDir: string) =>
  slashed(relative(root, songDir));

/** True if `inner` is `outer` or lies below it. */
const within = (outer: string, inner: string): boolean => {
  const back = relative(outer, inner);
  return back !== ".." && !back.startsWith(`..${sep}`) && !isAbsolute(back);
};

const sameFile = (a: string, b: string) =>
  process.platform === "win32"
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b);

/**
 * Existing regular files behind the header keys, inside the song folder,
 * without song.txt and without the paths in `skip`.
 */
const filesBehind = async (
  songDir: string,
  song: SongTxt,
  keys: string[],
  skip: string[] = [],
): Promise<string[]> => {
  const found: string[] = [];
  for (const key of keys) {
    const path = mediaInside(songDir, headerValue(song, key));
    if (!path || sameFile(path, join(songDir, SONG_FILE))) continue;
    if ([...skip, ...found].some((p) => sameFile(p, path))) continue;
    if (await isFile(path)) found.push(path);
  }
  return found;
};

/** Seconds the media must last: end of the last note and #END, whichever is later. */
const requiredSeconds = (text: string): number => {
  const song = parseSongTxt(text);
  const timing = timingOf(song);
  let ms = 0;
  if (timing)
    for (const track of song.tracks)
      for (const note of track.notes)
        ms = Math.max(ms, beatToMs(timing, note.beat + note.length));
  const end = headerNumber(song, "END");
  if (end !== undefined) ms = Math.max(ms, end);
  return ms / 1000;
};

// --- journal -------------------------------------------------------------

const isEntry = (value: unknown): value is ApplyJournalEntry => {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  const strings = (v: unknown) =>
    Array.isArray(v) && v.every((s) => typeof s === "string");
  return (
    typeof e.songDir === "string" &&
    isAbsolute(e.songDir) &&
    (e.step === "started" || e.step === "written") &&
    typeof e.oldRevision === "string" &&
    typeof e.newRevision === "string" &&
    typeof e.oldCopy === "string" &&
    OLD_COPY.test(e.oldCopy) &&
    (e.tempVideo === undefined ||
      (typeof e.tempVideo === "string" && TEMP_VIDEO.test(e.tempVideo))) &&
    strings(e.oldMedia) &&
    strings(e.oldStems) &&
    typeof e.snapshot === "object" &&
    e.snapshot !== null &&
    (e.baselineBefore === null || typeof e.baselineBefore === "string")
  );
};

/** Valid entries. A broken journal is set aside rather than lost. */
const readJournal = async (file: string): Promise<ApplyJournalEntry[]> => {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value)) return value.filter(isEntry);
  } catch {
    // Set aside below.
  }
  await rename(file, `${file}.broken-${Date.now()}`);
  return [];
};

const sameEntry = (a: ApplyJournalEntry, b: ApplyJournalEntry) =>
  sameFile(a.songDir, b.songDir) && a.oldCopy === b.oldCopy;

/** Read-modify-write; never calls writeJson inside, which would wait on itself. */
const changeJournal = (
  file: string,
  change: (entries: ApplyJournalEntry[]) => ApplyJournalEntry[],
): Promise<void> =>
  serializeFile(file, async () => {
    const before = await readJournal(file);
    const after = change(before);
    if (before.length === 0 && after.length === 0) {
      await rm(file, { force: true });
      return;
    }
    await atomicWrite(file, JSON.stringify(after, null, 2));
  });

/** Adds or updates the entry; an older open entry of the same folder stays for recovery. */
const putEntry = (file: string, entry: ApplyJournalEntry) =>
  changeJournal(file, (entries) => [
    ...entries.filter((e) => !sameEntry(e, entry)),
    entry,
  ]);

const dropEntry = (file: string, entry: ApplyJournalEntry) =>
  changeJournal(file, (entries) => entries.filter((e) => !sameEntry(e, entry)));

// --- the steps shared by apply and recovery --------------------------------

type Moved = { root: string; song: TrashOp["song"]; trashFs?: TrashFs };

/** Step 4 without the text copy: old media and stems out, new video in. Returns the trash op ids. */
const replaceMedia = async (
  ctx: Moved,
  songDir: string,
  media: string[],
  stems: string[],
  tempPath: string,
): Promise<string[]> => {
  const ids: string[] = [];
  try {
    if (media.length > 0)
      ids.push(
        (await moveToTrash(ctx.root, { reason: "usdbMedia", song: ctx.song }, media, ctx.trashFs)).id,
      );
    if (stems.length > 0)
      ids.push(
        (await moveToTrash(ctx.root, { reason: "usdbStems", song: ctx.song }, stems, ctx.trashFs)).id,
      );
    // fs.rename replaces on Windows; the old video.mp4 is in `media`, so the name is free.
    await rename(tempPath, join(songDir, VIDEO_FILE));
  } catch (error) {
    // The origins are free again (nothing took their place), so this puts
    // every file back; one that cannot go back stays in the trash, not lost.
    for (const id of [...ids].reverse())
      await restoreTrash(ctx.root, id, ctx.trashFs).catch(() => {});
    throw error;
  }
  return ids;
};

const trashOldCopy = async (ctx: Moved, copyPath: string): Promise<string> =>
  (
    await moveToTrash(
      ctx.root,
      { reason: "usdbText", song: ctx.song },
      [{ file: copyPath, from: `${ctx.song.relDir}/${SONG_FILE}` }],
      ctx.trashFs,
    )
  ).id;

// --- apply -----------------------------------------------------------------

/**
 * Applies one update. Callers pass a validated real songDir and its root.
 * Throws `usdbLocalChanged`, `usdbNoVideoLink`, `diskFull`,
 * `usdbVideoTooShort`, `fileLocked` and the merge's coded errors; in every
 * such case the song folder is as before.
 */
export const applyUsdbUpdate = (
  req: ApplyRequest,
  deps: ApplyDeps,
): Promise<ApplyResult> =>
  serializeFile(join(req.songDir, SONG_FILE), () => applyLocked(req, deps));

const applyLocked = async (
  req: ApplyRequest,
  deps: ApplyDeps,
): Promise<ApplyResult> => {
  const { root, songDir } = req;
  const songPath = join(songDir, SONG_FILE);
  const localBytes = await readFile(songPath);
  if (revisionOf(localBytes) !== req.expectedLocalRevision)
    throw codedError("usdbLocalChanged");
  if (req.media && !req.media.link.trim()) throw codedError("usdbNoVideoLink");

  // Throws before anything is touched if the offset cannot be folded in.
  const localText = decodeSongBytes(localBytes).text;
  const newText = mergeUsdbUpdate(
    localText,
    remoteTextOf(req.remote),
    req.media ? { file: VIDEO_FILE, videoGap: req.media.videoGap } : undefined,
  ).text;
  const newRevision = revisionOf(newText);

  let media: string[] = [];
  let stems: string[] = [];
  if (req.media) {
    const local = parseSongTxt(localText);
    media = await filesBehind(songDir, local, MEDIA_KEYS);
    // A stray video.mp4 would be replaced by the new one: it goes too.
    const stray = join(songDir, VIDEO_FILE);
    if (!media.some((p) => sameFile(p, stray)) && (await isFile(stray)))
      media.push(stray);
    stems = await filesBehind(songDir, local, STEM_KEYS, media);
    const free = await deps.freeBytes(songDir);
    if (free !== null) {
      let size = 0;
      for (const path of media) size += (await lstat(path)).size;
      if (free < MIN_FREE_BYTES + 3 * size) throw codedError("diskFull");
    }
  }

  const ts = (deps.now?.() ?? new Date()).getTime();
  const oldCopy = `${SONG_FILE}.${ts}.old`;
  const copyPath = join(songDir, oldCopy);
  const tempVideo = req.media ? `video.${ts}.part.mp4` : undefined;
  const tempPath = tempVideo ? join(songDir, tempVideo) : null;
  const baselinePath = join(songDir, USDB_SOURCE_FILE);
  const baselineBefore =
    (await readOrNull(baselinePath))?.toString("utf8") ?? null;
  const ctx: Moved = {
    root,
    song: { artist: req.artist, title: req.title, relDir: relDirOf(root, songDir) },
    trashFs: deps.trashFs,
  };
  const entry: ApplyJournalEntry = {
    songDir,
    step: "started",
    artist: req.artist,
    title: req.title,
    oldRevision: req.expectedLocalRevision,
    newRevision,
    oldCopy,
    ...(tempVideo ? { tempVideo } : {}),
    oldMedia: media.map((p) => slashed(relative(songDir, p))),
    oldStems: stems.map((p) => slashed(relative(songDir, p))),
    snapshot: sourceSnapshot(req.apiId, req.remote),
    baselineBefore,
  };
  await putEntry(deps.journalFile, entry);

  /** Back to the state before the apply; the journal entry goes last. */
  const rollBack = async () => {
    const current = await readOrNull(songPath);
    if (current && revisionOf(current) === newRevision)
      await atomicWrite(songPath, localBytes);
    if (tempPath) await rm(tempPath, { force: true });
    await rm(copyPath, { force: true });
    await dropEntry(deps.journalFile, entry);
  };
  const failWith = async (error: unknown): Promise<never> => {
    // If the rollback fails too, the entry stays and recoverJournal finishes it.
    await rollBack().catch(() => {});
    throw error;
  };

  try {
    if (req.media && tempPath) {
      await deps.downloadVideo(req.media.link, tempPath, req.signal);
      const seconds = await deps.probeDuration(tempPath);
      if (!(seconds >= requiredSeconds(newText)))
        throw codedError("usdbVideoTooShort");
    }
    await copyFile(songPath, copyPath);
    await atomicWrite(songPath, newText);
    await putEntry(deps.journalFile, { ...entry, step: "written" });
  } catch (error) {
    return failWith(error);
  }

  const trashOpIds: string[] = [];
  if (tempPath) {
    try {
      trashOpIds.push(...(await replaceMedia(ctx, songDir, media, stems, tempPath)));
    } catch (error) {
      return failWith(error);
    }
  }
  // From here on the new state is complete; a failure leaves the entry
  // "written" and recoverJournal tidies up.
  trashOpIds.push(await trashOldCopy(ctx, copyPath));
  await atomicWrite(baselinePath, JSON.stringify(entry.snapshot));
  await dropEntry(deps.journalFile, entry);
  return { writtenRevision: newRevision, trashOpIds, baselineBefore };
};

// --- recovery ----------------------------------------------------------------

/** Existing files of a journal list; names that would leave the folder are skipped. */
const journalFiles = async (songDir: string, names: string[]) => {
  const found: string[] = [];
  for (const name of names) {
    const path = mediaInside(songDir, name);
    if (path && !sameFile(path, join(songDir, SONG_FILE)) && (await isFile(path)))
      found.push(path);
  }
  return found;
};

/** Crash before the new state was complete: the old one comes back. */
const rollBackStarted = async (entry: ApplyJournalEntry) => {
  const { songDir } = entry;
  const songPath = join(songDir, SONG_FILE);
  const copyPath = join(songDir, entry.oldCopy);
  const copy = await readOrNull(copyPath);
  if (copy) {
    const current = await readOrNull(songPath);
    const written = current !== null && revisionOf(current) === entry.newRevision;
    const complete = revisionOf(copy) === entry.oldRevision;
    if (written && complete) await atomicWrite(songPath, copy);
    // A torn copy is only removed while song.txt is still the old file.
    if (complete || !written) await rm(copyPath, { force: true });
  }
  if (entry.tempVideo) await rm(join(songDir, entry.tempVideo), { force: true });
};

/** Crash after the new text was written: steps 4 and 5 are finished. */
const finishWritten = async (root: string, entry: ApplyJournalEntry) => {
  const { songDir } = entry;
  const ctx: Moved = {
    root,
    song: { artist: entry.artist, title: entry.title, relDir: relDirOf(root, songDir) },
  };
  const tempPath = entry.tempVideo ? join(songDir, entry.tempVideo) : null;
  // The rename is the last media step: without the temporary file it is done.
  if (tempPath && (await isFile(tempPath))) {
    const media = await journalFiles(songDir, entry.oldMedia);
    const stray = join(songDir, VIDEO_FILE);
    if (!media.some((p) => sameFile(p, stray)) && (await isFile(stray)))
      media.push(stray);
    const stems = await journalFiles(songDir, entry.oldStems);
    await replaceMedia(ctx, songDir, media, stems, tempPath);
  }
  const copyPath = join(songDir, entry.oldCopy);
  if (await isFile(copyPath)) await trashOldCopy(ctx, copyPath);
  await atomicWrite(join(songDir, USDB_SOURCE_FILE), JSON.stringify(entry.snapshot));
};

/** The root whose real path contains the real song folder, or null. */
const rootOf = async (roots: string[], songDir: string): Promise<string | null> => {
  let real: string;
  try {
    real = await realpath(songDir);
  } catch {
    return null;
  }
  for (const root of roots) {
    try {
      const realRoot = await realpath(root);
      if (within(realRoot, real) && relative(realRoot, real) !== "") return root;
    } catch {
      // Offline root.
    }
  }
  return null;
};

/**
 * Rolls back ("started") or finishes ("written") every open journal entry
 * whose song folder lies in one of `roots`. Others (an offline drive) stay
 * for a later start, as do entries whose recovery fails. Returns how many
 * entries were settled.
 */
export const recoverJournal = async (
  journalFile: string,
  roots: string[],
): Promise<number> => {
  const entries = await serializeFile(journalFile, () => readJournal(journalFile));
  let settled = 0;
  for (const entry of entries) {
    const root = await rootOf(roots, entry.songDir);
    if (!root) continue;
    try {
      await serializeFile(join(entry.songDir, SONG_FILE), () =>
        entry.step === "written" ? finishWritten(root, entry) : rollBackStarted(entry),
      );
      await dropEntry(journalFile, entry);
      settled++;
    } catch {
      // Stays in the journal.
    }
  }
  return settled;
};

// --- undo --------------------------------------------------------------------

/**
 * Puts the files an apply replaced back, if song.txt is still exactly what
 * it wrote. What is in their way (the current song.txt and, after a media
 * reload, the new media) goes to the trash first, so the undo can be undone
 * by hand as well. The baseline returns to its state before the apply.
 */
export const undoUsdbApply = (
  root: string,
  songDir: string,
  entry: UsdbAppliedEntry,
): Promise<"undone" | "changedSince"> =>
  serializeFile(join(songDir, SONG_FILE), async () => {
    const songPath = join(songDir, SONG_FILE);
    const current = await readOrNull(songPath);
    if (!current || revisionOf(current) !== entry.writtenRevision)
      return "changedSince";
    const ops = (await listTrash(root)).filter((o) => entry.trashOpIds.includes(o.id));
    if (ops.length !== entry.trashOpIds.length || ops.length === 0)
      throw new Error(`Trash operations of this update are gone: ${songDir}`);
    const song = { ...ops[0]!.song, relDir: relDirOf(root, songDir) };

    const inTheWay: string[] = [];
    if (ops.some((o) => o.reason === "usdbMedia")) {
      try {
        const text = parseSongTxt(decodeSongBytes(current).text);
        inTheWay.push(...(await filesBehind(songDir, text, [...MEDIA_KEYS, ...STEM_KEYS])));
      } catch {
        // Unparsable: only what blocks an origin goes.
      }
    }
    for (const op of ops)
      for (const item of op.items) {
        const origin = join(root, ...item.from.split("/"));
        if (basename(origin).toLowerCase() === SONG_FILE) continue;
        if (!inTheWay.some((p) => sameFile(p, origin)) && (await isFile(origin)))
          inTheWay.push(origin);
      }

    const cleared: string[] = [];
    try {
      cleared.push((await moveToTrash(root, { reason: "usdbText", song }, [songPath])).id);
      if (inTheWay.length > 0)
        cleared.push((await moveToTrash(root, { reason: "usdbMedia", song }, inTheWay)).id);
    } catch (error) {
      for (const id of cleared.reverse()) await restoreTrash(root, id).catch(() => {});
      throw error;
    }
    for (const id of entry.trashOpIds) {
      const { blocked } = await restoreTrash(root, id);
      if (blocked.length > 0)
        throw new Error(`Cannot restore, taken: ${blocked.join(", ")}`);
    }
    const baselinePath = join(songDir, USDB_SOURCE_FILE);
    if (entry.baselineBefore === null) await rm(baselinePath, { force: true });
    else await atomicWrite(baselinePath, entry.baselineBefore);
    return "undone";
  });
