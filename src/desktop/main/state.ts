import { dirname, join } from "node:path";
import { Effect } from "effect";
import { app, BrowserWindow } from "electron";
import type { FolderLayout } from "../../core/download/naming.ts";
import type { VideoQuality } from "../../core/api/youtube/download.ts";
import {
  checkDenoAvailable,
  checkFfmpegAvailable,
  checkYtDlpAvailable,
} from "../../core/api/youtube/check.ts";
import { ensureSession } from "../../core/session.ts";
import {
  type AppConfig,
  loadConfig,
  saveConfig,
} from "../../core/storage/config.ts";
import {
  type DownloadedEntry,
  keepUsdbQuality,
  loadDownloadedEntries,
  updateDownloadedEntries,
  writeDownloadedCompact,
} from "../../core/storage/downloaded.ts";
import { pathKey } from "../../core/library/inspect.ts";
import { resolveDataFilePath } from "../../core/storage/paths.ts";
import { WHATS_NEW_VERSIONS } from "../shared/whatsNewVersions.ts";
import {
  applyOnboardingSeen,
  decideStartScreenSafely,
  realAppVersion,
  profileExistedIn,
} from "./startScreen.ts";
import { decideFolderChoice } from "./folderChoice.ts";
import {
  type LibraryRoot,
  normalizeLibraryConfig,
  rootForPath,
} from "../../core/library/libraryRoots.ts";
import {
  nodeMigrateFs,
  type ResolvedEntry,
  resolveEntries,
  usdbApiId,
} from "../../core/library/migrateEntries.ts";
import {
  collapseEntries,
  conflictingIds,
  fillFromDropped,
  LibraryIndex,
} from "./libraryIndex.ts";
import { type LibraryLoadOptions, loadLibrary } from "./libraryLoad.ts";
import { loadQueue, saveQueue } from "../../core/storage/queue.ts";
import type { Song } from "../../core/api/usdb/search.ts";
import type {
  ActiveDownload,
  AppStatus,
  BulkForgetResult,
  EventChannel,
  EventPayloads,
  OnboardingStep,
  QueueAddResult,
  RedownloadResult,
  StartScreen,
  FolderChoice,
} from "../shared/ipcContract.ts";

export const eventState: Partial<EventPayloads> = {};

const QUEUE_SAVE_DEBOUNCE_MS = 2000;

export const broadcast = <C extends EventChannel>(
  channel: C,
  payload: EventPayloads[C],
): void => {
  // A delta is no state: a late subscriber must not replay the last one.
  if (channel !== "event:downloadedDelta")
    Object.assign(eventState, { [channel]: payload });
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload);
  }
};

/**
 * The apiId each folder's usdbSource.json records, by pathKey. Read only
 * where the entries disagree; absent or unreadable files are left out.
 */
const recordedUsdbIds = async (
  folders: readonly (readonly ResolvedEntry[])[],
): Promise<Map<string, number>> => {
  const ids = new Map<string, number>();
  for (const list of folders) {
    const [first] = list;
    if (!first || list.every((e) => e.apiId === first.apiId)) continue;
    const apiId = await usdbApiId(nodeMigrateFs, first.songDir);
    if (apiId !== null) ids.set(pathKey(first.songDir), apiId);
  }
  return ids;
};

class AppState {
  cookie = "";
  config: AppConfig | null = null;
  /**
   * The language the window shows now (ui:language). The settings picker
   * applies a language before it is saved; null until the renderer said.
   */
  shownUiLanguage: string | null = null;
  /** Decided in loadStartConfig; null once closed. */
  startScreen: StartScreen = null;
  /** Decided in loadStartConfig; null when no folder has to be chosen. */
  folderChoice: FolderChoice = null;
  status: AppStatus = {
    loggedIn: null,
    ytDlpAvailable: null,
    ffmpegAvailable: null,
    denoAvailable: null,
  };
  queue: Song[] = [];
  activeDownloads: ActiveDownload[] = [];
  queueRunning = false;
  /** Ids of the roots found reachable at the last library load. */
  onlineRoots: Set<string> = new Set();

  #queueSaveTimer: ReturnType<typeof setTimeout> | null = null;
  #index = new LibraryIndex([]);

  /** The language for main's own dialogs: what the window shows, else the saved one. */
  uiLanguage(): string | undefined {
    return this.shownUiLanguage ?? this.config?.uiLanguage;
  }
  /** False until a library load succeeded: the index then mirrors the file. */
  #indexLoaded = false;
  /** Runs that write downloaded.json themselves (import, repair, genres). */
  #directWriters = 0;
  #libraryLock: Promise<unknown> = Promise.resolve();
  /** Serializes every normalize-and-save of the config. */
  #configLock: Promise<unknown> = Promise.resolve();
  #libraryLoading = false;
  #reloadListeners: (() => void)[] = [];

  /** A library load (maybe the long first migration) is running. */
  get libraryLoading(): boolean {
    return this.#libraryLoading;
  }
  setLibraryLoading(loading: boolean): void {
    this.#libraryLoading = loading;
  }

  get roots(): LibraryRoot[] {
    return this.config?.libraryRoots ?? [];
  }
  get downloadRoot(): LibraryRoot | null {
    const id = this.config?.downloadRootId;
    return this.roots.find((root) => root.id === id) ?? null;
  }
  /**
   * The roots found reachable at the last library load, in list order.
   * Every scan and every path check runs over these only.
   */
  get onlineRootList(): LibraryRoot[] {
    return this.roots.filter((root) => this.onlineRoots.has(root.id));
  }
  onlineRootPaths(): string[] {
    return this.onlineRootList.map((root) => root.path);
  }
  /** What the library shows: one row per folder, no missing entries. */
  get downloaded(): ResolvedEntry[] {
    return this.#index.visible();
  }
  get libraryIndex(): LibraryIndex {
    return this.#index;
  }

  get downloadDir(): string {
    return this.config?.downloadDir || defaultDownloadDir();
  }
  get browser(): string {
    return this.config?.browser ?? "edge";
  }
  get folderLayout(): FolderLayout {
    const v = this.config?.folderLayout;
    return v === "artist" || v === "letter" ? v : "flat";
  }
  get downloadConcurrency(): number {
    const v = this.config?.downloadConcurrency;
    return typeof v === "number" && v >= 1 && v <= 5 ? Math.floor(v) : 3;
  }
  get videoQuality(): VideoQuality {
    const v = this.config?.videoQuality;
    return v === "720" || v === "best" ? v : "1080";
  }
  /**
   * "Already downloaded?" (apiId or derived folder name, case-insensitive
   * because of NTFS). The index keeps its lookups current, so nothing is
   * rebuilt here, and the predicate always asks the current index.
   */
  makeIsDownloadedSong(): (
    song: Pick<Song, "apiId" | "artist" | "title">,
  ) => boolean {
    return (song) => this.#index.isDownloaded(song);
  }

  isDownloadedSong(song: Pick<Song, "apiId" | "artist" | "title">): boolean {
    return this.#index.isDownloaded(song);
  }

  /**
   * Serializes library loads and main's own downloaded.json writes, so a
   * write never stores a copy that a running load is about to replace.
   */
  withLibraryLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#libraryLock.then(task, task);
    this.#libraryLock = run.catch(() => {});
    return run;
  }

  /**
   * Resolves once a running or already requested library load is through.
   * Before that the index does not know the songs the user owns.
   */
  whenLibraryLoaded(): Promise<void> {
    return this.withLibraryLock(async () => {});
  }

  #withConfigLock<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#configLock.then(task, task);
    this.#configLock = run.catch(() => {});
    return run;
  }

  /**
   * Normalizes the library fields of the current config, saves and
   * publishes it when that changed something. Runs before a load uses the
   * roots, so a Settings save during the load builds on the same root ids.
   */
  normalizeConfig(): Promise<void> {
    return this.#withConfigLock(async () => {
      // Before 1.9.0 a config without downloadDir (or none at all) meant
      // <cwd>/songs. Without a root every download would be refused.
      const current: AppConfig = this.config ?? {
        downloadDir: "",
        browser: "edge",
      };
      const seeded =
        current.downloadDir || (current.libraryRoots?.length ?? 0) > 0
          ? current
          : { ...current, downloadDir: this.downloadDir };
      const { config, changed } = normalizeLibraryConfig(seeded);
      if (!changed) return;
      this.config = await Effect.runPromise(saveConfig(config));
      broadcast("event:config", this.config);
    });
  }

  /**
   * Wraps a run that reads and writes downloaded.json itself. Meanwhile
   * upsertDownloaded falls back to read-modify-write, so main's older copy
   * never overwrites that run's changes. Reload inside the task.
   */
  async withDirectWriter<T>(task: () => Promise<T>): Promise<T> {
    this.#directWriters++;
    try {
      return await task();
    } finally {
      this.#directWriters--;
    }
  }

  setStatus(patch: Partial<AppStatus>): void {
    this.status = { ...this.status, ...patch };
    broadcast("event:status", this.status);
  }

  setQueue(next: Song[]): void {
    this.queue = next;
    broadcast("event:queueChanged", this.queue);
    // Debounced persistence like in the TUI (prevents mass writes on bulk adds)
    if (this.#queueSaveTimer) clearTimeout(this.#queueSaveTimer);
    this.#queueSaveTimer = setTimeout(() => {
      Effect.runPromise(saveQueue(this.queue)).catch((e) =>
        console.error("Failed to persist queue:", e),
      );
    }, QUEUE_SAVE_DEBOUNCE_MS);
  }

  async flushQueue(): Promise<void> {
    if (this.#queueSaveTimer) clearTimeout(this.#queueSaveTimer);
    this.#queueSaveTimer = null;
    await Effect.runPromise(saveQueue(this.queue));
  }

  /**
   * Adds songs deduplicated against queue AND history. skippedExisting counts
   * those left out because the library already has them.
   */
  addToQueue(songs: Song[]): QueueAddResult {
    const existing = new Set(this.queue.map((s) => s.apiId));
    const isDownloaded = this.makeIsDownloadedSong();
    let skippedExisting = 0;
    const fresh = songs.filter((s) => {
      if (existing.has(s.apiId)) return false;
      existing.add(s.apiId);
      if (s.redownload || !isDownloaded(s)) return true;
      skippedExisting++;
      return false;
    });
    if (fresh.length > 0) this.setQueue([...this.queue, ...fresh]);
    return { added: fresh.length, skippedExisting };
  }

  /**
   * The library hint list's "download again": the entries of these folders
   * with a USDB id go to the queue marked redownload. skippedExisting counts
   * songs already queued, notFound folders without such an entry.
   */
  queueRedownload(songDirs: readonly string[]): RedownloadResult {
    const songs: Song[] = [];
    let notFound = 0;
    for (const songDir of songDirs) {
      const entry = this.#index.entryFor(songDir);
      if (!entry || entry.apiId <= 0) {
        notFound++;
        continue;
      }
      songs.push({
        apiId: entry.apiId,
        artist: entry.artist,
        title: entry.title,
        languages: [],
        redownload: true,
      });
    }
    // A copy already queued gets the mark: without it the queue would drop
    // that copy as already downloaded.
    const ids = new Set(songs.map((s) => s.apiId));
    if (this.queue.some((s) => ids.has(s.apiId) && !s.redownload))
      this.setQueue(
        this.queue.map((s) =>
          ids.has(s.apiId) ? { ...s, redownload: true } : s,
        ),
      );
    const { added } = this.addToQueue(songs);
    return { added, skippedExisting: songs.length - added, notFound };
  }

  setActiveDownloads(next: ActiveDownload[]): void {
    this.activeDownloads = next;
    broadcast("event:activeDownloads", this.activeDownloads);
  }

  patchActiveDownload(apiId: number, patch: Partial<ActiveDownload>): void {
    this.setActiveDownloads(
      this.activeDownloads.map((d) =>
        d.apiId === apiId ? { ...d, ...patch } : d,
      ),
    );
  }

  removeActiveDownload(apiId: number): void {
    this.setActiveDownloads(
      this.activeDownloads.filter((d) => d.apiId !== apiId),
    );
  }

  /**
   * After a failed load the copy in memory may be older than the file:
   * writes go back to read-modify-write until a load succeeds.
   */
  markLibraryStale(): void {
    this.#indexLoaded = false;
  }

  /** Called after every successful library load. */
  onLibraryReload(listener: () => void): void {
    this.#reloadListeners.push(listener);
  }

  /** Replaces the whole library after a load; sends the full list. */
  setLibrary(online: Set<string>, entries: ResolvedEntry[]): void {
    this.onlineRoots = online;
    this.#index = new LibraryIndex(entries);
    this.#indexLoaded = true;
    for (const listener of this.#reloadListeners) listener();
    broadcast("event:downloadedChanged", this.downloaded);
  }

  /**
   * Stores a fresh download or creation: assigns its root, replaces any
   * entry of the same folder, sends a delta and writes downloaded.json from
   * the in-memory copy (compact, without reading the file first). Rejects
   * when the write fails; the entry then still shows in this session.
   */
  upsertDownloaded(entry: DownloadedEntry): Promise<void> {
    return this.withLibraryLock(async () => {
      const located = rootForPath(this.roots, entry.songDir);
      const placed: DownloadedEntry = located
        ? { ...entry, rootId: located.root.id, relDir: located.relDir }
        : entry;
      const [fresh] = resolveEntries([placed], this.roots, this.onlineRoots);
      if (!fresh) return;
      const before = this.#index.entryFor(fresh.songDir);
      // The same USDB song written again keeps its quality fields.
      const stored = keepUsdbQuality(placed, before);
      const resolved = keepUsdbQuality(fresh, before);
      this.#index.upsert(resolved);
      const after = this.#index.entryFor(resolved.songDir);
      broadcast("event:downloadedDelta", {
        upsert: after ? [after] : [],
        remove:
          before && before.songDir !== after?.songDir ? [before.songDir] : [],
      });
      if (this.#indexLoaded && this.#directWriters === 0) {
        await Effect.runPromise(writeDownloadedCompact(this.#index.all()));
        return;
      }
      // No trustworthy copy (load failed) or another writer is busy:
      // read-modify-write, which also refuses to touch an unreadable file.
      const key = pathKey(stored.songDir);
      await Effect.runPromise(
        updateDownloadedEntries((existing) => [
          stored,
          ...existing.filter((e) => pathKey(e.songDir) !== key),
        ]),
      );
    });
  }

  /**
   * Removes the surplus entries of a folder from downloaded.json (same lock
   * and write path as upsertDownloaded). One stays (collapseEntries), so the
   * folder stays tracked; a single entry is left alone. Never touches files.
   */
  forgetEntry(songDir: string): Promise<void> {
    return this.withLibraryLock(async () => {
      const shown = this.#index.entryFor(songDir);
      const recorded = await recordedUsdbIds([this.#index.entriesOf(songDir)]);
      const { kept, removed } = this.#index.forget(
        songDir,
        recorded.get(pathKey(songDir)),
      );
      if (removed > 0)
        broadcast("event:downloadedDelta", {
          upsert: kept && !kept.missing ? [kept] : [],
          remove: [shown?.songDir ?? songDir],
        });
      if (this.#indexLoaded && this.#directWriters === 0) {
        if (removed > 0)
          await Effect.runPromise(writeDownloadedCompact(this.#index.all()));
        return;
      }
      await this.#collapseOnDisk(pathKey(songDir));
    });
  }

  /**
   * The doubled folders the bulk cleanup skips: pathKey to the USDB ids
   * between which only the user can decide.
   */
  async duplicateConflicts(): Promise<Map<string, number[]>> {
    const groups = this.#index.duplicates();
    const recorded = await recordedUsdbIds(groups);
    const conflicts = new Map<string, number[]>();
    for (const group of groups) {
      const key = pathKey((group[0] as ResolvedEntry).songDir);
      const ids = conflictingIds(group, recorded.get(key));
      if (ids) conflicts.set(key, ids);
    }
    return conflicts;
  }

  /**
   * forgetEntry for every folder duplicates() reports and can be decided:
   * one write, one list.
   */
  forgetDuplicates(): Promise<BulkForgetResult> {
    return this.withLibraryLock(async () => {
      const result = this.#index.forgetDuplicates(
        await recordedUsdbIds(this.#index.duplicates()),
      );
      if (result.removed > 0)
        broadcast("event:downloadedChanged", this.downloaded);
      if (this.#indexLoaded && this.#directWriters === 0) {
        if (result.removed > 0)
          await Effect.runPromise(writeDownloadedCompact(this.#index.all()));
        return result;
      }
      return this.#collapseOnDisk();
    });
  }

  /**
   * The fallback of the forget calls, like that of upsertDownloaded:
   * read-modify-write. Entries are matched by the folder they resolve to, as
   * the index does; without onlyKey every folder with two or more present
   * entries is collapsed.
   */
  async #collapseOnDisk(onlyKey?: string): Promise<BulkForgetResult> {
    let result = { folders: 0, removed: 0, skippedConflicts: 0 };
    const foldersOf = (resolved: ResolvedEntry[]): ResolvedEntry[][] => {
      const folders = new Map<string, ResolvedEntry[]>();
      for (const entry of resolved) {
        const key = pathKey(entry.songDir);
        if (onlyKey !== undefined && key !== onlyKey) continue;
        const list = folders.get(key);
        if (list) list.push(entry);
        else folders.set(key, [entry]);
      }
      return [...folders.values()].filter(
        (list) =>
          onlyKey !== undefined ||
          list.filter((entry) => !entry.missing).length > 1,
      );
    };
    const stored = await Effect.runPromise(loadDownloadedEntries);
    const recorded = await recordedUsdbIds(
      foldersOf(resolveEntries(stored, this.roots, this.onlineRoots)),
    );
    const collapse = (existing: DownloadedEntry[]): DownloadedEntry[] => {
      const resolved = resolveEntries(existing, this.roots, this.onlineRoots);
      const drop = new Set<ResolvedEntry>();
      const donors = new Map<ResolvedEntry, ResolvedEntry[]>();
      let skippedConflicts = 0;
      for (const list of foldersOf(resolved)) {
        const id = recorded.get(pathKey((list[0] as ResolvedEntry).songDir));
        // The single forget decides a conflict by the usual order.
        if (onlyKey === undefined && conflictingIds(list, id)) {
          skippedConflicts++;
          continue;
        }
        const plan = collapseEntries(list, id);
        if (!plan) continue;
        for (const entry of plan.dropped) drop.add(entry);
        donors.set(plan.original, plan.dropped);
      }
      result = { folders: donors.size, removed: drop.size, skippedConflicts };
      if (drop.size === 0) return existing;
      // The stored entry is filled, not the resolved one: paths stay as they are.
      return existing.flatMap((entry, i) => {
        const match = resolved[i] as ResolvedEntry;
        if (drop.has(match)) return [];
        const dropped = donors.get(match);
        return [dropped ? fillFromDropped(entry, dropped) : entry];
      });
    };
    if (collapse(stored) !== stored)
      await Effect.runPromise(updateDownloadedEntries(collapse));
    return result;
  }

  setQueueRunning(running: boolean): void {
    this.queueRunning = running;
    broadcast("event:queueRunning", running);
  }

  /**
   * Saves settings. The library fields are normalized in the same save:
   * a changed downloadDir becomes (or selects) the download root. When the
   * root list changed (or `reload` asks for it), the library is loaded again.
   * A function gets the current config under the config lock and may throw to
   * refuse. `beforeLoad` runs under the library lock, right before that load.
   */
  /**
   * Stores that a start screen or the tour was closed, under the config
   * lock. A closed start screen is not offered again in this run either.
   */
  onboardingSeen(what: OnboardingStep): Promise<void> {
    if (what !== "tour") this.startScreen = null;
    return this.#withConfigLock(async () => {
      this.config = await Effect.runPromise(
        saveConfig(applyOnboardingSeen(this.config, what, appVersion())),
      );
      broadcast("event:config", this.config);
    });
  }

  /**
   * A fresh profile has to confirm its song folder; stored, so quitting
   * before the answer asks again.
   */
  markLibraryChoicePending(): Promise<void> {
    return this.#withConfigLock(async () => {
      if (this.config?.libraryChoicePending) return;
      this.config = await Effect.runPromise(
        saveConfig({
          ...(this.config ?? ({} as AppConfig)),
          libraryChoicePending: true,
        }),
      );
    });
  }

  /** The folder was confirmed: what is still to choose, usually nothing. */
  async folderChosen(): Promise<FolderChoice> {
    await this.#withConfigLock(async () => {
      this.config = await Effect.runPromise(
        saveConfig({
          ...(this.config ?? ({} as AppConfig)),
          libraryChoicePending: false,
        }),
      );
      broadcast("event:config", this.config);
    });
    this.folderChoice = decideFolderChoice({
      config: this.config,
      installDir: installDirOfApp(),
      suggested: defaultDownloadDir(),
    });
    return this.folderChoice;
  }

  /** Persists a decided welcome, so quitting while it is open shows it again. */
  markWelcomePending(): Promise<void> {
    return this.#withConfigLock(async () => {
      if (this.config?.welcomePending) return;
      this.config = await Effect.runPromise(
        // Without a loaded config only the flag: saveConfig merges with the file.
        saveConfig({ ...(this.config ?? ({} as AppConfig)), welcomePending: true }),
      );
    });
  }

  async saveConfigAndApply(
    change: AppConfig | ((current: AppConfig | null) => AppConfig),
    options: { beforeLoad?: () => Promise<void>; reload?: boolean } = {},
  ): Promise<void> {
    const rootsChanged = await this.#withConfigLock(async () => {
      const rootsBefore = JSON.stringify(this.roots);
      const { config: normalized } = normalizeLibraryConfig({
        ...this.config,
        ...(typeof change === "function" ? change(this.config) : change),
      });
      this.config = await Effect.runPromise(saveConfig(normalized));
      broadcast("event:config", this.config);
      return JSON.stringify(this.roots) !== rootsBefore;
    });
    if (rootsChanged || options.reload)
      await reloadWithProgress(options.beforeLoad).catch((error) =>
        broadcast("event:error", { context: "library", message: String(error) }),
      );
  }
}

export const state = new AppState();

/**
 * Loads downloaded.json again: normalizes the library config, checks which
 * roots are reachable, migrates entries without a root once (backup first)
 * and sends the full list. A failed load keeps the previous state.
 */
export const reloadDownloadedEntries = (
  onProgress?: (p: { current: number; total: number }) => void,
  /** Tests only: e.g. a MigrateFs that holds the migration. */
  testOptions: Partial<LibraryLoadOptions> = {},
  /** A write to downloaded.json this load must see; same lock. */
  beforeLoad?: () => Promise<void>,
): Promise<void> =>
  state.withLibraryLock(async () => {
    state.setLibraryLoading(true);
    try {
      // Visible from the start; the counts follow once the migration knows them.
      onProgress?.({ current: 0, total: 0 });
      // Published before the migration reads the roots. The load never
      // writes state.config itself, so a Settings save during it stands.
      await state.normalizeConfig();
      const load = async () => {
        await beforeLoad?.();
        return loadLibrary(state.config, {
          logDir: join(app.getPath("userData"), "logs"),
          onProgress,
          ...testOptions,
        });
      };
      const loaded = await load().catch((error: unknown) => {
        state.markLibraryStale();
        throw error;
      });
      state.setLibrary(loaded.online, loaded.entries);
      const total = loaded.entries.length;
      onProgress?.({ current: total, total });
    } finally {
      state.setLibraryLoading(false);
    }
  });

/** reloadDownloadedEntries with its progress sent to the window. */
export const reloadWithProgress = async (
  beforeLoad?: () => Promise<void>,
): Promise<void> => {
  try {
    await reloadDownloadedEntries(
      (p) => broadcast("event:libraryRefreshProgress", p),
      {},
      beforeLoad,
    );
  } finally {
    broadcast("event:libraryRefreshProgress", null);
  }
};

/**
 * Before the first window: the renderer takes the UI language from
 * app:getInitialState the moment it mounts. Loaded inside initializeState,
 * after the USDB login, the config was still null by then and the app came
 * up in the system language instead of the configured one.
 */
export const loadStartConfig = async (): Promise<void> => {
  // Before anything writes config.json: afterwards every profile "existed".
  const profileExisted = await Promise.all([
    Effect.runPromise(resolveDataFilePath("config.json")),
    Effect.runPromise(resolveDataFilePath("downloaded.json")),
  ])
    .then(([configPath, downloadedPath]) =>
      profileExistedIn(configPath, downloadedPath),
    )
    // Unsure: rather what's new than a welcome for an old user.
    .catch(() => true);
  state.config = await Effect.runPromise(loadConfig).catch(() => null);
  // No real version (a bare `electron out/main/index.js`): nothing to decide.
  const version = appVersion();
  state.startScreen =
    version === null
      ? null
      : decideStartScreenSafely({
          appVersion: version,
          profileExisted,
          config: state.config,
          whatsNewVersions: WHATS_NEW_VERSIONS,
        });
  if (state.startScreen?.kind === "welcome")
    await state.markWelcomePending().catch((error) =>
      console.error("Saving the pending welcome failed:", error),
    );
  if (!profileExisted)
    await state.markLibraryChoicePending().catch((error) =>
      console.error("Saving the pending folder choice failed:", error),
    );
  state.folderChoice = decideFolderChoice({
    config: state.config,
    installDir: installDirOfApp(),
    suggested: defaultDownloadDir(),
  });
};

/**
 * Where the packaged app is installed; null in an unpackaged run. The
 * installer replaces this folder on every update, songs included.
 */
export const installDirOfApp = (): string | null =>
  app.isPackaged ? dirname(process.execPath) : null;

/**
 * The song folder offered when none is configured. The installed app starts
 * in its install folder, so <cwd>/songs would lie in there: a packaged
 * build offers the user's music folder instead.
 */
export const defaultDownloadDir = (): string =>
  app.isPackaged
    ? join(app.getPath("music"), "UltraStar")
    : join(process.cwd(), "songs");

/** The app version for onboarding; null in a run without one (realAppVersion). */
const appVersion = (): string | null =>
  realAppVersion({
    isPackaged: app.isPackaged,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
  });

/** On app start: session, queue, history, tool checks (config: loadStartConfig). */
export const initializeState = async (): Promise<void> => {
  const login = (async () => {
    try {
      if (process.env.ULTRASTAR_OFFLINE === "1") {
        state.setStatus({ loggedIn: false });
        return;
      }
      const session = await Effect.runPromise(
        Effect.timeout(ensureSession, "30 seconds"),
      );
      state.cookie = session.cookie;
      state.setStatus({ loggedIn: true });
    } catch (e) {
      console.error("USDB session failed:", e);
      state.setStatus({ loggedIn: false });
    }
  })();

  const savedQueue = await Effect.runPromise(loadQueue).catch(
    () => [] as Song[],
  );
  if (savedQueue.length > 0) state.setQueue(savedQueue);

  // The tool checks do not wait for the (first start: long) migration.
  const tools = Promise.all([
    Effect.runPromise(checkYtDlpAvailable),
    Effect.runPromise(checkFfmpegAvailable),
    Effect.runPromise(checkDenoAvailable),
  ]);
  await reloadWithProgress().catch((error) =>
    broadcast("event:error", { context: "library", message: String(error) }),
  );

  const [yt, ff, deno] = await tools;
  state.setStatus({
    ytDlpAvailable: yt,
    ffmpegAvailable: ff,
    denoAvailable: deno,
  });
  await login;
};
