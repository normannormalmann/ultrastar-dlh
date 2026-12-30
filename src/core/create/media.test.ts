import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import { Effect } from "effect";
import {
  acquireMedia,
  durationFromBanner,
  sampleRateFromBanner,
  videoIdAusLink,
} from "./media.ts";

const jobDir = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), "media-test-"));

describe("videoIdAusLink", () => {
  it("erkennt die drei gebraeuchlichen Linkformen", () => {
    expect(videoIdAusLink("https://youtu.be/abc12345678")).toBe("abc12345678");
    expect(videoIdAusLink("https://www.youtube.com/watch?v=abc12345678")).toBe(
      "abc12345678",
    );
    expect(videoIdAusLink("https://www.youtube.com/embed/abc12345678")).toBe(
      "abc12345678",
    );
  });

  it("liefert null bei fremden Adressen", () => {
    expect(videoIdAusLink("https://example.com/x")).toBeNull();
  });
});

describe("acquireMedia", () => {
  it("laedt Video, extrahiert die Tonspur und holt das Thumbnail", async () => {
    const dir = await jobDir();
    const ffmpegAufrufe: string[][] = [];
    const ergebnis = await Effect.runPromise(
      acquireMedia({
        quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
        jobDir: dir,
        deps: {
          downloadVideo: (_link, ziel) =>
            Effect.promise(async () => {
              await writeFile(ziel, "video");
            }),
          runFfmpeg: async (args) => {
            ffmpegAufrufe.push(args);
            await writeFile(args[args.length - 1] as string, "audio");
          },
          fetchFn: (async () =>
            new Response(new Uint8Array([9, 9]), {
              status: 200,
            })) as unknown as typeof fetch,
        },
      }),
    );
    expect(ergebnis.videoPath).toBe(join(dir, "video.mp4"));
    expect(ergebnis.audioPath).toBe(join(dir, "audio.m4a"));
    expect(ergebnis.coverKandidat).toBe(join(dir, "thumbnail.jpg"));
    expect(await readFile(join(dir, "thumbnail.jpg"))).toEqual(
      Buffer.from([9, 9]),
    );
    expect(ffmpegAufrufe).toHaveLength(1);
  });

  it("ein fehlendes Thumbnail ist kein Fehler", async () => {
    const dir = await jobDir();
    const ergebnis = await Effect.runPromise(
      acquireMedia({
        quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
        jobDir: dir,
        deps: {
          downloadVideo: (_l, ziel) =>
            Effect.promise(async () => {
              await writeFile(ziel, "video");
            }),
          runFfmpeg: async (args) => {
            await writeFile(args[args.length - 1] as string, "audio");
          },
          fetchFn: (async () =>
            new Response("weg", { status: 404 })) as unknown as typeof fetch,
        },
      }),
    );
    expect(ergebnis.coverKandidat).toBeUndefined();
    expect(ergebnis.audioPath).toBe(join(dir, "audio.m4a"));
  });

  it("meldet einen gescheiterten Download typisiert", async () => {
    const dir = await jobDir();
    const fehler = await Effect.runPromise(
      Effect.either(
        acquireMedia({
          quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
          jobDir: dir,
          deps: {
            downloadVideo: () => Effect.fail(new Error("yt-dlp weg")),
            runFfmpeg: async () => {},
          },
        }),
      ),
    );
    expect(fehler._tag).toBe("Left");
    if (fehler._tag === "Left") {
      expect(fehler.left.kind).toBe("DownloadFailed");
    }
  });

  it("meldet einen Abbruch typisiert, statt weiterzulaufen", async () => {
    const dir = await jobDir();
    const controller = new AbortController();
    controller.abort();
    const fehler = await Effect.runPromise(
      Effect.either(
        acquireMedia({
          quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
          jobDir: dir,
          signal: controller.signal,
          deps: {
            downloadVideo: (_l, ziel) =>
              Effect.promise(async () => {
                await writeFile(ziel, "video");
              }),
            runFfmpeg: async () => {},
          },
        }),
      ),
    );
    expect(fehler._tag).toBe("Left");
    if (fehler._tag === "Left") expect(fehler.left.kind).toBe("Cancelled");
  });

  it("meldet einen Abbruch mitten im Download als Cancelled, nicht als Fehler", async () => {
    const dir = await jobDir();
    const controller = new AbortController();
    const fehler = await Effect.runPromise(
      Effect.either(
        acquireMedia({
          quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
          jobDir: dir,
          signal: controller.signal,
          deps: {
            // Wie das echte yt-dlp: der Abbruch toetet den Prozess, der
            // danach mit einem gewoehnlichen Fehler endet. Nur das Signal
            // verraet, dass das der Nutzer war.
            downloadVideo: () =>
              Effect.suspend(() => {
                controller.abort();
                return Effect.fail(new Error("yt-dlp beendet (Signal)"));
              }),
            runFfmpeg: async () => {},
          },
        }),
      ),
    );
    expect(fehler._tag).toBe("Left");
    if (fehler._tag === "Left") expect(fehler.left.kind).toBe("Cancelled");
  });

  it("legt das Kratzverzeichnis an, statt sich darauf zu verlassen", async () => {
    const wurzel = await jobDir();
    const dir = join(wurzel, "noch-nicht-da");
    const ergebnis = await Effect.runPromise(
      acquireMedia({
        quelle: { kind: "youtube", url: "https://youtu.be/abc12345678" },
        jobDir: dir,
        deps: {
          downloadVideo: (_l, ziel) =>
            Effect.promise(async () => {
              await writeFile(ziel, "video");
            }),
          runFfmpeg: async (args) => {
            await writeFile(args[args.length - 1] as string, "audio");
          },
          fetchFn: (async () =>
            new Response("weg", { status: 404 })) as unknown as typeof fetch,
        },
      }),
    );
    expect(ergebnis.audioPath).toBe(join(dir, "audio.m4a"));
  });

  it("reicht eine lokale Datei durch und zieht ihr eingebettetes Bild", async () => {
    const dir = await jobDir();
    const quelle = join(dir, "eigene.mp3");
    await writeFile(quelle, "ton");
    const ergebnis = await Effect.runPromise(
      acquireMedia({
        quelle: { kind: "datei", pfad: quelle },
        jobDir: dir,
        deps: {
          runFfmpeg: async (args) => {
            await writeFile(args[args.length - 1] as string, "bild");
          },
        },
      }),
    );
    expect(ergebnis.audioPath).toBe(quelle);
    expect(ergebnis.videoPath).toBeUndefined();
    expect(ergebnis.coverKandidat).toBe(join(dir, "embedded.jpg"));
  });

  it("meldet eine unlesbare lokale Datei", async () => {
    const dir = await jobDir();
    const fehler = await Effect.runPromise(
      Effect.either(
        acquireMedia({
          quelle: { kind: "datei", pfad: join(dir, "gibtsnicht.mp3") },
          jobDir: dir,
          deps: { runFfmpeg: async () => {} },
        }),
      ),
    );
    expect(fehler._tag).toBe("Left");
    if (fehler._tag === "Left") {
      expect(fehler.left.kind).toBe("UnreadableFile");
    }
  });
});

describe("sampleRateFromBanner", () => {
  it("reads the first audio stream's rate, past a video stream", () => {
    const banner = [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'video.mp4':",
      "  Stream #0:0[0x1](und): Video: h264 (High), yuv420p, 1920x1080, 30000 Hz, 25 fps",
      "  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s (default)",
      "At least one output file must be specified",
    ].join("\n");
    expect(sampleRateFromBanner(banner)).toBe(48000);
  });

  it("returns null without an audio stream", () => {
    expect(sampleRateFromBanner("Stream #0:0: Video: h264, 25 fps")).toBeNull();
  });
});

describe("durationFromBanner", () => {
  it("reads the input duration in seconds", () => {
    const banner = [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'video.mp4':",
      "  Duration: 01:02:03.45, start: 0.000000, bitrate: 1234 kb/s",
    ].join("\n");
    expect(durationFromBanner(banner)).toBeCloseTo(3723.45, 5);
  });

  it("returns null when the duration is missing or unknown", () => {
    expect(durationFromBanner("Duration: N/A, bitrate: N/A")).toBeNull();
    expect(durationFromBanner("")).toBeNull();
  });
});
