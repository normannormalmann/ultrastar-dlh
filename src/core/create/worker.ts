// src/core/create/worker.ts
// Long-lived sidecar worker client: one process, many jobs, warm models.
// The idle shutdown gives the GPU memory back when nobody creates songs
// for a while. Line demux mirrors runPipeline's marker protocol; job
// boundaries come from the @@READY and @@JOB lines the worker emits.
import { spawn, type ChildProcess } from "node:child_process";
import { resolvePythonBin } from "./environment.ts";
import {
  baueDetail,
  FEHLER_ABBILDUNG,
  type PipelineError,
} from "./pipeline.ts";
import { killProcessTree } from "./processTree.ts";

/** Song-creation job (serialized without `kind`, as the worker expects). */
export type PipelineJob = {
  id: string;
  audioPath: string;
  lyricsPath: string;
  language: string;
  outPath: string;
  bpm?: number;
  syncedLyricsPath?: string;
  workDir?: string;
  device?: "auto" | "cuda" | "cpu";
};

/** Vocals/instrumental OGG stem export for an existing song. */
export type StemsJob = {
  kind: "stems";
  id: string;
  audioPath: string;
  outDir: string;
  vocalsName: string;
  instrumentalName: string;
  /** Never set; lets callers read the song-job fields off the union. */
  lyricsPath?: never;
  syncedLyricsPath?: never;
  workDir?: string;
  device?: "auto" | "cuda" | "cpu";
};

export type WorkerJob = PipelineJob | StemsJob;

export type WorkerOptions = {
  pythonBin?: string;
  managedEnvDir?: string;
  /** Shut the worker down after this much idle time (default 5 minutes). */
  idleMs?: number;
  /**
   * Backstop for a job that never ends: if the worker says nothing at all
   * for this long while a job runs, give up on it (default 10 minutes).
   * Any output resets it, so a slow stage does not trip the wire - only a
   * genuinely mute worker does. Without this a job whose @@JOB line never
   * arrives (a garbled request line answers with @@ERROR only) would leave
   * the promise pending forever.
   */
  jobIdleMs?: number;
  readyTimeoutMs?: number;
  spawnFn?: typeof spawn;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

type RunningJob = {
  id: string;
  resolve: () => void;
  reject: (fehler: PipelineError) => void;
  onProgress?: (stage: string, percent: number) => void;
  /** Last @@ERROR seen for this job; @@JOB ok:false reports it. */
  lastError: PipelineError | null;
};

const READY = "@@READY";
const PROGRESS_PREFIX = "@@PROGRESS ";
const ERROR_PREFIX = "@@ERROR ";
const JOB_PREFIX = "@@JOB ";
const SHUTDOWN_GRACE_MS = 5_000;
const JOB_IDLE_MS = 600_000;

export class SidecarWorker {
  private child: ChildProcess | null = null;
  private ready: Promise<void> | null = null;
  private rejectReady: ((error: PipelineError) => void) | null = null;
  private submitting = false;
  private current: RunningJob | null = null;
  private idleTimer: unknown = null;
  private jobTimer: unknown = null;
  private stderrTail = "";

  constructor(private readonly opts: WorkerOptions = {}) {}

  isAlive(): boolean {
    return this.child !== null;
  }

  async submitJob(
    job: WorkerJob,
    onProgress?: (stage: string, percent: number) => void,
  ): Promise<void> {
    if (this.current || this.submitting) {
      throw {
        kind: "PipelineFailed",
        detail: "Es laeuft bereits ein Auftrag.",
      } satisfies PipelineError;
    }
    this.submitting = true;
    this.stopIdleTimer();
    try {
      await this.startIfNeeded();
    } finally {
      this.submitting = false;
    }
    if (!this.child) throw { kind: "Cancelled" } satisfies PipelineError;
    return new Promise<void>((resolve, reject) => {
      this.current = {
        id: job.id,
        resolve,
        reject,
        onProgress,
        lastError: null,
      };
      // undefined fields drop out of the JSON, which worker.py tolerates
      // (it falls back to its defaults for a missing workDir/device).
      const zeile = JSON.stringify(
        "kind" in job
          ? {
              id: job.id,
              kind: job.kind,
              audio: job.audioPath,
              outDir: job.outDir,
              vocalsName: job.vocalsName,
              instrumentalName: job.instrumentalName,
              workDir: job.workDir,
              device: job.device,
            }
          : {
              id: job.id,
              audio: job.audioPath,
              lyricsFile: job.lyricsPath,
              language: job.language,
              out: job.outPath,
              bpm: job.bpm,
              device: job.device,
              workDir: job.workDir,
              syncedLyrics: job.syncedLyricsPath,
            },
      );
      this.child?.stdin?.write(`${zeile}\n`);
      this.armJobTimer();
    }).finally(() => {
      this.current = null;
      this.stopJobTimer();
      this.startIdleTimer();
    });
  }

  /**
   * Abort the running job. Mid-demucs there is nothing finer than killing
   * the tree, so the next job pays one cold start. The process is marked
   * dead first so the exit handler does not report the job twice.
   */
  cancelCurrentJob(): void {
    const child = this.child;
    if (!child) return;
    const running = this.current;
    this.rejectReady?.({ kind: "Cancelled" });
    this.rejectReady = null;
    this.child = null;
    this.ready = null;
    this.current = null;
    this.stopIdleTimer();
    this.stopJobTimer();
    killProcessTree(child);
    running?.reject({ kind: "Cancelled" });
  }

  async shutdown(): Promise<void> {
    this.stopIdleTimer();
    const child = this.child;
    if (!child) return;
    this.rejectReady?.({ kind: "Cancelled" });
    this.rejectReady = null;
    this.current?.reject({ kind: "Cancelled" });
    this.current = null;
    this.child = null;
    this.ready = null;
    const closed = new Promise<void>((resolve) => {
      child.once("close", () => resolve());
    });
    child.stdin?.end();
    // Grace period, then hard kill - a worker stuck in native code would
    // otherwise hold gigabytes of VRAM forever.
    const frist = setTimeout(() => killProcessTree(child), SHUTDOWN_GRACE_MS);
    await closed;
    clearTimeout(frist);
  }

  private async startIfNeeded(): Promise<void> {
    if (this.child && this.ready) {
      await this.ready;
      return;
    }
    const bin = resolvePythonBin(this.opts.pythonBin, this.opts.managedEnvDir);
    // A .ts stand-in worker runs through bun, real Python as a module.
    const [befehl, vorArgs] = bin.endsWith(".ts")
      ? (["bun", [bin]] as const)
      : ([bin, ["-m", "ultrastar_pipeline", "--worker"]] as const);
    const spawnFn = this.opts.spawnFn ?? spawn;
    const child = spawnFn(befehl, [...vorArgs], {
      stdio: ["pipe", "pipe", "pipe"],
      // POSIX only: makes the child a group leader so process.kill(-pid)
      // hits the whole tree. On Windows taskkill /t does that instead.
      detached: process.platform !== "win32",
    });
    this.child = child;
    this.stderrTail = "";

    let becameReady!: () => void;
    let readyFailed!: (fehler: PipelineError) => void;
    this.ready = new Promise<void>((resolve, reject) => {
      becameReady = resolve;
      readyFailed = reject;
      this.rejectReady = reject;
    });
    const readyFrist = setTimeout(() => {
      readyFailed({
        kind: "PipelineFailed",
        detail: "Worker meldet sich nicht (READY-Timeout).",
      });
      this.cancelCurrentJob();
    }, this.opts.readyTimeoutMs ?? 120_000);

    let rest = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (stueck: string) => {
      this.armJobTimer();
      rest += stueck;
      const zeilen = rest.split("\n");
      rest = zeilen.pop() ?? "";
      for (const zeile of zeilen) this.handleLine(zeile.trimEnd(), becameReady);
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (s: string) => {
      // Torch and demucs write their progress bars here, so this is the
      // liveness signal during the long, quiet stages.
      this.armJobTimer();
      this.stderrTail = (this.stderrTail + s).slice(-500);
    });
    child.on("error", (fehler: Error) => {
      readyFailed({ kind: "PipelineFailed", detail: fehler.message });
    });
    child.on("close", (code) => {
      readyFailed({
        kind: "PipelineFailed",
        detail: `Worker exited before READY (${code})`,
      });
      if (this.child !== child) return; // already replaced or cancelled
      this.child = null;
      this.ready = null;
      const running = this.current;
      this.current = null;
      running?.reject({
        kind: "PipelineFailed",
        detail:
          `Worker beendet (Exit ${code ?? "?"}). ${this.stderrTail}`.trim(),
      });
    });

    try {
      await this.ready;
    } finally {
      clearTimeout(readyFrist);
      if (this.child === child) this.rejectReady = null;
    }
  }

  private handleLine(zeile: string, becameReady: () => void): void {
    if (zeile === READY) {
      becameReady();
      return;
    }
    if (zeile.startsWith(PROGRESS_PREFIX)) {
      try {
        const p = JSON.parse(zeile.slice(PROGRESS_PREFIX.length));
        this.current?.onProgress?.(String(p.stage), Number(p.percent));
      } catch {
        // A garbled progress line is no reason to abort.
      }
      return;
    }
    if (zeile.startsWith(ERROR_PREFIX)) {
      try {
        const fehler = JSON.parse(zeile.slice(ERROR_PREFIX.length));
        if (this.current) {
          this.current.lastError = {
            kind: FEHLER_ABBILDUNG[fehler.kind] ?? "PipelineFailed",
            detail: baueDetail(fehler),
          };
        }
      } catch {
        // See above.
      }
      return;
    }
    if (zeile.startsWith(JOB_PREFIX)) {
      try {
        const ende = JSON.parse(zeile.slice(JOB_PREFIX.length));
        const running = this.current;
        if (!running || ende.id !== running.id) return;
        if (ende.ok) {
          running.resolve();
        } else {
          running.reject(
            running.lastError ?? {
              kind: "PipelineFailed",
              detail: "Auftrag fehlgeschlagen ohne Fehlermeldung.",
            },
          );
        }
      } catch {
        // See above.
      }
    }
    // Anything else is torch/demucs log noise - same policy as runPipeline.
  }

  /** (Re)start the mute-worker watchdog - only while a job is running. */
  private armJobTimer(): void {
    if (!this.current) return;
    this.stopJobTimer();
    const setTimer = this.opts.setTimer ?? setTimeout;
    const frist = this.opts.jobIdleMs ?? JOB_IDLE_MS;
    this.jobTimer = setTimer(() => this.onJobStalled(frist), frist);
  }

  private stopJobTimer(): void {
    if (this.jobTimer === null) return;
    const clearTimer =
      this.opts.clearTimer ??
      ((t: unknown) => clearTimeout(t as Parameters<typeof clearTimeout>[0]));
    clearTimer(this.jobTimer);
    this.jobTimer = null;
  }

  /**
   * The worker went mute mid-job. It cannot be trusted to finish, so the
   * process goes and the job fails - the queue's crash brake takes it from
   * there rather than the job hanging forever.
   */
  private onJobStalled(frist: number): void {
    const running = this.current;
    if (!running) return;
    const child = this.child;
    this.child = null;
    this.ready = null;
    this.current = null;
    this.stopJobTimer();
    if (child) killProcessTree(child);
    running.reject({
      kind: "PipelineFailed",
      detail: `Worker meldet sich seit ${Math.round(frist / 60_000)} min nicht - Auftrag abgebrochen.`,
    });
  }

  private startIdleTimer(): void {
    this.stopIdleTimer();
    if (!this.child) return;
    const setTimer = this.opts.setTimer ?? setTimeout;
    this.idleTimer = setTimer(() => {
      void this.shutdown();
    }, this.opts.idleMs ?? 300_000);
  }

  private stopIdleTimer(): void {
    if (this.idleTimer === null) return;
    const clearTimer =
      this.opts.clearTimer ??
      ((t: unknown) => clearTimeout(t as Parameters<typeof clearTimeout>[0]));
    clearTimer(this.idleTimer);
    this.idleTimer = null;
  }
}
