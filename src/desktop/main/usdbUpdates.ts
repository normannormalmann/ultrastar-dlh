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
// between two request starts. HTTP 429/503 (by status, rateLimitOf) pauses
// all of them for a minute, or as long as Retry-After asks, and doubles the
// interval; every successful request halves it again, down to the base.
// Run requests retry after the pause; interactive ones (search, preview,
// manual apply / keep / detail) fail at once, also when they come while a
// pause is set, with "usdbPause" and the minutes left, so the UI says how
// long to wait instead of hanging.

import { randomUUID } from "node:crypto";
import { readFile, realpath, rm } from "node:fs/promises";
import { rateLimitOf } from "../../core/api/usdb/httpError.ts";
import type { ParsedLyrics } from "../../core/api/usdb/lyrics.ts";
import type { YoutubeLink } from "../../core/api/usdb/youtube.ts";
import { decodeSongBytes, openSongFile } from "../../core/edit/songFile.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import {
  type ApplyRequest,
  type ApplyResult,
  type RecoveredEntry,
  restoreUsdbBaseline,
  undoUsdbApply,
} from "../../core/library/usdbApply.ts";
import {
  classifyUsdbUpdate,
  type UsdbClassification,
  type UsdbFact,
} from "../../core/library/usdbClassify.ts";
import { needsMediaReload } from "../../core/library/usdbMediaReload.ts";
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
import { openAppliedEntries } from "../../core/library/usdbKeys.ts";
import {
  readBaseline,
  remoteRevision,
  remoteTextOf,
  revisionOf,
  writeBaselineIfUnchanged,
} from "../../core/library/usdbUpdates.ts";
import { removeVideoGapShift } from "../../core/library/videoGapShift.ts";
import { writeJson } from "../../core/storage/atomicFile.ts";
import { samePath } from "../../core/storage/fsUtil.ts";
import { locateSongDir } from "../../core/storage/paths.ts";
import {
  type AppErrorCode,
  CodedError,
  errorCodeOf,
  errorDetailOf,
} from "../shared/appErrors.ts";
import { createCoalescer, systemTimers } from "../shared/coalescer.ts";
import type {
  EventChannel,
  EventPayloads,
  UsdbBatchResult,
  UsdbResultList,
  UsdbResumableRun,
  UsdbResultRow,
  UsdbUpdatesProgress,
} from "../shared/ipcContract.ts";
import { throttleProgress } from "./progressThrottle.ts";

/**
 * checkedAt of a result whose update was undone: due for the next check at
 * once, and listed as open until then.
 */
const UNDONE_AT = new Date(0).toISOString();

/** Least time between the starts of two USDB requests. */
const REQUEST_INTERVAL_MS = 1000;
/** Wait after HTTP 429/503 before the same request goes out again. */
const RATE_LIMIT_PAUSE_MS = 60_000;
/** A Retry-After longer than this is capped (a broken header must not stall the app). */
const MAX_RETRY_AFTER_MS = 15 * 60_000;
/** The interval doubles after every 429/503, up to this; each success halves it. */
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
  /** Ties the position file to this key list. */
  id: string;
  scope: "all" | string[];
  recheck: boolean;
  keys: UsdbResultKey[];
  position: number;
};

/** files.run: written once when a run starts. */
type RunFile = Omit<RunState, "position">;

/** files.runPosition: rewritten after every song. */
type RunPosition = { id: string; position: number };

/** The run was cancelled while waiting for its turn. */
class Cancelled extends Error {}

/** What one lyrics request of the run brought. */
type Fetched =
  | { kind: "found"; remote: NonNullable<ParsedLyrics> }
  | { kind: "notFound" }
  | { kind: "failed"; error: unknown }
  | { kind: "cancelled" };

/** A library entry with a root assignment: it can carry a result. */
type PlacedEntry = ResolvedEntry & { rootId: string; relDir: string };

const isPlaced = (e: ResolvedEntry): e is PlacedEntry =>
  Boolean(e.rootId && e.relDir);

const isPosition = (p: unknown, keys: unknown[]): p is number =>
  typeof p === "number" && Number.isInteger(p) && p >= 0 && p <= keys.length;

const isRunFile = (v: unknown): v is RunFile => {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Partial<RunFile>;
  return (
    typeof s.id === "string" &&
    (s.scope === "all" ||
      (Array.isArray(s.scope) && s.scope.every((d) => typeof d === "string"))) &&
    typeof s.recheck === "boolean" &&
    Array.isArray(s.keys) &&
    s.keys.every((k) => typeof k === "string")
  );
};

const sameScope = (a: RunState["scope"], b: RunState["scope"]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * A failure as a batch row's code. The USDB pause keeps its minutes:
 * "usdbPause|3" (codeText in the renderer reads it).
 */
const codeOf = (error: unknown): string => {
  const code = errorCodeOf(error) ?? "usdbSongFailed";
  const detail = code === "usdbPause" ? errorDetailOf(error) : null;
  return detail ? `${code}|${detail}` : code;
};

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

  /** An interactive request while USDB asked for a pause: the minutes left, rounded up. */
  const pauseError = (): CodedError =>
    new CodedError(
      "usdbPause",
      String(Math.max(1, Math.ceil((holdUntil - nowMs()) / 60_000))),
    );

  /**
   * Runs `request` in its slot on the shared clock. A 429/503 sets the
   * pause for everyone; with `retry` the same request goes out again after
   * it. Without `retry` (interactive) a 429/503, or a pause already set,
   * fails at once with "usdbPause".
   */
  const throttled = async <T>(
    request: () => Promise<T>,
    signal?: AbortSignal,
    retry = true,
  ): Promise<T> => {
    for (;;) {
      const mine = turn.then(async () => {
        if (!retry && holdUntil > nowMs()) throw pauseError();
        const wait = Math.max(lastStart + interval, holdUntil) - nowMs();
        if (wait > 0) await pause(wait, signal);
        if (signal?.aborted) throw new Cancelled();
        // A 429 during the wait set a pause: an interactive request stays home.
        if (!retry && holdUntil > nowMs()) throw pauseError();
        lastStart = nowMs();
      });
      turn = mine.catch(() => {});
      await mine;
      try {
        const result = await request();
        interval = Math.max(REQUEST_INTERVAL_MS, interval / 2);
        return result;
      } catch (error) {
        // By HTTP status only (rateLimitOf); Retry-After, if sent, sets the pause.
        const limited = rateLimitOf(error);
        if (!limited) throw error;
        const pauseMs = Math.min(
          Math.max(limited.retryAfterMs ?? RATE_LIMIT_PAUSE_MS, REQUEST_INTERVAL_MS),
          MAX_RETRY_AFTER_MS,
        );
        holdUntil = nowMs() + pauseMs;
        interval = Math.min(interval * 2, MAX_INTERVAL_MS);
        if (!retry) throw pauseError();
      }
    }
  };

  // --- shared helpers -------------------------------------------------------

  const changedNow = () => deps.broadcast("event:usdbUpdatesChanged", null);
  /** At most one list-changed event per interval; the last one always goes. */
  const changed = createCoalescer(changedNow, EVENT_INTERVAL_MS, systemTimers);

  /** Library entries that can carry a result, by result key. */
  const entriesByKey = (): Map<UsdbResultKey, PlacedEntry> => {
    const map = new Map<UsdbResultKey, PlacedEntry>();
    for (const e of deps.entries())
      if (e.apiId > 0 && isPlaced(e))
        map.set(resultKey(e.rootId, e.relDir, e.apiId), e);
    return map;
  };

  const resultBase = (key: UsdbResultKey, e: PlacedEntry) => ({
    key,
    rootId: e.rootId,
    relDir: e.relDir,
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
  const placeOf = async (
    e: ResolvedEntry,
  ): Promise<{ root: string; songDir: string } | null> => {
    const listed = e.rootId ? deps.rootPath(e.rootId) : null;
    if (!listed || !e.relDir) return null;
    const songDir = await deps.resolveDir(e.songDir);
    return songDir ? locateSongDir([listed], songDir) : null;
  };

  /** placeOf for an entry the last library load found in place. */
  const locate = (e: ResolvedEntry) =>
    e.missing || e.offline ? Promise.resolve(null) : placeOf(e);

  const isEditorOpen = (e: ResolvedEntry, songDir: string): boolean =>
    deps.editorOpen(e.songDir) || deps.editorOpen(songDir);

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
    // detail) classifies first, so these checks guard them all: the song
    // file must be unambiguous and inside the folder, the baseline no link.
    const songFile = await openSongFile(songDir);
    if (songFile.kind !== "ok") throw new CodedError("usdbSongUnavailable");
    const bytes = await readFile(songFile.path);
    const localText = decodeSongBytes(bytes).text;
    const baseText = await readBaseline(songDir, apiId);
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
      throw new CodedError("usdbRemoteUnreadable");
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
    e: PlacedEntry,
    where: { root: string; songDir: string },
    checked: Checked,
    cookie: string,
    auto: boolean,
    reloadMedia: boolean,
    signal?: AbortSignal,
  ): Promise<void> => {
    if (checked.classification.category === "gridOnly") {
      await storeBaseline(e, where.songDir, checked);
      return;
    }
    let media: ApplyRequest["media"];
    if (reloadMedia && needsMediaReload(checked.classification)) {
      // Only the run retries a 429/503; a manual apply fails and can be repeated.
      const links = await throttled(
        () => deps.fetchLinks(e.apiId, cookie),
        signal,
        auto,
      );
      const first = links[0];
      if (!first) throw new CodedError("usdbNoVideoLink");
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
      await appendApplied(
        deps.files.applied,
        appliedRecord(key, e, checked.classification.category, auto, {
          ...result,
          songFile: checked.songFile,
        }),
      );
    const change = entryChangeOf(checked.classification);
    if (change) await deps.onEntryChanged(e.songDir, change);
  };

  /**
   * Stores USDB's version as the baseline while the song file is still the
   * checked revision; `usdbLocalChanged` if it changed meanwhile.
   */
  const storeBaseline = async (
    e: PlacedEntry,
    songDir: string,
    checked: Checked,
  ): Promise<void> => {
    const stored = await writeBaselineIfUnchanged(
      songDir,
      e.apiId,
      checked.remote,
      checked.localRevision,
      checked.songFile,
    );
    if (!stored) throw new CodedError("usdbLocalChanged");
  };

  /**
   * Nothing for the user to decide: identical, or gridOnly (the file stays
   * on its grid, only USDB's version becomes the baseline), whatever the
   * auto-apply setting says.
   */
  const settlesByBaseline = (c: UsdbClassification): boolean =>
    c.category === "identical" || c.category === "gridOnly";

  /** Such a song is settled once its baseline is stored; false if that failed. */
  const settleIdentical = (
    e: PlacedEntry,
    songDir: string,
    checked: Checked,
  ): Promise<boolean> =>
    storeBaseline(e, songDir, checked).then(
      () => true,
      () => false,
    );

  /** The applied-log line of an update that is in place. */
  const appliedRecord = (
    key: UsdbResultKey,
    e: PlacedEntry,
    category: UsdbAppliedEntry["category"],
    auto: boolean,
    written: Pick<
      UsdbAppliedEntry,
      "trashOpIds" | "writtenRevision" | "baselineBefore" | "songFile"
    >,
  ): UsdbAppliedEntry => ({
    at: now().toISOString(),
    key,
    category,
    auto,
    trashOpIds: written.trashOpIds,
    rootId: e.rootId,
    writtenRevision: written.writtenRevision,
    baselineBefore: written.baselineBefore,
    songFile: written.songFile,
  });

  /**
   * What each side changed since the baseline, for a song edited on both:
   * the panel says "you changed ..., USDB changed ...". The same comparison
   * as the check, run from the baseline to either side; undefined without a
   * readable baseline.
   */
  const sidesOf = (checked: Checked): UsdbResult["sides"] => {
    const baseText = checked.baseText;
    if (checked.classification.category !== "localEdited" || baseText === undefined)
      return undefined;
    try {
      const facts = (text: string) =>
        classifyUsdbUpdate({ localText: baseText, remoteText: text }).facts;
      const local = facts(removeVideoGapShift(checked.localText).text);
      const remote = facts(remoteTextOf(checked.remote));
      // An unreadable baseline is no side of its own.
      if ([...local, ...remote].some((f) => f.code === "localUnreadable"))
        return undefined;
      return { local, remote };
    } catch {
      return undefined;
    }
  };

  /** The result row a classification turns into. */
  const classifiedResult = (
    key: UsdbResultKey,
    e: PlacedEntry,
    checked: Checked,
    outcome: UsdbResult["outcome"],
    errorCode?: string,
  ): UsdbResult => {
    const sides = sidesOf(checked);
    return {
      ...resultBase(key, e),
      outcome,
      category: checked.classification.category,
      unambiguous: checked.classification.unambiguous,
      facts: checked.classification.facts,
      ...(sides ? { sides } : {}),
      localRevision: checked.localRevision,
      remoteRevision: checked.remoteRevision,
      ...(errorCode ? { errorCode } : {}),
    };
  };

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
    } satisfies RunPosition);

  /** Starts a new run on disk: the old position goes before the new keys arrive. */
  const saveNewRun = async (state: RunState): Promise<void> => {
    await rm(deps.files.runPosition, { force: true });
    const { position: _position, ...run } = state;
    await writeJson(deps.files.run, run satisfies RunFile);
    await savePosition(state);
  };

  /** One lyrics request of the run, never thrown. */
  const fetchRemote = async (
    apiId: number,
    cookie: string,
    signal: AbortSignal,
  ): Promise<Fetched> => {
    try {
      const remote = await throttled(() => deps.fetchLyrics(apiId, cookie), signal);
      return remote === null ? { kind: "notFound" } : { kind: "found", remote };
    } catch (error) {
      return error instanceof Cancelled ? { kind: "cancelled" } : { kind: "failed", error };
    }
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
    if (!resumed) await saveNewRun(state);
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
      changed.request();
    };

    /** An error row, unless the song already has a classified or resolved result. */
    const recordError = async (key: UsdbResultKey, e: PlacedEntry, errorCode: string) => {
      const old = results.get(key);
      if (!old || old.outcome === "error")
        await record({ ...resultBase(key, e), outcome: "error", errorCode });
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
        const fetched = await fetchRemote(e.apiId, cookie, signal);
        if (fetched.kind === "cancelled") break;
        if (fetched.kind === "failed") {
          // A song checked before keeps that result: a request that did not
          // get through says nothing new about it.
          await recordError(key, e, codeOf(fetched.error));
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
        } else if (fetched.kind === "notFound") {
          failures = 0;
          // Likewise: "not found" may be a lost login, found out only below.
          await recordError(key, e, "usdbNoSong");
          progress.errors += 1;
          if (notFound === 0) streakStart = state.position;
          notFound += 1;
          if (notFound >= NOT_FOUND_LIMIT) {
            // No song known to exist: a lost login is the likelier cause,
            // and going on would fetch the whole library for nothing. A
            // failed probe is inconclusive: the run goes on.
            const known: Fetched =
              probe === null ? { kind: "notFound" } : await fetchRemote(probe, cookie, signal);
            if (known.kind === "cancelled") break;
            if (known.kind === "notFound") {
              loginLost = true;
              // The not-found songs are checked again when the run resumes.
              state.position = streakStart;
              break;
            }
            notFound = 0;
          }
        } else {
          failures = 0;
          notFound = 0;
          await checkOne(key, e, where, fetched.remote, cookie, req.autoApply, signal, record, progress);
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
    e: PlacedEntry,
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
    if (settlesByBaseline(c)) {
      if (await settleIdentical(e, where.songDir, checked)) await record(classifiedResult(key, e, checked, "resolved"));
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
      changed.cancel();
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

  /**
   * The open results, and how many library songs are current (resolved).
   * An undone update is open again: its stored classification lists it
   * where it was until the next check looks at it.
   */
  const list = async (): Promise<UsdbResultList> => {
    const byKey = entriesByKey();
    const rows: UsdbResultRow[] = [];
    let current = 0;
    for (const r of (await loadResults(deps.files.results)).values()) {
      const e = byKey.get(r.key);
      const undone = r.outcome === "resolved" && r.checkedAt === UNDONE_AT;
      if (r.outcome === "resolved" && !undone) {
        if (e) current += 1;
        continue;
      }
      const row: UsdbResult = undone ? { ...r, outcome: "classified" } : r;
      rows.push(e ? { ...row, songDir: e.songDir } : row);
    }
    return { rows, current, resumable: await resumableRun() };
  };

  /** A finished run leaves no files, so a saved one was stopped early. */
  const resumableRun = async (): Promise<UsdbResumableRun | null> => {
    if (active) return null;
    const saved = await loadRunState();
    if (!saved || saved.position >= saved.keys.length) return null;
    return {
      request: { scope: saved.scope, recheck: saved.recheck },
      done: saved.position,
      total: saved.keys.length,
    };
  };

  const applied = (): Promise<UsdbAppliedEntry[]> =>
    loadApplied(deps.files.applied);

  type Prepared = {
    e: PlacedEntry;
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
    byKey: Map<UsdbResultKey, PlacedEntry>,
  ): Promise<Prepared> => {
    const e = byKey.get(key);
    const where = e ? await locate(e) : null;
    if (!e || !where) throw new CodedError("usdbSongUnavailable");
    const cookie = deps.cookie();
    if (!cookie) throw new CodedError("usdbLoginRequired");
    // Manual action: a 429/503 sets the pause and fails the row, no retry.
    const remote = await throttled(
      () => deps.fetchLyrics(e.apiId, cookie),
      undefined,
      false,
    );
    if (!remote) throw new CodedError("usdbNoSong");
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
      byKey: Map<UsdbResultKey, PlacedEntry>,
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
    if (settlesByBaseline(p.checked.classification)) {
      // As in the run: a baseline that could not be stored is an error row,
      // never an update to decide on.
      const stored = await settleIdentical(p.e, p.where.songDir, p.checked);
      await appendResult(
        deps.files.results,
        stored
          ? classifiedResult(key, p.e, p.checked, "resolved")
          : classifiedResult(key, p.e, p.checked, "error", "usdbLocalChanged"),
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
      if (isEditorOpen(p.e, p.where.songDir)) throw new CodedError("editorOpen");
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
      await storeBaseline(p.e, p.where.songDir, p.checked);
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
    const open = openAppliedEntries(await loadApplied(deps.files.applied)).filter(
      (a) => target === "all" || a.key === target,
    );
    const results = await loadResults(deps.files.results);
    const byKey = entriesByKey();
    const out: UsdbBatchResult = { done: 0, reclassified: 0, failed: [] };
    for (const a of open.reverse()) {
      try {
        const e = byKey.get(a.key);
        const where = e ? await locate(e) : null;
        if (!e || !where) throw new CodedError("usdbSongUnavailable");
        if (isEditorOpen(e, where.songDir)) throw new CodedError("editorOpen");
        const outcome = await (deps.undo ?? undoUsdbApply)(where.root, where.songDir, a);
        if (outcome === "changedSince")
          throw new CodedError("usdbUndoChangedSince");
        await markUndone(a, results.get(a.key), e);
        out.done += 1;
      } catch (error) {
        out.failed.push({ key: a.key, code: codeOf(error) });
      }
    }
    if (out.done > 0) changedNow();
    return out;
  };

  /**
   * The bookkeeping of an undone apply: the applied entry is closed, the
   * result row dated back (listed as open, due for the next check) and the
   * library entry `e`, if given, gets its ARTIST/TITLE back.
   */
  const markUndone = async (
    a: UsdbAppliedEntry,
    r: UsdbResult | undefined,
    e: PlacedEntry | undefined,
  ): Promise<void> => {
    await appendApplied(deps.files.applied, {
      ...a,
      undoneAt: now().toISOString(),
    });
    if (r)
      await appendResult(deps.files.results, {
        ...r,
        checkedAt: UNDONE_AT,
      });
    const revert = r?.facts && e ? entryRevertOf(r.facts, e) : null;
    if (revert && e) await deps.onEntryChanged(e.songDir, revert);
  };

  /**
   * The open apply a trash operation belongs to (its result key and every
   * op it put into the trash), or null: restoring such an op from the trash
   * is that apply's undo (trashIpc.ts).
   */
  const appliedOfTrashOp = async (
    rootId: string,
    opId: string,
  ): Promise<{ key: UsdbResultKey; opIds: string[] } | null> => {
    const a = openAppliedEntries(await loadApplied(deps.files.applied)).find(
      (x) => x.rootId === rootId && x.trashOpIds.includes(opId),
    );
    return a ? { key: a.key, opIds: [...a.trashOpIds] } : null;
  };

  /**
   * The trash put files of an open apply back by plain restore (the undo
   * could not run, e.g. the song file was gone): the apply counts as
   * undone. With its old song file back (`textBack`) the baseline and the
   * library entry's ARTIST/TITLE return to their state before the apply as
   * well, so the next check offers the update again. Without it the song
   * file keeps the new text, and baseline and entry stay with it.
   */
  const settleRestored = async (
    key: UsdbResultKey,
    textBack: boolean,
  ): Promise<void> => {
    const a = openAppliedEntries(await loadApplied(deps.files.applied)).find(
      (x) => x.key === key,
    );
    if (!a) return;
    const e = entriesByKey().get(key);
    if (textBack && e) {
      const where = await locate(e);
      if (where) await restoreUsdbBaseline(where.songDir, a.baselineBefore);
    }
    await markUndone(
      a,
      (await loadResults(deps.files.results)).get(key),
      textBack ? e : undefined,
    );
    changedNow();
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
    const entries = deps.entries().filter(isPlaced);
    /**
     * The library entry recoverJournal's paths belong to. placeOf gives real
     * paths; both of r's are resolved too, so the match never hinges on the
     * caller having passed real ones (a short name or junction would differ).
     */
    const entryOf = async (r: RecoveredEntry) => {
      const real = (p: string) => realpath(p).catch(() => p);
      const [root, songDir] = await Promise.all([real(r.root), real(r.songDir)]);
      for (const e of entries) {
        if (e.apiId !== r.apiId) continue;
        const where = await placeOf(e);
        if (where && samePath(where.root, root) && samePath(where.songDir, songDir))
          return e;
      }
      return null;
    };
    let changed = false;
    for (const r of finished) {
      const e = await entryOf(r);
      if (!e) continue;
      const key = resultKey(e.rootId, e.relDir, e.apiId);
      if (logged.some((a) => a.key === key && a.writtenRevision === r.writtenRevision))
        continue;
      const stored = results.get(key);
      await appendApplied(
        deps.files.applied,
        appliedRecord(key, e, stored?.category ?? "content", false, r),
      );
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
    /**
     * Any other USDB request (search, the detail page of a preview) on the
     * same clock: browsing and a background run together stay within the
     * rate. The queue is first come, first served and the run has at most
     * one request waiting, so a search waits at most two intervals (the
     * run's slot and its own). A 429/503 is not retried here: it sets the
     * shared pause and rejects, as does every request while it lasts.
     */
    request: <T>(send: () => Promise<T>): Promise<T> =>
      throttled(send, undefined, false),
    list,
    applied,
    detail,
    apply,
    keepLocal,
    undo,
    appliedOfTrashOp,
    settleRestored,
    logRecovered,
    shutdown,
  };
};
