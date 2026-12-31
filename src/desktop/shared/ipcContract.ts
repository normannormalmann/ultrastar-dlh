import type {
  UsdbAppliedEntry,
  UsdbResult,
} from "../../core/library/usdbStore.ts";
import type { TrashOp } from "../../core/library/trash.ts";
import type { StemPlanProgress } from "../../core/library/stemRun.ts";
import type { OriginalPitch } from "../../core/edit/originalVocal.ts";
import type {
  InspectProgress,
  LibraryReport,
} from "../../core/library/inspect.ts";
import type { Page, Song, SearchOrder } from "../../core/api/usdb/search.ts";
import type {
  RepairErrorType,
  RepairProgress,
} from "../../core/download/repairSongs.ts";
import type {
  ImportResult as ArchiveImportResult,
  ImportProgress as ArchiveImportProgress,
} from "../../core/download/importArchive.ts";
import type { EnrichResult as GenreEnrichResult } from "../../core/download/enrichGenres.ts";
import type { QualityProgress } from "../../core/library/usdbQuality.ts";
import type { GenreProviderId } from "../../core/api/genres/provider.ts";
import type { AppConfig } from "../../core/storage/config.ts";
import type { DownloadedEntry } from "../../core/storage/downloaded.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import type { FailedDownload } from "../../core/storage/failedDownloads.ts";
import type {
  EnvironmentStatus,
  EnvironmentState,
  InstallProgress,
} from "../../core/create/environment.ts";
import type { CreateJob } from "../../core/create/job.ts";
import type { YoutubeVideo } from "../../core/api/youtube/search.ts";
import type { MediaQuelle } from "../../core/create/media.ts";
import type { CoverKandidat } from "../main/coverCandidates.ts";
import type { SongFileError } from "../../core/edit/songFile.ts";
import type { AppErrorCode } from "./appErrors.ts";
import type { SongTxt } from "../../core/edit/songTxt.ts";
import type { StemFailure } from "../../core/library/stemRun.ts";

export type {
  ArchiveImportResult,
  ArchiveImportProgress,
  AppConfig,
  DownloadedEntry,
  ResolvedEntry,
  FailedDownload,
  Page,
  Song,
  SearchOrder,
  EnvironmentStatus,
  EnvironmentState,
  InstallProgress,
};
export type { GenreEnrichResult, GenreProviderId };
export type { CreateJob };
/** Wire name kept for the existing callers. */
export type CreateJobRequest = CreateJob;
export type { YoutubeVideo, MediaQuelle, CoverKandidat };

export type LyricsSuche = {
  artist: string;
  title: string;
  durationSec: number;
};

export type CoverSuche = {
  jobId: string;
  artist: string;
  title: string;
  thumbnailUrl?: string;
};

/** One library folder as Settings lists it. */
export type LibraryRootInfo = {
  id: string;
  path: string;
  online: boolean;
  songCount: number;
};

export type SearchRequest = {
  artist: string;
  title: string;
  page: number;
  language?: string;
  genre?: string;
  year?: number;
  order?: SearchOrder;
  ud?: "asc" | "desc";
  golden?: boolean;
  songcheck?: boolean;
};

export type BulkQueueRequest = Omit<SearchRequest, "page">;

export type DownloadStatus = "downloading" | "completed" | "failed";

export type ActiveDownload = {
  apiId: number;
  artist: string;
  title: string;
  progress: number; // 0..1
  status: DownloadStatus;
  error?: string;
};

export type AppStatus = {
  loggedIn: boolean | null; // null = checking
  ytDlpAvailable: boolean | null;
  ffmpegAvailable: boolean | null;
  /** The JavaScript runtime yt-dlp needs for YouTube. */
  denoAvailable: boolean | null;
};

export type InitialState = {
  config: AppConfig | null;
  status: AppStatus;
  queue: Song[];
  downloaded: ResolvedEntry[];
  /**
   * The restored creation queue. Without it a persisted job would stay
   * invisible: event:creations fires long before the renderer subscribes.
   */
  creations: CreationEntry[];
  version: string;
  update: UpdateState;
  /** What greets the user at start; null once closed. */
  startScreen: StartScreen;
  /** A song folder the user has to choose before anything else; else null. */
  folderChoice: FolderChoice;
};

/**
 * Why a folder has to be chosen: a fresh profile, or a library folder that
 * lies in the app's install folder (`current`), which an update replaces.
 */
export type FolderChoice = {
  reason: "firstStart" | "insideInstall";
  suggested: string;
  current: string | null;
} | null;

/** The screen shown at start: decided by main, before the first window. */
export type StartScreen =
  | { kind: "welcome" }
  | { kind: "whatsNew"; version: string }
  | null;
/** What was closed: a start screen or the guided tour. */
export type OnboardingStep = "welcome" | "whatsNew" | "tour";

export type BinarySource = "system" | "managed" | "missing";
export type BinariesStatus = {
  ytDlp: BinarySource;
  ffmpeg: BinarySource;
  deno: BinarySource;
};
export type BinariesProgress = {
  name: "yt-dlp" | "ffmpeg" | "deno";
  percent: number; // 0..1
} | null;

export type FetchAllProgress = { current: number; total: number } | null;

export type CreationStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  /** Stopped by the user - not a fault, and not shown as one. */
  | "cancelled";

export type CreationEntry = {
  id: string;
  artist?: string;
  title?: string;
  status: CreationStatus;
  /** Pipeline stage of the running job (separate, transcribe, align, ...). */
  stage?: string;
  progress?: number; // 0..1
  error?: string;
  /** Finished job only: the folder in the library, for "open folder". */
  songDir?: string;
  /** The leaf name actually used - it can carry a "(2)" suffix. */
  dirName?: string;
  /** From song_data.json meta: the sync is shaky and wants the editor. */
  lowConfidence?: boolean;
};

// Re-exported so the renderer can group failures without reaching into core.
export type { RepairErrorType };

/** RepairResult with an IPC-friendly errors field (Map → Array). */
export type RepairResultWire = {
  total: number;
  fixed: number;
  rebuilt: number;
  failed: string[];
  errors: Array<[string, { type: RepairErrorType; message: string }]>;
};

export type RepairState = {
  running: boolean;
  progress: RepairProgress | null;
  result: RepairResultWire | null;
};

export type { AppErrorCode };

/**
 * message is the German fallback; code, when set, is what the renderer
 * shows - in the UI language, with detail appended.
 */
export type QueueAddResult = {
  added: number;
  /** Left out because the library already has them. */
  skippedExisting: number;
};

/**
 * library:fixVideoGap, per song as the request named it: ok also when
 * nothing was pending (then `unchanged`); errorCode says why a song was left
 * as it is.
 */
export type VideoGapFixResult = {
  songDir: string;
  ok: boolean;
  unchanged?: true;
  errorCode?: AppErrorCode;
};

/** library:fixOverlaps: songs and notes changed, folders that failed. */
export type FixOverlapsResult = {
  songs: number;
  notes: number;
  failed: number;
  /** The folders changed, as the request named them. */
  fixed: string[];
};

/** library:redownload: skippedExisting are already queued. */
export type RedownloadResult = {
  added: number;
  skippedExisting: number;
  /** Folders without a downloaded entry that has a USDB id. */
  notFound: number;
};

export type AppError = {
  context: string;
  message: string;
  code?: AppErrorCode;
  detail?: string;
};

export type { SongTxt };
export type { StemFailure };

/** What a library stem run would do, for the confirmation before start. */
/** Where the Melody Mania vocals mod stands, see core/melodyMania. */
export type MelodyManiaModStatus = {
  state: "gameMissing" | "notInstalled" | "outdated" | "installed";
  enabled: boolean;
};

export type MelodyManiaInstallResult = {
  /** The mod is listed in the game's EnabledMods. */
  enabled: boolean;
  /** The game was running, so its settings were left alone. */
  gameRunning: boolean;
};

export type StemPlanSummary = {
  /** Songs that still need stems (resumed run: without its failures). */
  open: number;
  /** Songs whose txt already references existing stems. */
  alreadyDone: number;
  /** Disk space estimate for the new stem files. */
  estimateBytes: number;
};

/** The summary main remembers, with the time (ISO) it was planned. */
export type StemLastPlan = { plan: StemPlanSummary; at: string };

/** The song a stem run is on; stage/percent come from the separator. */
export type StemProgress = {
  /** 0-based index of the song group, `total` groups in the run. */
  index: number;
  total: number;
  artist: string;
  title: string;
  stage: string;
  percent: number;
};

/** Sent when a run ends, finished or cancelled; failed includes scan skips. */
export type StemFinished = { done: number; failed: StemFailure[] };

/** "outsideLibrary" is the main process refusing a folder it does not own. */
export type EditorError = SongFileError | { code: "outsideLibrary" };

export type EditorLoadResult =
  | {
      ok: true;
      song: SongTxt;
      /** Handed back on save; a mismatch means someone else changed the file. */
      revision: string;
      /** songmedia:// URL of the audio, null if the folder has none. */
      mediaUrl: string | null;
      vocalUrl?: string | null;
      originalPitch?: OriginalPitch | null;
      /** The file was Windows-1252 and will be saved as UTF-8. */
      converted: boolean;
    }
  | { ok: false; error: EditorError };

export type EditorSaveRequest = {
  songDir: string;
  song: SongTxt;
  revision: string;
};

export type EditorSaveResult =
  | { ok: true; revision: string }
  | { ok: false; error: EditorError };

/** Renderer → main (ipcRenderer.invoke). */
export const INVOKE_CHANNELS = [
  "app:getInitialState",
  "app:getEventState",
  "library:inspect",
  "library:forgetEntry",
  "library:forgetDuplicates",
  "library:fixOverlaps",
  "library:fixVideoGap",
  "library:redownload",
  "library:roots",
  "library:addRoot",
  "library:setRootPath",
  "library:setDownloadRoot",
  "library:removeRoot",
  "search:preview",
  "usdb:search",
  "download:single",
  "downloads:failedList",
  "archive:import",
  "library:refresh",
  "queue:add",
  "queue:remove",
  "queue:clear",
  "queue:start",
  "queue:cancel",
  "queue:fetchAllPages",
  "queue:entireDatabase",
  "repair:start",
  "settings:get",
  "settings:save",
  "settings:chooseDirectory",
  "binaries:status",
  "binaries:install",
  "environment:status",
  "environment:install",
  "environment:cancel",
  "create:queueAdd",
  "create:queueRemove",
  "create:queueClear",
  "create:start",
  "create:cancel",
  "create:youtubeSearch",
  "create:sourceInfo",
  "create:lyricsSearch",
  "create:coverCandidates",
  "create:chooseFile",
  "covers:get",
  "covers:getLocal",
  "covers:clearCache",
  "shell:openFolder",
  "genres:enrich",
  "genres:cancel",
  "usdbQuality:refresh",
  "usdbQuality:cancel",
  "update:check",
  "update:download",
  "update:install",
  "editor:load",
  "editor:close",
  "editor:save",
  "editor:analyze",
  "editor:cancelAnalysis",
  "stems:plan",
  "stems:lastPlan",
  "stems:start",
  "stems:cancel",
  "melodymania:status",
  "melodymania:installMod",
  "usdbUpdates:start",
  "usdbUpdates:cancel",
  "usdbUpdates:list",
  "usdbUpdates:applied",
  "usdbUpdates:detail",
  "usdbUpdates:apply",
  "usdbUpdates:applyWithMedia",
  "usdbUpdates:keepLocal",
  "usdbUpdates:undo",
  "trash:list",
  "trash:restore",
  "trash:delete",
  "ui:language",
  "onboarding:seen",
  "library:confirmFolder",
] as const;
export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

/** Main → renderer (webContents.send). */
/**
 * Where the in-app update stands. "disabled" is the unpackaged dev build,
 * which has no release feed to ask.
 */
export type UpdateState =
  | { phase: "idle" }
  | { phase: "disabled" }
  | { phase: "checking" }
  | { phase: "uptodate"; version: string }
  | { phase: "available"; version: string }
  | { phase: "downloading"; version: string; percent: number }
  | { phase: "ready"; version: string }
  | { phase: "error"; message: string };

export const EVENT_CHANNELS = [
  "event:status",
  "event:config",
  "event:queueChanged",
  "event:activeDownloads",
  "event:downloadedChanged",
  "event:downloadedDelta",
  "event:fetchAllProgress",
  "event:archiveImportProgress",
  "event:libraryRefreshProgress",
  "event:inspectProgress",
  "event:queueRunning",
  "event:repair",
  "event:binariesProgress",
  "event:binariesStatus",
  "event:environmentProgress",
  "event:environmentStatus",
  "event:creations",
  "event:error",
  "event:genreEnrichProgress",
  "event:usdbQualityProgress",
  "event:update",
  "event:vocalAnalysis",
  "event:stemsProgress",
  "event:stemsPlanProgress",
  "event:stemsFinished",
  "event:usdbUpdatesProgress",
  "event:usdbUpdatesChanged",
  "event:trashChanged",
] as const;
export type EventChannel = (typeof EVENT_CHANNELS)[number];

/** Payload types per event channel. */
export type EventPayloads = {
  "event:vocalAnalysis": {
    songDir: string;
    stage: string;
    percent: number;
  } | null;
  "event:status": AppStatus;
  "event:config": AppConfig | null;
  "event:queueChanged": Song[];
  "event:activeDownloads": ActiveDownload[];
  /** The full visible list: on start and after every reload. */
  "event:downloadedChanged": ResolvedEntry[];
  /**
   * One change to the visible list: drop the rows whose songDir is in
   * remove or equals an upserted songDir, then put upsert first.
   */
  "event:downloadedDelta": { upsert: ResolvedEntry[]; remove: string[] };
  "event:fetchAllProgress": FetchAllProgress;
  "event:archiveImportProgress": ArchiveImportProgress | null;
  "event:libraryRefreshProgress": { current: number; total: number } | null;
  "event:inspectProgress": InspectProgress | null;
  "event:queueRunning": boolean;
  "event:repair": RepairState;
  "event:binariesProgress": BinariesProgress;
  "event:binariesStatus": BinariesStatus;
  "event:environmentProgress": InstallProgress | null;
  "event:environmentStatus": EnvironmentStatus;
  "event:creations": CreationEntry[];
  "event:error": AppError;
  "event:genreEnrichProgress": {
    current: number;
    total: number;
    enriched: number;
  } | null;
  /** null once the refresh has ended (finished, cancelled or failed). */
  "event:usdbQualityProgress": QualityProgress | null;
  "event:update": UpdateState;
  /** null once the run has ended (finished, cancelled or refused). */
  "event:stemsProgress": StemProgress | null;
  /** The library scan before a plan or a run; null once it is over. */
  "event:stemsPlanProgress": StemPlanProgress | null;
  "event:stemsFinished": StemFinished;
  /** null once the run has ended (finished, cancelled or failed). */
  "event:usdbUpdatesProgress": UsdbUpdatesProgress | null;
  /** The result list changed; the renderer asks for it again. */
  "event:usdbUpdatesChanged": null;
  /** The app trash of some library root changed; the renderer asks again. */
  "event:trashChanged": null;
};

/**
 * What usdbQuality:refresh did. A cancelled run still stores what it read;
 * `songcheckComplete` false means no song was marked "not songchecked".
 */
export type UsdbQualityResult = {
  /** Library entries whose quality fields were written. */
  updated: number;
  /** USDB list pages read. */
  pages: number;
  songcheckComplete: boolean;
  ratingsComplete: boolean;
  cancelled: boolean;
};

/** What usdbUpdates:start takes. */
export type UsdbUpdatesStartRequest = {
  /** "all" or the songDirs of the filtered list. */
  scope: "all" | string[];
  /** Take unambiguous updates over by itself; off: a report only. */
  autoApply: boolean;
  /** Check every song in scope, not only those due (30-day rule). */
  recheck?: boolean;
};

/** The three texts of one listed update, fetched fresh from USDB. */
export type UsdbUpdateDetail = {
  baseText?: string;
  localText: string;
  proposedText: string;
};

/** The finished trash operations of one online library root. */
export type TrashRootList = { rootId: string; ops: TrashOp[] };

/** What trash:restore did with one operation. */
export type TrashRestoreResult = {
  opId: string;
  restored: number;
  /** Origins (root-relative) already taken: nothing of the op was moved. */
  blocked: string[];
  /** Error code when the restore failed outright (e.g. "fileLocked"). */
  error?: string;
};

/** A stored check result as the update list shows it; no full texts. */
export type UsdbResultRow = UsdbResult & {
  /** The library entry's songDir, if it is still in the library. */
  songDir?: string;
};

/** The open results and how many checked songs are current. */
export type UsdbResultList = {
  rows: UsdbResultRow[];
  /** Checked songs with nothing open: unchanged, settled or taken over. */
  current: number;
  /** A cancelled or interrupted run that can be continued; null while one runs. */
  resumable: UsdbResumableRun | null;
};

/** The saved run: what to start it with, and how far it came. */
export type UsdbResumableRun = {
  request: Pick<UsdbUpdatesStartRequest, "scope" | "recheck">;
  done: number;
  total: number;
};

/** What a manual apply, keep-local or undo over several songs did. */
export type UsdbBatchResult = {
  done: number;
  /** USDB or the local file moved on since the check: classified again. */
  reclassified: number;
  failed: { key: string; code: string }[];
};

export type UsdbUpdatesProgress = {
  done: number;
  total: number;
  autoApplied: number;
  needsReview: number;
  errors: number;
  /** Songs whose library folder is offline or unknown. */
  skipped: number;
  current: { artist: string; title: string } | null;
};

export type BulkForgetResult = {
  folders: number;
  removed: number;
  /** Doubled folders left alone because their USDB ids disagree. */
  skippedConflicts: number;
};

/** Exposed by preload in the renderer as window.ultrastar. */
export type UltrastarApi = {
  editorAnalyze: (request: {
    songDir: string;
    midiOffset: 48 | 60;
  }) => Promise<EditorLoadResult>;
  editorCancelAnalysis: (songDir: string) => Promise<void>;
  getInitialState: () => Promise<InitialState>;
  getEventState: <C extends EventChannel>(
    channel: C,
  ) => Promise<EventPayloads[C] | undefined>;
  libraryInspect: () => Promise<LibraryReport>;
  /**
   * Runs (or resumes) the USDB update check; resolves when the run has
   * ended. Ignored while a run is active; rejects with "stemsRunning" or
   * "usdbLoginRequired".
   */
  usdbUpdatesStart: (request: UsdbUpdatesStartRequest) => Promise<void>;
  /** The request in flight may finish; then the run stops, its state kept. */
  usdbUpdatesCancel: () => Promise<void>;
  /** Stored results that are still open; no full texts. */
  usdbUpdatesList: () => Promise<UsdbResultList>;
  /** The applied log, oldest first. */
  usdbUpdatesApplied: () => Promise<UsdbAppliedEntry[]>;
  /** Base, local and proposed text of one result key. */
  usdbUpdatesDetail: (key: string) => Promise<UsdbUpdateDetail>;
  /** Takes the listed updates over (result keys), as text only. */
  usdbUpdatesApply: (keys: string[]) => Promise<UsdbBatchResult>;
  /**
   * Like usdbUpdatesApply, but a timing update also loads video and sound
   * again from the USDB link (the user's per-song choice).
   */
  usdbUpdatesApplyWithMedia: (keys: string[]) => Promise<UsdbBatchResult>;
  /** Keeps the local files and stores USDB's version as the new baseline. */
  usdbUpdatesKeepLocal: (keys: string[]) => Promise<UsdbBatchResult>;
  /** Undoes the last apply of one result key, or of every song. */
  usdbUpdatesUndo: (key: string | "all") => Promise<UsdbBatchResult>;
  /**
   * The language the window shows now, also before Settings are saved:
   * main's own dialogs (the close question) follow it.
   */
  setUiLanguage: (language: string) => Promise<void>;
  /** Stores that a start screen or the tour was closed (in any way). */
  onboardingSeen: (what: OnboardingStep) => Promise<void>;
  /**
   * Answers a pending folderChoice: `path` is its suggestion or a folder
   * picked with chooseDirectory. Songs of a folder that has to move are
   * moved there. Resolves to what is still to choose (another folder in
   * the install folder), usually null.
   */
  libraryConfirmFolder: (path: string) => Promise<FolderChoice>;
  /** One library root's trash. */
  trashList: (rootId: string) => Promise<TrashRootList[]>;
  /** Puts operations back, one result per op; never over existing files. */
  trashRestore: (
    rootId: string,
    opIds: string[],
  ) => Promise<TrashRestoreResult[]>;
  /** Deletes operations for good. */
  trashDelete: (rootId: string, opIds: string[] | "all") => Promise<void>;
  searchPreview: (song: Song) => Promise<string>;
  search: (req: SearchRequest) => Promise<Page>;
  downloadSingle: (song: Song) => Promise<void>;
  failedList: () => Promise<FailedDownload[]>;
  archiveImport: () => Promise<ArchiveImportResult>;
  libraryRefresh: () => Promise<void>;
  /**
   * Drops a folder's entry from downloaded.json; when several name it, the
   * newest stays. Never touches files.
   */
  libraryForgetEntry: (songDir: string) => Promise<void>;
  libraryForgetDuplicates: () => Promise<BulkForgetResult>;
  /**
   * Shortens notes that run into a later-starting next note, in these
   * folders. <song file>.bak is written once before the first change.
   */
  libraryFixOverlaps: (songDirs: string[]) => Promise<FixOverlapsResult>;
  libraryFixVideoGap: (songDirs: string[]) => Promise<VideoGapFixResult[]>;
  /** Queues these folders' songs again; the download takes a free folder. */
  libraryRedownload: (songDirs: string[]) => Promise<RedownloadResult>;
  libraryRoots: () => Promise<LibraryRootInfo[]>;
  /** Rejects with "nested" or "duplicate"; so does librarySetRootPath. */
  libraryAddRoot: (path: string) => Promise<void>;
  /** For a changed drive letter; the entries stay with the folder. */
  librarySetRootPath: (id: string, path: string) => Promise<void>;
  librarySetDownloadRoot: (id: string) => Promise<void>;
  /** Files and entries stay. Rejects with "lastRoot" for the only folder. */
  libraryRemoveRoot: (id: string) => Promise<void>;
  queueAdd: (songs: Song[]) => Promise<QueueAddResult>;
  queueRemove: (apiId: number) => Promise<void>;
  queueClear: () => Promise<void>;
  queueStart: () => Promise<void>;
  queueCancel: () => Promise<void>; // stops after the current batch
  queueFetchAllPages: (req: BulkQueueRequest) => Promise<void>;
  queueEntireDatabase: () => Promise<void>;
  repairStart: () => Promise<void>;
  settingsGet: () => Promise<AppConfig | null>;
  settingsSave: (config: AppConfig) => Promise<void>;
  chooseDirectory: () => Promise<string | null>;
  binariesStatus: () => Promise<BinariesStatus>;
  /** force=true also re-downloads app-managed binaries (the update feature). */
  binariesInstall: (force?: boolean) => Promise<void>;
  environmentStatus: () => Promise<EnvironmentStatus>;
  /** force=true wipes the venv and reinstalls from scratch. */
  environmentInstall: (force?: boolean) => Promise<EnvironmentStatus>;
  /** Aborts a running install; the environment then reports "broken". */
  environmentCancel: () => Promise<void>;
  createQueueAdd: (jobs: CreateJobRequest[]) => Promise<number>;
  createQueueRemove: (id: string) => Promise<void>;
  createQueueClear: () => Promise<void>;
  createStart: () => Promise<void>;
  /** Aborts the running creation; the queue continues with the next job. */
  createCancel: () => Promise<void>;
  /** Five hits with duration and thumbnails; [] if yt-dlp is missing. */
  createYoutubeSearch: (query: string) => Promise<YoutubeVideo[]>;
  /** Playing time of a pasted link or a local file; null if unknown. */
  createSourceInfo: (
    quelle: MediaQuelle,
  ) => Promise<{ durationSec: number } | null>;
  createLyricsSearch: (a: LyricsSuche) => Promise<string | null>;
  createCoverCandidates: (a: CoverSuche) => Promise<CoverKandidat[]>;
  createChooseFile: (art: "audio" | "bild") => Promise<string | null>;
  /**
   * Data URL or null. The cover.jpg of songDir wins; without one (or for a
   * folder outside the library) the USDB cover is used.
   */
  coverGet: (apiId: number, songDir?: string) => Promise<string | null>;
  coverGetLocal: (songDir: string) => Promise<string | null>;
  coversClearCache: () => Promise<{ deletedFiles: number }>;
  openFolder: (path: string) => Promise<void>;
  genresEnrich: () => Promise<GenreEnrichResult>;
  /** Reads USDB's rating, views, golden notes and songcheck for the library. */
  usdbQualityRefresh: () => Promise<UsdbQualityResult>;
  usdbQualityCancel: () => Promise<void>;
  /** Asks the release feed; the answer also arrives on event:update. */
  updateCheck: () => Promise<UpdateState>;
  /** Downloads the pending update. No-op unless one was found. */
  updateDownload: () => Promise<void>;
  /** Quits and runs the installer. No-op unless the download finished. */
  updateInstall: () => Promise<void>;
  genresCancel: () => Promise<void>;
  /** Opens the song file (any name) of a library folder for the correction editor. */
  editorLoad: (songDir: string) => Promise<EditorLoadResult>;
  /**
   * The editor no longer shows this folder (closed or switched songs).
   * Until then, the USDB update run leaves the song alone.
   */
  editorClose: (songDir: string) => Promise<void>;
  /** Writes it back under its name; the first save keeps the original as <name>.bak. */
  editorSave: (req: EditorSaveRequest) => Promise<EditorSaveResult>;
  /** Scans the configured library; read-only, also while a run is active. */
  stemsPlan: () => Promise<StemPlanSummary>;
  /** The last summary without scanning; null after a run or a reload. */
  stemsLastPlan: () => Promise<StemLastPlan | null>;
  melodyManiaStatus: () => Promise<MelodyManiaModStatus>;
  /** Installs the vocals mod and enables it while the game is closed. */
  melodyManiaInstallMod: () => Promise<MelodyManiaInstallResult>;
  /**
   * Runs (or resumes) the stem run over the configured library; resolves
   * when it has ended. Ignored while a run is active.
   */
  stemsStart: () => Promise<void>;
  /** Stops at once; the song in flight stays open for the resumed run. */
  stemsCancel: () => Promise<void>;
  on:<C extends EventChannel>(
    channel: C,
    listener: (payload: EventPayloads[C]) => void,
  ) => () => void; // returns unsubscribe
};
