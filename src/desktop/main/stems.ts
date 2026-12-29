// src/desktop/main/stems.ts
// The library stem run over IPC: every UltraStar song gets an OGG vocals and
// instrumental track. Electron-free like creations.ts - the wired instance
// lives in ipc.ts, where electron imports belong.
//
// Worker: the run has its own SidecarWorker instead of sharing the creation
// queue's. creations.ts owns its worker privately and kills it on cancel or
// replaces it after a crash; a shared process would let a stems cancel kill a
// creation job (and vice versa) and would tie both crash brakes together.
// The cost is a cold Demucs load per run, not per song: the worker stays warm
// for the whole run and is shut down at its end so it holds no VRAM.
//
// Scratch: Demucs writes a vocals and a float instrumental WAV per song
// (~125 MB together). A library run must not keep them, so it never uses the
// creation stage cache: it gets an app-owned scratch dir, and this module is
// the single owner of its cleanup - removed after every separation (done,
// failed or cancelled), at run start and on shutdown. Python cannot be the
// owner: a cancel kills its process before it could clean up.
import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { Effect } from "effect";
import type { EnvironmentState } from "../../core/create/environment.ts";
import {
  estimateBytes,
  planStemRun,
  readStemRunState,
  runStemGroups,
  type StemFailureReason,
  type StemPlanProgress,
  type StemRunState,
  type StemSeparator,
} from "../../core/library/stemRun.ts";
import { writeJson } from "../../core/storage/atomicFile.ts";
import { CodedError } from "../shared/appErrors.ts";
import type {
  EventChannel,
  EventPayloads,
  StemLastPlan,
  StemPlanSummary,
} from "../shared/ipcContract.ts";
import type { WorkerLike } from "./creations.ts";
import type { GpuLock } from "./gpuLock.ts";

/** A library scan reports per folder and per song: at most this often. */
const PLAN_PROGRESS_MS = 150;

/** Three dead workers in a row end the run instead of failing every song. */
const CRASH_LIMIT = 3;

export type StemsDeps = {
  /** The reachable library roots; every scan runs over all of them. */
  libraryRoots: () => string[];
  /** stemRun.json in app data. */
  stateFile: () => string;
  newWorker: () => WorkerLike;
  /**
   * App-owned scratch dir for the sidecar's WAVs (userData/stems-scratch).
   * Never the creation stage cache: it is deleted whole, rm -rf style.
   */
  scratchDir: () => string;
  environmentStatus: () => Promise<{ state: EnvironmentState }>;
  broadcast: <C extends EventChannel>(
    channel: C,
    payload: EventPayloads[C],
  ) => void;
  gpu: GpuLock;
};

/** The sidecar's error kinds, as the worker reports them, back to stem reasons. */
const REASONS: Record<string, StemFailureReason> = {
  DeviceError: "device_error",
  EnvMissing: "env_missing",
  AudioUnreadable: "audio_unreadable",
};

const reasonOf = (error: unknown): StemFailureReason => {
  const kind =
    typeof error === "object" && error !== null && "kind" in error
      ? (error as { kind: unknown }).kind
      : undefined;
  return (typeof kind === "string" && REASONS[kind]) || "pipeline_failed";
};

/**
 * The sidecar reports per-stage fractions (0..1). One song's bar runs
 * separate over 0..0.9 and encode over 0.9..1, so it never jumps back.
 */
const songPercent = (stage: string, percent: number): number => {
  if (stage === "separate") return percent * 0.9;
  if (stage === "encode") return 0.9 + percent * 0.1;
  return percent;
};

export const createStems = (deps: StemsDeps) => {
  let active: {
    controller: AbortController;
    done: Promise<void>;
  } | null = null;
  /** The last summary, so the view can show it without scanning again. */
  let remembered: StemLastPlan | null = null;
  /** Counts the forgets: a scan overtaken by one must not be remembered. */
  let generation = 0;
  let worker: WorkerLike | null = null;
  /** True only while the worker holds a separation - see cancel(). */
  let workerBusy = false;

  // Another GPU label is next: free Demucs from VRAM, but never mid-job. The
  // object stays, a later separation restarts its process.
  deps.gpu.onYield("stems", async () => {
    if (!workerBusy) await worker?.shutdown();
  });

  /**
   * Best effort: a file the dying worker still holds after a cancel stays
   * until the next clear (run end, next start or shutdown).
   */
  const clearScratch = async (): Promise<void> => {
    await rm(deps.scratchDir(), {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    }).catch(() => {});
  };

  /** A missing or unreadable state file means a fresh run, never an error. */
  const loadState = async (): Promise<StemRunState | null> => {
    try {
      const parsed: unknown = JSON.parse(
        await readFile(deps.stateFile(), "utf8"),
      );
      return readStemRunState(parsed);
    } catch {
      return null;
    }
  };

  const saveState = async (s: StemRunState): Promise<void> => {
    await mkdir(dirname(deps.stateFile()), { recursive: true });
    await writeJson(deps.stateFile(), s);
  };

  /**
   * Scans the library with progress events: throttled, except for a phase
   * change and the last count of a phase, and always ended with null.
   */
  const scan = async (state: StemRunState | null) => {
    let last = 0;
    let lastPhase = "";
    const report = (progress: StemPlanProgress) => {
      const now = Date.now();
      const complete = "total" in progress && progress.done === progress.total;
      if (progress.phase === lastPhase && !complete && now - last < PLAN_PROGRESS_MS)
        return;
      last = now;
      lastPhase = progress.phase;
      deps.broadcast("event:stemsPlanProgress", progress);
    };
    try {
      return await Effect.runPromise(
        planStemRun(deps.libraryRoots(), state, report),
      );
    } finally {
      deps.broadcast("event:stemsPlanProgress", null);
    }
  };

  /** After a run or a library reload the summary no longer describes the disk. */
  const forgetPlan = (): void => {
    remembered = null;
    generation += 1;
  };

  /** Read-only, so it is allowed while a run is active. */
  const plan = async (): Promise<StemPlanSummary> => {
    const startedAt = generation;
    const p = await scan(await loadState());
    const summary = {
      open: p.groups.reduce((n, g) => n + g.songs.length, 0),
      alreadyDone: p.alreadyDone,
      // One stem pair per group; a group that reuses a sibling's pair (or
      // adopts an orphan, which the plan cannot tell) writes nothing new,
      // so this is an upper bound.
      estimateBytes: estimateBytes(p.groups.filter((g) => !g.existing).length),
    };
    if (startedAt === generation)
      remembered = { plan: summary, at: new Date().toISOString() };
    return summary;
  };

  const run = async (controller: AbortController): Promise<void> => {
    const { signal } = controller;
    let crashes = 0;
    let jobNo = 0;
    let current = { index: 0, total: 0, artist: "", title: "" };
    const separateNow: StemSeparator = async (job, onProgress) => {
      if (signal.aborted) throw { kind: "Cancelled" };
      worker ??= deps.newWorker();
      const own = worker;
      workerBusy = true;
      try {
        await own.submitJob(
          {
            kind: "stems",
            id: `stems-${++jobNo}`,
            ...job,
            workDir: deps.scratchDir(),
          },
          onProgress,
        );
        crashes = 0;
      } catch (error) {
        if (!signal.aborted && !own.isAlive()) {
          if (worker === own) worker = null;
          crashes += 1;
          // Aborting before the rethrow keeps this song open rather than
          // failed: a broken worker says nothing about the song.
          if (crashes >= CRASH_LIMIT) {
            controller.abort();
            deps.broadcast("event:error", {
              context: "stems",
              code: "stemsCrashLimit",
              message: "stemsCrashLimit",
            });
          }
        }
        throw { kind: reasonOf(error) };
      } finally {
        workerBusy = false;
        await clearScratch();
      }
    };
    // Cancelled while another GPU job holds the lock: the call leaves the
    // queue at once and core keeps the song open.
    const separate: StemSeparator = (job, onProgress) =>
      deps.gpu.withGpu("stems", () => separateNow(job, onProgress), signal);

    await clearScratch();
    const p = await scan(await loadState());
    const final = await runStemGroups({
      groups: p.groups,
      state: p.state,
      separate,
      saveState,
      signal,
      onSong: (index, total, song) => {
        current = { index, total, artist: song.artist, title: song.title };
        deps.broadcast("event:stemsProgress", {
          ...current,
          stage: "start",
          percent: 0,
        });
      },
      onProgress: (stage, percent) =>
        deps.broadcast("event:stemsProgress", {
          ...current,
          stage,
          percent: songPercent(stage, percent),
        }),
    });
    if (signal.aborted) {
      // Kept for the resumed run; saved once more so a cancel before the
      // first group finished still leaves the scan skips on disk.
      await saveState(final);
    } else {
      await rm(deps.stateFile(), { force: true });
    }
    // Before the event, so nobody reacting to it still reads the old summary.
    forgetPlan();
    deps.broadcast("event:stemsFinished", {
      done: final.done.length,
      failed: final.failed,
    });
  };

  /**
   * Runs the whole library and resolves when the run has ended (finished or
   * cancelled). A second start while a run is active is ignored.
   */
  const start = async (): Promise<void> => {
    if (active) return;
    // Claimed before the first await, so a double click cannot start twice.
    const controller = new AbortController();
    let release!: () => void;
    active = {
      controller,
      done: new Promise<void>((r) => {
        release = r;
      }),
    };
    try {
      if ((await deps.environmentStatus()).state !== "ready")
        throw new CodedError("aiEnvNotReady");
      await run(controller).catch((error: unknown) => {
        forgetPlan();
        throw error;
      });
    } finally {
      deps.broadcast("event:stemsProgress", null);
      const idle = worker;
      worker = null;
      workerBusy = false;
      try {
        await idle?.shutdown();
        // After the shutdown: no python process holds a scratch file now.
        await clearScratch();
      } finally {
        // Only now: shutdown() promises no python process is left behind.
        active = null;
        release();
      }
    }
  };

  /** Immediate: aborts the run and kills the separation in flight. */
  const cancel = (): void => {
    if (!active) return;
    active.controller.abort();
    if (workerBusy) {
      const busy = worker;
      worker = null;
      busy?.cancelCurrentJob();
    }
  };

  /** App exit: no orphaned python process, state file kept for next time. */
  const shutdown = async (): Promise<void> => {
    const done = active?.done;
    cancel();
    await done;
    await clearScratch();
  };

  return {
    plan,
    lastPlan: (): StemLastPlan | null => remembered,
    forgetPlan,
    start,
    cancel,
    shutdown,
    isRunning: () => active !== null,
  };
};
