import { mkdir, readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { searchSongs, type Song } from "../../core/api/usdb/search.ts";
import { entryMetadata } from "../../core/download/importArchive.ts";
import {
  parseTxtHeaders,
  type TxtHeaders,
} from "../../core/download/repairSongs.ts";
import { downloadSong } from "../../core/download/downloadSong.ts";
import { appendFailedDownload } from "../../core/storage/failedDownloads.ts";
import {
  keepUsdbQuality,
  qualityOfSong,
} from "../../core/storage/downloaded.ts";
import { broadcast, state } from "./state.ts";
import { type AppErrorCode, errorCodeOf } from "../shared/appErrors.ts";
import type { BulkQueueRequest } from "../shared/ipcContract.ts";

const COMPLETED_REMOVE_DELAY_MS = 1500;
const FAILED_REMOVE_DELAY_MS = 8000;
const BULK_FETCH_YIELD_MS = 10;

const isDirectory = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

/**
 * Checks the download root on disk, not the cache of the last library load.
 * A missing folder under an existing parent is created (a freshly chosen
 * one); without the parent the drive counts as gone. Broadcasts the error
 * and returns false when nothing can be downloaded.
 */
export const ensureDownloadRootReachable = async (): Promise<boolean> => {
  const root = state.downloadRoot;
  if (root) {
    const reachable =
      (await isDirectory(root.path)) ||
      ((await isDirectory(dirname(root.path))) &&
        (await mkdir(root.path, { recursive: true }).then(
          () => true,
          () => false,
        )));
    if (reachable) {
      // Otherwise the new entry would be stored as offline.
      state.onlineRoots.add(root.id);
      return true;
    }
  }
  broadcast("event:error", {
    context: "download",
    code: "downloadRootOffline",
    message: "Der Download-Ordner ist nicht erreichbar.",
  });
  return false;
};

/** What may keep a download from starting (ipc.ts: the USDB run). */
type DownloadGuard = () => AppErrorCode | null;
let downloadGuard: DownloadGuard = () => null;

/** Installs the guard; returns the previous one. */
export const setDownloadGuard = (guard: DownloadGuard): DownloadGuard => {
  const previous = downloadGuard;
  downloadGuard = guard;
  return previous;
};

/** A download the user started outside the queue. */
export const downloadSingle = async (song: Song): Promise<boolean> => {
  await state.whenLibraryLoaded();
  return (await ensureDownloadRootReachable()) && downloadSongItem(song);
};

/**
 * Downloads a song and maintains activeDownloads/history/failure log.
 * Never throws — errors surface as status:"failed" in the UI event and log.
 */
export const downloadSongItem = async (song: Song): Promise<boolean> => {
  if (!state.cookie) {
    broadcast("event:error", {
      context: "download",
      message: "Bitte zuerst bei USDB anmelden.",
    });
    return false;
  }
  if (
    state.status.ytDlpAvailable === false ||
    state.status.ffmpegAvailable === false
  ) {
    broadcast("event:error", {
      context: "download",
      code: "toolsMissing",
      message:
        "yt-dlp oder ffmpeg ist nicht installiert. Downloads sind deaktiviert (Einstellungen → Tools).",
    });
    return false;
  }
  if (state.activeDownloads.some((d) => d.apiId === song.apiId)) return false;
  if (!song.redownload && state.isDownloadedSong(song)) return true;
  // Checked again here, in the same tick that marks the download active: the
  // caller's check came before the waits for the library and the root.
  const blocked = downloadGuard();
  if (blocked) {
    broadcast("event:error", { context: "download", code: blocked, message: blocked });
    return false;
  }

  state.setActiveDownloads([
    ...state.activeDownloads,
    {
      apiId: song.apiId,
      artist: song.artist,
      title: song.title,
      progress: 0,
      status: "downloading",
    },
  ]);

  try {
    const result = await Effect.runPromise(
      downloadSong({
        song,
        cookie: state.cookie,
        baseDir: state.downloadDir,
        cookiesBrowser: state.browser,
        folderLayout: state.folderLayout,
        videoQuality: state.videoQuality,
        onProgress: (p) =>
          state.patchActiveDownload(song.apiId, { progress: p }),
        onWarning: (warnings) => {
          for (const w of warnings) {
            broadcast("event:error", {
              context: "warnung",
              code: w.code,
              detail: song.title,
              message: w.message,
            });
          }
        },
      }),
    );

    const headers = await readFile(join(result.songDir, "song.txt"), "utf8")
      .then((txt) => parseTxtHeaders(txt))
      .catch(() => ({}) as TxtHeaders);

    const downloadedAt = new Date().toISOString();
    // What the search row said about the song's quality; whatever it did
    // not say (songcheck, or all of it for a "download again") is taken from
    // an entry the library already has for this USDB song.
    const entry = keepUsdbQuality(
      {
        apiId: song.apiId,
        artist: song.artist,
        title: song.title,
        dirName: result.dirName,
        songDir: result.songDir,
        downloadedAt,
        ...entryMetadata(headers),
        ...qualityOfSong(song, downloadedAt),
      },
      state.downloaded.find((e) => e.apiId === song.apiId),
    );
    await state.upsertDownloaded(entry).catch((e) => {
      const detail = e instanceof Error ? e.message : String(e);
      broadcast("event:error", {
        context: "tracking",
        code: "trackingFailed",
        detail,
        message: `Download ok, tracking failed: ${detail}`,
      });
    });

    state.patchActiveDownload(song.apiId, { progress: 1, status: "completed" });
    setTimeout(
      () => state.removeActiveDownload(song.apiId),
      COMPLETED_REMOVE_DELAY_MS,
    );
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    Effect.runPromise(
      appendFailedDownload(state.downloadDir, song, message),
    ).catch(() => {});
    state.patchActiveDownload(song.apiId, { status: "failed", error: message });
    const code = errorCodeOf(err);
    broadcast("event:error", {
      context: "download",
      ...(code ? { code, detail: song.title } : {}),
      message: `"${song.title}": ${message}`,
    });
    setTimeout(
      () => state.removeActiveDownload(song.apiId),
      FAILED_REMOVE_DELAY_MS,
    );
    return false;
  }
};

let queueCancelRequested = false;

/** Stops queue processing after the currently running batch. */
export const requestQueueCancel = (): void => {
  queueCancelRequested = true;
};

/** Process the queue: batches sized by configured concurrency (settings). Cancellable. */
export const processQueue = async (): Promise<void> => {
  if (state.queueRunning || state.queue.length === 0) return;
  if (!state.cookie) {
    broadcast("event:error", {
      context: "download",
      message:
        "Bitte zuerst bei USDB anmelden. Die Warteschlange bleibt erhalten.",
    });
    return;
  }
  if (
    state.status.ytDlpAvailable === false ||
    state.status.ffmpegAvailable === false
  ) {
    broadcast("event:error", {
      context: "download",
      code: "toolsMissing",
      message:
        "yt-dlp oder ffmpeg ist nicht installiert. Downloads sind deaktiviert (Einstellungen → Tools).",
    });
    return;
  }
  // Running from here on: the waits below must not allow a second start.
  state.setQueueRunning(true);
  queueCancelRequested = false;
  try {
    await state.whenLibraryLoaded();
    if (!(await ensureDownloadRootReachable())) return;
    const concurrency = state.downloadConcurrency;
    const isDownloaded = state.makeIsDownloadedSong();
    let current = state.queue.filter((s) => s.redownload || !isDownloaded(s));
    if (current.length !== state.queue.length) state.setQueue(current);
    while (current.length > 0 && !queueCancelRequested) {
      const batch = current.slice(0, concurrency);
      const results = await Promise.all(
        batch.map((song) => downloadSongItem(song)),
      );
      // Only the songs of this batch are checked; the rest of the queue is
      // checked per song when its turn comes (downloadSongItem).
      const completed = new Set(
        batch
          .filter((s, i) => results[i] || (!s.redownload && isDownloaded(s)))
          .map((s) => s.apiId),
      );
      state.setQueue(state.queue.filter((s) => !completed.has(s.apiId)));
      current = current.slice(batch.length);
    }
  } finally {
    state.setQueueRunning(false);
  }
};

let bulkFetchRunning = false;

/** True while a search (or the entire database) is fetched into the queue. */
export const isBulkFetchRunning = (): boolean => bulkFetchRunning;

/**
 * Load all pages of a search (or, with empty fields, the entire database)
 * into the queue page by page. totalPages is tracked dynamically.
 */
export const fetchAllIntoQueue = async (
  req: BulkQueueRequest,
): Promise<void> => {
  if (!state.cookie || bulkFetchRunning) return;
  bulkFetchRunning = true;
  try {
    const limit = 20;
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages) {
      broadcast("event:fetchAllProgress", { current: page, total: totalPages });
      const result = await Effect.runPromise(
        searchSongs(
          {
            interpret: req.artist.trim() || undefined,
            title: req.title.trim() || undefined,
            language: req.language,
            genre: req.genre,
            year: req.year,
            order: req.order,
            ud: req.ud,
            golden: req.golden,
            songcheck: req.songcheck,
            limit,
            start: (page - 1) * limit,
          },
          state.cookie,
        ),
      );
      if (result.totalPages > totalPages) totalPages = result.totalPages;
      state.addToQueue(result.songs);
      // Let the event loop breathe (memory/IPC), like the TUI
      await new Promise((r) => setTimeout(r, BULK_FETCH_YIELD_MS));
      page++;
    }
  } catch (err) {
    broadcast("event:error", {
      context: "bulk-fetch",
      message: err instanceof Error ? err.message : String(err),
    });
  } finally {
    bulkFetchRunning = false;
    broadcast("event:fetchAllProgress", null);
  }
};
