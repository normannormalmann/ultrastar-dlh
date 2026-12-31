import { validateIpcPayload } from "../shared/validateIpc.ts";
import {
  analyzeForEditor,
  cancelVocalAnalysis,
  vocalAnalysisRunning,
} from "./vocalAnalysis.ts";
import { pathToFileURL } from "node:url";
import { resolveYoutubePreview } from "../../core/api/youtube/preview.ts";
import { getYoutubeLinksById } from "../../core/api/usdb/youtube.ts";
import { videoIdAusLink } from "../../core/create/media.ts";
import {
  inspectLibrary,
  safeSongFile,
  pathKey,
} from "../../core/library/inspect.ts";
import { getLyricsById } from "../../core/api/usdb/lyrics.ts";
import { downloadYoutubeVideoWithProgress } from "../../core/api/youtube/download.ts";
import { probeDurationStandard } from "../../core/create/media.ts";
import {
  applyUsdbUpdate,
  recoverJournal,
  undoUsdbApply,
} from "../../core/library/usdbApply.ts";
import { compactResults } from "../../core/library/usdbStore.ts";
import { createTrashIpc } from "./trashIpc.ts";
import { createVideoGapFix } from "./videoGapFixIpc.ts";
import { createUsdbUpdates } from "./usdbUpdates.ts";
import { stableHash } from "../../core/download/repairSongs.ts";
import { Effect } from "effect";
import { app, dialog, type IpcMain, shell } from "electron";
import { searchSongs } from "../../core/api/usdb/search.ts";
import { searchYoutubeVideos } from "../../core/api/youtube/search.ts";
import { dauerSekunden } from "../../core/create/probe.ts";
import { fetchSyncedLyrics } from "../../core/create/lrclib.ts";
import type { AppConfig } from "../../core/storage/config.ts";
import type {
  BulkQueueRequest,
  InitialState,
  InvokeChannel,
  EventChannel,
  OnboardingStep,
  SearchRequest,
  UsdbQualityResult,
  UsdbUpdatesStartRequest,
} from "../shared/ipcContract.ts";
import { scanAndRepairVideos } from "../../core/download/repairSongs.ts";
import { importArchive } from "../../core/download/importArchive.ts";
import { enrichGenres } from "../../core/download/enrichGenres.ts";
import {
  collectUsdbQuality,
  storeUsdbQuality,
} from "../../core/library/usdbQuality.ts";
import { deezerProvider } from "../../core/api/genres/deezer.ts";
import { makeLastfmProvider } from "../../core/api/genres/lastfm.ts";
import { musicbrainzProvider } from "../../core/api/genres/musicbrainz.ts";
import type { GenreProvider } from "../../core/api/genres/provider.ts";
import type { GenreProviderId } from "../../core/api/genres/provider.ts";
import { loadFailedDownloads } from "../../core/storage/failedDownloads.ts";
import {
  loadCreateQueue,
  saveCreateQueue,
} from "../../core/storage/createQueue.ts";
import { binariesStatus, installMissingBinaries } from "./binaries.ts";
import {
  mkdir,
  readFile,
  rm,
  writeFile,
  stat,
  statfs,
  realpath,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  cancelEnvironmentInstall,
  creationCoverDir,
  creationJobDir,
  creationWorkDir,
  environmentStatusForApp,
  stemScratchDir,
  installEnvironmentForApp,
  managedEnvDir,
} from "./environment.ts";
import { SidecarWorker } from "../../core/create/worker.ts";
import { acquireMedia } from "../../core/create/media.ts";
import { assemblePackage } from "../../core/create/packageSong.ts";
import { parseSongData } from "../../core/create/songData.ts";
import { createCreations } from "./creations.ts";
import { melodyManiaInstallMod, melodyManiaStatus } from "./melodyMania.ts";
import { createStems } from "./stems.ts";
import { installBlocker } from "./installGuard.ts";
import { gpuLock } from "./gpuLock.ts";
import {
  type CoverKandidat,
  holeCoverKandidatenIn,
  type KandidatenAnfrage,
  raeumeWaisenIn,
} from "./coverCandidates.ts";
import type {
  CoverSuche,
  CreateJobRequest,
  LyricsSuche,
  MediaQuelle,
  YoutubeVideo,
} from "../shared/ipcContract.ts";
import {
  clearCoverCaches,
  getCoverDataUrl,
  getLocalCoverDataUrl,
} from "./covers.ts";
import {
  downloadSingle,
  fetchAllIntoQueue,
  isBulkFetchRunning,
  processQueue,
  requestQueueCancel,
  setDownloadGuard,
} from "./downloads.ts";
import { createWorkExclusion } from "./workExclusion.ts";
import {
  addRoot,
  listRoots,
  removeRoot,
  setDownloadRoot,
  setRootPath,
} from "./libraryRootsIpc.ts";
import {
  broadcast,
  reloadDownloadedEntries,
  reloadWithProgress,
  state,
  eventState,
  installDirOfApp,
} from "./state.ts";
import { isInsideDir, moveFolderContents } from "./folderChoice.ts";
import { validateNewRoot } from "../../core/library/libraryRoots.ts";
import { throttleProgress } from "./progressThrottle.ts";
import {
  checkForUpdate,
  downloadUpdate,
  getUpdateState,
  installUpdate,
} from "./updater.ts";
import type { EditorSaveRequest, Song } from "../shared/ipcContract.ts";
import {
  type AppErrorCode,
  CodedError,
  errorCodeOf,
  errorDetailOf,
} from "../shared/appErrors.ts";
import {
  fixOverlapsInLibrary,
  isEditorOpen,
  loadForEditor,
  markEditorClosed,
  markEditorOpen,
  saveFromEditor,
  realSongDir,
} from "./editor.ts";

export const SEARCH_PAGE_SIZE = 20;

const selectedFiles = new Set<string>();
/**
 * Folders the user picked in the dialog. Library roots bound every renderer
 * file access, so only these may become one; each pick counts once. Keyed by
 * pathKey, the value is the dialog's own spelling: that one gets stored.
 */
const chosenDirs = new Map<string, string>();
const useChosenDir = (path: string): string => {
  const key = pathKey(path);
  const chosen = chosenDirs.get(key);
  if (chosen === undefined) throw new CodedError("notChosen");
  chosenDirs.delete(key);
  return chosen;
};
/** Refuses a library folder in the install folder: an update replaces it. */
const outsideInstallDir = (path: string): string => {
  const installDir = installDirOfApp();
  if (installDir !== null && isInsideDir(installDir, path))
    throw new CodedError("folderInsideInstall");
  return path;
};
let previewPending: Promise<string> | null = null;

let repairRunning = false;
let archiveImportRunning = false;
let genreEnrichRunning = false;
let genreEnrichCancel = false;
/** The USDB quality refresh (usdbQuality:refresh) reads USDB's lists. */
let usdbQualityRunning = false;
let usdbQualityCancel = false;

/**
 * All invoke handlers. The type forces EXACTLY the channels from the
 * contract to be implemented (missing one, or having one too many, is a
 * tsc error). Handler signature: (payload) => Promise<result>.
 */
/**
 * The jobId-keyed cover-cache wrappers. They live here for the same reason
 * the creation queue does: only this module may ask electron where userData
 * is, so coverCandidates.ts stays testable without an app mock.
 */
export const holeCoverKandidaten = (
  jobId: string,
  a: KandidatenAnfrage,
): Promise<CoverKandidat[]> => {
  if (a.thumbnailUrl) {
    const url = new URL(a.thumbnailUrl);
    if (
      url.protocol !== "https:" ||
      !["i.ytimg.com", "img.youtube.com"].includes(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error("Unsupported thumbnail host");
  }
  return holeCoverKandidatenIn(creationCoverDir(jobId), a);
};

const raeumeCoverJob = (jobId: string): Promise<void> =>
  rm(creationCoverDir(jobId), { recursive: true, force: true });

/** Candidates fetched for a draft that was never queued. */
export const raeumeCoverWaisen = (bekannteIds: string[]): Promise<void> =>
  // creationCoverDir validates the id; its parent is the cache root.
  raeumeWaisenIn(dirname(creationCoverDir("waise")), bekannteIds);

/**
 * The wired creation queue. It lives here rather than in creations.ts so
 * that module stays electron-free (and therefore testable without mocks).
 * The managed environment is handed to the worker on purpose - otherwise
 * the one-click setup from subproject 2 would stay unused.
 */
export const creations = createCreations({
  newWorker: () => new SidecarWorker({ managedEnvDir: managedEnvDir() }),
  environmentStatus: environmentStatusForApp,
  workDir: creationWorkDir,
  jobDir: creationJobDir,
  libraryDir: () => state.downloadDir,
  layout: () => state.folderLayout,
  acquire: (job, jobDir, onProgress, signal) =>
    Effect.runPromise(
      acquireMedia({
        quelle: job.quelle,
        jobDir,
        onProgress,
        signal,
        cookiesBrowser: state.browser,
        videoQuality: state.videoQuality,
      }),
    ),
  schreibeJobDateien: async (job, jobDir) => {
    await mkdir(jobDir, { recursive: true });
    const lyricsPath = join(jobDir, "lyrics.txt");
    await writeFile(lyricsPath, `${job.lyricsText.trimEnd()}\n`, "utf8");
    if (job.syncedLyricsText === undefined) return { lyricsPath };
    const syncedLyricsPath = join(jobDir, "synced.lrc");
    await writeFile(syncedLyricsPath, job.syncedLyricsText, "utf8");
    return { lyricsPath, syncedLyricsPath };
  },
  aufraeumen: (jobDir) => rm(jobDir, { recursive: true, force: true }),
  raeumeCover: raeumeCoverJob,
  ladeQueue: () => Effect.runPromise(loadCreateQueue),
  speichereQueue: (jobs) => Effect.runPromise(saveCreateQueue(jobs)),
  assemble: async (job, medien, jobDir) => {
    const roh = await readFile(join(jobDir, "song_data.json"), "utf8");
    const songData = parseSongData(JSON.parse(roh));
    const paket = await Effect.runPromise(
      assemblePackage({
        songData,
        medien,
        meta: {
          artist: job.artist,
          title: job.title,
          genre: job.genre,
          year: job.year,
        },
        libraryDir: state.downloadDir,
        layout: state.folderLayout,
        jobDir,
        coverWahl: job.coverWahl,
      }),
    );
    const entry = {
      apiId: stableHash(pathKey(paket.songDir)),
      artist: job.artist,
      title: job.title,
      songDir: paket.songDir,
      dirName: paket.dirName,
      downloadedAt: new Date().toISOString(),
      language: songData.language,
      genre: job.genre,
      year: job.year,
      bpm: songData.bpm,
    };
    await state.upsertDownloaded(entry).catch((error) => {
      broadcast("event:error", {
        context: "tracking",
        message: `Song erstellt, aber Bibliothekseintrag nicht gespeichert: ${String(error)}`,
      });
    });
    return { ...paket, lowConfidence: songData.meta.lowConfidence };
  },
  broadcast,
});

/**
 * The wired library stem run: library root from the config, the same
 * managed environment as song creation, its own scratch dir and state file
 * in userData.
 */
export const stems = createStems({
  libraryRoots: () => state.onlineRootPaths(),
  stateFile: () => join(app.getPath("userData"), "stemRun.json"),
  newWorker: () => new SidecarWorker({ managedEnvDir: managedEnvDir() }),
  scratchDir: stemScratchDir,
  environmentStatus: environmentStatusForApp,
  broadcast,
  gpu: gpuLock,
});
state.onLibraryReload(() => stems.forgetPlan());

const userDataFile = (name: string): string =>
  join(app.getPath("userData"), name);

/** The USDB update run's files in userData (spec, point 9). */
const usdbFiles = () => ({
  results: userDataFile("usdbUpdates.jsonl"),
  applied: userDataFile("usdbApplied.jsonl"),
  run: userDataFile("usdbRun.json"),
  runPosition: userDataFile("usdbRunPosition.json"),
  journal: userDataFile("usdbJournal.json"),
});

const trashChanged = (): void => broadcast("event:trashChanged", null);

/** USDB links may be a bare video id, like in downloadSong. */
const youtubeUrlOf = (link: string): string =>
  /^(https?:)?\/\//.test(link) ? link : `https://youtu.be/${link}`;

const freeBytes = async (dir: string): Promise<number | null> => {
  try {
    const s = await statfs(dir);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
};

/**
 * The wired USDB update run: the session cookie and USDB client of the
 * rest of the app, the yt-dlp download of a song download, the journal
 * and logs in userData. Every apply and undo may change a root's trash.
 * Built on first use: index.ts sets the userData path only after this
 * module has been loaded.
 */
/** USDB run versus downloads and the video repair, see workExclusion.ts. */
const work = createWorkExclusion({
  usdbBusy: () => usdbUpdates().isBusy(),
  downloadsBusy: () =>
    state.queueRunning ||
    isBulkFetchRunning() ||
    state.activeDownloads.some((d) => d.status === "downloading"),
  repairBusy: () => repairRunning,
});

/**
 * What keeps downloads and the video repair from starting: the USDB run,
 * or the quality refresh, whose list requests share the USDB clock that
 * downloads do not use.
 */
const downloadBlocker = (): AppErrorCode | null =>
  work.blockerForDownloads() ??
  (usdbQualityRunning ? "usdbQualityRunning" : null);

// Re-checked when a download is marked active (downloadSongItem).
setDownloadGuard(downloadBlocker);

/**
 * Refuses a download or the video repair while the USDB run, a batch or
 * the quality refresh is busy: the error goes to the renderer, the caller
 * returns.
 */
const refusedForUsdb = (context: string): boolean => {
  const code = downloadBlocker();
  if (!code) return false;
  broadcast("event:error", { context, code, message: code });
  return true;
};

const wireUsdbUpdates = () =>
  createUsdbUpdates({
    entries: () => state.downloaded,
    rootPath: (rootId) =>
      state.onlineRootList.find((root) => root.id === rootId)?.path ?? null,
    resolveDir: (songDir) => realSongDir(state.onlineRootPaths(), songDir),
    cookie: () => state.cookie || null,
    fetchLyrics: (apiId, cookie) =>
      Effect.runPromise(getLyricsById(apiId, cookie)),
    fetchLinks: (apiId, cookie) =>
      Effect.runPromise(getYoutubeLinksById(apiId, cookie)),
    apply: async (req) => {
      try {
        return await applyUsdbUpdate(req, {
          downloadVideo: (link, target, signal) =>
            Effect.runPromise(
              downloadYoutubeVideoWithProgress(
                youtubeUrlOf(link),
                target,
                () => {},
                state.browser,
                state.videoQuality,
                signal,
              ),
            ),
          probeDuration: probeDurationStandard,
          freeBytes,
          journalFile: usdbFiles().journal,
        });
      } finally {
        trashChanged();
      }
    },
    undo: async (...args) => {
      try {
        return await undoUsdbApply(...args);
      } finally {
        trashChanged();
      }
    },
    files: usdbFiles(),
    stemsRunning: () => stems.isRunning(),
    otherWork: () => work.blockerForUsdb(),
    editorOpen: isEditorOpen,
    onEntryChanged: async (songDir, change) => {
      const key = pathKey(songDir);
      const entry = state.downloaded.find((e) => pathKey(e.songDir) === key);
      if (!entry) return;
      const { offline: _offline, missing: _missing, ...stored } = entry;
      await state.upsertDownloaded({ ...stored, ...change });
    },
    broadcast,
  });
let wiredUsdbUpdates: ReturnType<typeof wireUsdbUpdates> | null = null;
export const usdbUpdates = (): ReturnType<typeof wireUsdbUpdates> =>
  (wiredUsdbUpdates ??= wireUsdbUpdates());

let releaseUsdbStartup!: () => void;
/** Settles once the journal recovery at start is through (or failed). */
const usdbStartup = new Promise<void>((resolve) => {
  releaseUsdbStartup = resolve;
});

/**
 * At app start, once the library roots are known and before any USDB run
 * or manual action: finishes or rolls back applies a crash interrupted,
 * logs the finished ones as undoable, and compacts the result log. Every
 * failure is logged only; startup goes on.
 */
export const recoverUsdbUpdates = async (): Promise<void> => {
  try {
    const files = usdbFiles();
    try {
      const recovered = await recoverJournal(
        files.journal,
        state.onlineRootPaths(),
      );
      for (const entry of recovered)
        if (entry.outcome !== "finished")
          console.warn(
            `USDB journal: ${entry.outcome} for ${entry.songDir}`,
          );
      await usdbUpdates().logRecovered(recovered);
      if (recovered.length > 0) trashChanged();
    } catch (error) {
      console.error("USDB journal recovery failed", error);
    }
    await compactResults(files.results).catch((error: unknown) => {
      console.error("Compacting the USDB results failed", error);
    });
  } finally {
    releaseUsdbStartup();
  }
};

/** The library check's video offset repair, see videoGapFixIpc.ts. */
const videoGapFix = createVideoGapFix({
  onlineRoots: () => state.onlineRootList,
  usdbBusy: () => usdbUpdates().isBusy(),
  stemsRunning: () => stems.isRunning(),
  editorOpen: isEditorOpen,
  changed: trashChanged,
});

/** The app trash per library root, see trashIpc.ts. */
const trash = createTrashIpc({
  onlineRoots: () => state.onlineRootList,
  changed: trashChanged,
  usdb: {
    appliedOf: (rootId, opId) => usdbUpdates().appliedOfTrashOp(rootId, opId),
    undo: (key) => usdbUpdates().undo(key),
    settle: (key, textBack) => usdbUpdates().settleRestored(key, textBack),
  },
});

// biome-ignore lint/suspicious/noExplicitAny: central IPC boundary, types are per-channel in the contract
export const handlers: Record<InvokeChannel, (payload?: any) => Promise<any>> =
  {
    "editor:analyze": async (request: {
      songDir: string;
      midiOffset: 48 | 60;
    }) => {
      return analyzeForEditor(
        state.onlineRootPaths(),
        request.songDir,
        request.midiOffset,
        () => creations.releaseIdleWorker(),
      );
    },
    "editor:cancelAnalysis": async (folder: string) =>
      cancelVocalAnalysis(folder),
    "app:getEventState": async (channel: EventChannel) =>
      ({
        ...eventState,
        "event:config": state.config,
        "event:status": state.status,
        "event:queueChanged": state.queue,
        "event:queueRunning": state.queueRunning,
        "event:activeDownloads": state.activeDownloads,
        "event:downloadedChanged": state.downloaded,
      })[channel],
    "library:inspect": async () => {
      try {
        const report = await Effect.runPromise(
          inspectLibrary(
            state.onlineRootPaths(),
            // Offline roots are not scanned: their folders are not "missing".
            state.downloaded
              .filter((entry) => !entry.offline && !entry.missing)
              .map((entry) => entry.songDir),
            state.libraryIndex
              .duplicates()
              .map((group) => group.map((entry) => entry.songDir)),
            throttleProgress((p) => broadcast("event:inspectProgress", p)),
          ),
        );
        const conflicts = await state.duplicateConflicts();
        return {
          ...report,
          issues: report.issues.map((issue) => {
            const ids =
              issue.code === "duplicateEntry" && issue.songDir
                ? conflicts.get(pathKey(issue.songDir))
                : undefined;
            return ids ? { ...issue, conflictIds: ids } : issue;
          }),
        };
      } finally {
        broadcast("event:inspectProgress", null);
      }
    },
    "library:forgetDuplicates": async () => state.forgetDuplicates(),
    "library:forgetEntry": async (songDir: string) =>
      state.forgetEntry(songDir),
    "library:roots": async () => listRoots(state),
    "library:addRoot": async (path: string) => {
      await addRoot(state, outsideInstallDir(useChosenDir(path)));
    },
    "library:setRootPath": async (request: { id: string; path: string }) => {
      await setRootPath(
        state,
        request.id,
        outsideInstallDir(useChosenDir(request.path)),
      );
    },
    "library:setDownloadRoot": async (id: string) =>
      setDownloadRoot(state, id),
    "library:removeRoot": async (id: string) => removeRoot(state, id),
    "search:preview": async (song: Song) => {
      if (previewPending)
        throw new CodedError("previewBusy");
      const resolve = async () => {
        // On the USDB clock of the update run (usdbUpdates().request).
        const links = await usdbUpdates().request(() =>
          Effect.runPromise(getYoutubeLinksById(song.apiId, state.cookie)),
        );
        const link = links[0]?.link;
        let id = link
          ? (videoIdAusLink(link) ?? (/^[\w-]{11}$/.test(link) ? link : null))
          : null;
        if (!id)
          id =
            (
              await Effect.runPromise(
                searchYoutubeVideos(`${song.artist} ${song.title}`),
              )
            )[0]?.id ?? null;
        if (!id) throw new CodedError("previewNotFound");
        return Effect.runPromise(resolveYoutubePreview(id));
      };
      previewPending = resolve();
      try {
        return await previewPending;
      } finally {
        previewPending = null;
      }
    },
    "app:getInitialState": async (): Promise<InitialState> => ({
      config: state.config,
      status: state.status,
      queue: state.queue,
      downloaded: state.downloaded,
      creations: creations.alleEintraege(),
      version: app.getVersion(),
      // The startup check may already have finished before the renderer
      // subscribes, so the current state travels with the initial payload.
      update: getUpdateState(),
      startScreen: state.startScreen,
      folderChoice: state.folderChoice,
    }),

    "usdb:search": async (req: SearchRequest) => {
      const start = (req.page - 1) * SEARCH_PAGE_SIZE;
      // On the USDB clock of the update run, so browsing during a run
      // cannot push the request rate past it.
      return usdbUpdates().request(() =>
        Effect.runPromise(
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
              limit: SEARCH_PAGE_SIZE,
              start,
            },
            state.cookie,
          ),
        ),
      );
    },

    "settings:get": async () => state.config,

    "settings:save": async (config: AppConfig) => {
      // The library fields belong to the library:* handlers and the
      // onboarding fields to onboarding:seen; whatever the renderer sends
      // for them is ignored (a stale form must not undo a closed welcome).
      const {
        downloadDir: _dir,
        libraryRoots: _roots,
        downloadRootId: _target,
        lastSeenVersion: _seen,
        welcomePending: _pending,
        tourDone: _tour,
        ...settings
      } = config;
      await state.saveConfigAndApply((current) => ({
        ...settings,
        downloadDir: current?.downloadDir ?? "",
      }));
    },

    "settings:chooseDirectory": async () => {
      chosenDirs.clear();
      const result = await dialog.showOpenDialog({
        properties: ["openDirectory", "createDirectory"],
        defaultPath: state.downloadDir,
      });
      const chosen = result.canceled ? null : (result.filePaths[0] ?? null);
      if (chosen) chosenDirs.set(pathKey(chosen), chosen);
      return chosen;
    },

    "shell:openFolder": async (path: string) => {
      const roots = state.onlineRootPaths();
      const folder = await realSongDir(roots, path);
      // A library root itself may be opened too (named as configured or
      // resolved); its real folder is opened.
      const realRoots = await Promise.all(
        roots.map(async (root) => ({
          root,
          real: await realpath(root).catch(() => null),
        })),
      );
      const root = realRoots.find(
        ({ root, real }) =>
          real !== null &&
          (pathKey(path) === pathKey(real) || pathKey(path) === pathKey(root)),
      )?.real;
      const target = folder ?? root;
      if (!target || !(await stat(target)).isDirectory())
        throw new CodedError("folderOutsideLibrary");
      const error = await shell.openPath(target);
      if (error) throw new Error(error);
    },

    "download:single": async (song: Song) => {
      if (refusedForUsdb("download")) return;
      if (repairRunning || archiveImportRunning || genreEnrichRunning) {
        broadcast("event:error", {
          context: "download",
          message:
            "Die Bibliothek wird gerade bearbeitet. Bitte danach erneut starten.",
        });
        return;
      }
      void downloadSingle(song);
    },

    "downloads:failedList": async () =>
      Effect.runPromise(loadFailedDownloads(state.downloadDir)),

    "library:refresh": async () => reloadWithProgress(),

    "archive:import": async () => {
      if (archiveImportRunning) {
        return {
          imported: 0,
          importedWithoutVideo: 0,
          skipped: 0,
          refreshed: 0,
        };
      }
      // A running library load (first start: the migration) works on a
      // snapshot of downloaded.json; these runs write the file themselves.
      if (
        state.queueRunning ||
        state.activeDownloads.length > 0 ||
        repairRunning ||
        genreEnrichRunning ||
        usdbQualityRunning ||
        state.libraryLoading
      ) {
        throw new CodedError("archiveImportBusy");
      }
      archiveImportRunning = true;
      try {
        return await state.withDirectWriter(async () => {
          const result = await Effect.runPromise(
            importArchive(state.onlineRootList, (p) =>
              broadcast("event:archiveImportProgress", p),
            ),
          );
          await reloadDownloadedEntries((p) =>
            broadcast("event:libraryRefreshProgress", p),
          );
          return result;
        });
      } finally {
        archiveImportRunning = false;
        broadcast("event:archiveImportProgress", null);
        broadcast("event:libraryRefreshProgress", null);
      }
    },

    "queue:add": async (songs: Song[]) => state.addToQueue(songs),
    "library:redownload": async (songDirs: unknown) =>
      state.queueRedownload(
        Array.isArray(songDirs)
          ? songDirs.filter((d): d is string => typeof d === "string")
          : [],
      ),
    "library:fixOverlaps": async (songDirs: unknown) =>
      fixOverlapsInLibrary(state.onlineRootPaths(), songDirs),
    "library:fixVideoGap": async (songDirs: string[]) =>
      videoGapFix.fix(songDirs),

    "queue:remove": async (apiId: number) => {
      state.setQueue(state.queue.filter((s) => s.apiId !== apiId));
    },

    "queue:clear": async () => {
      state.setQueue([]);
    },

    "queue:start": async () => {
      if (refusedForUsdb("queue")) return;
      if (repairRunning || archiveImportRunning || genreEnrichRunning) {
        broadcast("event:error", {
          context: "queue",
          message:
            "Die Bibliothek wird gerade bearbeitet. Bitte danach erneut starten.",
        });
        return;
      }
      void processQueue();
    },

    "queue:cancel": async () => {
      requestQueueCancel();
    },

    "queue:fetchAllPages": async (req: BulkQueueRequest) => {
      if (refusedForUsdb("bulk-fetch")) return;
      void fetchAllIntoQueue(req);
    },

    "queue:entireDatabase": async () => {
      if (refusedForUsdb("bulk-fetch")) return;
      void fetchAllIntoQueue({ artist: "", title: "" });
    },

    "repair:start": async () => {
      if (repairRunning) return;
      if (refusedForUsdb("repair")) return;
      if (
        archiveImportRunning ||
        genreEnrichRunning ||
        state.queueRunning ||
        state.activeDownloads.length > 0 ||
        state.libraryLoading
      ) {
        broadcast("event:error", {
          context: "repair",
          code: "repairBusy",
          message:
            "Reparatur nicht möglich, während Downloads, Archiv-Import oder Genre-Anreicherung laufen. Bitte warten und erneut versuchen.",
        });
        return;
      }
      repairRunning = true;
      broadcast("event:repair", {
        running: true,
        progress: null,
        result: null,
      });
      void state
        .withDirectWriter(async () => {
          const result = await Effect.runPromise(
            scanAndRepairVideos(
              state.onlineRootPaths(),
              state.cookie,
              state.browser,
              (p) =>
                broadcast("event:repair", {
                  running: true,
                  progress: p,
                  result: null,
                }),
              state.videoQuality,
            ),
          );
          await reloadWithProgress();
          return result;
        })
        .then((result) => {
          broadcast("event:repair", {
            running: false,
            progress: null,
            result: { ...result, errors: [...result.errors.entries()] },
          });
        })
        .catch((err) => {
          broadcast("event:error", {
            context: "repair",
            message: err instanceof Error ? err.message : String(err),
          });
          broadcast("event:repair", {
            running: false,
            progress: null,
            result: null,
          });
        })
        .finally(() => {
          repairRunning = false;
        });
    },
    "binaries:status": async () => binariesStatus(),
    "binaries:install": async (force?: boolean) => {
      await installMissingBinaries(force === true);
    },
    "environment:status": async () => environmentStatusForApp(),
    "environment:install": async (force?: boolean) => {
      const blocker = installBlocker({
        vocalAnalysis: vocalAnalysisRunning(),
        stems: stems.isRunning(),
      });
      if (blocker) throw new CodedError(blocker);
      return installEnvironmentForApp(force === true);
    },
    "environment:cancel": async () => {
      cancelEnvironmentInstall();
    },
    "create:queueAdd": async (jobs: CreateJobRequest[]) => {
      for (const job of jobs) {
        if (
          job.quelle.kind === "datei" &&
          !selectedFiles.has(pathKey(job.quelle.pfad))
        )
          throw new Error("Please select the audio file in the file dialog");
        if (
          typeof job.coverWahl === "object" &&
          !selectedFiles.has(pathKey(job.coverWahl.pfad)) &&
          !(await safeSongFile(creationCoverDir(job.id), job.coverWahl.pfad))
        )
          throw new Error("Unknown cover file");
      }
      return creations.queueAdd(jobs);
    },
    "create:queueRemove": async (id: string) => {
      creations.queueRemove(id);
    },
    "create:queueClear": async () => {
      creations.queueClear();
    },
    "create:start": async () => {
      if (vocalAnalysisRunning())
        throw new CodedError("vocalAnalysisBusy");
      await creations.start();
    },
    "create:cancel": async () => {
      creations.cancel();
    },
    "create:youtubeSearch": async (query: string) =>
      Effect.runPromise(
        Effect.catchAll(searchYoutubeVideos(query), () =>
          Effect.succeed([] as YoutubeVideo[]),
        ),
      ),
    "create:sourceInfo": async (quelle: MediaQuelle) => {
      if (quelle.kind === "datei" && !selectedFiles.has(pathKey(quelle.pfad)))
        throw new Error("Please select the audio file in the file dialog");
      const dauer = await Effect.runPromise(dauerSekunden(quelle));
      return dauer === null ? null : { durationSec: dauer };
    },
    "create:lyricsSearch": async (a: LyricsSuche) => fetchSyncedLyrics(a),
    "create:coverCandidates": async (a: CoverSuche) =>
      holeCoverKandidaten(a.jobId, {
        artist: a.artist,
        title: a.title,
        thumbnailUrl: a.thumbnailUrl,
      }),
    "create:chooseFile": async (art: "audio" | "bild") => {
      const filters =
        art === "audio"
          ? [
              {
                name: "Audio",
                extensions: ["mp3", "m4a", "wav", "flac", "ogg", "opus"],
              },
            ]
          : [{ name: "Bilder", extensions: ["jpg", "jpeg", "png", "webp"] }];
      const ergebnis = await dialog.showOpenDialog({
        properties: ["openFile"],
        filters,
      });
      const selected = ergebnis.canceled
        ? null
        : (ergebnis.filePaths[0] ?? null);
      if (selected) selectedFiles.add(pathKey(selected));
      return selected;
    },
    "covers:get": async (request: { apiId: number; songDir?: string }) => {
      if (!Number.isSafeInteger(request?.apiId))
        throw new Error("Invalid song id");
      return getCoverDataUrl(request.apiId, request.songDir);
    },
    "covers:getLocal": async (songDir: string) => getLocalCoverDataUrl(songDir),
    "covers:clearCache": async () => clearCoverCaches(),

    "genres:enrich": async () => {
      if (genreEnrichRunning) {
        throw new CodedError("genreEnrichRunning");
      }
      if (
        state.queueRunning ||
        state.activeDownloads.length > 0 ||
        repairRunning ||
        archiveImportRunning ||
        usdbQualityRunning ||
        state.libraryLoading
      ) {
        throw new CodedError("genreEnrichBusy");
      }
      const providerId = (state.config?.genreProvider ??
        "deezer") as GenreProviderId;
      let provider: GenreProvider;
      if (providerId === "lastfm") {
        const key = state.config?.lastfmApiKey?.trim();
        if (!key) {
          throw new CodedError("lastfmKeyMissing");
        }
        provider = makeLastfmProvider(key);
      } else if (providerId === "musicbrainz") {
        provider = musicbrainzProvider;
      } else {
        provider = deezerProvider;
      }

      genreEnrichRunning = true;
      genreEnrichCancel = false;
      try {
        return await state.withDirectWriter(async () => {
          const result = await Effect.runPromise(
            enrichGenres(provider.lookup, {
              minDelayMs: provider.minDelayMs,
              onProgress: (p) => broadcast("event:genreEnrichProgress", p),
              shouldCancel: () => genreEnrichCancel,
            }),
          );
          await reloadDownloadedEntries();
          return result;
        });
      } finally {
        genreEnrichRunning = false;
        broadcast("event:genreEnrichProgress", null);
      }
    },

    "genres:cancel": async () => {
      genreEnrichCancel = true;
    },

    "usdbQuality:refresh": async (): Promise<UsdbQualityResult> => {
      if (usdbQualityRunning) throw new CodedError("usdbQualityRunning");
      const cookie = state.cookie;
      if (!cookie) throw new CodedError("usdbLoginRequired");
      // Downloads and the video repair ask USDB outside the request clock.
      const other = work.blockerForUsdb();
      if (other) throw new CodedError(other);
      if (usdbUpdates().isBusy()) throw new CodedError("usdbUpdatesRunning");
      if (
        state.activeDownloads.length > 0 ||
        archiveImportRunning ||
        genreEnrichRunning ||
        state.libraryLoading
      ) {
        throw new CodedError("usdbQualityBusy");
      }

      usdbQualityRunning = true;
      usdbQualityCancel = false;
      try {
        // Every list page goes out on the USDB clock of the update run. A
        // pause USDB asks for rejects with "usdbPause" and the minutes left;
        // the read waits them out and asks for the same page again.
        const data = await Effect.runPromise(
          collectUsdbQuality(
            (params) =>
              Effect.tryPromise({
                try: () =>
                  usdbUpdates().request(() =>
                    Effect.runPromise(searchSongs(params, cookie)),
                  ),
                catch: (e) => (e instanceof Error ? e : new Error(String(e))),
              }),
            {
              onProgress: (p) => broadcast("event:usdbQualityProgress", p),
              shouldCancel: () => usdbQualityCancel,
              pauseMsOf: (error) => {
                if (errorCodeOf(error) !== "usdbPause") return null;
                const minutes = Number(errorDetailOf(error));
                return (Number.isFinite(minutes) && minutes > 0 ? minutes : 1) * 60_000;
              },
            },
          ),
        );
        broadcast("event:usdbQualityProgress", {
          phase: "saving",
          done: data.pages,
          total: data.pages,
        });
        // Whatever was read is stored, also after a cancel or a failure:
        // storeUsdbQuality never concludes "not songchecked" from a
        // songcheck list that was not read whole.
        const updated = await state.withDirectWriter(async () => {
          const count = await Effect.runPromise(
            storeUsdbQuality(data, new Date().toISOString()),
          );
          if (count > 0) await reloadDownloadedEntries();
          return count;
        });
        // A first page without rows: USDB did not take the session.
        if (data.stopped === "empty") throw new CodedError("usdbLoginRequired");
        if (data.stopped === "failed")
          throw data.error ?? new CodedError("usdbRequestsFailing");
        return {
          updated,
          pages: data.pages,
          songcheckComplete: data.songcheckComplete,
          ratingsComplete: data.ratingsComplete,
          cancelled: data.stopped === "cancelled",
        };
      } finally {
        usdbQualityRunning = false;
        broadcast("event:usdbQualityProgress", null);
      }
    },

    "usdbQuality:cancel": async () => {
      usdbQualityCancel = true;
    },

    "update:check": async () => checkForUpdate(),
    "update:download": async () => downloadUpdate(),
    "update:install": async () => installUpdate(),
    "editor:load": async (songDir: unknown) => {
      await markEditorOpen(state.onlineRootPaths(), songDir);
      return loadForEditor(state.onlineRootPaths(), songDir);
    },
    "editor:close": async (songDir: string) =>
      markEditorClosed(state.onlineRootPaths(), songDir),
    "editor:save": async (req: EditorSaveRequest) =>
      saveFromEditor(state.onlineRootPaths(), req),
    "stems:plan": async () => stems.plan(),
    "stems:lastPlan": async () => stems.lastPlan(),
    // Both write song files; stems do not start while the USDB run or a
    // manual apply, keep-local or undo is busy (and the reverse, there).
    "stems:start": async () => {
      if (usdbUpdates().isBusy()) throw new CodedError("usdbUpdatesRunning");
      return stems.start();
    },
    "stems:cancel": async () => {
      stems.cancel();
    },
    "melodymania:status": async () => melodyManiaStatus(),
    "melodymania:installMod": async () => melodyManiaInstallMod(),
    "usdbUpdates:start": async (request: UsdbUpdatesStartRequest) => {
      await usdbStartup;
      return usdbUpdates().start(request);
    },
    "usdbUpdates:cancel": async () => {
      usdbUpdates().cancel();
    },
    "usdbUpdates:list": async () => usdbUpdates().list(),
    "usdbUpdates:applied": async () => usdbUpdates().applied(),
    "usdbUpdates:detail": async (key: string) => usdbUpdates().detail(key),
    "usdbUpdates:apply": async (keys: string[]) => {
      await usdbStartup;
      return usdbUpdates().apply(keys);
    },
    "usdbUpdates:applyWithMedia": async (keys: string[]) => {
      await usdbStartup;
      return usdbUpdates().apply(keys, { reloadMedia: true });
    },
    "usdbUpdates:keepLocal": async (keys: string[]) => {
      await usdbStartup;
      return usdbUpdates().keepLocal(keys);
    },
    "usdbUpdates:undo": async (key: string) => {
      await usdbStartup;
      return usdbUpdates().undo(key);
    },
    "ui:language": async (language: string) => {
      state.shownUiLanguage = typeof language === "string" ? language : null;
    },
    "onboarding:seen": (what: OnboardingStep) => state.onboardingSeen(what),
    "library:confirmFolder": async (path: string) => {
      const choice = state.folderChoice;
      if (!choice) return null;
      // The suggestion is main's own; anything else must come from the dialog.
      const target =
        pathKey(path) === pathKey(choice.suggested)
          ? choice.suggested
          : // biome-ignore lint/correctness/useHookAtTopLevel: not a React hook, it only shares the "use" prefix
            useChosenDir(path);
      outsideInstallDir(target);
      // A fresh profile may answer before the start-up seeded its root.
      await state.normalizeConfig();
      const from = choice.current ?? state.downloadDir;
      const root = state.roots.find((r) => pathKey(r.path) === pathKey(from));
      if (!root) throw new Error("Unknown library folder");
      const same = pathKey(root.path) === pathKey(target);
      if (!same) {
        // Before anything is moved: a refusal afterwards would leave the
        // songs in a folder the library does not know.
        const verdict = validateNewRoot(
          state.roots.filter((r) => r.id !== root.id),
          target,
        );
        if (verdict !== "ok") throw new CodedError(verdict);
      }
      if (choice.reason === "insideInstall")
        await moveFolderContents(from, target);
      else await mkdir(target, { recursive: true });
      if (!same) await setRootPath(state, root.id, target);
      return state.folderChosen();
    },
    "trash:list": async (request: { rootId: string }) =>
      trash.list(request.rootId),
    // Not before the journal recovery: it may still move files in or out.
    "trash:restore": async (request: { rootId: string; opIds: string[] }) => {
      await usdbStartup;
      return trash.restore(request.rootId, request.opIds);
    },
    "trash:delete": async (request: {
      rootId: string;
      opIds: string[] | "all";
    }) => {
      await usdbStartup;
      return trash.remove(request.rootId, request.opIds);
    },
  };

export const registerIpcHandlers = (ipcMain: IpcMain): void => {
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, payload) => {
      if (event.senderFrame !== event.sender.mainFrame)
        throw new Error("Untrusted IPC sender");
      const url = event.senderFrame.url;
      const expected =
        process.env.ELECTRON_RENDERER_URL ??
        pathToFileURL(join(import.meta.dirname, "../renderer/index.html")).href;
      if (
        new URL(url).origin !== new URL(expected).origin ||
        (!process.env.ELECTRON_RENDERER_URL && url.split("#")[0] !== expected)
      )
        throw new Error("Untrusted IPC origin");
      validateIpcPayload(channel as InvokeChannel, payload);
      return handler(payload);
    });
  }
};
