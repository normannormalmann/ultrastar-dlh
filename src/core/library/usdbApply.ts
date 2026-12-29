// src/core/library/usdbApply.ts
// Takes a USDB update over into a song folder of the user's library. Nothing
// is ever deleted: the old song file and every replaced media or stem file
// go to the app's trash (trash.ts). A journal entry is written before the
// first change, so a crash in the middle is rolled back or finished on the
// next start (recoverJournal).
//
// Order (spec "Änderungen nach der Gegenprüfung", point 7):
// 1. local revision check, journal entry "started";
// 2. with media: free space, download into a temporary name, duration check,
//    local revision checked again (an editor may have saved meanwhile);
// 3. copy of the old song file, new text written atomically, journal "written";
// 4. old media and stems to the trash, the temporary video takes its name,
//    the old text copy to the trash;
// 5. usdbSource.json, journal entry removed.
// Until step 3 is complete the old files are untouched; a failure in step 4
// puts everything back.
//
// The song file keeps the name it has (resolveSongFile, issue #56): the
// journal stores it, the copy is "<name>.<ts>.old" and the trash origin
// "relDir/<name>". Journal entries without a name are song.txt.

import {
  lstat,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ParsedLyrics } from "../api/usdb/lyrics.ts";
import { codedError, codedMessage } from "../codedError.ts";
import {
  decodeSongBytes,
  encodeSongText,
  looksLikeSongHead,
  mediaInside,
} from "../edit/songFile.ts";
import {
  beatToMs,
  headerNumber,
  headerValue,
  parseSongTxt,
  timingOf,
  type SongTxt,
} from "../edit/songTxt.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { isWithin } from "../storage/paths.ts";
import {
  isLockError,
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
/** Every header that names a file another song file of the folder may share. */
const SHARED_KEYS = [...MEDIA_KEYS, ...STEM_KEYS, "COVER", "BACKGROUND"];
const MIN_FREE_BYTES = 500 * 1024 * 1024;

/** Names this module creates; a journal entry naming anything else is not acted on. */
const TEMP_VIDEO = /^video\.\d+\.part\.mp4$/;

/**
 * Removes a temporary video and every sibling yt-dlp left next to it
 * (video.<ts>.part.f137.mp4, ….part.mp4.part, ….ytdl): each file whose name
 * starts with exactly "video.<ts>.part.". Nothing else is touched.
 */
const removeTempVideo = async (songDir: string, tempVideo: string) => {
  if (!TEMP_VIDEO.test(tempVideo)) return;
  const prefix = tempVideo.slice(0, -"mp4".length);
  let names: string[];
  try {
    names = await readdir(songDir);
  } catch {
    return;
  }
  for (const name of names)
    if (name.startsWith(prefix) && (await isFile(join(songDir, name))))
      await rm(join(songDir, name), { force: true });
};

/** A song file name as resolveSongFile returns it: a plain "*.txt" in the folder. */
const isSongFileName = (name: string): boolean =>
  name.toLowerCase().endsWith(".txt") &&
  !/[\\/]/.test(name) &&
  name !== ".txt";

/** "<songFile>.<digits>.old", nothing else. */
const isOldCopyOf = (songFile: string, oldCopy: string): boolean =>
  oldCopy.startsWith(`${songFile}.`) &&
  /^\d+\.old$/.test(oldCopy.slice(songFile.length + 1));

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
  /** The folder's song file (resolveSongFile); song.txt when absent. */
  songFile?: string;
  apiId: number;
  artist: string;
  title: string;
  expectedLocalRevision: string;
  remote: NonNullable<ParsedLyrics>;
  /**
   * The stored USDB text the update was classified against: metadata the
   * user changed since then stays (mergeUsdbUpdate).
   */
  baseText?: string;
  /** Only for timing updates with a USDB video link. */
  media?: { link: string; videoGap?: string };
  signal?: AbortSignal;
};

export type ApplyResult = {
  writtenRevision: string;
  trashOpIds: string[];
  baselineBefore: string | null;
  /**
   * True when the update is in place but tidying up (old song.txt to the
   * trash, usdbSource.json) failed; the journal entry stays and
   * recoverJournal finishes it and reports the complete trashOpIds.
   */
  cleanupPending: boolean;
};

/** What recoverJournal did with one entry. */
export type RecoveredEntry = {
  songDir: string;
  root: string;
  apiId: number;
  /** The song file the update wrote. */
  songFile: string;
  /** finished: the update is complete; rolledBack: the old state is back; conflict: the song file changed since, only the temporary video was removed. */
  outcome: "finished" | "rolledBack" | "conflict";
  trashOpIds: string[];
  writtenRevision: string;
  baselineBefore: string | null;
};

/** One open apply. File names are relative to songDir, with "/". */
export type ApplyJournalEntry = {
  songDir: string;
  /** The song file's name; absent in entries written before #56 (song.txt). */
  songFile?: string;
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
  /** Trash operations already made for this apply. */
  trashOpIds?: string[];
};

/** A failed media swap whose undo left files in the trash; `remaining` are their operations. */
class RollbackIncomplete extends Error {
  constructor(readonly remaining: string[]) {
    super(codedMessage("usdbRollbackIncomplete"));
  }
}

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

const sameFile = (a: string, b: string) =>
  process.platform === "win32"
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b);

/**
 * Existing regular files behind the header keys, inside the song folder,
 * without the song file and without the paths in `skip`.
 */
const filesBehind = async (
  songDir: string,
  songFile: string,
  song: SongTxt,
  keys: string[],
  skip: string[] = [],
): Promise<string[]> => {
  const found: string[] = [];
  for (const key of keys) {
    const path = mediaInside(songDir, headerValue(song, key));
    if (!path || sameFile(path, join(songDir, songFile))) continue;
    if ([...skip, ...found].some((p) => sameFile(p, path))) continue;
    if (await isFile(path)) found.push(path);
  }
  return found;
};

/**
 * Files the other song files of the folder name (a duet layout keeps two
 * .txt next to one audio). Only *.txt with a valid UltraStar head count,
 * as in resolveSongFile; their headers are read without parsing the notes.
 */
const filesOfOtherSongs = async (
  songDir: string,
  songFile: string,
): Promise<string[]> => {
  const found: string[] = [];
  const entries = await readdir(songDir, { withFileTypes: true });
  for (const entry of entries) {
    const name = entry.name;
    if (!entry.isFile() || !name.toLowerCase().endsWith(".txt")) continue;
    if (sameFile(join(songDir, name), join(songDir, songFile))) continue;
    let bytes: Buffer;
    try {
      bytes = await readFile(join(songDir, name));
    } catch {
      continue;
    }
    if (!looksLikeSongHead(bytes.subarray(0, 16 * 1024))) continue;
    for (const raw of decodeSongBytes(bytes).text.split(/\r?\n/)) {
      const line = raw.replace(/^\uFEFF/, "").trim();
      if (line === "") continue;
      if (!line.startsWith("#")) break;
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const key = line.slice(1, colon).trim().toUpperCase();
      if (!SHARED_KEYS.includes(key)) continue;
      const path = mediaInside(songDir, line.slice(colon + 1));
      if (path) found.push(path);
    }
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

/** The song file an entry is about. */
const songFileOf = (entry: ApplyJournalEntry): string => entry.songFile ?? SONG_FILE;

const isEntry = (value: unknown): value is ApplyJournalEntry => {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  const strings = (v: unknown) =>
    Array.isArray(v) && v.every((s) => typeof s === "string");
  if (e.songFile !== undefined && (typeof e.songFile !== "string" || !isSongFileName(e.songFile)))
    return false;
  const songFile = (e.songFile as string | undefined) ?? SONG_FILE;
  return (
    typeof e.songDir === "string" &&
    isAbsolute(e.songDir) &&
    (e.step === "started" || e.step === "written") &&
    typeof e.oldRevision === "string" &&
    typeof e.newRevision === "string" &&
    typeof e.oldCopy === "string" &&
    isOldCopyOf(songFile, e.oldCopy) &&
    (e.tempVideo === undefined ||
      (typeof e.tempVideo === "string" && TEMP_VIDEO.test(e.tempVideo))) &&
    strings(e.oldMedia) &&
    strings(e.oldStems) &&
    (e.trashOpIds === undefined || strings(e.trashOpIds)) &&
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

type Moved = {
  root: string;
  song: TrashOp["song"];
  /** The song file's name, the origin of its old text in the trash. */
  songFile: string;
  trashFs?: TrashFs;
};

/**
 * Step 4 without the text copy: old media and stems out, new video in.
 * `record` gets every trash op id made so far as soon as a new one exists,
 * so a crash in between still leaves all of them in the journal. Returns the trash op ids.
 */
const replaceMedia = async (
  ctx: Moved,
  songDir: string,
  media: string[],
  stems: string[],
  tempPath: string,
  record: (ids: string[]) => Promise<void>,
): Promise<string[]> => {
  const ids: string[] = [];
  const move = async (reason: "usdbMedia" | "usdbStems", files: string[]) => {
    const { id } = await moveToTrash(ctx.root, { reason, song: ctx.song }, files, ctx.trashFs);
    ids.push(id);
    await record([...ids]);
  };
  try {
    if (media.length > 0) await move("usdbMedia", media);
    if (stems.length > 0) await move("usdbStems", stems);
    // fs.rename replaces on Windows; the old video.mp4 is in `media`, so the name is free.
    await rename(tempPath, join(songDir, VIDEO_FILE));
  } catch (error) {
    // The origins are normally free again, so this puts every file back. A
    // file that cannot go back stays in the trash, never lost, and the
    // caller learns which operations are left.
    const remaining: string[] = [];
    for (const id of [...ids].reverse()) {
      try {
        const { blocked } = await restoreTrash(ctx.root, id, ctx.trashFs);
        if (blocked.length > 0) remaining.unshift(id);
      } catch {
        remaining.unshift(id);
      }
    }
    throw remaining.length > 0 ? new RollbackIncomplete(remaining) : error;
  }
  return ids;
};

const trashOldCopy = async (ctx: Moved, copyPath: string): Promise<string> =>
  (
    await moveToTrash(
      ctx.root,
      { reason: "usdbText", song: ctx.song },
      [{ file: copyPath, from: `${ctx.song.relDir}/${ctx.songFile}` }],
      ctx.trashFs,
    )
  ).id;

// --- apply -----------------------------------------------------------------

/**
 * Applies one update. Callers pass a validated real songDir and its root.
 * Throws `usdbLocalChanged`, `usdbNoVideoLink`, `diskFull`,
 * `usdbVideoTooShort`, `usdbMediaShared`, `fileLocked` and the merge's
 * coded errors; in every
 * such case the song folder is as before. `usdbRollbackIncomplete` means
 * the swap failed and old files could not leave the trash: the new text
 * stays and the journal entry lets recoverJournal complete the update.
 */
export const applyUsdbUpdate = (
  req: ApplyRequest,
  deps: ApplyDeps,
): Promise<ApplyResult> =>
  serializeFile(join(req.songDir, req.songFile ?? SONG_FILE), () =>
    applyLocked(req, deps),
  );

const applyLocked = async (
  req: ApplyRequest,
  deps: ApplyDeps,
): Promise<ApplyResult> => {
  const { root, songDir } = req;
  const songFile = req.songFile ?? SONG_FILE;
  if (!isSongFileName(songFile)) throw new Error(`Not a song file name: ${songFile}`);
  const songPath = join(songDir, songFile);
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
    req.baseText,
  ).text;
  // In the old file's encoding; every revision below is of these bytes.
  const newBytes = encodeSongText(newText, localBytes);
  const newRevision = revisionOf(newBytes);

  let media: string[] = [];
  let stems: string[] = [];
  if (req.media) {
    const local = parseSongTxt(localText);
    media = await filesBehind(songDir, songFile, local, MEDIA_KEYS);
    // A stray video.mp4 would be replaced by the new one: it goes too.
    const stray = join(songDir, VIDEO_FILE);
    if (!media.some((p) => sameFile(p, stray)) && (await isFile(stray)))
      media.push(stray);
    stems = await filesBehind(songDir, songFile, local, STEM_KEYS, media);
    // Another song file of the folder still plays these: trashing them would
    // break it. The user decides (text only, or tidy the folder first).
    const shared = await filesOfOtherSongs(songDir, songFile);
    if ([...media, ...stems].some((p) => shared.some((s) => sameFile(s, p))))
      throw codedError("usdbMediaShared");
    const free = await deps.freeBytes(songDir);
    if (free !== null) {
      let size = 0;
      for (const path of media) size += (await lstat(path)).size;
      if (free < MIN_FREE_BYTES + 3 * size) throw codedError("diskFull");
    }
  }

  const ts = (deps.now?.() ?? new Date()).getTime();
  const oldCopy = `${songFile}.${ts}.old`;
  const copyPath = join(songDir, oldCopy);
  const tempVideo = req.media ? `video.${ts}.part.mp4` : undefined;
  const tempPath = tempVideo ? join(songDir, tempVideo) : null;
  const baselinePath = join(songDir, USDB_SOURCE_FILE);
  const baselineBefore =
    (await readOrNull(baselinePath))?.toString("utf8") ?? null;
  const ctx: Moved = {
    root,
    song: { artist: req.artist, title: req.title, relDir: relDirOf(root, songDir) },
    songFile,
    trashFs: deps.trashFs,
  };
  const entry: ApplyJournalEntry = {
    songDir,
    // song.txt stays unnamed, as in journals from before #56.
    ...(songFile === SONG_FILE ? {} : { songFile }),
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
    const currentRevision = current ? revisionOf(current) : null;
    if (currentRevision === newRevision) await atomicWrite(songPath, localBytes);
    if (tempVideo) await removeTempVideo(songDir, tempVideo);
    // Only our own copy of the old text is touched. It is deleted only while
    // the song file holds the same text; after a foreign edit it goes to the trash.
    const copy = await readOrNull(copyPath);
    if (copy && revisionOf(copy) === entry.oldRevision) {
      if (currentRevision === newRevision || currentRevision === entry.oldRevision)
        await rm(copyPath, { force: true });
      else await trashOldCopy(ctx, copyPath);
    }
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
      // The download takes minutes and editors ignore our lock: an edit
      // saved meanwhile must neither be overwritten nor lost.
      if (revisionOf(await readFile(songPath)) !== req.expectedLocalRevision)
        throw codedError("usdbLocalChanged");
    }
    // The copy holds exactly the text the update was merged from. A song
    // file an editor or player holds open is reported as such.
    try {
      await atomicWrite(copyPath, localBytes);
      await atomicWrite(songPath, newBytes);
    } catch (error) {
      throw isLockError(error) ? codedError("fileLocked") : error;
    }
    await putEntry(deps.journalFile, { ...entry, step: "written" });
  } catch (error) {
    return failWith(error);
  }

  const written: ApplyJournalEntry = { ...entry, step: "written" };
  const trashOpIds: string[] = [];
  const record = (ids: string[]) =>
    putEntry(deps.journalFile, { ...written, trashOpIds: ids });
  if (tempPath) {
    try {
      trashOpIds.push(
        ...(await replaceMedia(ctx, songDir, media, stems, tempPath, record)),
      );
    } catch (error) {
      if (!(error instanceof RollbackIncomplete)) return failWith(error);
      // Old files are stuck in the trash: the old text would point at
      // nothing. The new text stays, and the journal (each op id was
      // recorded as it was made) lets recoverJournal complete the update.
      throw error;
    }
  }
  // Commit point: the new state is complete. A failure from here on leaves
  // the entry "written" for recoverJournal; an old text copy already in the
  // trash is found there even if its id never reached the journal.
  let cleanupPending = false;
  try {
    trashOpIds.push(await trashOldCopy(ctx, copyPath));
    await putEntry(deps.journalFile, { ...written, trashOpIds: [...trashOpIds] });
    await atomicWrite(baselinePath, JSON.stringify(entry.snapshot));
    await dropEntry(deps.journalFile, entry);
  } catch {
    cleanupPending = true;
  }
  return { writtenRevision: newRevision, trashOpIds, baselineBefore, cleanupPending };
};

// --- recovery ----------------------------------------------------------------

/** Existing files of a journal list; names that would leave the folder are skipped. */
const journalFiles = async (songDir: string, songFile: string, names: string[]) => {
  const found: string[] = [];
  for (const name of names) {
    const path = mediaInside(songDir, name);
    if (path && !sameFile(path, join(songDir, songFile)) && (await isFile(path)))
      found.push(path);
  }
  return found;
};

/**
 * Crash before the new state was complete: the old one comes back. As in
 * the in-process rollback, a complete old-text copy is deleted only while
 * the song file holds the written or the old text; after a foreign edit it
 * goes to the trash.
 */
const rollBackStarted = async (root: string, entry: ApplyJournalEntry) => {
  const { songDir } = entry;
  const songFile = songFileOf(entry);
  const songPath = join(songDir, songFile);
  const copyPath = join(songDir, entry.oldCopy);
  const copy = await readOrNull(copyPath);
  if (copy) {
    const current = await readOrNull(songPath);
    const currentRevision = current ? revisionOf(current) : null;
    const written = currentRevision === entry.newRevision;
    const complete = revisionOf(copy) === entry.oldRevision;
    if (written && complete) await atomicWrite(songPath, copy);
    if (complete) {
      if (written || currentRevision === entry.oldRevision)
        await rm(copyPath, { force: true });
      else
        await trashOldCopy(
          {
            root,
            song: {
              artist: entry.artist,
              title: entry.title,
              relDir: relDirOf(root, songDir),
            },
            songFile,
          },
          copyPath,
        );
    } else if (!written) {
      // A torn copy is only removed while the song file is still the old one.
      await rm(copyPath, { force: true });
    }
  }
  if (entry.tempVideo) await removeTempVideo(songDir, entry.tempVideo);
};

/**
 * The trash op holding this entry's old text, for a copy that was trashed
 * but whose op id never reached the journal. Newest first.
 */
const findTextOp = async (
  root: string,
  entry: ApplyJournalEntry,
  relDir: string,
): Promise<string | null> => {
  const origin = `${relDir}/${songFileOf(entry)}`.toLowerCase();
  for (const op of [...(await listTrash(root))].reverse()) {
    const [item] = op.items;
    if (op.reason !== "usdbText" || op.items.length !== 1 || !item) continue;
    if (item.from.toLowerCase() !== origin) continue;
    const stored = await readOrNull(join(root, ...item.stored.split("/")));
    if (stored && revisionOf(stored) === entry.oldRevision) return op.id;
  }
  return null;
};

/** True if the current text points #MP3 or #VIDEO at a missing video.mp4. */
const needsNewVideo = async (songDir: string, current: Buffer): Promise<boolean> => {
  try {
    const song = parseSongTxt(decodeSongBytes(current).text);
    const named = [headerValue(song, "MP3"), headerValue(song, "VIDEO")].some(
      (v) => v?.trim().toLowerCase() === VIDEO_FILE,
    );
    return named && !(await isFile(join(songDir, VIDEO_FILE)));
  } catch {
    return false;
  }
};

/**
 * Crash after the new text was written: steps 4 and 5 are finished.
 *
 * If the song file is no longer the written text, someone edited it ("conflict").
 * The edit is never touched. A media swap that had started (an old file has
 * left the folder or a trash op was recorded) is finished, because the old
 * files are in the trash and the text points at video.mp4. If it had not
 * started, the new video only takes its name when the edit names a missing
 * video.mp4 (old media stay); otherwise the temporary video goes. The old text copy goes to the trash either way;
 * the baseline is left alone.
 */
const finishWritten = async (
  root: string,
  entry: ApplyJournalEntry,
  persist: (trashOpIds: string[]) => Promise<void>,
): Promise<{ outcome: "finished" | "conflict"; trashOpIds: string[] }> => {
  const { songDir } = entry;
  const relDir = relDirOf(root, songDir);
  const trashOpIds = [...(entry.trashOpIds ?? [])];
  const songFile = songFileOf(entry);
  const ctx: Moved = {
    root,
    song: { artist: entry.artist, title: entry.title, relDir },
    songFile,
  };
  const tempPath = entry.tempVideo ? join(songDir, entry.tempVideo) : null;
  const current = await readOrNull(join(songDir, songFile));
  const conflict = !current || revisionOf(current) !== entry.newRevision;

  // The rename is the last media step: without the temporary file it is done.
  if (tempPath && (await isFile(tempPath))) {
    const media = await journalFiles(songDir, songFile, entry.oldMedia);
    const stems = await journalFiles(songDir, songFile, entry.oldStems);
    const started =
      trashOpIds.length > 0 ||
      media.length < entry.oldMedia.length ||
      stems.length < entry.oldStems.length;
    const videoPath = join(songDir, VIDEO_FILE);
    // A file another song file of the folder uses appeared since the check
    // (or the check predates it): an unstarted swap leaves the old media.
    const shared =
      !started &&
      (await filesOfOtherSongs(songDir, songFile)).some((s) =>
        [...media, ...stems, videoPath].some((p) => sameFile(s, p)),
      );
    if (shared) {
      // Only the new video arrives, and only into a free name; else it goes.
      if (!(await isFile(videoPath))) await rename(tempPath, videoPath);
      else if (entry.tempVideo) await removeTempVideo(songDir, entry.tempVideo);
    } else if (!conflict || started) {
      const stray = join(songDir, VIDEO_FILE);
      if (!media.some((p) => sameFile(p, stray)) && (await isFile(stray)))
        media.push(stray);
      const prior = [...trashOpIds];
      trashOpIds.push(
        ...(await replaceMedia(ctx, songDir, media, stems, tempPath, (ids) =>
          persist([...prior, ...ids]),
        )),
      );
    } else if (current && (await needsNewVideo(songDir, current))) {
      // The edit names the new video but may still name old media too:
      // only the video arrives, every old file stays where it is.
      await rename(tempPath, join(songDir, VIDEO_FILE));
    } else if (entry.tempVideo) {
      await removeTempVideo(songDir, entry.tempVideo);
    }
  }
  const copyPath = join(songDir, entry.oldCopy);
  if (await isFile(copyPath)) trashOpIds.push(await trashOldCopy(ctx, copyPath));
  else if (!trashOpIds.length || !(await hasTextOp(root, trashOpIds))) {
    const found = await findTextOp(root, entry, relDir);
    if (found && !trashOpIds.includes(found)) trashOpIds.push(found);
  }
  if (!conflict)
    await atomicWrite(join(songDir, USDB_SOURCE_FILE), JSON.stringify(entry.snapshot));
  return { outcome: conflict ? "conflict" : "finished", trashOpIds };
};

const hasTextOp = async (root: string, ids: string[]): Promise<boolean> =>
  (await listTrash(root)).some((o) => o.reason === "usdbText" && ids.includes(o.id));

/**
 * The real path of the root that contains the real song folder, with that
 * folder's real path, or null. Both are real so that relDir and the trash
 * work for a root listed through a junction, subst drive or symlink.
 */
const rootOf = async (
  roots: string[],
  songDir: string,
): Promise<{ root: string; songDir: string } | null> => {
  let real: string;
  try {
    real = await realpath(songDir);
  } catch {
    return null;
  }
  for (const root of roots) {
    try {
      const realRoot = await realpath(root);
      if (isWithin(realRoot, real, { strict: true }))
        return { root: realRoot, songDir: real };
    } catch {
      // Offline root.
    }
  }
  return null;
};

/**
 * Rolls back ("started") or finishes ("written") every open journal entry
 * whose song folder lies in one of `roots`. Others (an offline drive) stay
 * for a later start, as do entries whose recovery fails (logged). Returns
 * the settled entries with the real paths of root and song folder;
 * "finished" ones can be logged as applied (and undone).
 */
export const recoverJournal = async (
  journalFile: string,
  roots: string[],
): Promise<RecoveredEntry[]> => {
  const entries = await serializeFile(journalFile, () => readJournal(journalFile));
  const settled: RecoveredEntry[] = [];
  for (const entry of entries) {
    const found = await rootOf(roots, entry.songDir);
    if (!found) continue;
    const { root } = found;
    // The journal keeps the entry as written; the work uses real paths.
    const real = { ...entry, songDir: found.songDir };
    try {
      const { outcome, trashOpIds } = await serializeFile(
        join(entry.songDir, songFileOf(entry)),
        async () =>
          entry.step === "written"
            ? finishWritten(root, real, (trashOpIds) =>
                putEntry(journalFile, { ...entry, trashOpIds }),
              )
            : (await rollBackStarted(root, real),
              { outcome: "rolledBack" as const, trashOpIds: [] }),
      );
      await dropEntry(journalFile, entry);
      // An op restored after it was recorded no longer exists.
      const present = new Set((await listTrash(root)).map((o) => o.id));
      settled.push({
        songDir: found.songDir,
        songFile: songFileOf(entry),
        root,
        apiId: entry.snapshot.apiId,
        outcome,
        trashOpIds: trashOpIds.filter((id) => present.has(id)),
        writtenRevision: entry.newRevision,
        baselineBefore: entry.baselineBefore,
      });
    } catch (error) {
      // Stays in the journal for the next start.
      console.warn(`USDB journal: recovery of ${entry.songDir} failed`, error);
    }
  }
  return settled;
};

// --- undo --------------------------------------------------------------------

/**
 * Puts the files an apply replaced back, if the song file is still exactly
 * what it wrote. What is in their way (the current song file and, after a media
 * reload, the new media) goes to the trash first, so the undo can be undone
 * by hand as well. The baseline returns to its state before the apply.
 */
export const undoUsdbApply = (
  root: string,
  songDir: string,
  entry: UsdbAppliedEntry,
  fs?: TrashFs,
): Promise<"undone" | "changedSince"> =>
  serializeFile(join(songDir, entry.songFile ?? SONG_FILE), async () => {
    const songFile = entry.songFile ?? SONG_FILE;
    const songPath = join(songDir, songFile);
    const current = await readOrNull(songPath);
    if (!current || revisionOf(current) !== entry.writtenRevision)
      return "changedSince";
    const listed = await listTrash(root);
    const ops = entry.trashOpIds
      .map((id) => listed.find((o) => o.id === id))
      .filter((o): o is TrashOp => o !== undefined);
    if (ops.length !== entry.trashOpIds.length)
      throw new Error(`Trash operations of this update are gone: ${songDir}`);
    // Without the old text the folder would end up without its song file.
    if (!ops.some((o) => o.reason === "usdbText"))
      throw new Error(`The old song file of this update is not in the trash: ${songDir}`);
    const song = { ...ops[0]!.song, relDir: relDirOf(root, songDir) };

    const inTheWay: string[] = [];
    if (ops.some((o) => o.reason === "usdbMedia")) {
      try {
        const text = parseSongTxt(decodeSongBytes(current).text);
        inTheWay.push(
          ...(await filesBehind(songDir, songFile, text, [...MEDIA_KEYS, ...STEM_KEYS])),
        );
      } catch {
        // Unparsable: only what blocks an origin goes.
      }
    }
    for (const op of ops)
      for (const item of op.items) {
        const origin = join(root, ...item.from.split("/"));
        // The old text goes back where the current one is moved away from.
        if (op.reason === "usdbText" || sameFile(origin, songPath)) continue;
        if (!inTheWay.some((p) => sameFile(p, origin)) && (await isFile(origin)))
          inTheWay.push(origin);
      }

    const cleared: string[] = [];
    const putClearedBack = async () => {
      for (const id of [...cleared].reverse())
        await restoreTrash(root, id, fs).catch(() => {});
    };
    try {
      cleared.push((await moveToTrash(root, { reason: "usdbText", song }, [songPath], fs)).id);
      if (inTheWay.length > 0)
        cleared.push((await moveToTrash(root, { reason: "usdbMedia", song }, inTheWay, fs)).id);
    } catch (error) {
      await putClearedBack();
      throw error;
    }
    const restored: TrashOp[] = [];
    try {
      for (const op of ops) {
        const { blocked } = await restoreTrash(root, op.id, fs);
        if (blocked.length > 0)
          throw new Error(`Cannot restore, taken: ${blocked.join(", ")}`);
        restored.push(op);
      }
    } catch (error) {
      // Back to the newer state: what came back returns to the trash (as a
      // new operation), then the cleared files take their places again.
      for (const op of [...restored].reverse()) {
        const back: string[] = [];
        for (const item of op.items) {
          const origin = join(root, ...item.from.split("/"));
          if (await isFile(origin)) back.push(origin);
        }
        if (back.length > 0)
          await moveToTrash(root, { reason: op.reason, song }, back, fs).catch(() => {});
      }
      await putClearedBack();
      throw error;
    }
    const baselinePath = join(songDir, USDB_SOURCE_FILE);
    if (entry.baselineBefore === null) await rm(baselinePath, { force: true });
    else await atomicWrite(baselinePath, entry.baselineBefore);
    return "undone";
  });
