import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { Effect } from "effect";
import {
  decodeSongBytes,
  mediaInside,
  resolveSongFileIn,
} from "../edit/songFile.ts";
import { headerValue, parseSongTxt, type SongTxt } from "../edit/songTxt.ts";
import { isTrashDir } from "./trash.ts";
import { applyVideoGapShift, pendingVideoGap } from "./videoGapShift.ts";

/**
 * What is wrong, as a code: core does not know the UI language, the
 * renderer words it. The optional fields carry the values a sentence needs.
 */
export type LibraryIssueCode =
  | "trackedMissing"
  | "duplicateEntry"
  | "endMarkerMissing"
  | "artistTitleMissing"
  | "bpmInvalid"
  | "gapInvalid"
  | "audioMissing"
  | "mediaMissing"
  | "noteInvalid"
  | "noteOverlap"
  | "videoGapUnshifted"
  | "videoGapUnfixable"
  | "songFileAmbiguous"
  | "unreadable";
export type LibraryMedia = "audio" | "video" | "cover" | "background";
export type LibraryIssue = {
  file: string;
  severity: "error" | "warning";
  code: LibraryIssueCode;
  /** mediaMissing: which header points nowhere, and the name it holds. */
  media?: LibraryMedia;
  value?: string;
  /** noteInvalid / noteOverlap: 1-based position. */
  track?: number;
  note?: number;
  /**
   * noteOverlap: the note starts after the previous one, so shortening the
   * previous one resolves it (fixOverlaps.ts).
   */
  fixable?: boolean;
  /** unreadable: the underlying OS or parser message. */
  detail?: string;
  /** duplicateEntry: the folder, and how many stored entries name it. */
  songDir?: string;
  entries?: number;
  /** duplicateEntry: USDB ids only the user can decide between. */
  conflictIds?: number[];
  /** songFileAmbiguous: the song files the folder holds, none of them song.txt. */
  names?: string[];
};
export type LibrarySong = {
  file: string;
  songDir: string;
  artist: string;
  title: string;
};
export type LibraryReport = {
  scanned: number;
  issues: LibraryIssue[];
  duplicates: LibrarySong[][];
};

/** walking: song folders found so far; checking: songs checked of total. */
export type InspectProgress = {
  phase: "walking" | "checking";
  current: number;
  total?: number;
};

/**
 * The song file of every song folder below `root`, whatever it is called
 * (resolveSongFileIn). Never follows directory symlinks; supports flat,
 * artist, and letter layouts. A folder whose song file is ambiguous holds
 * no song; onAmbiguous learns about it.
 */
export const scanSongFiles = async (
  root: string,
  onSong?: () => void,
  onAmbiguous?: (dir: string, names: string[]) => void,
): Promise<string[]> => {
  const files: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    const plain: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!isTrashDir(entry.name)) await visit(join(dir, entry.name));
      } else if (entry.isFile()) plain.push(entry.name);
    }
    const found = await resolveSongFileIn(dir, plain);
    if (found.kind === "found") {
      files.push(join(dir, found.name));
      onSong?.();
    } else if (found.kind === "ambiguous") onAmbiguous?.(dir, found.names);
  };
  await visit(root);
  return files.sort();
};

/** Both lexical traversal and symlink escapes are rejected, including linked media files. */
export const safeSongFile = async (
  songDir: string,
  name: string,
): Promise<string | null> => {
  const candidate = mediaInside(songDir, name);
  if (!candidate) return null;
  try {
    const [root, path] = await Promise.all([
      realpath(songDir),
      realpath(candidate),
    ]);
    const rel = relative(root, path);
    if (
      !rel ||
      rel === ".." ||
      rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) ||
      isAbsolute(rel)
    )
      return null;
    const info = await stat(path);
    return info.isFile() && info.size > 0 ? path : null;
  } catch {
    return null;
  }
};

export const pathKey = (path: string): string =>
  process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
const duplicateKey = (text: string): string =>
  text
    .normalize("NFKC")
    .toLocaleLowerCase("de")
    .replace(/[\s\p{P}]+/gu, " ")
    .trim();

/** An issue found in the text alone, before it is tied to a file. */
type TextIssue = Omit<LibraryIssue, "file">;

const endMarkerIssues = (text: string): TextIssue[] =>
  /^E\s*$/m.test(text) ? [] : [{ severity: "error", code: "endMarkerMissing" }];

const headerIssues = (song: SongTxt): TextIssue[] => {
  const issues: TextIssue[] = [];
  const error = (code: LibraryIssueCode) =>
    issues.push({ severity: "error", code });
  const artist = headerValue(song, "ARTIST")?.trim() ?? "";
  const title = headerValue(song, "TITLE")?.trim() ?? "";
  if (!artist || !title) error("artistTitleMissing");
  const bpm = Number((headerValue(song, "BPM") ?? "").replace(",", "."));
  if (!Number.isFinite(bpm) || bpm <= 0) error("bpmInvalid");
  const gap = Number((headerValue(song, "GAP") ?? "0").replace(",", "."));
  if (!Number.isFinite(gap)) error("gapInvalid");
  if (!(headerValue(song, "AUDIO") ?? headerValue(song, "MP3")))
    error("audioMissing");
  return issues;
};

/**
 * Each voice of a duet is its own track. A note is compared with the one
 * before it only: a block pasted out of order is one finding, not one for
 * every note up to where the order recovers.
 */
const noteIssues = (song: SongTxt): TextIssue[] => {
  const issues: TextIssue[] = [];
  for (const [trackIndex, track] of song.tracks.entries()) {
    let start = Number.NEGATIVE_INFINITY;
    let end = Number.NEGATIVE_INFINITY;
    for (const [index, note] of track.notes.entries()) {
      if (
        !Number.isSafeInteger(note.beat) ||
        !Number.isSafeInteger(note.length) ||
        !Number.isSafeInteger(note.pitch) ||
        note.length <= 0
      )
        issues.push({
          severity: "error",
          code: "noteInvalid",
          track: trackIndex + 1,
          note: index + 1,
        });
      if (note.beat < end)
        issues.push({
          severity: "error",
          code: "noteOverlap",
          track: trackIndex + 1,
          note: index + 1,
          ...(note.beat > start ? { fixable: true } : {}),
        });
      start = note.beat;
      end = note.beat + note.length;
    }
  }
  return issues;
};

/**
 * A USDB video offset not yet folded into the timeline (videoGapShift.ts):
 * videoGapUnshifted when the repair can fold it in, videoGapUnfixable when it
 * cannot (mostly: the video starts later than the singing, so GAP would drop
 * below 0).
 */
export const videoGapIssues = (text: string): TextIssue[] => {
  const seconds = pendingVideoGap(text);
  if (seconds === null) return [];
  try {
    applyVideoGapShift(text, seconds);
    return [{ severity: "warning", code: "videoGapUnshifted" }];
  } catch {
    return [{ severity: "warning", code: "videoGapUnfixable" }];
  }
};

/**
 * The checks inspectLibrary runs on a song's text, without the media checks
 * that need its folder. A text that does not parse yields "unreadable".
 */
export const inspectSongText = (text: string, file = ""): LibraryIssue[] => {
  const issues = endMarkerIssues(text);
  try {
    const song = parseSongTxt(text);
    issues.push(...headerIssues(song), ...noteIssues(song));
  } catch (error) {
    issues.push({
      severity: "error",
      code: "unreadable",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  return issues.map((issue) => ({ file, ...issue }));
};

/**
 * Checks every song below the given roots, one root after the other, and
 * groups duplicates across roots. trackedDirs are folders downloaded.json
 * tracks (only those below a root are checked); trackedDuplicates are
 * groups of stored entries that name one folder, reported as duplicateEntry.
 * onProgress is called per song found and per song checked.
 */
export const inspectLibrary = (
  roots: readonly string[],
  trackedDirs: string[] = [],
  trackedDuplicates: string[][] = [],
  onProgress?: (progress: InspectProgress) => void,
): Effect.Effect<LibraryReport, Error> =>
  Effect.tryPromise({
    try: async () => {
      const report = (progress: InspectProgress): void => {
        try {
          onProgress?.(progress);
        } catch {
          // Progress reporting must never break the inspection.
        }
      };
      const files: string[] = [];
      const ambiguous: { dir: string; names: string[] }[] = [];
      let songsFound = 0;
      report({ phase: "walking", current: 0 });
      for (const root of roots)
        files.push(
          ...(await scanSongFiles(
            root,
            () => report({ phase: "walking", current: ++songsFound }),
            (dir, names) => ambiguous.push({ dir, names }),
          )),
        );
      const issues: LibraryIssue[] = [];
      for (const { dir, names } of ambiguous)
        issues.push({
          file: join(dir, names[0] ?? ""),
          severity: "warning",
          code: "songFileAmbiguous",
          songDir: dir,
          names,
        });
      // A tracked folder counts as present when it has a song file, or an
      // ambiguous one (reported above).
      const found = new Set([
        ...files.map((file) => pathKey(resolve(file, ".."))),
        ...ambiguous.map(({ dir }) => pathKey(dir)),
      ]);
      const insideRoot = (dir: string): boolean =>
        roots.some((root) => {
          const rel = relative(resolve(root), resolve(dir));
          return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
        });
      for (const dir of trackedDirs) {
        if (insideRoot(dir) && !found.has(pathKey(dir)))
          issues.push({
            // The name a missing folder's song would have had.
            file: join(dir, "song.txt"),
            severity: "error",
            code: "trackedMissing",
          });
      }
      for (const group of trackedDuplicates) {
        const [songDir] = group;
        if (songDir === undefined || group.length < 2) continue;
        issues.push({
          file: join(songDir, "song.txt"),
          severity: "warning",
          code: "duplicateEntry",
          songDir,
          entries: group.length,
        });
      }
      const groups = new Map<string, LibrarySong[]>();
      report({ phase: "checking", current: 0, total: files.length });
      for (const [fileIndex, file] of files.entries()) {
        const songDir = resolve(file, "..");
        const issue = (
          code: LibraryIssueCode,
          extra: Partial<LibraryIssue> = {},
        ) => issues.push({ file, severity: "error", code, ...extra });
        try {
          const text = decodeSongBytes(await readFile(file)).text;
          for (const found of endMarkerIssues(text)) issues.push({ file, ...found });
          const song = parseSongTxt(text);
          const artist = headerValue(song, "ARTIST")?.trim() ?? "";
          const title = headerValue(song, "TITLE")?.trim() ?? "";
          for (const found of headerIssues(song)) issues.push({ file, ...found });
          const audio = headerValue(song, "AUDIO") ?? headerValue(song, "MP3");
          const media: [LibraryMedia, string | undefined][] = [
            ["audio", audio],
            ["video", headerValue(song, "VIDEO")],
            ["cover", headerValue(song, "COVER")],
            ["background", headerValue(song, "BACKGROUND")],
          ];
          const missing = new Set<LibraryMedia>();
          for (const [key, value] of media) {
            if (value && !(await safeSongFile(songDir, value)))
              missing.add(key);
          }
          // USDB files name a "[BG].jpg" the downloader never fetches; games
          // show the video instead, so the background only matters without one.
          const videoPresent =
            !!headerValue(song, "VIDEO") && !missing.has("video");
          for (const [key, value] of media) {
            if (!missing.has(key)) continue;
            if (key === "background" && videoPresent) continue;
            issue("mediaMissing", {
              media: key,
              value,
              severity: key === "audio" ? "error" : "warning",
            });
          }
          for (const found of noteIssues(song)) issues.push({ file, ...found });
          for (const found of videoGapIssues(text))
            issues.push({ file, ...found });
          if (artist && title) {
            const key = `${duplicateKey(artist)}\0${duplicateKey(title)}`;
            const group = groups.get(key) ?? [];
            group.push({ file, songDir, artist, title });
            groups.set(key, group);
          }
        } catch (error) {
          issue("unreadable", {
            detail: error instanceof Error ? error.message : String(error),
          });
        }
        report({
          phase: "checking",
          current: fileIndex + 1,
          total: files.length,
        });
      }
      return {
        scanned: files.length,
        issues,
        duplicates: [...groups.values()].filter((group) => group.length > 1),
      };
    },
    catch: (error) =>
      error instanceof Error ? error : new Error(String(error)),
  });
