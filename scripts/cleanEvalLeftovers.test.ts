import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { leftoversToDelete } from "./cleanEvalLeftovers.ts";

const DOWNLOADED = "#TITLE:T\n#ARTIST:A\n#MP3:video.mp4\n#VIDEO:video.mp4\n#BPM:300\n: 0 4 5 la\nE\n";
const PIPELINE_TRACE = JSON.stringify({ midiOffset: 60, points: [{ ms: 16, pitch: 7.2 }] });

const folder = (
  files: string[],
  songTxt: string | null = DOWNLOADED,
  originalPitchText: string | null = files.some((f) => f.toLowerCase() === "originalpitch.json")
    ? PIPELINE_TRACE
    : null,
) => ({ files, songTxt, originalPitchText });

describe("leftoversToDelete", () => {
  test("a downloaded song the old evaluation ran over loses exactly its leftovers", () => {
    const files = [
      "song.txt",
      "cover.jpg",
      "video.mp4",
      "synced-lyrics.lrc",
      ".eval-lyrics.txt",
      ".eval-audio.wav",
      ".eval-song-data.json",
      "vocals.wav",
      "instrumental.wav",
      "originalPitch.json",
    ];
    expect(leftoversToDelete(folder(files)).sort()).toEqual(
      [
        ".eval-audio.wav",
        ".eval-lyrics.txt",
        ".eval-song-data.json",
        "instrumental.wav",
        "originalPitch.json",
        "vocals.wav",
      ].sort(),
    );
  });

  test("a clean folder has nothing to delete", () => {
    expect(leftoversToDelete(folder(["song.txt", "cover.jpg", "video.mp4", "synced-lyrics.lrc"]))).toEqual([]);
    expect(leftoversToDelete(folder([]))).toEqual([]);
  });

  test("never names the LRC, song.txt, covers, videos or audio", () => {
    const precious = [
      "song.txt",
      "synced-lyrics.lrc",
      "cover.jpg",
      "background.png",
      "video.mp4",
      "song.ogg",
      "song.mp3",
      "audio.wav",
      "vocals.ogg",
      "instrumental.ogg",
      "vocals-0a1b2c3d-0000-4000-8000-000000000000.wav",
      "sync-hints.json",
      "notes.eval-backup.txt",
    ];
    const everything = [...precious.filter((f) => f !== "sync-hints.json"), ".eval-lyrics.txt", "vocals.wav"];
    const removed = leftoversToDelete(folder(everything));
    expect(removed.sort()).toEqual([".eval-lyrics.txt", "vocals.wav"]);
    expect(removed.filter((f) => precious.includes(f))).toEqual([]);
  });

  test("a song the app created (sync-hints.json) keeps its stems and pitch track", () => {
    const files = [
      "song.txt",
      "sync-hints.json",
      "vocals.wav",
      "instrumental.wav",
      "originalPitch.json",
      ".eval-lyrics.txt",
    ];
    expect(leftoversToDelete(folder(files))).toEqual([".eval-lyrics.txt"]);
  });

  test.each([
    ["#VOCALS", "#VOCALS:vocals.wav"],
    ["#INSTRUMENTAL", "#INSTRUMENTAL:instrumental.wav"],
    ["#MP3", "#MP3:vocals.wav"],
    ["#AUDIO", "#AUDIO:instrumental.wav"],
    ["lower-case tag, other case in the name", "#vocals: VOCALS.WAV "],
    ["Windows line ends", "#TITLE:T\r\n#VOCALS:vocals.wav\r"],
    ["a path in the header", "#INSTRUMENTAL:.\\instrumental.wav"],
  ])("a song.txt that names one of them in %s keeps all three", (_label, header) => {
    const files = ["song.txt", "vocals.wav", "instrumental.wav", "originalPitch.json", ".eval-audio.wav"];
    expect(leftoversToDelete(folder(files, `${header}\n#BPM:300\n: 0 4 5 la\nE\n`))).toEqual([".eval-audio.wav"]);
  });

  test("a header that names another file does not protect them", () => {
    const files = ["song.txt", "vocals.wav", "instrumental.wav"];
    const txt = "#MP3:song.ogg\n#VOCALS:vocals.ogg\n#INSTRUMENTAL:instrumental.ogg\n#VIDEO:vocals.wav\n#COVER:instrumental.wav\n";
    // #VIDEO and #COVER are no audio headers; the .ogg names are other files.
    expect(leftoversToDelete(folder(files, txt)).sort()).toEqual(["instrumental.wav", "vocals.wav"]);
  });

  test("the name inside a lyric line is no header", () => {
    const txt = "#MP3:song.ogg\n: 0 4 5 #VOCALS:vocals.wav\nE\n";
    expect(leftoversToDelete(folder(["song.txt", "vocals.wav"], txt))).toEqual(["vocals.wav"]);
  });

  test("without a readable song.txt only the .eval files go", () => {
    const files = ["vocals.wav", "instrumental.wav", "originalPitch.json", ".eval-lyrics.txt"];
    expect(leftoversToDelete(folder(files, null))).toEqual([".eval-lyrics.txt"]);
  });

  test("the editor's own pitch track stays, with the stem it names", () => {
    const editorTrace = JSON.stringify({
      midiOffset: 60,
      points: [],
      sourceHash: "a".repeat(64),
      analysisVersion: "3",
      vocalFile: "vocals-0a1b2c3d-0000-4000-8000-000000000000.wav",
    });
    const files = [
      "song.txt",
      "originalPitch.json",
      "vocals-0a1b2c3d-0000-4000-8000-000000000000.wav",
      "vocals.wav",
      "instrumental.wav",
    ];
    // vocals.wav and instrumental.wav are not the editor's: it names its
    // stem with a unique id.
    expect(leftoversToDelete(folder(files, DOWNLOADED, editorTrace)).sort()).toEqual([
      "instrumental.wav",
      "vocals.wav",
    ]);
    const namesPlainStem = JSON.stringify({ midiOffset: 60, points: [], vocalFile: "Vocals.wav" });
    expect(leftoversToDelete(folder(files, DOWNLOADED, namesPlainStem))).toEqual(["instrumental.wav"]);
  });

  test("a pitch track that cannot be read or is no object is not known to be ours", () => {
    const files = ["song.txt", "originalPitch.json", "vocals.wav"];
    expect(leftoversToDelete(folder(files, DOWNLOADED, null))).toEqual(["vocals.wav"]);
    expect(leftoversToDelete(folder(files, DOWNLOADED, "{ broken"))).toEqual(["vocals.wav"]);
    expect(leftoversToDelete(folder(files, DOWNLOADED, "[1,2]"))).toEqual(["vocals.wav"]);
    expect(leftoversToDelete(folder(files, DOWNLOADED, "null"))).toEqual(["vocals.wav"]);
  });

  test("names are matched without regard to case and returned as listed", () => {
    const files = ["Song.TXT", "VOCALS.WAV", "Instrumental.Wav", "ORIGINALPITCH.JSON", ".EVAL-Lyrics.txt"];
    expect(leftoversToDelete(folder(files)).sort()).toEqual(
      [".EVAL-Lyrics.txt", "Instrumental.Wav", "ORIGINALPITCH.JSON", "VOCALS.WAV"].sort(),
    );
    expect(leftoversToDelete(folder(["song.txt", "Sync-Hints.JSON", "vocals.wav"]))).toEqual([]);
  });

  test("only whole names count", () => {
    const files = ["song.txt", "my vocals.wav", "vocals.wav.bak", "originalPitch.json.tmp", "x.eval-lyrics.txt"];
    expect(leftoversToDelete(folder(files))).toEqual([]);
  });
});

describe("cleanEvalLeftovers.ts on a temp library", () => {
  const run = (args: string[]) =>
    spawnSync(process.execPath, ["run", join(import.meta.dir, "cleanEvalLeftovers.ts"), ...args], {
      encoding: "utf8",
    });

  test("the dry run changes nothing, --delete removes only the leftovers", async () => {
    const root = await mkdtemp(join(tmpdir(), "clean-eval-"));
    try {
      const downloaded = join(root, "Downloaded");
      const created = join(root, "Created");
      await mkdir(downloaded);
      await mkdir(created);
      await mkdir(join(downloaded, ".eval-folder"));
      for (const [name, text] of [
        ["song.txt", DOWNLOADED],
        ["video.mp4", "v"],
        ["synced-lyrics.lrc", "l"],
        [".eval-lyrics.txt", "12345"],
        [".eval-audio.wav", "1234567890"],
        ["vocals.wav", "123"],
        ["originalPitch.json", PIPELINE_TRACE],
      ] as const)
        await writeFile(join(downloaded, name), text);
      for (const [name, text] of [
        ["song.txt", "#MP3:audio.ogg\n#VOCALS:vocals.ogg\n#INSTRUMENTAL:instrumental.ogg\n"],
        ["sync-hints.json", "{}"],
        ["vocals.wav", "123"],
        ["originalPitch.json", PIPELINE_TRACE],
        [".eval-song-data.json", "{}"],
      ] as const)
        await writeFile(join(created, name), text);
      const manifest = join(root, "manifest.json");
      await writeFile(
        manifest,
        JSON.stringify({
          songs: [{ songDir: downloaded }, { songDir: created }, { songDir: join(root, "Gone") }],
        }),
      );

      const dry = run([manifest]);
      expect(dry.status).toBe(0);
      expect(dry.stdout).toContain("Would delete: 5 files");
      expect(dry.stdout).toContain(`(${5 + 10 + 3 + PIPELINE_TRACE.length + 2} bytes) in 2 of 3 folders`);
      expect(dry.stdout).toContain("Dry run.");
      expect(dry.stdout).toContain("Folders not readable: 1");
      expect((await readdir(downloaded)).length).toBe(8);
      expect((await readdir(created)).length).toBe(5);

      const real = run([manifest, "--delete"]);
      expect(real.status).toBe(0);
      expect(real.stdout).toContain("Deleted: 5 files");
      expect((await readdir(downloaded)).sort()).toEqual(
        [".eval-folder", "song.txt", "synced-lyrics.lrc", "video.mp4"].sort(),
      );
      expect((await readdir(created)).sort()).toEqual(
        ["originalPitch.json", "song.txt", "sync-hints.json", "vocals.wav"].sort(),
      );

      // Nothing left: a second run finds nothing.
      expect(run([manifest]).stdout).toContain("Would delete: 0 files");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("without a manifest it explains itself and does nothing", () => {
    const result = run(["--delete"]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage:");
  });
});
