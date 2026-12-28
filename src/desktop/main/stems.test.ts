import { afterAll, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkerJob } from "../../core/create/worker.ts";
import { createGpuLock } from "./gpuLock.ts";
import { createStems, type StemsDeps } from "./stems.ts";

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

const body = "#BPM:120\n#GAP:0\n: 0 4 5 la\nE\n";

/** A library with one folder per name, each with song.txt + x.mp3. */
const library = async (names: string[]) => {
  // The long form: Windows CI hands out an 8.3 temp path (RUNNER~1) while
  // the run reports the resolved one.
  const base = await realpath(await mkdtemp(join(tmpdir(), "ultrastar-stems-")));
  roots.push(base);
  const root = join(base, "lib");
  for (const name of names) {
    await mkdir(join(root, name), { recursive: true });
    await writeFile(join(root, name, "x.mp3"), "audio");
    await writeFile(
      join(root, name, "song.txt"),
      `#TITLE:T${name}\n#ARTIST:A${name}\n#MP3:x.mp3\n${body}`,
    );
  }
  return {
    root,
    stateFile: join(base, "userData", "stemRun.json"),
    scratch: join(base, "userData", "stems-scratch"),
  };
};

type Fake = {
  jobs: WorkerJob[];
  cancels: number;
  shutdowns: number;
  /** When set, submitJob hangs until cancelCurrentJob(). */
  hang?: boolean;
  /** When set, submitJob rejects with this error. */
  fail?: unknown;
  /** Called when a job arrives (after it was recorded). */
  onJob?: () => void;
  /** When set, the worker reports itself dead (a crashed process). */
  dead?: boolean;
};

/** The WAVs a separation leaves in its work dir, as the sidecar does. */
const leaveScratch = async (job: WorkerJob) => {
  if (!job.workDir) return;
  await mkdir(job.workDir, { recursive: true });
  await writeFile(join(job.workDir, `${job.id}.wav`), "wav");
  await writeFile(join(job.workDir, `${job.id}.instrumental.wav`), "wav");
};

const fakeWorker = (fake: Fake) => {
  let pending: ((e: unknown) => void) | null = null;
  return {
    isAlive: () => !fake.dead,
    shutdown: async () => {
      fake.shutdowns++;
    },
    cancelCurrentJob: () => {
      fake.cancels++;
      pending?.({ kind: "Cancelled" });
      pending = null;
    },
    submitJob: async (
      job: WorkerJob,
      onProgress?: (stage: string, percent: number) => void,
    ) => {
      fake.jobs.push(job);
      await leaveScratch(job);
      if (fake.hang) {
        const hanging = new Promise<void>((_, reject) => {
          pending = reject;
        });
        fake.onJob?.();
        return hanging;
      }
      fake.onJob?.();
      if (fake.fail) throw fake.fail;
      if (!("kind" in job)) throw new Error("expected a stems job");
      onProgress?.("separate", 0.5);
      onProgress?.("separate", 1);
      onProgress?.("encode", 0.5);
      await writeFile(join(job.outDir, job.vocalsName), "v");
      await writeFile(join(job.outDir, job.instrumentalName), "i");
    },
  };
};

const setup = async (
  names: string[],
  fake: Fake,
  extra: Partial<StemsDeps> = {},
) => {
  const lib = await library(names);
  const events: { channel: string; payload: unknown }[] = [];
  const stems = createStems({
    libraryRoots: () => [lib.root],
    stateFile: () => lib.stateFile,
    newWorker: () => fakeWorker(fake),
    scratchDir: () => lib.scratch,
    environmentStatus: async () => ({ state: "ready" }),
    broadcast: (channel, payload) => events.push({ channel, payload }),
    gpu: createGpuLock(),
    ...extra,
  });
  return { ...lib, stems, events };
};

const finished = (events: { channel: string; payload: unknown }[]) =>
  events.filter((e) => e.channel === "event:stemsFinished").map((e) => e.payload);

const hasStems = async (file: string) =>
  /#VOCALS:/.test(await readFile(file, "utf8"));

test("plan counts open songs, already done songs and the disk estimate", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems } = await setup(["a", "b"], fake);
  expect(await stems.plan()).toEqual({
    open: 2,
    alreadyDone: 0,
    estimateBytes: 2 * 25 * 1024 * 1024,
  });
  expect(fake.jobs).toHaveLength(0);
});

test("start separates every open song, reports progress and deletes the state file", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events, root, stateFile, scratch } = await setup(
    ["a", "b"],
    fake,
  );
  await stems.start();
  expect(fake.jobs).toHaveLength(2);
  const job = fake.jobs[0] as WorkerJob & { kind: "stems" };
  expect(job.kind).toBe("stems");
  // Library runs never use the creation stage cache (C: would fill up).
  expect(job.workDir).toBe(scratch);
  expect(await hasStems(join(root, "a", "song.txt"))).toBe(true);
  expect(await hasStems(join(root, "b", "song.txt"))).toBe(true);
  const progress = events.filter((e) => e.channel === "event:stemsProgress");
  expect(progress[0]?.payload).toEqual({
    index: 0,
    total: 2,
    artist: "Aa",
    title: "Ta",
    stage: "start",
    percent: 0,
  });
  expect(progress.some((e) => (e.payload as { stage: string }).stage === "separate")).toBe(true);
  expect(finished(events)).toEqual([{ done: 2, failed: [] }]);
  expect(existsSync(stateFile)).toBe(false);
  expect(stems.isRunning()).toBe(false);
  // The run's own worker is shut down: no idle demucs model holding VRAM.
  expect(fake.shutdowns).toBe(1);
});

test("startResumesFromStateFile: an old state file with one root is resumed", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events, root, stateFile } = await setup(["a", "b"], fake);
  const failedA = { file: join(root, "a", "song.txt"), reason: "device_error" };
  await mkdir(join(stateFile, ".."), { recursive: true });
  await writeFile(
    stateFile,
    JSON.stringify({ root, done: [], failed: [failedA] }),
  );
  expect((await stems.plan()).open).toBe(1);
  await stems.start();
  expect(fake.jobs).toHaveLength(1);
  expect((fake.jobs[0] as { audioPath: string }).audioPath).toBe(
    join(root, "b", "x.mp3"),
  );
  expect(await hasStems(join(root, "a", "song.txt"))).toBe(false);
  expect(finished(events)).toEqual([{ done: 1, failed: [failedA] }]);
  expect(existsSync(stateFile)).toBe(false);
});

test("a corrupt state file is ignored, not fatal", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, stateFile } = await setup(["a"], fake);
  await mkdir(join(stateFile, ".."), { recursive: true });
  await writeFile(stateFile, "{not json");
  await stems.start();
  expect(fake.jobs).toHaveLength(1);
});

test("cancelAbortsAndKeepsState: kills the in-flight job, keeps the song open and the state file", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0, hang: true };
  const { stems, events, root, stateFile } = await setup(["a", "b"], fake);
  fake.onJob = () => stems.cancel();
  await stems.start();
  expect(fake.jobs).toHaveLength(1);
  expect(fake.cancels).toBe(1);
  expect(await hasStems(join(root, "a", "song.txt"))).toBe(false);
  expect(await hasStems(join(root, "b", "song.txt"))).toBe(false);
  expect(existsSync(stateFile)).toBe(true);
  const saved = JSON.parse(await readFile(stateFile, "utf8"));
  // The aborted song is open, not failed: the resumed run retries it.
  expect(saved).toEqual({ roots: [root], done: [], failed: [] });
  expect(finished(events)).toEqual([{ done: 0, failed: [] }]);
  expect(stems.isRunning()).toBe(false);
});

test("a cancel while waiting for the GPU ends the run at once and never submits", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const lock = createGpuLock();
  let release!: () => void;
  const busy = lock.withGpu(
    "create",
    () => new Promise<void>((r) => {
      release = r;
    }),
  );
  const { stems, root, stateFile } = await setup(["a"], fake, {
    gpu: lock,
  });
  const run = stems.start();
  await new Promise((r) => setTimeout(r, 20));
  stems.cancel();
  // Resolves while the other job still holds the GPU.
  await run;
  expect(stems.isRunning()).toBe(false);
  release();
  await busy;
  expect(fake.jobs).toHaveLength(0);
  expect(await hasStems(join(root, "a", "song.txt"))).toBe(false);
  expect(existsSync(stateFile)).toBe(true);
});

test("every separation takes the GPU lock with the label stems", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const labels: string[] = [];
  const lock = createGpuLock();
  const { stems } = await setup(["a", "b"], fake, {
    gpu: {
      onYield: lock.onYield,
      withGpu: (label, fn, signal) => {
        labels.push(label);
        return lock.withGpu(label, fn, signal);
      },
    },
  });
  await stems.start();
  expect(labels).toEqual(["stems", "stems"]);
});

test("progress ends with null, after the finished event", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a"], fake);
  await stems.start();
  const last = events.at(-1);
  expect(last).toEqual({ channel: "event:stemsProgress", payload: null });
});

test("progress is reset to null also when the start is refused", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a"], fake, {
    environmentStatus: async () => ({ state: "broken" }),
  });
  await expect(stems.start()).rejects.toThrow("aiEnvNotReady");
  expect(events.at(-1)).toEqual({ channel: "event:stemsProgress", payload: null });
});

test("shutdown resolves only after the idle worker has shut down", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  let finishShutdown!: () => void;
  const { stems } = await setup(["a"], fake, {
    newWorker: () => ({
      ...fakeWorker(fake),
      shutdown: () =>
        new Promise<void>((r) => {
          finishShutdown = () => {
            fake.shutdowns++;
            r();
          };
        }),
    }),
  });
  const run = stems.start();
  await new Promise((r) => setTimeout(r, 30));
  let settled = false;
  const down = stems.shutdown().then(() => {
    settled = true;
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(settled).toBe(false);
  expect(stems.isRunning()).toBe(true);
  finishShutdown();
  await down;
  await run;
  expect(fake.shutdowns).toBe(1);
  expect(stems.isRunning()).toBe(false);
});

test("the idle stems worker is released when another GPU label is next", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const lock = createGpuLock();
  const { stems, root } = await setup(["a", "b"], fake, { gpu: lock });
  let shutdownsSeenByCreate = -1;
  let creation: Promise<void> | null = null;
  fake.onJob = () => {
    // A creation job queues up behind the separation of song a.
    if (fake.jobs.length === 1)
      creation = lock.withGpu("create", async () => {
        shutdownsSeenByCreate = fake.shutdowns;
      });
  };
  await stems.start();
  await creation;
  // The idle stems worker was shut down before the creation job ran.
  expect(shutdownsSeenByCreate).toBe(1);
  expect(await hasStems(join(root, "b", "song.txt"))).toBe(true);
  // Released once for the creation job, once more at the end of the run.
  expect(fake.shutdowns).toBe(2);
});

test("a second start while a run is active is ignored", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0, hang: true };
  const { stems, events } = await setup(["a"], fake);
  const first = stems.start();
  await new Promise((r) => setTimeout(r, 20));
  expect(stems.isRunning()).toBe(true);
  await stems.start();
  stems.cancel();
  await first;
  expect(fake.jobs).toHaveLength(1);
  expect(finished(events)).toHaveLength(1);
});

test("worker error kinds become stem failure reasons", async () => {
  const fake: Fake = {
    jobs: [],
    cancels: 0,
    shutdowns: 0,
    fail: { kind: "DeviceError", detail: "CUDA out of memory" },
  };
  const { stems, events, root } = await setup(["a"], fake);
  await stems.start();
  expect(finished(events)).toEqual([
    {
      done: 0,
      failed: [{ file: join(root, "a", "song.txt"), reason: "device_error" }],
    },
  ]);
});

test("start refuses without a ready AI environment", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a"], fake, {
    environmentStatus: async () => ({ state: "missing" }),
  });
  await expect(stems.start()).rejects.toThrow("aiEnvNotReady");
  expect(fake.jobs).toHaveLength(0);
  expect(finished(events)).toHaveLength(0);
  expect(stems.isRunning()).toBe(false);
});

test("an unreadable audio file is reported as audio_unreadable", async () => {
  const fake: Fake = {
    jobs: [],
    cancels: 0,
    shutdowns: 0,
    fail: { kind: "AudioUnreadable", detail: "x.mp3" },
  };
  const { stems, events, root } = await setup(["a"], fake);
  await stems.start();
  expect(finished(events)).toEqual([
    {
      done: 0,
      failed: [{ file: join(root, "a", "song.txt"), reason: "audio_unreadable" }],
    },
  ]);
});

const scratchWavs = async (scratch: string): Promise<string[]> => {
  try {
    return (await readdir(scratch, { recursive: true })).filter((f) =>
      f.toLowerCase().endsWith(".wav"),
    );
  } catch {
    return [];
  }
};

test("each group's scratch WAVs are removed before the next group, none remain", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, scratch } = await setup(["a", "b"], fake);
  const firstLeftWhenSecondRan: boolean[] = [];
  fake.onJob = () => {
    if (fake.jobs.length === 2)
      firstLeftWhenSecondRan.push(existsSync(join(scratch, "stems-1.wav")));
  };
  await stems.start();
  expect(fake.jobs).toHaveLength(2);
  expect(firstLeftWhenSecondRan).toEqual([false]);
  expect(await scratchWavs(scratch)).toEqual([]);
});

test("no WAV is left in the scratch dir after a failed group", async () => {
  const fake: Fake = {
    jobs: [],
    cancels: 0,
    shutdowns: 0,
    fail: { kind: "AudioUnreadable" },
  };
  const { stems, scratch } = await setup(["a"], fake);
  await stems.start();
  expect(fake.jobs).toHaveLength(1);
  expect(await scratchWavs(scratch)).toEqual([]);
});

test("no WAV is left in the scratch dir after a cancelled group", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0, hang: true };
  const { stems, scratch } = await setup(["a"], fake);
  fake.onJob = () => stems.cancel();
  await stems.start();
  expect(fake.cancels).toBe(1);
  expect(await scratchWavs(scratch)).toEqual([]);
});

test("stale scratch is cleared at run start and on shutdown", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, scratch } = await setup(["a"], fake);
  await mkdir(scratch, { recursive: true });
  await writeFile(join(scratch, "stale.wav"), "old");
  const staleAtFirstJob: boolean[] = [];
  fake.onJob = () => {
    staleAtFirstJob.push(existsSync(join(scratch, "stale.wav")));
  };
  await stems.start();
  expect(staleAtFirstJob).toEqual([false]);
  // A killed app may leave scratch behind; shutdown clears it as well.
  await mkdir(scratch, { recursive: true });
  await writeFile(join(scratch, "left.wav"), "old");
  await stems.shutdown();
  expect(existsSync(scratch)).toBe(false);
});

test("progress is weighted per song: separate 0..0.9, encode 0.9..1", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a"], fake);
  await stems.start();
  const percents = events
    .filter((e) => e.channel === "event:stemsProgress" && e.payload !== null)
    .map((e) => (e.payload as { percent: number }).percent);
  const expected = [0, 0.45, 0.9, 0.95];
  expect(percents).toHaveLength(expected.length);
  for (const [i, p] of expected.entries()) expect(percents[i]).toBeCloseTo(p, 9);
});

test("three dead workers in a row end the run with an error event; the last song stays open", async () => {
  const fake: Fake = {
    jobs: [],
    cancels: 0,
    shutdowns: 0,
    dead: true,
    fail: new Error("worker died"),
  };
  const { stems, events, root, stateFile } = await setup(
    ["a", "b", "c", "d"],
    fake,
  );
  await stems.start();
  // The fourth song is never tried.
  expect(fake.jobs).toHaveLength(3);
  expect(
    events.filter((e) => e.channel === "event:error").map((e) => e.payload),
  ).toEqual([
    { context: "stems", code: "stemsCrashLimit", message: "stemsCrashLimit" },
  ]);
  const saved = JSON.parse(await readFile(stateFile, "utf8"));
  // a and b failed; c (the third crash) and d stay open for the resumed run.
  expect(saved.failed.map((f: { file: string }) => f.file)).toEqual([
    join(root, "a", "song.txt"),
    join(root, "b", "song.txt"),
  ]);
  expect(await hasStems(join(root, "c", "song.txt"))).toBe(false);
  expect(stems.isRunning()).toBe(false);
});

test("a state file with an unknown failure reason counts as no state", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, root, stateFile } = await setup(["a"], fake);
  await mkdir(join(stateFile, ".."), { recursive: true });
  await writeFile(
    stateFile,
    JSON.stringify({
      root,
      done: [],
      failed: [{ file: join(root, "a", "song.txt"), reason: "mystery" }],
    }),
  );
  // Ignored, so the song is open again instead of skipped as failed.
  expect((await stems.plan()).open).toBe(1);
});

test("plan reports its scan progress and ends it with null", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a", "b"], fake);
  await stems.plan();
  const planEvents = events.filter((e) => e.channel === "event:stemsPlanProgress");
  expect(planEvents.length).toBeGreaterThan(1);
  expect(planEvents.at(-1)?.payload).toBeNull();
  // The last real report before null covers every song.
  expect(planEvents.at(-2)?.payload).toEqual({ phase: "checking", done: 2, total: 2 });
});

test("start reports the scan progress before the first song, then null", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const { stems, events } = await setup(["a"], fake);
  await stems.start();
  const firstSong = events.findIndex((e) => e.channel === "event:stemsProgress" && e.payload);
  const planNull = events.findIndex((e) => e.channel === "event:stemsPlanProgress" && e.payload === null);
  expect(planNull).toBeGreaterThan(-1);
  expect(planNull).toBeLessThan(firstSong);
});

test("plan counts songs from every library root", async () => {
  const fake: Fake = { jobs: [], cancels: 0, shutdowns: 0 };
  const first = await library(["a"]);
  const second = await library(["b", "c"]);
  const { stems } = await setup([], fake, {
    libraryRoots: () => [first.root, second.root],
  });
  expect((await stems.plan()).open).toBe(3);
});

test("lastPlanIsNullUntilPlannedThenReturnsSummary", async () => {
  const { stems } = await setup(["1", "2"], { jobs: [], cancels: 0, shutdowns: 0 });
  expect(stems.lastPlan()).toBeNull();
  const summary = await stems.plan();
  const last = stems.lastPlan();
  expect(last?.plan).toEqual(summary);
  expect(Number.isNaN(Date.parse(last?.at ?? ""))).toBe(false);
});

test("lastPlanIsClearedAfterRun", async () => {
  let atFinish: unknown = "not finished";
  let replanned: Promise<unknown> | null = null;
  const ctx = await setup(["1"], { jobs: [], cancels: 0, shutdowns: 0 }, {
    broadcast: (channel) => {
      if (channel !== "event:stemsFinished") return;
      atFinish = ctx.stems.lastPlan();
      // The renderer plans again on this event; that plan must survive.
      replanned = ctx.stems.plan();
    },
  });
  await ctx.stems.plan();
  await ctx.stems.start();
  expect(atFinish).toBeNull();
  await replanned;
  expect(ctx.stems.lastPlan()?.plan.open).toBe(0);
});

test("a forgotten plan stays forgotten, also for a scan that was still running", async () => {
  const { stems } = await setup(["1"], { jobs: [], cancels: 0, shutdowns: 0 });
  await stems.plan();
  stems.forgetPlan();
  expect(stems.lastPlan()).toBeNull();
  const running = stems.plan();
  stems.forgetPlan();
  await running;
  expect(stems.lastPlan()).toBeNull();
});
