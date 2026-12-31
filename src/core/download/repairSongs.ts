import { scanSongFiles, safeSongFile, pathKey } from "../library/inspect.ts";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import {
  decodeSongBytes,
  encodeSongText,
  SONG_FILE,
  songFileName,
} from "../edit/songFile.ts";
import {
  applyVideoGapShift,
  pendingVideoGap,
  removeVideoGapShift,
  SHIFT_HEADER,
} from "../library/videoGapShift.ts";
import { join, dirname, relative, basename } from "node:path";
import { Effect } from "effect";
import type { YoutubeLink } from "../api/usdb/youtube.ts";
import { getYoutubeLinksById } from "../api/usdb/youtube.ts";
import {
  downloadYoutubeVideoWithProgress,
  type VideoQuality,
} from "../api/youtube/download.ts";
import type { YoutubeVideo } from "../api/youtube/search.ts";
import { searchYoutubeVideos } from "../api/youtube/search.ts";
import type { DownloadedEntry } from "../storage/downloaded.ts";
import {
  appendDownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
} from "../storage/downloaded.ts";

export type RepairProgress = {
  current: number;
  total: number;
  currentSong: string;
  videoProgress?: number; // 0..1
};

/**
 * Why a song could not be repaired. The UI groups the failures by this,
 * because a list of 250 folder names tells nobody what to do next.
 */
export type RepairErrorType =
  /** USDB had no link and the YouTube search came up empty. */
  | "no_link"
  /** The video exists but is deleted, private or region-locked. */
  | "video_unavailable"
  /** YouTube wants cookies from a signed-in browser. */
  | "bot_protection"
  /** yt-dlp has no Deno to solve YouTube's challenges with. */
  | "js_runtime"
  | "network_error"
  | "rate_limit"
  | "auth_error"
  | "unknown";

/**
 * Sort a failure into a bucket by what its message says. Order matters:
 * the bot-protection wording also carries the words a later bucket looks
 * for, and the old version checked "not found" in two places, which made
 * the second branch unreachable.
 */
export const categorizeRepairError = (
  error: Error,
): { type: RepairErrorType; message: string } => {
  const m = error.message.toLowerCase();
  const enthaelt = (...teile: string[]): boolean =>
    teile.some((teil) => m.includes(teil));

  if (enthaelt("us_err:jsruntimemissing")) {
    return { type: "js_runtime", message: error.message };
  }
  if (
    enthaelt(
      "bot protection",
      "sign in to confirm",
      "confirm you are not a bot",
      "confirm you're not a bot",
    )
  ) {
    return { type: "bot_protection", message: error.message };
  }
  if (
    enthaelt(
      "video unavailable",
      "video not available",
      "private video",
      "removed by the uploader",
      "account associated with this video has been terminated",
      "not available in your country",
    )
  ) {
    return { type: "video_unavailable", message: error.message };
  }
  if (enthaelt("no video link", "no video found")) {
    return { type: "no_link", message: error.message };
  }
  if (enthaelt("429", "rate limit", "too many requests")) {
    return { type: "rate_limit", message: error.message };
  }
  if (enthaelt("401", "403", "unauthorized", "forbidden")) {
    return { type: "auth_error", message: error.message };
  }
  if (
    enthaelt(
      "network",
      "etimedout",
      "enotfound",
      "econnreset",
      "socket hang up",
      "timed out",
    )
  ) {
    return { type: "network_error", message: error.message };
  }
  return { type: "unknown", message: error.message };
};

export type RepairResult = {
  total: number;
  fixed: number;
  rebuilt: number; // songs added to tracking (already had video.mp4)
  failed: string[];
  errors: Map<string, { type: RepairErrorType; message: string }>;
};

/** Replaces a header (or inserts it after the first header line); preserves EOL style. */
export const applyHeader = (
  txt: string,
  key: string,
  value: string,
): string => {
  const line = `#${key.toUpperCase()}:${value}`;
  // A leading BOM (files saved by the correction editor after a Windows-1252
  // conversion) sits before the first "#"; without allowing for it, a header
  // in the first line is not found and nothing gets inserted.
  const pattern = new RegExp(`^(\\uFEFF?)#${key.toUpperCase()}:.*$`, "m");
  if (pattern.test(txt)) return txt.replace(pattern, `$1${line}`);
  const eol = txt.includes("\r\n") ? "\r\n" : "\n";
  return txt.replace(/^(﻿?#[^\n]*\n)/, `$1${line}${eol}`);
};

export const applyVideoGap = (txt: string, gap: string): string =>
  applyHeader(txt, "VIDEOGAP", gap);

/**
 * The song text with the link's video offset, folded into the timeline like
 * a download does (videoGapShift.ts). A song already marked with the same
 * offset stays as it is; one marked with another offset has it taken out
 * first, so it is never counted twice. When the new offset cannot be folded
 * in (e.g. the video starts later than the singing), the plain #VIDEOGAP
 * stays, as on download.
 */
export const withLinkVideoGap = (text: string, gap: string): string => {
  const trimmed = gap.trim();
  if (!/^-?\d+([.,]\d+)?$/.test(trimmed)) {
    // Not a number: a plain #VIDEOGAP next to the marker would count twice.
    const marked = new RegExp(`^\uFEFF?#\\s*${SHIFT_HEADER}\\s*:`, "im");
    return marked.test(text) ? text : applyVideoGap(text, gap);
  }
  const seconds = Number(trimmed.replace(",", "."));
  let base = text;
  try {
    const removed = removeVideoGapShift(text);
    if (removed.seconds !== null) {
      if (removed.seconds === seconds) return text;
      base = removed.text;
    }
  } catch {
    // A marker that cannot be taken out: better no change than a second offset.
    return text;
  }
  base = applyVideoGap(base, trimmed);
  const pending = pendingVideoGap(base);
  if (pending === null) return base;
  try {
    return applyVideoGapShift(base, pending);
  } catch {
    return base;
  }
};

/**
 * The song file of a folder, whatever it is called (resolveSongFile); a
 * folder without one gets the song.txt path, so a read fails as before.
 */
const songPathIn = async (songDir: string): Promise<string> =>
  join(songDir, (await songFileName(songDir)) ?? SONG_FILE);

/**
 * withLinkVideoGap on the song file of a folder, keeping its name, encoding
 * and BOM. Read, change and write happen under the lock every song file
 * writer takes (serializeFile on the real path), and the write is atomic.
 */
export const writeLinkVideoGap = async (
  songDir: string,
  gap: string,
): Promise<void> => {
  const path = await songPathIn(await realpath(songDir));
  await serializeFile(path, async () => {
    const bytes = await readFile(path);
    const text = decodeSongBytes(bytes).text;
    const next = withLinkVideoGap(text, gap);
    if (next !== text) await atomicWrite(path, encodeSongText(next, bytes));
  });
};

/** Stable negative hash so songs without a USDB apiId get a unique tracking id. */
export function stableHash(s: string): number {
  let h = 0;
  for (const c of s) h = (Math.imul(31, h) + c.charCodeAt(0)) | 0;
  return h < 0 ? h : ~h; // always negative, never 0
}

export type TxtHeaders = {
  artist?: string;
  title?: string;
  language?: string;
  genre?: string;
  edition?: string;
  creator?: string;
  year?: number;
  bpm?: number;
};

export function parseTxtHeaders(content: string): TxtHeaders {
  const result: TxtHeaders = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (!trimmed.startsWith("#")) break; // the header block is contiguous at the start of the file
    const match = /^#(\w+):(.*)$/.exec(trimmed);
    if (!match) continue;
    const key = match[1]?.toUpperCase();
    const value = match[2]?.trim() ?? "";
    if (value.length === 0) continue;
    switch (key) {
      case "ARTIST":
        result.artist = value;
        break;
      case "TITLE":
        result.title = value;
        break;
      case "LANGUAGE":
        result.language = value;
        break;
      case "GENRE":
        result.genre = value;
        break;
      case "EDITION":
        result.edition = value;
        break;
      case "CREATOR":
        result.creator = value;
        break;
      case "YEAR": {
        const y = Number.parseInt(value, 10);
        if (!Number.isNaN(y)) result.year = y;
        break;
      }
      case "BPM": {
        // German files use a comma as decimal separator ("294,5")
        const b = Number.parseFloat(value.replace(",", "."));
        if (!Number.isNaN(b)) result.bpm = b;
        break;
      }
      default:
        break;
    }
  }
  return result;
}

const repairSingleSong = (
  songDir: string,
  dirName: string,
  cookie: string,
  apiId: number | null,
  cookiesBrowser?: string,
  onProgress?: (p: number) => void,
  videoQuality?: VideoQuality,
): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    // Read artist/title from the song file for fallback search
    const txtContent = yield* Effect.catchAll(
      Effect.tryPromise({
        try: async () =>
          decodeSongBytes(await readFile(await songPathIn(songDir))).text,
        catch: (e) => (e instanceof Error ? e : new Error("read failed")),
      }),
      () => Effect.succeed(""),
    );
    const { artist, title } = parseTxtHeaders(txtContent);

    // Step 1: Try USDB API if we have an apiId
    let videoLink: string | null = null;
    let videoGap: string | undefined;
    if (apiId !== null && apiId > 0) {
      const links = yield* Effect.catchAll(
        getYoutubeLinksById(apiId, cookie),
        () => Effect.succeed<YoutubeLink[]>([]),
      );
      if (links.length > 0) {
        videoLink = links[0]?.link ?? null;
      }
      videoGap = links[0]?.videoGap;
    }

    // Step 2: Fall back to YouTube search
    if (!videoLink) {
      if (!artist && !title) return false;
      const query = [artist, title].filter(Boolean).join(" ");
      const results = yield* Effect.catchAll(searchYoutubeVideos(query), () =>
        Effect.succeed<YoutubeVideo[]>([]),
      );
      const first = results[0];
      if (!first) return false;
      videoLink = first.url || `https://youtu.be/${first.id}`;
    }

    // Validate videoLink before normalization
    if (!videoLink) {
      return yield* Effect.fail(new Error("No video link found"));
    }

    // Normalize link (same logic as downloadSong.ts)
    const normalizedLink = /^(https?:)?\/\//.test(videoLink)
      ? videoLink
      : `https://youtu.be/${videoLink}`;

    const videoPath = join(songDir, "video.mp4");
    yield* downloadYoutubeVideoWithProgress(
      normalizedLink,
      videoPath,
      (p) => onProgress?.(p.percent ?? 0),
      cookiesBrowser,
      videoQuality,
    );

    // Verify file was written
    const fileOk = yield* Effect.tryPromise({
      try: async () => {
        const s = await stat(videoPath);
        return s.size > 0;
      },
      catch: (e) => (e instanceof Error ? e : new Error("verify failed")),
    }).pipe(Effect.catchAll(() => Effect.succeed(false)));
    if (!fileOk) return false;

    // Apply videoGap from USDB comment (best-effort, does not fail repair)
    if (videoGap) {
      yield* Effect.tryPromise({
        try: async () => {
          await writeLinkVideoGap(songDir, videoGap);
        },
        catch: (e) =>
          e instanceof Error ? e : new Error("videogap patch failed"),
      }).pipe(Effect.catchAll(() => Effect.succeed(undefined)));
    }

    // Update tracking – always track, use stable hash when no USDB apiId
    const trackingApiId =
      apiId !== null && apiId > 0 ? apiId : stableHash(dirName);
    yield* Effect.catchAll(
      appendDownloadedEntry({
        apiId: trackingApiId,
        artist: artist ?? dirName,
        title: title ?? dirName,
        dirName: basename(songDir),
        songDir,
        downloadedAt: new Date().toISOString(),
      }),
      () => Effect.succeed([]),
    );

    return true;
  });

/**
 * Scans every given root, one after the other. Songs are named by their
 * folder relative to its root (progress, failed list, error keys).
 */
export const scanAndRepairVideos = (
  roots: readonly string[],
  cookie: string,
  cookiesBrowser?: string,
  onProgress?: (p: RepairProgress) => void,
  videoQuality?: VideoQuality,
): Effect.Effect<RepairResult, Error> =>
  Effect.gen(function* () {
    /**
     * Absolute folder per name. When a later root holds the same relative
     * folder, that one is named by its absolute path instead.
     */
    const dirOf = new Map<string, string>();
    const dirFor = (name: string): string => dirOf.get(name) ?? name;
    /** The song file the scan found per folder (any name, #56). */
    const fileOf = new Map<string, string>();
    const songPathFor = (name: string): string =>
      fileOf.get(name) ?? join(dirFor(name), SONG_FILE);
    const folders = yield* Effect.tryPromise({
      try: async () => {
        const names: string[] = [];
        for (const root of roots)
          for (const file of await scanSongFiles(root)) {
            const songDir = dirname(file);
            let name = relative(root, songDir);
            if (dirOf.has(name)) name = songDir;
            dirOf.set(name, songDir);
            fileOf.set(name, file);
            names.push(name);
          }
        return names;
      },
      catch: (e) =>
        e instanceof Error ? e : new Error("Failed to read directory"),
    });

    // Load downloaded.json to retrieve apiIds for broken entries
    const allEntries = yield* loadDownloadedEntries;
    const entryByDirName = new Map(
      allEntries.map((e) => [pathKey(e.songDir), e]),
    );

    // Partition: needs repair vs already has video
    const needsRepair: string[] = [];
    const hasVideo: string[] = [];
    for (const name of folders) {
      const videoPath = join(dirFor(name), "video.mp4");
      const missing = yield* Effect.tryPromise({
        try: async () => {
          try {
            const songDir = dirFor(name);
            const text = decodeSongBytes(await readFile(songPathFor(name))).text;
            const audio = /^#(?:AUDIO|MP3):(.+)$/im.exec(text)?.[1]?.trim();
            if (audio && (await safeSongFile(songDir, audio))) return false;
            const s = await stat(videoPath);
            return s.size <= 1024 * 1024;
          } catch {
            return true;
          }
        },
        catch: (e) => (e instanceof Error ? e : new Error("stat failed")),
      });
      if (missing) needsRepair.push(name);
      else hasVideo.push(name);
    }

    // ── Rebuild tracking for untracked songs that already have video.mp4 ──
    const untrackedWithVideo = hasVideo.filter(
      (name) => !entryByDirName.has(pathKey(dirFor(name))),
    );
    let rebuilt = 0;
    if (untrackedWithVideo.length > 0) {
      const newEntries: DownloadedEntry[] = [];
      for (const name of untrackedWithVideo) {
        const songDir = dirFor(name);
        const txtContent = yield* Effect.catchAll(
          Effect.tryPromise({
            try: async () =>
              decodeSongBytes(await readFile(songPathFor(name))).text,
            catch: () => "" as string,
          }),
          () => Effect.succeed(""),
        );
        const { artist, title } = parseTxtHeaders(txtContent);
        if (!artist && !title) continue;
        newEntries.push({
          apiId: stableHash(name),
          artist: artist ?? name,
          title: title ?? name,
          dirName: basename(songDir),
          songDir,
          downloadedAt: new Date().toISOString(),
        });
      }
      if (newEntries.length > 0) {
        yield* updateDownloadedEntries((existing) => {
          const filtered = existing.filter(
            (e) =>
              !newEntries.some(
                (n) => pathKey(n.songDir) === pathKey(e.songDir),
              ),
          );
          return [...newEntries, ...filtered];
        });
        rebuilt = newEntries.length;
      }
    }

    // ── Repair missing videos in parallel (concurrency = 3) ──
    const total = needsRepair.length;

    // Atomic counter to avoid race conditions with parallel repairs
    let completedCount = 0;
    const updateProgress = (songName: string, videoProgress?: number) => {
      // Use completedCount instead of array index to ensure accurate progress
      onProgress?.({
        current: completedCount + 1,
        total,
        currentSong: songName,
        videoProgress,
      });
    };

    // Helper function to categorize errors
    const repairEffects = needsRepair.map((name, idx) =>
      Effect.gen(function* () {
        const songDir = dirFor(name);
        // Update progress when starting
        updateProgress(name);

        const apiId =
          entryByDirName.get(pathKey(dirFor(name)))?.apiId ?? null;

        // Attempt repair with error categorization
        const result = yield* Effect.catchAll(
          repairSingleSong(
            songDir,
            name,
            cookie,
            apiId,
            cookiesBrowser,
            (videoProgress) => {
              // Update with video progress
              onProgress?.({
                current: completedCount + 1,
                total,
                currentSong: name,
                videoProgress,
              });
            },
            videoQuality,
          ),
          (error) => {
            // Categorize the error for better user feedback
            const categorized = categorizeRepairError(
              error instanceof Error ? error : new Error(String(error)),
            );
            return Effect.succeed<{
              success: boolean;
              error?: { type: RepairErrorType; message: string };
            }>({
              success: false,
              error: categorized,
            });
          },
        );

        const success = typeof result === "boolean" ? result : result.success;

        // Increment completed count only when actually finished
        completedCount++;

        return {
          success,
          idx,
          error:
            typeof result === "object" && "error" in result
              ? result.error
              : undefined,
        };
      }),
    );

    const results = yield* Effect.all(repairEffects, { concurrency: 3 });
    let fixed = 0;
    const failed: string[] = [];
    const errors = new Map<
      string,
      { type: RepairErrorType; message: string }
    >();

    for (const result of results) {
      const songName = needsRepair[result.idx] ?? `unknown-${result.idx}`;
      if (result.success) {
        fixed++;
      } else {
        failed.push(songName);
        if (result.error) {
          errors.set(songName, result.error);
        }
      }
    }

    return { total, fixed, rebuilt, failed, errors };
  });
