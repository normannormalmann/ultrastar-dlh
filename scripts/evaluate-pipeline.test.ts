// scripts/evaluate-pipeline.test.ts
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "bun:test";
import {
  besorgeLrc,
  evalPfade,
  gecachteLrc,
  gueltigerLaufName,
  lyricsAusReferenz,
  songId,
  stelleAudioBereit,
} from "./evaluate-pipeline.ts";

describe("lyricsAusReferenz", () => {
  it("baut mehrere Woerter zurueck, nicht eine verschmolzene Silbe", () => {
    // Erfundene Platzhalterwoerter: das Trennzeichen zwischen Woertern ist
    // ein Leerzeichen am Ende der jeweils letzten Silbe eines Worts. Ohne
    // dieses Leerzeichen wuerden alle Silben einer Zeile zu einem Wort
    // verschmelzen (gemessen: 1,09 statt 4,49 Woerter/Zeile).
    const referenzMitTrennern = [
      "#BPM:120",
      "#GAP:0",
      ": 0 4 5 Fuu ",
      ": 4 4 5 Bar ",
      ": 8 4 5 Baz",
      "E",
      "",
    ].join("\n");

    const zeilen = lyricsAusReferenz(referenzMitTrennern);
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]?.split(" ")).toHaveLength(3);
    expect(zeilen[0]).not.toMatch(/ {2}/);
  });

  it("verschmilzt Silben desselben Worts ohne Leerzeichen dazwischen", () => {
    const referenzOhneTrenner = [
      "#BPM:120",
      "#GAP:0",
      ": 0 4 5 Fuu",
      ": 4 4 5 bar",
      "E",
      "",
    ].join("\n");

    expect(lyricsAusReferenz(referenzOhneTrenner)).toEqual(["Fuubar"]);
  });
});

describe("lyricsAusReferenz: Duette", () => {
  it("ordnet die Zeilen eines Duetts nach Zeit, damit die Pipeline dieselbe Folge sieht wie der Vergleich", () => {
    // parseReferenceTxt sortiert die Referenzsilben eines Duetts nach
    // Onset. Bekaeme die Pipeline die Lyrics weiter blockweise (P1, dann
    // P2), wuerde sie Text in einer Reihenfolge ausrichten, in der er nie
    // gesungen wird, und der Vergleich misst Alignment-Fehler, die keine
    // sind.
    const duett = [
      "#BPM:120",
      "#GAP:0",
      "P1",
      ": 0 4 5 Eins ",
      "- 4",
      ": 8 4 5 Drei ",
      "P2",
      ": 4 4 5 Zwei ",
      "E",
      "",
    ].join("\n");

    expect(lyricsAusReferenz(duett)).toEqual(["Eins", "Zwei", "Drei"]);
  });

  it("beginnt beim Stimmenwechsel eine neue Zeile, auch ohne Umbruchzeile davor", () => {
    const duett = ["#BPM:120", "P1", ": 0 4 5 Eins ", "P2", ": 4 4 5 Zwei ", "E", ""].join("\n");

    expect(lyricsAusReferenz(duett)).toEqual(["Eins", "Zwei"]);
  });
});

describe("songId", () => {
  it("is stable and safe as a folder name", () => {
    const id = songId("D:/Ultrastar/Künstler - Titel (Live) [2020]");
    expect(id).toBe(songId("D:/Ultrastar/Künstler - Titel (Live) [2020]"));
    expect(id).toMatch(/^[A-Za-z0-9-]+-[0-9a-f]{10}$/);
    expect(songId("/lib/Künstler - Titel (Live) [2020]", "linux")).toMatch(/^Kunstler-Titel-Live-2020-[0-9a-f]{10}$/);
    expect(songId("D:/lib/Künstler - Titel (Live) [2020]", "win32")).toMatch(/^kunstler-titel-live-2020-[0-9a-f]{10}$/);
  });

  it("the same folder name in another place is another song", () => {
    expect(songId("D:/a/Song")).not.toBe(songId("D:/b/Song"));
  });

  it("separators, a trailing slash and (on Windows) case do not change it", () => {
    expect(songId("D:/a/Song/", "win32")).toBe(songId("D:/a/Song", "win32"));
    expect(songId("D:/A/SONG", "win32")).toBe(songId("D:/a/song", "win32"));
    expect(songId("/a/Song", "linux")).not.toBe(songId("/a/song", "linux"));
    if (process.platform === "win32")
      expect(songId("D:\\a\\Song")).toBe(songId("D:/a/Song"));
  });

  it("a name without a usable character still gives an id, long names are cut", () => {
    expect(songId("D:/a/日本語")).toMatch(/^song-[0-9a-f]{10}$/);
    expect(songId(`D:/a/${"x".repeat(200)}`).length).toBe(40 + 1 + 10);
  });
});

describe("evalPfade", () => {
  it("separates what belongs to a run from what all runs share", () => {
    const p = evalPfade("E:/eval", "basis4", "D:/lib/Song");
    const id = songId("D:/lib/Song");
    expect(p.laufDir).toBe(join("E:/eval", "basis4", id));
    expect(p.songData).toBe(join("E:/eval", "basis4", id, "song_data.json"));
    expect(p.geteiltDir).toBe(join("E:/eval", "_shared", id));
    expect(p.lyrics).toBe(join("E:/eval", "_shared", id, "lyrics.txt"));
    expect(p.audio).toBe(join("E:/eval", "_shared", id, "audio.wav"));
    expect(p.lrc).toBe(join("E:/eval", "_shared", id, "synced-lyrics.lrc"));
  });

  it("no run can be named like the shared folder or leave the area", () => {
    expect(gueltigerLaufName("basis4")).toBe(true);
    expect(gueltigerLaufName("_shared")).toBe(false);
    expect(gueltigerLaufName("../x")).toBe(false);
    expect(gueltigerLaufName("a/b")).toBe(false);
    expect(gueltigerLaufName("")).toBe(false);
  });
});

/** Every file below `dir` with size, change time and content hash. */
const snapshot = async (dir: string): Promise<Record<string, string>> => {
  const result: Record<string, string> = {};
  for (const name of (await readdir(dir, { recursive: true })).sort()) {
    const info = await stat(join(dir, name));
    if (!info.isFile()) continue;
    const hash = createHash("sha256").update(await readFile(join(dir, name))).digest("hex");
    result[name] = `${info.size}:${info.mtimeMs}:${hash}`;
  }
  return result;
};

describe("audio and LRC never land in the song folder", () => {
  const referenz = "#MP3:video.mp4\n#BPM:150\n: 0 4 7 la\nE\n";

  it("a plain audio file is used where it is", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eval-audio-"));
    try {
      const song = join(dir, "song");
      await mkdir(song);
      await writeFile(join(song, "song.ogg"), "ogg");
      const audio = await stelleAudioBereit(song, "#MP3:song.ogg\n", join(dir, "shared", "audio.wav"), () => {
        throw new Error("must not extract");
      });
      expect(audio).toBe(join(song, "song.ogg"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("a container is extracted into the shared area, once", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eval-audio-"));
    try {
      const song = join(dir, "song");
      const shared = join(dir, "shared");
      await mkdir(song);
      await mkdir(shared);
      await writeFile(join(song, "video.mp4"), "mp4");
      const before = await snapshot(song);
      const calls: string[] = [];
      const extract = async (quelle: string, ziel: string): Promise<void> => {
        calls.push(`${quelle} -> ${ziel}`);
        await writeFile(ziel, "wav-bytes");
      };
      const ziel = join(shared, "audio.wav");
      expect(await stelleAudioBereit(song, referenz, ziel, extract)).toBe(ziel);
      expect(await stelleAudioBereit(song, referenz, ziel, extract)).toBe(ziel);
      // Written under a provisional name that still ends in .wav (ffmpeg
      // picks the format by it), then renamed.
      expect(calls).toEqual([`${join(song, "video.mp4")} -> ${join(shared, "audio.partial.wav")}`]);
      expect(await readdir(shared)).toEqual(["audio.wav"]);
      expect(await snapshot(song)).toEqual(before);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("audio an earlier run left in the song folder is copied, not extracted again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eval-audio-"));
    try {
      const song = join(dir, "song");
      const shared = join(dir, "shared");
      await mkdir(song);
      await mkdir(shared);
      await writeFile(join(song, "video.mp4"), "mp4");
      await writeFile(join(song, ".eval-audio.wav"), "the bytes the earlier runs measured");
      const before = await snapshot(song);
      const ziel = join(shared, "audio.wav");
      const audio = await stelleAudioBereit(song, referenz, ziel, () => {
        throw new Error("must not extract");
      });
      expect(audio).toBe(ziel);
      expect(await readFile(ziel, "utf8")).toBe("the bytes the earlier runs measured");
      expect(await snapshot(song)).toEqual(before);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("a failed extraction leaves no half file behind", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eval-audio-"));
    const errors = console.error;
    console.error = () => {};
    try {
      const song = join(dir, "song");
      const shared = join(dir, "shared");
      await mkdir(song);
      await mkdir(shared);
      await writeFile(join(song, "video.mp4"), "mp4");
      const audio = await stelleAudioBereit(song, referenz, join(shared, "audio.wav"), async (_q, ziel) => {
        await writeFile(ziel, "half");
        throw new Error("ffmpeg died");
      });
      expect(audio).toBeNull();
      expect(await readdir(shared)).toEqual([]);
    } finally {
      console.error = errors;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("an LRC in the song folder is read, a fetched one goes to the shared area", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eval-lrc-"));
    try {
      const song = join(dir, "song");
      const shared = join(dir, "shared");
      await mkdir(song);
      await mkdir(shared);
      const ziel = join(shared, "synced-lyrics.lrc");
      expect(await gecachteLrc(song, ziel)).toBeNull();

      const anfrage = { artist: "A", title: "T", durationSec: 100 };
      expect(await besorgeLrc(anfrage, ziel, async () => null)).toBeNull();
      expect(await readdir(shared)).toEqual([]);
      expect(await besorgeLrc(anfrage, ziel, async () => "[00:01.00]la")).toBe(ziel);
      expect(await readFile(ziel, "utf8")).toBe("[00:01.00]la");
      expect(await readdir(song)).toEqual([]);
      expect(await gecachteLrc(song, ziel)).toBe(ziel);

      // One an earlier run left in the song folder wins: later runs must
      // see the anchors their predecessors saw.
      await writeFile(join(song, "synced-lyrics.lrc"), "[00:02.00]alt");
      expect(await gecachteLrc(song, ziel)).toBe(join(song, "synced-lyrics.lrc"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/**
 * Stands in for the Python sidecar: writes a valid song_data.json next to
 * --out and publishes what the real one publishes there (both stems and
 * originalPitch.json). Its arguments are appended to a log beside it.
 */
const FAKE_SIDECAR = `
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const out = arg("--out");
const dir = dirname(out);
mkdirSync(dir, { recursive: true });
readFileSync(arg("--audio"));
appendFileSync(join(import.meta.dir, "calls.jsonl"), JSON.stringify({
  audio: arg("--audio"), out, language: arg("--language"),
  lyrics: readFileSync(arg("--lyrics-file"), "utf8"),
  lrc: process.argv.includes("--synced-lyrics") ? arg("--synced-lyrics") : null,
}) + "\\n");
console.log('@@PROGRESS {"stage":"notes","percent":1}');
// 100 ms per beat at BPM 150; the voice sings the pitches of the notes,
// except that the third note has no measured pitch.
const points = [];
for (let ms = 1000; ms < 1400; ms += 16) points.push({ ms, pitch: 7.2 });
for (let ms = 1400; ms < 1800; ms += 16) points.push({ ms, pitch: 9 });
writeFileSync(join(dir, "originalPitch.json"), JSON.stringify({ midiOffset: 60, points }));
writeFileSync(join(dir, "vocals.wav"), "x".repeat(4096));
writeFileSync(join(dir, "instrumental.wav"), "y".repeat(4096));
writeFileSync(out, JSON.stringify({
  schemaVersion: 2, bpm: 150, gap: 1000, language: arg("--language"),
  notes: [
    { beat: 0, length: 4, pitch: 7, syllable: "Hal", confidence: 0.9, pitchStatus: "measured" },
    { beat: 4, length: 4, pitch: 9, syllable: "lo ", confidence: 0.9, pitchStatus: "measured" },
    { beat: 10, length: 2, pitch: 0, syllable: "Welt", confidence: 0, pitchStatus: "missing" },
  ],
  lineBreaks: [],
  meta: { durationSec: 3, device: "cpu", stageVersions: { pitch: "fake" }, warnings: [], lowConfidence: false },
}));
`;

const REFERENZ_TXT = [
  "#TITLE:Titel",
  "#ARTIST:Interpret",
  "#MP3:song.ogg",
  "#BPM:150",
  "#GAP:1000",
  ": 0 4 7 Hal",
  ": 4 4 9 lo ",
  ": 10 2 11 Welt",
  "E",
  "",
].join("\n");

const runScript = (
  args: string[],
  env: Record<string, string>,
): Promise<{ code: number; stdout: string; stderr: string }> =>
  new Promise((done, fail) => {
    const child = spawn(process.execPath, ["run", join(import.meta.dir, "evaluate-pipeline.ts"), ...args], {
      cwd: join(import.meta.dir, ".."),
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (t: string) => {
      stdout += t;
    });
    child.stderr.setEncoding("utf8").on("data", (t: string) => {
      stderr += t;
    });
    child.on("error", fail);
    child.on("close", (code) => done({ code: code ?? 1, stdout, stderr }));
  });

describe("evaluate-pipeline.ts, the whole run with a stand-in sidecar", () => {
  it(
    "writes nothing into the song folders, keeps the small files of the run and scores singability",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "eval-e2e-"));
      try {
        // A "library" with two songs: plain audio, and a video container
        // with what earlier runs left behind (extracted audio, an LRC).
        const library = join(root, "library");
        const songA = join(library, "Interpret - Titel");
        const songB = join(library, "Anderer - Film");
        await mkdir(songA, { recursive: true });
        await mkdir(songB, { recursive: true });
        await writeFile(join(songA, "song.txt"), REFERENZ_TXT);
        await writeFile(join(songA, "song.ogg"), "ogg-bytes");
        await writeFile(join(songA, "cover.jpg"), "jpg-bytes");
        await writeFile(join(songB, "song.txt"), REFERENZ_TXT.replace("#MP3:song.ogg", "#MP3:video.mp4"));
        await writeFile(join(songB, "video.mp4"), "mp4-bytes");
        await writeFile(join(songB, ".eval-audio.wav"), "wav-of-an-earlier-run");
        await writeFile(join(songB, "synced-lyrics.lrc"), "[00:01.00]Hallo");
        const before = await snapshot(library);

        const tools = join(root, "tools");
        await mkdir(tools);
        const sidecar = join(tools, "fakeSidecar.ts");
        await writeFile(sidecar, FAKE_SIDECAR);
        const manifest = join(root, "manifest.json");
        await writeFile(
          manifest,
          JSON.stringify({
            language: "de",
            songs: [
              { artist: "Interpret", title: "Titel", songDir: songA, language: "en" },
              { artist: "Anderer", title: "Film", songDir: songB },
            ],
          }),
        );
        const evalDir = join(root, "eval");
        const out = join(root, "block.json");

        // --out without --run is refused before anything runs.
        const refused = await runScript([manifest, "--out", out, "--eval-dir", evalDir], {
          PIPELINE_PYTHON: sidecar,
        });
        expect(refused.code).toBe(2);
        expect(refused.stderr).toContain("--run");
        expect(await readdir(root)).not.toContain("eval");

        const run = await runScript(
          [manifest, "--out", out, "--run", "probe", "--eval-dir", evalDir, "--kein-lrc-abruf"],
          { PIPELINE_PYTHON: sidecar },
        );
        expect(run.stderr).not.toContain("FEHLER");
        expect(run.code).toBe(0);

        // 1. The library is byte for byte what it was, and has no new file.
        expect(await snapshot(library)).toEqual(before);

        // 2. The run's folder keeps the small files; the stems are gone.
        const idA = songId(songA);
        const idB = songId(songB);
        expect((await readdir(evalDir)).sort()).toEqual(["_shared", "probe"]);
        expect((await readdir(join(evalDir, "probe"))).sort()).toEqual([idA, idB].sort());
        for (const id of [idA, idB]) {
          expect((await readdir(join(evalDir, "probe", id))).sort()).toEqual([
            "originalPitch.json",
            "song_data.json",
          ]);
        }
        expect(await readdir(join(evalDir, "_shared", idA))).toEqual(["lyrics.txt"]);
        expect((await readdir(join(evalDir, "_shared", idB))).sort()).toEqual(["audio.wav", "lyrics.txt"]);
        expect(await readFile(join(evalDir, "_shared", idB, "audio.wav"), "utf8")).toBe("wav-of-an-earlier-run");

        // 3. What the sidecar was handed.
        const calls = (await readFile(join(tools, "calls.jsonl"), "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(calls).toEqual([
          {
            audio: join(songA, "song.ogg"),
            out: join(evalDir, "probe", idA, "song_data.json"),
            language: "en",
            lyrics: "Hallo Welt\n",
            lrc: null,
          },
          {
            audio: join(evalDir, "_shared", idB, "audio.wav"),
            out: join(evalDir, "probe", idB, "song_data.json"),
            language: "de",
            lyrics: "Hallo Welt\n",
            lrc: join(songB, "synced-lyrics.lrc"),
          },
        ]);

        // 4. The rows.
        const block = JSON.parse(await readFile(out, "utf8"));
        expect(block.fehlschlaege).toEqual([]);
        expect(block.modelle).toEqual({ pitch: "fake" });
        expect(block.songs.map((z: { name: string }) => z.name)).toEqual([
          "Interpret - Titel",
          "Anderer - Film",
        ]);
        const [a, b] = block.songs;
        expect(a.language).toBe("en");
        expect(b.language).toBe("de");
        expect(a.songId).toBe(idA);
        expect(a.lrc).toBe(false);
        expect(b.lrc).toBe(true);
        expect(a.m.paare).toBe(3);
        expect(a.m.anteilUnter50ms).toBe(1);
        expect(a.anteilOhneTonhoehe).toBeCloseTo(1 / 3, 9);
        // Ours: two sung notes of 400 ms hit throughout, the third is
        // freestyle (no pitch) and counts as missed time: 80 of 100 samples.
        expect(a.singbar).toMatchObject({
          treffer: 1,
          trefferAnzahl: 80,
          samplesWertbar: 80,
          samplesGesamt: 100,
          singbarGesamt: 0.8,
          wertbarAnteil: 0.8,
          noten: 3,
          notenWertbar: 2,
        });
        // The reference charts the third note as sung, but no voice is
        // there: its samples are scoreable and missed.
        expect(a.singbarReferenz).toMatchObject({
          trefferAnzahl: 80,
          samplesWertbar: 100,
          samplesGesamt: 100,
          treffer: 0.8,
          singbarGesamt: 0.8,
          wertbarAnteil: 1,
        });
        expect(a.referenz.passt).toBe(true);
        expect(a.referenz.besterVersatzMs).toBe(0);
        expect(a.referenz.abdeckung0).toBeGreaterThan(0.7);
        expect(b.singbar).toEqual(a.singbar);
        expect(b.singbarReferenz).toEqual(a.singbarReferenz);
        expect(b.referenz).toEqual(a.referenz);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
