// src/core/create/worker.test.ts
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { SidecarWorker } from "./worker.ts";

/** Stand-in worker: speaks the same marker protocol as worker.py. */
const FAKE = `
console.log("@@READY");
const dec = new TextDecoder();
let puffer = "";
for await (const chunk of Bun.stdin.stream()) {
  puffer += dec.decode(chunk);
  const zeilen = puffer.split("\\n");
  puffer = zeilen.pop() ?? "";
  for (const zeile of zeilen) {
    if (!zeile.trim()) continue;
    const job = JSON.parse(zeile);
    console.log('@@PROGRESS {"stage":"separate","percent":0.5}');
    if (job.id === "fail") {
      console.log('@@ERROR {"kind":"alignment_failed","detail":"kaputt"}');
      console.log("@@JOB " + JSON.stringify({ id: job.id, ok: false }));
    } else if (job.id === "crash") {
      process.exit(3);
    } else if (job.id === "slow") {
      await new Promise((r) => setTimeout(r, 5000));
      console.log("@@JOB " + JSON.stringify({ id: job.id, ok: true }));
    } else {
      console.log("@@JOB " + JSON.stringify({ id: job.id, ok: true }));
    }
  }
}
`;

const fakeWorkerBin = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "worker-test-"));
  const skript = join(dir, "fakeWorker.ts");
  await writeFile(skript, FAKE, "utf8");
  return skript;
};

const job = (id: string) => ({
  id,
  audioPath: "a.wav",
  lyricsPath: "l.txt",
  language: "de",
  outPath: "o.json",
});

describe("SidecarWorker", () => {
  it("cancels before READY without waiting for the startup timeout", async () => {
    const bin = await fakeWorkerBin();
    await writeFile(
      bin,
      "await new Promise(r => setTimeout(r, 30000)); console.log('@@READY');",
    );
    const worker = new SidecarWorker({
      pythonBin: bin,
      readyTimeoutMs: 20_000,
    });
    const pending = worker.submitJob(job("boot"));
    const outcome = pending.catch((error) => error);
    worker.cancelCurrentJob();
    expect(await outcome).toMatchObject({ kind: "Cancelled" });
    expect(worker.isAlive()).toBe(false);
  });

  it("rejects a process exit before READY immediately", async () => {
    const bin = await fakeWorkerBin();
    await writeFile(bin, "process.exit(7);");
    const worker = new SidecarWorker({
      pythonBin: bin,
      readyTimeoutMs: 20_000,
    });
    await expect(worker.submitJob(job("boot"))).rejects.toMatchObject({
      kind: "PipelineFailed",
    });
    expect(worker.isAlive()).toBe(false);
  });

  it("verarbeitet einen Job und meldet Fortschritt", async () => {
    const worker = new SidecarWorker({ pythonBin: await fakeWorkerBin() });
    const stufen: string[] = [];
    await worker.submitJob(job("ok1"), (stage) => stufen.push(stage));
    expect(stufen).toContain("separate");
    expect(worker.isAlive()).toBe(true);
    await worker.shutdown();
  });

  it("haelt den Worker fuer den zweiten Job warm", async () => {
    const worker = new SidecarWorker({ pythonBin: await fakeWorkerBin() });
    await worker.submitJob(job("ok1"));
    const nachErstem = worker.isAlive();
    await worker.submitJob(job("ok2"));
    expect(nachErstem).toBe(true);
    expect(worker.isAlive()).toBe(true);
    await worker.shutdown();
  });

  it("mappt @@ERROR auf typisierte Fehler und ueberlebt sie", async () => {
    const worker = new SidecarWorker({ pythonBin: await fakeWorkerBin() });
    await expect(worker.submitJob(job("fail"))).rejects.toMatchObject({
      kind: "AlignmentFailed",
    });
    expect(worker.isAlive()).toBe(true);
    await worker.shutdown();
  });

  it("meldet einen Crash als PipelineFailed und startet danach neu", async () => {
    const worker = new SidecarWorker({ pythonBin: await fakeWorkerBin() });
    await expect(worker.submitJob(job("crash"))).rejects.toMatchObject({
      kind: "PipelineFailed",
    });
    expect(worker.isAlive()).toBe(false);
    await worker.submitJob(job("ok2"));
    expect(worker.isAlive()).toBe(true);
    await worker.shutdown();
  });

  it("cancelCurrentJob bricht den laufenden Job ab und toetet den Worker", async () => {
    const worker = new SidecarWorker({ pythonBin: await fakeWorkerBin() });
    const laufend = worker.submitJob(job("slow"));
    await new Promise((r) => setTimeout(r, 400));
    worker.cancelCurrentJob();
    await expect(laufend).rejects.toMatchObject({ kind: "Cancelled" });
    expect(worker.isAlive()).toBe(false);
  });

  it("gibt einen stummen Job auf, statt ewig zu warten", async () => {
    // Der Fake antwortet auf "slow" 5 s lang gar nichts. Faellt die
    // @@JOB-Zeile ganz aus (etwa weil der Worker eine unlesbare Zeile nur
    // mit @@ERROR quittiert), haengt die Zusage sonst fuer immer.
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const worker = new SidecarWorker({
      pythonBin: await fakeWorkerBin(),
      jobIdleMs: 4242,
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      clearTimer: () => {},
    });
    const laufend = worker.submitJob(job("slow"));
    await new Promise((r) => setTimeout(r, 400));
    timers
      .filter((t) => t.ms === 4242)
      .at(-1)
      ?.fn();
    await expect(laufend).rejects.toMatchObject({ kind: "PipelineFailed" });
    expect(worker.isAlive()).toBe(false);
  });

  it("faehrt nach dem Idle-Timeout herunter", async () => {
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const worker = new SidecarWorker({
      pythonBin: await fakeWorkerBin(),
      idleMs: 12345,
      setTimer: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      clearTimer: () => {},
    });
    await worker.submitJob(job("ok3"));
    const idle = timers.find((t) => t.ms === 12345);
    expect(idle).toBeDefined();
    idle?.fn();
    await new Promise((r) => setTimeout(r, 600));
    expect(worker.isAlive()).toBe(false);
  });
});

describe("SidecarWorker stems job", () => {
  it("serializesStemsJob", async () => {
    const { EventEmitter } = await import("node:events");
    type Emitter = InstanceType<typeof EventEmitter>;
    const written: string[] = [];
    const stdout = new EventEmitter() as Emitter & {
      setEncoding: () => void;
    };
    stdout.setEncoding = () => {};
    const stderr = new EventEmitter() as typeof stdout;
    stderr.setEncoding = () => {};
    const child = Object.assign(new EventEmitter(), {
      stdout,
      stderr,
      stdin: {
        write: (s: string) => {
          written.push(s);
          const id = JSON.parse(s).id;
          queueMicrotask(() =>
            stdout.emit("data", `@@JOB ${JSON.stringify({ id, ok: true })}\n`),
          );
        },
        end: () => {},
      },
    });
    const spawnFn = (() => {
      queueMicrotask(() => stdout.emit("data", "@@READY\n"));
      return child;
    }) as unknown as typeof import("node:child_process").spawn;
    const worker = new SidecarWorker({
      pythonBin: "python-stand-in",
      spawnFn,
      setTimer: () => 0,
      clearTimer: () => {},
    });
    await worker.submitJob({
      kind: "stems",
      id: "s1",
      audioPath: "a.mp3",
      outDir: "out",
      vocalsName: "v.ogg",
      instrumentalName: "i.ogg",
    });
    expect(JSON.parse(written[0] as string)).toEqual({
      id: "s1",
      kind: "stems",
      audio: "a.mp3",
      outDir: "out",
      vocalsName: "v.ogg",
      instrumentalName: "i.ogg",
    });
    expect(written[0]).toMatch(/\n$/);
  });
});
