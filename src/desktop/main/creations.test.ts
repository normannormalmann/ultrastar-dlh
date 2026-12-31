// src/desktop/main/creations.test.ts
import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import type { WorkerJob } from "../../core/create/worker.ts";
import {
  createCreations,
  type CreationsDeps,
  fehlerText,
} from "./creations.ts";
import { createGpuLock } from "./gpuLock.ts";

type FakeVerhalten = "ok" | "fail" | "crash";

const fakeDeps = (opts?: {
  env?: "ready" | "missing" | "outdated";
  verhalten?: (id: string) => FakeVerhalten;
}) => {
  const events: Array<{ channel: string; payload: unknown }> = [];
  const bearbeitet: string[] = [];
  let alive = false;
  const worker = {
    isAlive: () => alive,
    submitJob: async (job: { id: string }) => {
      alive = true;
      bearbeitet.push(job.id);
      const v = opts?.verhalten?.(job.id) ?? "ok";
      if (v === "fail") throw { kind: "AlignmentFailed", detail: "kaputt" };
      if (v === "crash") {
        alive = false;
        throw { kind: "PipelineFailed", detail: "Worker beendet (Exit 3)." };
      }
    },
    cancelCurrentJob: () => {
      alive = false;
    },
    shutdown: async () => {
      alive = false;
    },
  };
  const deps = {
    newWorker: () => worker,
    environmentStatus: async () => ({ state: opts?.env ?? "ready" }),
    workDir: () => "C:/userData/pipeline-cache",
    jobDir: (id: string) => `C:/userData/jobs/${id}`,
    libraryDir: () => "C:/library",
    layout: () => "flat",
    acquire: async () => ({ audioPath: "a.m4a", videoPath: "v.mp4" }),
    schreibeJobDateien: async (_job: unknown, jobDir: string) => ({
      lyricsPath: `${jobDir}/lyrics.txt`,
    }),
    assemble: async () => ({
      songDir: "C:/library/Interpret - Titel",
      dirName: "Interpret - Titel",
      warnungen: [],
      lowConfidence: false,
    }),
    aufraeumen: async () => {},
    ladeQueue: async () => [],
    speichereQueue: async () => {},
    raeumeCover: async () => {},
    broadcast: (channel: string, payload: unknown) =>
      events.push({ channel, payload }),
  } as unknown as CreationsDeps;
  return { deps, events, bearbeitet };
};

/**
 * The three tests that cancel *during* acquisition used to synchronise on a
 * fixed number of microtasks. That is brittle: every extra await inside
 * start() before acquire shifts the tick count, the cancel then arrives
 * before the AbortController exists, and the test deadlocks instead of
 * failing. So they wait for acquisition to actually begin.
 */
const beschaffungsTor = () => {
  let melde: () => void = () => {};
  const begonnen = new Promise<void>((res) => {
    melde = res;
  });
  return { begonnen, melde: () => melde() };
};

const job = (id: string) => ({
  id,
  quelle: { kind: "youtube" as const, url: `https://youtu.be/${id}` },
  language: "de",
  artist: "Interpret",
  title: id,
  lyricsText: "Zeile",
});

describe("creation queue", () => {
  it("cancels during preparation without starting media acquisition", async () => {
    const { deps, bearbeitet } = fakeDeps();
    const gate = beschaffungsTor();
    let release!: () => void;
    const prepared = new Promise<void>((resolve) => {
      release = resolve;
    });
    let acquired = false;
    deps.schreibeJobDateien = async () => {
      gate.melde();
      await prepared;
      return { lyricsPath: "lyrics.txt" };
    };
    deps.acquire = async () => {
      acquired = true;
      return { audioPath: "audio.wav" };
    };
    const creations = createCreations(deps);
    creations.queueAdd([job("prepare")]);
    const running = creations.start();
    await gate.begonnen;
    creations.cancel();
    release();
    await running;
    expect(acquired).toBe(false);
    expect(bearbeitet).toEqual([]);
    expect(creations.alleEintraege()[0]?.status).toBe("cancelled");
  });

  it("verarbeitet Jobs sequenziell und meldet Status", async () => {
    const { deps, events, bearbeitet } = fakeDeps();
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    await c.start();
    expect(bearbeitet).toEqual(["a", "b"]);
    const letzter = events.filter((e) => e.channel === "event:creations").at(-1)
      ?.payload as Array<{ status: string }>;
    expect(letzter.map((e) => e.status)).toEqual(["completed", "completed"]);
  });

  it("ein fachlicher Fehler stoppt die Queue nicht", async () => {
    const { deps, bearbeitet } = fakeDeps({
      verhalten: (id) => (id === "a" ? "fail" : "ok"),
    });
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    await c.start();
    expect(bearbeitet).toEqual(["a", "b"]);
    const eintraege = c.alleEintraege();
    expect(eintraege.find((e) => e.id === "a")?.status).toBe("failed");
    expect(eintraege.find((e) => e.id === "a")?.error).toBe("kaputt");
    expect(eintraege.find((e) => e.id === "b")?.status).toBe("completed");
  });

  it("drei Crashs in Folge pausieren die Queue", async () => {
    const { deps, events, bearbeitet } = fakeDeps({ verhalten: () => "crash" });
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b"), job("c"), job("d")]);
    await c.start();
    expect(bearbeitet).toEqual(["a", "b", "c"]);
    expect(
      events.some(
        (e) =>
          e.channel === "event:error" &&
          (e.payload as { code?: string }).code === "workerCrashLimit",
      ),
    ).toBe(true);
    expect(c.alleEintraege().find((e) => e.id === "d")?.status).toBe("queued");
  });

  it("blockiert ohne eingerichtete Umgebung", async () => {
    const { deps, events, bearbeitet } = fakeDeps({ env: "missing" });
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    expect(bearbeitet).toEqual([]);
    expect(events.some((e) => e.channel === "event:error")).toBe(true);
  });

  it("blockiert bei veralteter Umgebung", async () => {
    // Der Inhalts-Hash macht "outdated" scharf: der installierte Sidecar
    // kann das Worker-Protokoll noch gar nicht kennen. Loslaufen hiesse
    // drei READY-Timeouts a 120 s abzubrennen.
    const { deps, events, bearbeitet } = fakeDeps({ env: "outdated" });
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    expect(bearbeitet).toEqual([]);
    expect(
      events.some(
        (e) =>
          e.channel === "event:error" &&
          (e.payload as { code?: string }).code === "aiEnvOutdated",
      ),
    ).toBe(true);
    expect(c.alleEintraege()[0]?.status).toBe("queued");
  });

  it("reicht ein beschreibbares workDir an den Worker durch", async () => {
    const gesehen: Array<string | undefined> = [];
    const deps = {
      newWorker: () => ({
        isAlive: () => true,
        submitJob: async (j: { workDir?: string }) => {
          gesehen.push(j.workDir);
        },
        cancelCurrentJob: () => {},
        shutdown: async () => {},
      }),
      environmentStatus: async () => ({ state: "ready" }),
      workDir: () => "C:/userData/pipeline-cache",
      jobDir: (id: string) => `C:/userData/jobs/${id}`,
      libraryDir: () => "C:/library",
      layout: () => "flat",
      acquire: async () => ({ audioPath: "a.m4a", videoPath: "v.mp4" }),
      schreibeJobDateien: async (_job: unknown, jobDir: string) => ({
        lyricsPath: `${jobDir}/lyrics.txt`,
      }),
      assemble: async () => ({
        songDir: "C:/library/x",
        dirName: "x",
        warnungen: [],
        lowConfidence: false,
      }),
      aufraeumen: async () => {},
      ladeQueue: async () => [],
      speichereQueue: async () => {},
      raeumeCover: async () => {},
      broadcast: () => {},
    } as unknown as CreationsDeps;
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    expect(gesehen).toEqual(["C:/userData/pipeline-cache"]);
  });

  it("queueRemove entfernt nur wartende Jobs", async () => {
    const { deps } = fakeDeps();
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    c.queueRemove("b");
    expect(c.alleEintraege().map((e) => e.id)).toEqual(["a"]);
  });

  it("Abbruch beendet nur den laufenden Job, die Queue laeuft weiter", async () => {
    const bearbeitet: string[] = [];
    let alive = false;
    let rejectLaufend: ((fehler: unknown) => void) | null = null;
    // Signals that "a" really sits in the worker. Since acquisition now runs
    // first, a fixed number of microtask ticks would cancel too early - the
    // job would not be in the worker yet and nothing would reject it.
    let jobLaeuft: (() => void) | null = null;
    const laeuft = new Promise<void>((res) => {
      jobLaeuft = res;
    });
    const worker = {
      isAlive: () => alive,
      submitJob: (j: { id: string }) => {
        bearbeitet.push(j.id);
        alive = true;
        if (j.id !== "a") return Promise.resolve();
        jobLaeuft?.();
        // "a" haengt, bis cancelCurrentJob es abweist - wie der echte Worker.
        return new Promise<void>((_res, rej) => {
          rejectLaufend = rej;
        });
      },
      cancelCurrentJob: () => {
        alive = false;
        rejectLaufend?.({ kind: "Cancelled" });
        rejectLaufend = null;
      },
      shutdown: async () => {
        alive = false;
      },
    };
    const deps = {
      newWorker: () => worker,
      environmentStatus: async () => ({ state: "ready" }),
      workDir: () => "C:/userData/pipeline-cache",
      jobDir: (id: string) => `C:/userData/jobs/${id}`,
      libraryDir: () => "C:/library",
      layout: () => "flat",
      acquire: async () => ({ audioPath: "a.m4a", videoPath: "v.mp4" }),
      schreibeJobDateien: async (_job: unknown, jobDir: string) => ({
        lyricsPath: `${jobDir}/lyrics.txt`,
      }),
      assemble: async () => ({
        songDir: "C:/library/x",
        dirName: "x",
        warnungen: [],
        lowConfidence: false,
      }),
      aufraeumen: async () => {},
      ladeQueue: async () => [],
      speichereQueue: async () => {},
      raeumeCover: async () => {},
      broadcast: () => {},
    } as unknown as CreationsDeps;

    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    const laufend = c.start();
    await laeuft;
    c.cancel();
    await laufend;
    expect(bearbeitet).toEqual(["a", "b"]);
    const eintraege = c.alleEintraege();
    // Ein Abbruch ist eine Nutzerentscheidung, kein Fehlschlag.
    expect(eintraege.find((e) => e.id === "a")?.status).toBe("cancelled");
    expect(eintraege.find((e) => e.id === "b")?.status).toBe("completed");
  });

  it("zweimal start() laesst keinen Job durch die Umgebungspruefung schluepfen", async () => {
    const { deps, bearbeitet } = fakeDeps();
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    await Promise.all([c.start(), c.start()]);
    expect(bearbeitet).toEqual(["a", "b"]);
    expect(c.alleEintraege().map((e) => e.status)).toEqual([
      "completed",
      "completed",
    ]);
  });

  it("durchlaeuft Beschaffung, Pipeline und Paketbau in dieser Reihenfolge", async () => {
    const ablauf: string[] = [];
    const { deps } = fakeDeps();
    const erweitert = {
      ...deps,
      acquire: async () => {
        ablauf.push("beschaffen");
        return { audioPath: "a.m4a", videoPath: "v.mp4" };
      },
      assemble: async () => {
        ablauf.push("paket");
        return { songDir: "C:/library/x", dirName: "x", warnungen: [] };
      },
      newWorker: () => ({
        isAlive: () => true,
        submitJob: async () => {
          ablauf.push("pipeline");
        },
        cancelCurrentJob: () => {},
        shutdown: async () => {},
      }),
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a")]);
    await c.start();
    expect(ablauf).toEqual(["beschaffen", "pipeline", "paket"]);
    expect(c.alleEintraege()[0]?.status).toBe("completed");
  });

  it("eine gescheiterte Beschaffung stoppt die Queue nicht", async () => {
    const { deps } = fakeDeps();
    const versucht: string[] = [];
    const erweitert = {
      ...deps,
      acquire: async (j: { id: string }) => {
        versucht.push(j.id);
        if (j.id === "a") throw { kind: "DownloadFailed", detail: "kaputt" };
        return { audioPath: "a.m4a" };
      },
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a"), job("b")]);
    await c.start();
    expect(versucht).toEqual(["a", "b"]);
    const eintraege = c.alleEintraege();
    expect(eintraege.find((e) => e.id === "a")?.status).toBe("failed");
    expect(eintraege.find((e) => e.id === "a")?.error).toBe("kaputt");
    expect(eintraege.find((e) => e.id === "b")?.status).toBe("completed");
  });

  it("Abbruch waehrend der Beschaffung stoppt den Job", async () => {
    const { deps } = fakeDeps();
    const tor = beschaffungsTor();
    let abgebrochen = false;
    const erweitert = {
      ...deps,
      acquire: (_j: unknown, _d: string, _p: unknown, signal: AbortSignal) =>
        new Promise((_res, rej) => {
          tor.melde();
          signal.addEventListener("abort", () => {
            abgebrochen = true;
            rej({ kind: "Cancelled", detail: "" });
          });
        }),
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a")]);
    const laufend = c.start();
    await tor.begonnen;
    c.cancel();
    await laufend;
    expect(abgebrochen).toBe(true);
    expect(c.alleEintraege()[0]?.status).toBe("cancelled");
  });

  it("raeumt das Kratzverzeichnis nach Erfolg weg, nach einem Fehler nicht", async () => {
    const geraeumt: string[] = [];
    const { deps } = fakeDeps({
      verhalten: (id) => (id === "b" ? "fail" : "ok"),
    });
    const erweitert = {
      ...deps,
      aufraeumen: async (d: string) => {
        geraeumt.push(d);
      },
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a"), job("b")]);
    await c.start();
    expect(geraeumt).toEqual(["C:/userData/jobs/a"]);
  });

  it("ein fehlgeschlagenes Aufraeumen macht aus einem fertigen Song keinen Fehler", async () => {
    const { deps } = fakeDeps();
    const erweitert = {
      ...deps,
      aufraeumen: async () => {
        // Windows haelt gern noch ein Handle auf das Kratzverzeichnis.
        throw new Error("EBUSY");
      },
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a")]);
    await c.start();
    expect(c.alleEintraege()[0]?.status).toBe("completed");
  });

  it("ein Abbruch in der Beschaffung behaelt den warmen Worker", async () => {
    const { deps } = fakeDeps();
    const tor = beschaffungsTor();
    let erzeugt = 0;
    const erweitert = {
      ...deps,
      newWorker: () => {
        erzeugt += 1;
        return {
          isAlive: () => true,
          submitJob: async () => {},
          cancelCurrentJob: () => {},
          shutdown: async () => {},
        };
      },
      acquire: (_j: unknown, _d: string, _p: unknown, signal: AbortSignal) =>
        new Promise((res, rej) => {
          tor.melde();
          if (signal.aborted) {
            rej({ kind: "Cancelled", detail: "" });
            return;
          }
          signal.addEventListener("abort", () =>
            rej({ kind: "Cancelled", detail: "" }),
          );
          setTimeout(() => res({ audioPath: "a.m4a" }), 0);
        }),
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a"), job("b")]);
    const laufend = c.start();
    await tor.begonnen;
    c.cancel();
    await laufend;
    // Der Worker hatte nie einen Auftrag - ihn wegzuwerfen wuerde den
    // naechsten Job einen vollen Kaltstart kosten.
    expect(erzeugt).toBe(1);
    expect(c.alleEintraege().find((e) => e.id === "a")?.status).toBe(
      "cancelled",
    );
  });

  it("shutdown bricht eine laufende Beschaffung ab", async () => {
    const { deps } = fakeDeps();
    const tor = beschaffungsTor();
    let abgebrochen = false;
    const erweitert = {
      ...deps,
      acquire: (_j: unknown, _d: string, _p: unknown, signal: AbortSignal) =>
        new Promise((_res, rej) => {
          tor.melde();
          signal.addEventListener("abort", () => {
            abgebrochen = true;
            rej({ kind: "Cancelled", detail: "" });
          });
        }),
    } as unknown as CreationsDeps;
    const c = createCreations(erweitert);
    c.queueAdd([job("a")]);
    const laufend = c.start();
    await tor.begonnen;
    await c.shutdown();
    await laufend;
    expect(abgebrochen).toBe(true);
  });

  it("meldet Vorbereitung und Pipeline-Start, bevor eine Stufe kommt", async () => {
    // Ohne diese beiden Stufen stand die Zeile von "running" bis zur ersten
    // Sidecar-Meldung ohne jede Angabe da - bei kaltem Worker minutenlang.
    const events: Array<{ channel: string; payload: unknown }> = [];
    const deps = {
      newWorker: () => ({
        isAlive: () => true,
        submitJob: async (
          _job: { id: string },
          onProgress?: (stage: string, percent: number) => void,
        ) => {
          onProgress?.("separate", 0.5);
        },
        cancelCurrentJob: () => {},
        shutdown: async () => {},
      }),
      environmentStatus: async () => ({ state: "ready" }),
      workDir: () => "C:/userData/pipeline-cache",
      jobDir: (id: string) => `C:/userData/jobs/${id}`,
      libraryDir: () => "C:/library",
      layout: () => "flat",
      acquire: async () => ({ audioPath: "a.m4a", videoPath: "v.mp4" }),
      schreibeJobDateien: async (_job: unknown, jobDir: string) => ({
        lyricsPath: `${jobDir}/lyrics.txt`,
      }),
      assemble: async () => ({
        songDir: "C:/library/x",
        dirName: "x",
        warnungen: [],
        lowConfidence: false,
      }),
      aufraeumen: async () => {},
      ladeQueue: async () => [],
      speichereQueue: async () => {},
      raeumeCover: async () => {},
      broadcast: (channel: string, payload: unknown) =>
        events.push({ channel, payload: structuredClone(payload) }),
    } as unknown as CreationsDeps;
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();

    const stufen = events
      .filter((e) => e.channel === "event:creations")
      .flatMap((e) => e.payload as Array<{ stage?: string }>)
      .map((e) => e.stage)
      .filter((v): v is string => typeof v === "string");

    expect(stufen).toContain("vorbereiten");
    expect(stufen).toContain("starte");
    // Reihenfolge zaehlt: beide muessen VOR der ersten Sidecar-Stufe stehen.
    expect(stufen.indexOf("vorbereiten")).toBeLessThan(
      stufen.indexOf("separate"),
    );
    expect(stufen.indexOf("starte")).toBeLessThan(stufen.indexOf("separate"));
  });

  it("meldet Fortschritt des laufenden Jobs", async () => {
    const events: Array<{ channel: string; payload: unknown }> = [];
    const deps = {
      newWorker: () => ({
        isAlive: () => true,
        submitJob: async (
          _job: { id: string },
          onProgress?: (stage: string, percent: number) => void,
        ) => {
          onProgress?.("separate", 0.5);
        },
        cancelCurrentJob: () => {},
        shutdown: async () => {},
      }),
      environmentStatus: async () => ({ state: "ready" }),
      workDir: () => "C:/userData/pipeline-cache",
      jobDir: (id: string) => `C:/userData/jobs/${id}`,
      libraryDir: () => "C:/library",
      layout: () => "flat",
      acquire: async () => ({ audioPath: "a.m4a", videoPath: "v.mp4" }),
      schreibeJobDateien: async (_job: unknown, jobDir: string) => ({
        lyricsPath: `${jobDir}/lyrics.txt`,
      }),
      assemble: async () => ({
        songDir: "C:/library/x",
        dirName: "x",
        warnungen: [],
        lowConfidence: false,
      }),
      aufraeumen: async () => {},
      ladeQueue: async () => [],
      speichereQueue: async () => {},
      raeumeCover: async () => {},
      // Snapshot: melde() broadcasts the live entry objects, so the later
      // "paket" stage would overwrite the "separate" we want to observe.
      broadcast: (channel: string, payload: unknown) =>
        events.push({ channel, payload: structuredClone(payload) }),
    } as unknown as CreationsDeps;
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    const mitStufe = events
      .filter((e) => e.channel === "event:creations")
      .flatMap((e) => e.payload as Array<{ stage?: string }>)
      .some((e) => e.stage === "separate");
    expect(mitStufe).toBe(true);
  });

  it("schreibt Liedtext und .lrc in den jobDir und reicht die Pfade weiter", async () => {
    const geschrieben: string[] = [];
    // An array, not a `let x: WorkerJob | null`: assigning inside the
    // callback leaves TypeScript narrowing the variable to null at the
    // assertion below.
    const gesehen: WorkerJob[] = [];
    const c = createCreations({
      ...fakeDeps().deps,
      schreibeJobDateien: async (job, jobDir) => {
        geschrieben.push(job.lyricsText);
        if (job.syncedLyricsText !== undefined) {
          geschrieben.push(job.syncedLyricsText);
        }
        return {
          lyricsPath: join(jobDir, "lyrics.txt"),
          syncedLyricsPath:
            job.syncedLyricsText === undefined
              ? undefined
              : join(jobDir, "synced.lrc"),
        };
      },
      newWorker: () => ({
        submitJob: async (j: WorkerJob) => {
          gesehen.push(j);
        },
        cancelCurrentJob: () => {},
        shutdown: async () => {},
        isAlive: () => true,
      }),
    });
    c.queueAdd([
      {
        ...job("a"),
        lyricsText: "Zeile eins",
        syncedLyricsText: "[00:01.00]x",
      },
    ]);
    await c.start();
    expect(geschrieben).toEqual(["Zeile eins", "[00:01.00]x"]);
    expect(gesehen[0]?.lyricsPath).toContain("lyrics.txt");
    expect(gesehen[0]?.syncedLyricsPath).toContain("synced.lrc");
  });

  it("traegt songDir, dirName und lowConfidence in den fertigen Eintrag", async () => {
    const c = createCreations({
      ...fakeDeps().deps,
      assemble: async () => ({
        songDir: "J:/Songs/Falco - Rock Me Amadeus",
        dirName: "Falco - Rock Me Amadeus",
        warnungen: [],
        lowConfidence: true,
      }),
    });
    c.queueAdd([job("a")]);
    await c.start();
    const e = c.alleEintraege()[0];
    expect(e?.status).toBe("completed");
    expect(e?.songDir).toBe("J:/Songs/Falco - Rock Me Amadeus");
    expect(e?.dirName).toBe("Falco - Rock Me Amadeus");
    expect(e?.lowConfidence).toBe(true);
  });

  it("macht den Job zum Fehler, wenn das Schreiben des Texts scheitert", async () => {
    const c = createCreations({
      ...fakeDeps().deps,
      schreibeJobDateien: async () => {
        throw new Error("Platte voll");
      },
    });
    c.queueAdd([job("a")]);
    await c.start();
    const e = c.alleEintraege()[0];
    expect(e?.status).toBe("failed");
    expect(e?.error).toContain("Platte voll");
  });

  it("laedt wartende Jobs beim Start und startet nichts", async () => {
    let gestartet = false;
    const c = createCreations({
      ...fakeDeps().deps,
      ladeQueue: async () => [job("a"), job("zwei")],
      newWorker: () => {
        gestartet = true;
        return {
          isAlive: () => true,
          submitJob: async () => {},
          cancelCurrentJob: () => {},
          shutdown: async () => {},
        };
      },
    });
    await c.initialisiere();
    expect(c.alleEintraege().map((e) => e.status)).toEqual([
      "queued",
      "queued",
    ]);
    expect(c.wartendeIds()).toEqual(["a", "zwei"]);
    // Ein Programmstart darf sich die GPU nicht unaufgefordert nehmen.
    expect(gestartet).toBe(false);
  });

  it("speichert bei jeder Aenderung der Queue", async () => {
    const gespeichert: number[] = [];
    const c = createCreations({
      ...fakeDeps().deps,
      speichereQueue: async (jobs) => {
        gespeichert.push(jobs.length);
      },
    });
    c.queueAdd([job("a"), job("zwei")]);
    c.queueRemove("zwei");
    c.queueClear();
    await Bun.sleep(1);
    expect(gespeichert).toEqual([2, 1, 0]);
  });

  it("nimmt einen begonnenen Job aus der persistierten Queue", async () => {
    const gespeichert: number[] = [];
    const c = createCreations({
      ...fakeDeps().deps,
      speichereQueue: async (jobs) => {
        gespeichert.push(jobs.length);
      },
    });
    c.queueAdd([job("a")]);
    await c.start();
    // Nur wartende Jobs werden persistiert: nach dem Griff in die Queue ist
    // sie leer, ein Absturz weckt den halb gelaufenen Job nicht wieder.
    expect(gespeichert).toEqual([1, 0]);
  });

  it("shutdown loescht die persistierte Queue nicht", async () => {
    const gespeichert: number[] = [];
    const c = createCreations({
      ...fakeDeps().deps,
      speichereQueue: async (jobs) => {
        gespeichert.push(jobs.length);
      },
    });
    c.queueAdd([job("a")]);
    await c.shutdown();
    await Bun.sleep(1);
    // Das Leeren beim Beenden ist keine Nutzerentscheidung - die Datei muss
    // den Programmschluss ueberleben.
    expect(gespeichert).toEqual([1]);
  });

  it("raeumt die Cover-Kandidaten weg, sobald ein Job die Queue verlaesst", async () => {
    const geraeumt: string[] = [];
    const c = createCreations({
      ...fakeDeps().deps,
      raeumeCover: async (id) => {
        geraeumt.push(id);
      },
    });
    c.queueAdd([job("a"), job("b"), job("c")]);
    c.queueRemove("b");
    await c.start();
    // "b" von Hand entfernt, "a" und "c" nach ihrem Durchlauf.
    expect(geraeumt.sort()).toEqual(["a", "b", "c"]);
    c.queueAdd([job("x"), job("y")]);
    c.queueClear();
    expect(geraeumt.slice(3).sort()).toEqual(["x", "y"]);
  });

  it("ein fehlgeschlagenes Cover-Aufraeumen macht keinen Fehler aus dem Job", async () => {
    const c = createCreations({
      ...fakeDeps().deps,
      raeumeCover: async () => {
        throw new Error("EBUSY");
      },
    });
    c.queueAdd([job("a")]);
    await c.start();
    expect(c.alleEintraege()[0]?.status).toBe("completed");
  });

  it("bricht die Queue nicht ab, wenn das Speichern scheitert", async () => {
    const { deps, events } = fakeDeps();
    const c = createCreations({
      ...deps,
      speichereQueue: async () => {
        throw new Error("Platte voll");
      },
    });
    expect(c.queueAdd([job("a")])).toBe(1);
    await Bun.sleep(1);
    const fehler = events
      .filter((e) => e.channel === "event:error")
      .map((e) => (e.payload as { message: string }).message);
    expect(fehler.join(" ")).toContain("Platte voll");
  });
});

describe("Warnungen aus dem Paketbau", () => {
  it("gehen als Code an die UI, nicht als fertiger Satz", async () => {
    // Der Main-Prozess kennt die UI-Sprache nicht; ein deutscher Satz aus
    // core/ stuende in der englischen Oberflaeche. Der Renderer uebersetzt
    // den Code.
    const { deps, events } = fakeDeps();
    (deps as { assemble: unknown }).assemble = async () => ({
      songDir: "C:/library/Interpret - Titel",
      dirName: "Interpret - Titel",
      warnungen: ["coverNotFound"],
      lowConfidence: false,
    });
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    const warnung = events.find(
      (e) =>
        e.channel === "event:error" &&
        (e.payload as { context?: string }).context === "warnung",
    );
    expect(warnung).toBeDefined();
    expect((warnung?.payload as { code?: string } | undefined)?.code).toBe(
      "coverNotFound",
    );
  });
});

describe("creation queue and the GPU lock", () => {
  it("submits the worker job under the GPU lock labelled create", async () => {
    const { deps, bearbeitet } = fakeDeps();
    const labels: string[] = [];
    const lock = createGpuLock();
    deps.gpu = {
      onYield: lock.onYield,
      withGpu: (label, fn, signal) => {
        labels.push(label);
        return lock.withGpu(label, fn, signal);
      },
    };
    const c = createCreations(deps);
    c.queueAdd([job("a"), job("b")]);
    await c.start();
    expect(bearbeitet).toEqual(["a", "b"]);
    expect(labels).toEqual(["create", "create"]);
  });

  it("a cancel while waiting for the GPU ends the job at once and never submits it", async () => {
    const { deps, bearbeitet } = fakeDeps();
    const lock = createGpuLock();
    deps.gpu = lock;
    let release!: () => void;
    const stems = lock.withGpu(
      "stems",
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    let killed = 0;
    const worker = deps.newWorker();
    worker.cancelCurrentJob = () => {
      killed++;
    };
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    const running = c.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(bearbeitet).toEqual([]);
    c.cancel();
    // Resolves while the stem separation still holds the GPU.
    await running;
    expect(bearbeitet).toEqual([]);
    // The idle worker was not holding the job, so it is not killed.
    expect(killed).toBe(0);
    expect(c.alleEintraege()[0]?.status).toBe("cancelled");
    release();
    await stems;
  });

  it("shuts the idle worker down when another GPU label is next", async () => {
    const { deps } = fakeDeps();
    const lock = createGpuLock();
    deps.gpu = lock;
    let shutdowns = 0;
    const worker = deps.newWorker();
    worker.shutdown = async () => {
      shutdowns++;
    };
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    await c.start();
    expect(shutdowns).toBe(0);
    await lock.withGpu("create", async () => {});
    expect(shutdowns).toBe(0);
    let seen = -1;
    await lock.withGpu("stems", async () => {
      seen = shutdowns;
    });
    expect(seen).toBe(1);
  });

  it("never shuts the worker down while it holds a job", async () => {
    const { deps } = fakeDeps();
    const lock = createGpuLock();
    const hooks: Array<() => Promise<void>> = [];
    deps.gpu = {
      withGpu: lock.withGpu,
      onYield: (label, hook) => {
        if (label === "create") hooks.push(hook);
        return () => {};
      },
    };
    let shutdowns = 0;
    let finishJob!: () => void;
    const worker = deps.newWorker();
    worker.shutdown = async () => {
      shutdowns++;
    };
    worker.submitJob = () =>
      new Promise<void>((r) => {
        finishJob = r;
      });
    const c = createCreations(deps);
    c.queueAdd([job("a")]);
    const running = c.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(hooks).toHaveLength(1);
    await hooks[0]?.();
    expect(shutdowns).toBe(0);
    finishJob();
    await running;
    await hooks[0]?.();
    expect(shutdowns).toBe(1);
  });
});

describe("fehlerText", () => {
  it("words a typed failure by its detail, else by its kind", () => {
    expect(fehlerText({ kind: "DownloadFailed", detail: "no network" })).toBe(
      "no network",
    );
    expect(fehlerText({ kind: "Cancelled" })).toBe("Cancelled");
  });

  it("unpacks a typed failure that arrives as JSON in an Error message", () => {
    const wrapped = new Error(
      JSON.stringify({ kind: "DownloadFailed", detail: "Invalid browser" }),
    );
    expect(fehlerText(wrapped)).toBe("Invalid browser");
    expect(fehlerText(new Error(JSON.stringify({ kind: "Cancelled" })))).toBe(
      "Cancelled",
    );
  });

  it("leaves an ordinary message as it is, JSON-looking or not", () => {
    expect(fehlerText(new Error("disk full"))).toBe("disk full");
    expect(fehlerText(new Error('{"a":1}'))).toBe('{"a":1}');
    expect(fehlerText("plain")).toBe("plain");
  });
});
