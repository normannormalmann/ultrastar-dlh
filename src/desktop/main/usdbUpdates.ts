// src/desktop/main/usdbUpdates.ts
// The USDB update run over IPC: every library song with a USDB id is
// fetched again, compared with the local song file (classifyUsdbUpdate) and,
// when the difference is unambiguous, taken over by itself. Electron-free
// like stems.ts - the wired instance lives in ipc.ts.
//
// Storage (spec "Änderungen nach der Gegenprüfung", point 9): the results
// are an append-only log keyed by root, relative folder and apiId
// (usdbStore.ts); the applied log is only ever appended to. The run's own
// position lives in small JSON files (files.run), so a cancelled or
// interrupted run continues where it stopped. The key list is written
// once per run (files.run); after every song only the tiny position file
// (files.runPosition) changes, tagged with the run's id.
//
// Throttle: one clock for every USDB request of this module - lyrics and
// video links, run and manual actions alike - at least REQUEST_INTERVAL_MS
// between two request starts. HTTP 429/503 pauses all of them for a minute
// and doubles the interval.

import { randomUUID } from "node:crypto";
import { lstat, readFile, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedLyrics } from "../../core/api/usdb/lyrics.ts";
import type { YoutubeLink } from "../../core/api/usdb/youtube.ts";
import { decodeSongBytes, songFileName } from "../../core/edit/songFile.ts";
import { safeSongFile } from "../../core/library/inspect.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import {
  type ApplyRequest,
  type ApplyResult,
  type RecoveredEntry,
  undoUsdbApply,
} from "../../core/library/usdbApply.ts";
import {
  classifyUsdbUpdate,
  type UsdbClassification,
  type UsdbFact,
} from "../../core/library/usdbClassify.ts";
import { mergeUsdbUpdate } from "../../core/library/usdbMerge.ts";
import {
  appendApplied,
  appendResult,
  dueForCheck,
  loadApplied,
  loadResults,
  resultKey,
  type UsdbAppliedEntry,
  type UsdbResult,
  type UsdbResultKey,
} from "../../core/library/usdbStore.ts";
import {
  remoteRevision,
  remoteTextOf,
  revisionOf,
  sourceSnapshot,
  USDB_SOURCE_FILE,
} from "../../core/library/usdbUpdates.ts";
import {
  atomicWrite,
  serializeFile,
  writeJson,
} from "../../core/storage/atomicFile.ts";
import { type AppErrorCode, CodedError, errorCodeOf } from "../shared/appErrors.ts";
import type {
  EventChannel,
  EventPayloads,
  UsdbBatchResult,
  UsdbResultRow,
  UsdbUpdatesProgress,
} from "../shared/ipcContract.ts";
import { insideLibrary } from "./editor.ts";
import { throttleProgress } from "./progressThrottle.ts";

/** Least time between the starts of two USDB requests. */
const REQUEST_INTERVAL_MS = 1000;
/** Wait after HTTP 429/503 before the same request goes out again. */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** The interval doubles after every 429/503, up to this. */
const MAX_INTERVAL_MS = 64_000;
/** This many "song not found" in a row look like an expired login. */
const NOT_FOUND_LIMIT = 5;
/**
 * This many failed requests in a row (offline, DNS, server error; never a
 * 429/503, which the throttle waits out) stop the run.
 */
const FAILURE_LIMIT = 5;
/** Progress and list-changed events: at most this often. */
const EVENT_INTERVAL_MS = 150;

const SONG_FILE = "song.txt";

/** The applied log names a song file only when it is not song.txt, as before #56. */
const songFileField = (name: string): { songFile?: string } =>
  name === SONG_FILE ? {} : { songFile: name };

export type UsdbUpdatesDeps = {
  /** The library entries (state.downloaded). */
  entries: () => ResolvedEntry[];
  /** Path of a library root, only while it is online. */
  rootPath: (rootId: string) => string | null;
  /** The real song folder (realSongDir over the online roots), or null. */
  resolveDir: (songDir: string) => Promise<string | null>;
  cookie: () => string | null;
  fetchLyrics: (apiId: number, cookie: string) => Promise<ParsedLyrics>;
  fetchLinks: (apiId: number, cookie: string) => Promise<YoutubeLink[]>;
  /** applyUsdbUpdate with its ApplyDeps bound. */
  apply: (req: ApplyRequest) => Promise<ApplyResult>;
  /**
   * usdbUpdates.jsonl, usdbApplied.jsonl, usdbRun.json (the run's key list)
   * and usdbRunPosition.json (its position) in app data.
   */
  files: { results: string; applied: string; run: string; runPosition: string };
  stemsRunning: () => boolean;
  /**
   * Downloads or the video repair at work: they fetch from USDB outside this
   * module's clock and write into song folders. The code to refuse with.
   */
  otherWork?: () => AppErrorCode | null;
  /** True while the song editor has this songDir open. */
  editorOpen: (songDir: string) => boolean;
  /** An applied update changed ARTIST or TITLE: the library entry follows. */
  onEntryChanged: (
    songDir: string,
    change: { artist?: string; title?: string },
  ) => void | Promise<void>;
  broadcast: <C extends EventChannel>(
    channel: C,
    payload: EventPayloads[C],
  ) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** undoUsdbApply; tests replace it. */
  undo?: typeof undoUsdbApply;
};

export type UsdbStartRequest = {
  /** "all" or the songDirs of the filtered list. */
  scope: "all" | string[];
  autoApply: boolean;
  /** Check every song in scope, not only those due (30-day rule). */
  recheck?: boolean;
};

/** The run on disk: files.run holds all but the position. */
type RunState = {
  /** Ties the position file to this key list; absent in files before 1.10.1. */
  id?: string;
  scope: "all" | string[];
  recheck: boolean;
  keys: UsdbResultKey[];
  position: number;
};

/** files.run: written once when a run starts. */
type RunFile = Omit<RunState, "position"> & { position?: number };

/** files.runPosition: rewritten after every song. */
type RunPosition = { id: string; position: number };

/** The run was cancelled while waiting for its turn. */
class Cancelled extends Error {}

/** A song whose check or apply failed with this code. */
class SongFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const isPosition = (p: unknown, keys: unknown[]): p is number =>
  typeof p === "number" && Number.isInteger(p) && p >= 0 && p <= keys.length;

const isRunFile = (v: unknown): v is RunFile => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Partial<RunFile>;
  return (
    (s.id === undefined || typeof s.id === "string") &&
    (s.scope === "all" ||
      (Array.isArray(s.scope) && s.scope.every((d) => typeof d === "string"))) &&
    typeof s.recheck === "boolean" &&
    Array.isArray(s.keys) &&
    s.keys.every((k) => typeof k === "string") &&
    (s.position === undefined || isPosition(s.position, s.keys))
  );
};

const sameScope = (a: RunState["scope"], b: RunState["scope"]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** HTTP 429/503, as a status field or inside the message. */
const isRateLimited = (error: unknown): boolean => {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status: unknown }).status;
    if (status === 429 || status === 503) return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|503)\b/.test(message);
};

const codeOf = (error: unknown): string =>
  error instanceof SongFailure
    ? error.code
    : (errorCodeOf(error) ?? "usdbSongFailed");

/**
 * Media are fetched again only when the update moves notes against the
 * audio: a GAP or onset shift, or a new #START/#END.
 */
export const needsMediaReload = (c: UsdbClassification): boolean =>
  c.category === "timing" &&
  c.facts.some(
    (f) =>
      f.code === "gapShift" ||
      f.code === "onsetShift" ||
      (f.code === "timingHeader" &&
        ["START", "END"].includes(f.key.toUpperCase())),
  );

/** The new ARTIST/TITLE an update brings, for the library entry. */
const entryChangeOf = (
  c: UsdbClassification,
): { artist?: string; title?: string } | null => {
  const change: { artist?: string; title?: string } = {};
  for (const f of c.facts) {
    if (f.code !== "metadata" || f.to === undefined) continue;
    const key = f.key.toUpperCase();
    if (key === "ARTIST") change.artist = f.to.trim();
    if (key === "TITLE") change.title = f.to.trim();
  }
  return change.artist !== undefined || change.title !== undefined
    ? change
    : null;
};

/**
 * The ARTIST/TITLE an undo puts back, for the library entry: the values
 * before the update, but only where the entry still shows the update's.
 */
const entryRevertOf = (
  facts: UsdbFact[],
  e: ResolvedEntry,
): { artist?: string; title?: string } | null => {
  const change: { artist?: string; title?: string } = {};
  for (const f of facts) {
    if (f.code !== "metadata" || f.from === undefined || f.to === undefined)
      continue;
    const key = f.key.toUpperCase();
    if (key === "ARTIST" && e.artist === f.to.trim()) change.artist = f.from.trim();
    if (key === "TITLE" && e.title === f.to.trim()) change.title = f.from.trim();
  }
  return change.artist !== undefined || change.title !== undefined
    ? change
    : null;
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export const createUsdbUpdates = (deps: UsdbUpdatesDeps) => {
  const sleep = deps.sleep ?? defaultSleep;
  /** Throws the code of whatever else is writing song files or asking USDB. */
  const refuseWhileOthersWork = (): void => {
    if (deps.stemsRunning()) throw new CodedError("stemsRunning");
    const other = deps.otherWork?.() ?? null;
    if (other) throw new CodedError(other);
  };
  const now = (): Date => deps.now?.() ?? new Date();
  const nowMs = (): number => now().getTime();

  let active: { controller: AbortController; done: Promise<void> } | null =
    null;
  /** Manual apply, keep-local and undo batches in progress. */
  let batches = 0;
  const asBatch = async <T>(task: () => Promise<T>): Promise<T> => {
    batches += 1;
    try {
      return await task();
    } finally {
      batches -= 1;
    }
  };

  // --- throttle -------------------------------------------------------------

  let interval = REQUEST_INTERVAL_MS;
  let lastStart = Number.NEGATIVE_INFINITY;
  let holdUntil = Number.NEGATIVE_INFINITY;
  /** Callers queue here, so two of them never compute the same free slot. */
  let turn: Promise<void> = Promise.resolve();

  /** A sleep that ends early when the signal aborts. */
  const pause = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise<void>((resolve) => {
      if (signal?.aborted) return resolve();
      const onAbort = () => resolve();
      signal?.addEventListener("abort", onAbort, { once: true });
      void sleep(ms).then(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      });
    });

  const throttled = async <T>(
    request: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    for (;;) {
      const mine = turn.then(async () => {
        const wait = Math.max(lastStart + interval, holdUntil) - nowMs();
        if (wait > 0) await pause(wait, signal);
        if (signal?.aborted) throw new Cancelled();
        lastStart = nowMs();
      });
      turn = mine.catch(() => {});
      await mine;
      try {
        return await request();
      } catch (error) {
        if (!isRateLimited(error)) throw error;
        holdUntil = nowMs() + RATE_LIMIT_PAUSE_MS;
        interval = Math.min(interval * 2, MAX_INTERVAL_MS);
      }
    }
  };

  // --- shared helpers -------------------------------------------------------

  const changedNow = () => deps.broadcast("event:usdbUpdatesChanged", null);
  const changedThrottled = throttleProgress<{ phase: "changed" }>(
    changedNow,
    EVENT_INTERVAL_MS,
  );

  /** Library entries that can carry a result, by result key. */
  const entriesByKey = (): Map<UsdbResultKey, ResolvedEntry> => {
    const map = new Map<UsdbResultKey, ResolvedEntry>();
    for (const e of deps.entries())
      if (e.apiId > 0 && e.rootId && e.relDir)
        map.set(resultKey(e.rootId, e.relDir, e.apiId), e);
    return map;
  };

  const resultBase = (key: UsdbResultKey, e: ResolvedEntry) => ({
    key,
    rootId: e.rootId as string,
    relDir: e.relDir as string,
    apiId: e.apiId,
    artist: e.artist,
    title: e.title,
    checkedAt: now().toISOString(),
  });

  /**
   * Real root path and real folder of an entry, or null if either is
   * offline. The folder must lie strictly inside its own root: realSongDir
   * also accepts a folder in another listed root, and usdbApply derives the
   * trash and journal paths from this pairing.
   */
  const locate = async (
    e: ResolvedEntry,
  ): Promise<{ root: string; songDir: string } | null> => {
    if (!e.rootId || !e.relDir || e.missing || e.offline) return null;
    const listed = deps.rootPath(e.rootId);
    if (!listed) return null;
    const root = await realpath(listed).catch(() => null);
    if (!root) return null;
    const songDir = await deps.resolveDir(e.songDir);
    return songDir && insideLibrary(root, songDir) ? { root, songDir } : null;
  };

  const isEditorOpen = (e: ResolvedEntry, songDir: string): boolean =>
    deps.editorOpen(e.songDir) || deps.editorOpen(songDir);

  /**
   * The song file of a real song folder, whatever it is called
   * (resolveSongFile), refused when it is missing, ambiguous, empty or a
   * link leading out of the folder: the run must never read or replace a
   * file elsewhere on disk.
   */
  const songFileOf = async (
    songDir: string,
    known?: string,
  ): Promise<{ path: string; name: string }> => {
    const name = known ?? (await songFileName(songDir));
    const path = name === null ? null : await safeSongFile(songDir, name);
    if (name === null || !path) throw new SongFailure("usdbSongUnavailable");
    return { path, name };
  };

  /**
   * True when `name` in the folder is absent or a plain file. A link (or a
   * junction) there is refused: the baseline is read and written by name.
   */
  const plainOrAbsent = async (songDir: string, name: string): Promise<boolean> => {
    try {
      const info = await lstat(join(songDir, name));
      return info.isFile() && !info.isSymbolicLink();
    } catch {
      return true;
    }
  };

  /** The stored USDB text, if the baseline belongs to this apiId. */
  const readBaseText = async (
    songDir: string,
    apiId: number,
  ): Promise<string | undefined> => {
    if (!(await plainOrAbsent(songDir, USDB_SOURCE_FILE))) return undefined;
    try {
      const b = JSON.parse(
        await readFile(join(songDir, USDB_SOURCE_FILE), "utf8"),
      ) as { apiId?: unknown; remoteText?: unknown };
      return b.apiId === apiId && typeof b.remoteText === "string"
        ? b.remoteText
        : undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * Stores the baseline, but only if the song file (`songFile`, as it was
   * compared) is still the revision that was compared. False if it changed
   * meanwhile; throws when it or usdbSource.json became a link out of the
   * folder.
   */
  const writeBaseline = (
    songDir: string,
    apiId: number,
    remote: NonNullable<ParsedLyrics>,
    readRevision: string,
    songFile: string,
  ): Promise<boolean> =>
    serializeFile(join(songDir, songFile), async () => {
      const current = await readFile((await songFileOf(songDir, songFile)).path);
      if (revisionOf(current) !== readRevision) return false;
      if (!(await plainOrAbsent(songDir, USDB_SOURCE_FILE)))
        throw new SongFailure("usdbSongUnavailable");
      await atomicWrite(
        join(songDir, USDB_SOURCE_FILE),
        JSON.stringify(sourceSnapshot(apiId, remote)),
      );
      return true;
    });

  type Checked = {
    /** Name of the song file that was read. */
    songFile: string;
    remote: NonNullable<ParsedLyrics>;
    localText: string;
    localRevision: string;
    remoteRevision: string;
    baseText?: string;
    classification: UsdbClassification;
  };

  /** Reads the local file and classifies it against an already fetched remote. */
  const classifyAgainst = async (
    songDir: string,
    apiId: number,
    remote: NonNullable<ParsedLyrics>,
  ): Promise<Checked> => {
    // Every path that reads or replaces the song (run, apply, keep local,
    // detail) classifies first, so this check guards them all.
    if (!(await plainOrAbsent(songDir, USDB_SOURCE_FILE)))
      throw new SongFailure("usdbSongUnavailable");
    const songFile = await songFileOf(songDir);
    const bytes = await readFile(songFile.path);
    const localText = decodeSongBytes(bytes).text;
    const baseText = await readBaseText(songDir, apiId);
    let classification: UsdbClassification;
    try {
      classification = classifyUsdbUpdate({
        localText,
        remoteText: remoteTextOf(remote),
        baseText,
      });
    } catch {
      // The local side never throws (it becomes localUnreadable): the
      // remote text does not parse.
      throw new SongFailure("usdbRemoteUnreadable");
    }
    return {
      songFile: songFile.name,
      remote,
      localText,
      localRevision: revisionOf(bytes),
      remoteRevision: remoteRevision(remote),
      baseText,
      classification,
    };
  };

  /**
   * Takes one classified update over: video link for a media reload, the
   * apply itself, the applied log and the library entry. Throws on failure;
   * the song folder is then as before.
   *
   * A gridOnly update leaves the file on its grid and only stores USDB's
   * version as the baseline (nothing to log or undo). Video and sound are
   * reloaded only when `reloadMedia` is set (the user chose it for this
   * song); otherwise the text alone is taken over and keeps the offset of
   * the media in the folder.
   */
  const applyChecked = async (
    key: UsdbResultKey,
    e: ResolvedEntry,
    where: { root: string; songDir: string },
    checked: Checked,
    cookie: string,
    auto: boolean,
    reloadMedia: boolean,
    signal?: AbortSignal,
  ): Promise<void> => {
    if (checked.classification.category === "gridOnly") {
      const stored = await writeBaseline(
        where.songDir,
        e.apiId,
        checked.remote,
        checked.localRevision,
        checked.songFile,
      );
      if (!stored) throw new SongFailure("usdbLocalChanged");
      return;
    }
    let media: ApplyRequest["media"];
    if (reloadMedia && needsMediaReload(checked.classification)) {
      const links = await throttled(
        () => deps.fetchLinks(e.apiId, cookie),
        signal,
      );
      const first = links[0];
      if (!first) throw new SongFailure("usdbNoVideoLink");
      media = { link: first.link, videoGap: first.videoGap };
    }
    const result = await deps.apply({
      root: where.root,
      songDir: where.songDir,
      songFile: checked.songFile,
      apiId: e.apiId,
      artist: e.artist,
      title: e.title,
      expectedLocalRevision: checked.localRevision,
      remote: checked.remote,
      ...(checked.baseText !== undefined ? { baseText: checked.baseText } : {}),
      media,
      signal,
    });
    // With cleanup pending the journal entry stays and recovery reports the
    // complete trash operations; logging now would leave the old song file
    // out of the undo (see logRecovered).
    if (!result.cleanupPending)
      await appendApplied(deps.files.applied, {
        at: now().toISOString(),
        key,
        category: checked.classification.category,
        auto,
        trashOpIds: result.trashOpIds,
        rootId: e.rootId as string,
        writtenRevision: result.writtenRevision,
        baselineBefore: result.baselineBefore,
        ...songFileField(checked.songFile),
      });
    const change = entryChangeOf(checked.classification);
    if (change) await deps.onEntryChanged(e.songDir, change);
  };

  /** The result row a classification turns into. */
  const classifiedResult = (
    key: UsdbResultKey,
    e: ResolvedEntry,
    checked: Checked,
    outcome: UsdbResult["outcome"],
    errorCode?: string,
  ): UsdbResult => ({
    ...resultBase(key, e),
    outcome,
    category: checked.classification.category,
    unambiguous: checked.classification.unambiguous,
    facts: checked.classification.facts,
    localRevision: checked.localRevision,
    remoteRevision: checked.remoteRevision,
    ...(errorCode ? { errorCode } : {}),
  });

  // --- the run --------------------------------------------------------------

  /**
   * The saved run, or null for a missing or broken run file (a fresh run).
   * A missing, broken or foreign position file resumes the saved key list
   * from its start: songs may be checked twice, none is skipped.
   */
  const loadRunState = async (): Promise<RunState | null> => {
    let run: RunFile;
    try {
      const parsed: unknown = JSON.parse(await readFile(deps.files.run, "utf8"));
      if (!isRunFile(parsed)) return null;
      run = parsed;
    } catch {
      return null;
    }
    // A file from before 1.10.1 carries its own position.
    if (run.id === undefined) return { ...run, position: run.position ?? 0 };
    try {
      const saved = JSON.parse(
        await readFile(deps.files.runPosition, "utf8"),
      ) as Partial<RunPosition>;
      if (saved.id === run.id && isPosition(saved.position, run.keys))
        return { ...run, position: saved.position };
    } catch {
      // Missing or broken: from the start.
    }
    return { ...run, position: 0 };
  };

  const savePosition = (state: RunState): Promise<void> =>
    writeJson(deps.files.runPosition, {
      id: state.id,
      position: state.position,
    } satisfies Partial<RunPosition>);

  /** Starts a new run on disk: the old position goes before the new keys arrive. */
  const saveNewRun = async (state: RunState): Promise<void> => {
    await rm(deps.files.runPosition, { force: true });
    const { position: _position, ...run } = state;
    await writeJson(deps.files.run, run satisfies RunFile);
    await savePosition(state);
  };

  const run = async (
    req: UsdbStartRequest,
    cookie: string,
    signal: AbortSignal,
  ): Promise<void> => {
    const scope: RunState["scope"] =
      req.scope === "all" ? "all" : [...new Set(req.scope)].sort();
    const recheck = req.recheck === true;
    const scoped = scope === "all" ? null : new Set(scope);
    const inScope = (e: ResolvedEntry) =>
      e.apiId > 0 && (scoped === null || scoped.has(e.songDir));
    const results = await loadResults(deps.files.results);
    const byKey = entriesByKey();

    const progress: UsdbUpdatesProgress = {
      done: 0,
      total: 0,
      autoApplied: 0,
      needsReview: 0,
      errors: 0,
      // Entries without a root assignment cannot carry a result.
      skipped: deps
        .entries()
        .filter((e) => inScope(e) && !(e.rootId && e.relDir)).length,
      current: null,
    };
    const sendProgress = throttleProgress<{ phase: "run" }>(
      () => deps.broadcast("event:usdbUpdatesProgress", { ...progress }),
      EVENT_INTERVAL_MS,
      nowMs,
    );

    const saved = await loadRunState();
    const resumed =
      saved !== null && saved.recheck === recheck && sameScope(saved.scope, scope);
    const state: RunState =
      saved && resumed
        ? saved
        : {
            id: randomUUID(),
            scope,
            recheck,
            keys: [...byKey]
              .filter(
                ([key, e]) =>
                  inScope(e) && (recheck || dueForCheck(results.get(key), now())),
              )
              .map(([key]) => key),
            position: 0,
          };
    // A legacy run file gets an id, so its position can live apart.
    if (!resumed || state.id === undefined) {
      state.id ??= randomUUID();
      await saveNewRun(state);
    }
    progress.total = state.keys.length;
    progress.done = state.position;
    sendProgress({ phase: "run" });

    // A song known to exist on USDB, to tell "deleted" from "logged out".
    let probe: number | null = null;
    let probeAt = "";
    for (const r of results.values())
      if (r.outcome !== "error" && r.checkedAt > probeAt) {
        probe = r.apiId;
        probeAt = r.checkedAt;
      }
    let notFound = 0;
    let streakStart = state.position;
    let failures = 0;
    let failureStart = state.position;
    let requestsFailing = false;

    const record = async (result: UsdbResult) => {
      await appendResult(deps.files.results, result);
      changedThrottled({ phase: "changed" });
    };

    let loginLost = false;
    for (; state.position < state.keys.length; ) {
      if (signal.aborted) break;
      const key = state.keys[state.position] as UsdbResultKey;
      const e = byKey.get(key);
      const where = e ? await locate(e) : null;
      if (!e || !where) {
        // Offline or gone: the old result stays.
        progress.skipped += 1;
      } else {
        progress.current = { artist: e.artist, title: e.title };
        sendProgress({ phase: "run" });
        // undefined: the request failed and is recorded as an error.
        let remote: ParsedLyrics | undefined;
        try {
          remote = await throttled(() => deps.fetchLyrics(e.apiId, cookie), signal);
        } catch (error) {
          if (error instanceof Cancelled) break;
          // A song checked before keeps that result: a request that did not
          // get through says nothing new about it.
          const old = results.get(key);
          if (!old || old.outcome === "error")
            await record({ ...resultBase(key, e), outcome: "error", errorCode: codeOf(error) });
          progress.errors += 1;
          if (failures === 0) failureStart = state.position;
          failures += 1;
          if (failures >= FAILURE_LIMIT) {
            // Offline or USDB down: the rest would fail the same way. The
            // failed songs are checked again when the run resumes.
            requestsFailing = true;
            state.position = failureStart;
            break;
          }
        }
        if (remote !== undefined) failures = 0;
        if (remote === null) {
          await record({ ...resultBase(key, e), outcome: "error", errorCode: "usdbNoSong" });
          progress.errors += 1;
          if (notFound === 0) streakStart = state.position;
          notFound += 1;
          if (notFound >= NOT_FOUND_LIMIT) {
            // No song known to exist: a lost login is the likelier cause,
            // and going on would fetch the whole library for nothing.
            let known: ParsedLyrics | undefined = null;
            if (probe !== null) {
              const probeId = probe;
              try {
                known = await throttled(() => deps.fetchLyrics(probeId, cookie), signal);
              } catch (error) {
                if (error instanceof Cancelled) break;
                known = undefined; // Inconclusive: go on.
              }
            }
            if (known === null) {
              loginLost = true;
              // The not-found songs are checked again when the run resumes.
              state.position = streakStart;
              break;
            }
            notFound = 0;
          }
        } else if (remote !== undefined) {
          notFound = 0;
          await checkOne(key, e, where, remote, cookie, req.autoApply, signal, record, progress);
          probe = e.apiId;
        }
      }
      state.position += 1;
      progress.done = state.position;
      sendProgress({ phase: "run" });
      await savePosition(state);
    }

    // Unthrottled: the final counts must not be swallowed before the null.
    progress.current = null;
    deps.broadcast("event:usdbUpdatesProgress", { ...progress });
    if (loginLost || requestsFailing) {
      await savePosition(state);
      const code = loginLost ? "usdbLoginRequired" : "usdbRequestsFailing";
      deps.broadcast("event:error", { context: "usdbUpdates", code, message: code });
    } else if (state.position >= state.keys.length) {
      await rm(deps.files.run, { force: true });
      await rm(deps.files.runPosition, { force: true });
    } else {
      await savePosition(state);
    }
  };

  /** One fetched song: classify, then resolve, apply or list it. */
  const checkOne = async (
    key: UsdbResultKey,
    e: ResolvedEntry,
    where: { root: string; songDir: string },
    remote: NonNullable<ParsedLyrics>,
    cookie: string,
    autoApply: boolean,
    signal: AbortSignal,
    record: (r: UsdbResult) => Promise<void>,
    progress: UsdbUpdatesProgress,
  ): Promise<void> => {
    let checked: Checked;
    try {
      checked = await classifyAgainst(where.songDir, e.apiId, remote);
    } catch (error) {
      await record({ ...resultBase(key, e), outcome: "error", errorCode: codeOf(error) });
      progress.errors += 1;
      return;
    }
    const c = checked.classification;
    if (c.category === "identical") {
      const stored = await writeBaseline(
        where.songDir,
        e.apiId,
        remote,
        checked.localRevision,
        checked.songFile,
      ).catch(() => false);
      if (stored) await record(classifiedResult(key, e, checked, "resolved"));
      else {
        await record(classifiedResult(key, e, checked, "error", "usdbLocalChanged"));
        progress.errors += 1;
      }
      return;
    }
    if (c.unambiguous && autoApply && !isEditorOpen(e, where.songDir)) {
      try {
        await applyChecked(key, e, where, checked, cookie, true, false, signal);
      } catch (error) {
        await record(classifiedResult(key, e, checked, "error", codeOf(error)));
        progress.errors += 1;
        return;
      }
      await record(classifiedResult(key, e, checked, "resolved"));
      progress.autoApplied += 1;
      return;
    }
    await record(classifiedResult(key, e, checked, "classified"));
    progress.needsReview += 1;
  };

  /**
   * Runs (or continues) a check and resolves when it has ended: finished,
   * cancelled or stopped for a lost login. A second start while a run is
   * active is ignored.
   */
  const start = async (req: UsdbStartRequest): Promise<void> => {
    if (active) return;
    refuseWhileOthersWork();
    const cookie = deps.cookie();
    if (!cookie) throw new CodedError("usdbLoginRequired");
    const controller = new AbortController();
    // A 429 in an earlier run says nothing about USDB now.
    interval = REQUEST_INTERVAL_MS;
    let release!: () => void;
    active = {
      controller,
      done: new Promise<void>((r) => {
        release = r;
      }),
    };
    try {
      await run(req, cookie, controller.signal);
    } finally {
      deps.broadcast("event:usdbUpdatesProgress", null);
      changedNow();
      active = null;
      release();
    }
  };

  /** The request in flight may finish; then the run stops, its state kept. */
  const cancel = (): void => {
    active?.controller.abort();
  };

  const shutdown = async (): Promise<void> => {
    const done = active?.done;
    cancel();
    await done;
  };

  // --- list and manual actions ---------------------------------------------

  const list = async (): Promise<UsdbResultRow[]> => {
    const byKey = entriesByKey();
    const rows: UsdbResultRow[] = [];
    for (const r of (await loadResults(deps.files.results)).values()) {
      if (r.outcome === "resolved") continue;
      const e = byKey.get(r.key);
      rows.push(e ? { ...r, songDir: e.songDir } : r);
    }
    return rows;
  };

  const applied = (): Promise<UsdbAppliedEntry[]> =>
    loadApplied(deps.files.applied);

  type Prepared = {
    e: ResolvedEntry;
    where: { root: string; songDir: string };
    checked: Checked;
    cookie: string;
    stale: boolean;
  };

  /**
   * Fetches a listed song again and classifies it. `stale` when USDB or the
   * local file moved on since the stored check.
   */
  const prepare = async (
    key: UsdbResultKey,
    stored: UsdbResult | undefined,
    byKey: Map<UsdbResultKey, ResolvedEntry>,
  ): Promise<Prepared> => {
    const e = byKey.get(key);
    const where = e ? await locate(e) : null;
    if (!e || !where) throw new SongFailure("usdbSongUnavailable");
    const cookie = deps.cookie();
    if (!cookie) throw new SongFailure("usdbLoginRequired");
    const remote = await throttled(() => deps.fetchLyrics(e.apiId, cookie));
    if (!remote) throw new SongFailure("usdbNoSong");
    const checked = await classifyAgainst(where.songDir, e.apiId, remote);
    const stale =
      stored?.remoteRevision !== checked.remoteRevision ||
      stored?.localRevision !== checked.localRevision;
    return { e, where, checked, cookie, stale };
  };

  /** Runs `each` per key, collecting the batch result; one failure never stops the rest. */
  const batch = async (
    keys: string[],
    each: (
      key: UsdbResultKey,
      stored: UsdbResult | undefined,
      byKey: Map<UsdbResultKey, ResolvedEntry>,
    ) => Promise<"done" | "reclassified">,
  ): Promise<UsdbBatchResult> => {
    const results = await loadResults(deps.files.results);
    const byKey = entriesByKey();
    const out: UsdbBatchResult = { done: 0, reclassified: 0, failed: [] };
    // As in the run: this many "not found" in a row look like a lost login,
    // and the rest of the batch would only fail the same way.
    let notFound = 0;
    for (const key of keys) {
      if (notFound >= NOT_FOUND_LIMIT) {
        out.failed.push({ key, code: "usdbLoginRequired" });
        continue;
      }
      try {
        out[await each(key, results.get(key), byKey)] += 1;
        notFound = 0;
      } catch (error) {
        const code = codeOf(error);
        notFound = code === "usdbNoSong" ? notFound + 1 : 0;
        out.failed.push({ key, code });
      }
    }
    if (out.done + out.reclassified > 0) changedNow();
    return out;
  };

  /** Records a fresh classification instead of acting on a stale one. */
  const reclassify = async (key: UsdbResultKey, p: Prepared) => {
    if (p.checked.classification.category === "identical") {
      const stored = await writeBaseline(
        p.where.songDir,
        p.e.apiId,
        p.checked.remote,
        p.checked.localRevision,
        p.checked.songFile,
      ).catch(() => false);
      await appendResult(
        deps.files.results,
        classifiedResult(key, p.e, p.checked, stored ? "resolved" : "classified"),
      );
    } else
      await appendResult(
        deps.files.results,
        classifiedResult(key, p.e, p.checked, "classified"),
      );
    return "reclassified" as const;
  };

  /**
   * Applies the listed songs. `reloadMedia`: video and sound of a timing
   * update are loaded again (the per-song choice in the panel); without it
   * every update is taken over as text.
   */
  const apply = async (
    keys: string[],
    options: { reloadMedia?: boolean } = {},
  ): Promise<UsdbBatchResult> => {
    refuseWhileOthersWork();
    return asBatch(() => batch(keys, async (key, stored, byKey) => {
      const p = await prepare(key, stored, byKey);
      if (p.stale) return reclassify(key, p);
      if (isEditorOpen(p.e, p.where.songDir)) throw new SongFailure("editorOpen");
      try {
        await applyChecked(
          key,
          p.e,
          p.where,
          p.checked,
          p.cookie,
          false,
          options.reloadMedia === true,
        );
      } catch (error) {
        await appendResult(
          deps.files.results,
          classifiedResult(key, p.e, p.checked, "error", codeOf(error)),
        );
        throw error;
      }
      await appendResult(
        deps.files.results,
        classifiedResult(key, p.e, p.checked, "resolved"),
      );
      return "done";
    }));
  };

  /** Keeps the local file and remembers this USDB version as the baseline. */
  const keepLocal = async (keys: string[]): Promise<UsdbBatchResult> => {
    refuseWhileOthersWork();
    return asBatch(() => batch(keys, async (key, stored, byKey) => {
      const p = await prepare(key, stored, byKey);
      if (stored?.remoteRevision !== p.checked.remoteRevision)
        return reclassify(key, p);
      const ok = await writeBaseline(
        p.where.songDir,
        p.e.apiId,
        p.checked.remote,
        p.checked.localRevision,
        p.checked.songFile,
      );
      if (!ok) throw new SongFailure("usdbLocalChanged");
      await appendResult(
        deps.files.results,
        classifiedResult(key, p.e, p.checked, "resolved"),
      );
      return "done";
    }));
  };

  /** The three texts of the comparison, with USDB fetched fresh. */
  const detail = async (
    key: string,
  ): Promise<{ baseText?: string; localText: string; proposedText: string }> => {
    // Every failure reaches the renderer coded: a coded core error (the
    // merge's usdbShiftUnsupported) keeps its code and detail.
    const coded = (error: unknown): Error => {
      if (error instanceof SongFailure)
        return new CodedError(error.code as AppErrorCode);
      if (errorCodeOf(error) !== null && error instanceof Error) return error;
      console.warn("USDB detail failed", error);
      return new CodedError("usdbSongFailed");
    };
    try {
      const results = await loadResults(deps.files.results);
      const p = await prepare(key, results.get(key), entriesByKey());
      return {
        ...(p.checked.baseText !== undefined ? { baseText: p.checked.baseText } : {}),
        localText: p.checked.localText,
        proposedText: mergeUsdbUpdate(
          p.checked.localText,
          remoteTextOf(p.checked.remote),
          undefined,
          p.checked.baseText,
        ).text,
      };
    } catch (error) {
      throw coded(error);
    }
  };

  /**
   * Undoes the last apply of a song (`target` is its result key) or of every
   * song. The result row is dated back, so the next run checks it again.
   */
  const undo = async (target: string | "all"): Promise<UsdbBatchResult> => {
    refuseWhileOthersWork();
    return asBatch(() => undoBatch(target));
  };

  const undoBatch = async (target: string | "all"): Promise<UsdbBatchResult> => {
    const last = new Map<UsdbResultKey, UsdbAppliedEntry>();
    for (const entry of await loadApplied(deps.files.applied))
      last.set(entry.key, entry);
    const open = [...last.values()].filter(
      (a) => a.undoneAt === undefined && (target === "all" || a.key === target),
    );
    const results = await loadResults(deps.files.results);
    const byKey = entriesByKey();
    const out: UsdbBatchResult = { done: 0, reclassified: 0, failed: [] };
    for (const a of open.reverse()) {
      try {
        const e = byKey.get(a.key);
        const where = e ? await locate(e) : null;
        if (!e || !where) throw new SongFailure("usdbSongUnavailable");
        if (isEditorOpen(e, where.songDir)) throw new SongFailure("editorOpen");
        const outcome = await (deps.undo ?? undoUsdbApply)(where.root, where.songDir, a);
        if (outcome === "changedSince")
          throw new SongFailure("usdbUndoChangedSince");
        await appendApplied(deps.files.applied, {
          ...a,
          undoneAt: now().toISOString(),
        });
        const r = results.get(a.key);
        if (r)
          await appendResult(deps.files.results, {
            ...r,
            checkedAt: new Date(0).toISOString(),
          });
        const revert = r?.facts ? entryRevertOf(r.facts, e) : null;
        if (revert) await deps.onEntryChanged(e.songDir, revert);
        out.done += 1;
      } catch (error) {
        out.failed.push({ key: a.key, code: codeOf(error) });
      }
    }
    if (out.done > 0) changedNow();
    return out;
  };

  /**
   * Logs updates the journal recovery finished (recoverJournal at start) as
   * undoable applies. Rolled back and conflicting entries changed nothing
   * the user can undo and are not logged; an entry already in the log
   * (same key and written revision) is not logged twice.
   */
  const logRecovered = async (recovered: RecoveredEntry[]): Promise<void> => {
    const finished = recovered.filter((r) => r.outcome === "finished");
    if (finished.length === 0) return;
    const logged = await loadApplied(deps.files.applied);
    const results = await loadResults(deps.files.results);
    const entries = deps.entries();
    // recoverJournal reports real paths; a root may be listed through a
    // junction, subst drive or symlink.
    const realRoots = new Map<string, string | null>();
    const realRootOf = async (rootId: string): Promise<string | null> => {
      if (!realRoots.has(rootId)) {
        const listed = deps.rootPath(rootId);
        realRoots.set(
          rootId,
          listed === null ? null : await realpath(listed).catch(() => null),
        );
      }
      return realRoots.get(rootId) ?? null;
    };
    const recoveredRoot = async (root: string) =>
      realpath(root).catch(() => root);
    let changed = false;
    for (const r of finished) {
      const root = await recoveredRoot(r.root);
      const e = await (async () => {
        for (const e of entries) {
          if (e.apiId !== r.apiId || !e.rootId || !e.relDir) continue;
          const real = await realRootOf(e.rootId);
          if (real === null || !samePath(real, root)) continue;
          const dir = await deps.resolveDir(e.songDir);
          if (dir && samePath(dir, r.songDir)) return e;
        }
        return null;
      })();
      if (!e) continue;
      const key = resultKey(e.rootId as string, e.relDir as string, e.apiId);
      if (logged.some((a) => a.key === key && a.writtenRevision === r.writtenRevision))
        continue;
      const stored = results.get(key);
      await appendApplied(deps.files.applied, {
        at: now().toISOString(),
        key,
        category: stored?.category ?? "content",
        auto: false,
        trashOpIds: r.trashOpIds,
        rootId: e.rootId as string,
        writtenRevision: r.writtenRevision,
        baselineBefore: r.baselineBefore,
        ...songFileField(r.songFile),
      });
      if (stored && stored.outcome !== "resolved") {
        await appendResult(deps.files.results, {
          ...stored,
          outcome: "resolved",
          checkedAt: now().toISOString(),
        });
        changed = true;
      }
    }
    if (changed) changedNow();
  };

  return {
    start,
    cancel,
    isRunning: (): boolean => active !== null,
    /** The run or a manual batch is writing song files. */
    isBusy: (): boolean => active !== null || batches > 0,
    list,
    applied,
    detail,
    apply,
    keepLocal,
    undo,
    logRecovered,
    shutdown,
  };
};

const samePath = (a: string, b: string): boolean =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
