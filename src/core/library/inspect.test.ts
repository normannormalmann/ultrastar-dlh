import { afterAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { inspectLibrary, safeSongFile } from "./inspect.ts";

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});
test("recursively validates audio songs, separates duet tracks, and reports duplicates", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-inspect-"));
  roots.push(root);
  for (const folder of ["A/Artist/One", "Artist/Two"]) {
    const dir = join(root, folder);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "audio.mp3"), "audio");
    await writeFile(
      join(dir, "song.txt"),
      "#ARTIST:Test Artist\n#TITLE:The Song\n#BPM:120\n#MP3:audio.mp3\nP1\n: 0 4 12 Hello\nP2\n: 0 4 15 Hello\nE\n",
    );
  }
  const good = await Effect.runPromise(inspectLibrary([root]));
  expect(good.scanned).toBe(2);
  expect(good.issues).toEqual([]);
  expect(good.duplicates[0]?.length).toBe(2);
  await writeFile(
    join(root, "Artist/Two/song.txt"),
    "#ARTIST:Test Artist\n#TITLE:The Song\n#BPM:0\n#AUDIO:missing.mp3\n: 0 4 12 Hello\n: 3 2 14 world\n",
  );
  const bad = await Effect.runPromise(inspectLibrary([root]));
  const codes = bad.issues.map((issue) => issue.code);
  expect(codes).toContain("endMarkerMissing");
  expect(codes).toContain("noteOverlap");
  expect(codes).toContain("bpmInvalid");
  expect(
    bad.issues.some(
      (issue) => issue.code === "mediaMissing" && issue.value === "missing.mp3",
    ),
  ).toBe(true);
  expect(
    await safeSongFile(
      join(root, "Artist/Two"),
      "../../A/Artist/One/audio.mp3",
    ),
  ).toBeNull();
});

const writeSong = async (dir: string) => {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "audio.mp3"), "audio");
  await writeFile(
    join(dir, "song.txt"),
    "#ARTIST:Same Artist\n#TITLE:Same Song\n#BPM:120\n#MP3:audio.mp3\n: 0 4 12 Hi\nE\n",
  );
};

test("a duplicate whose halves lie in two roots is one group", async () => {
  const one = await mkdtemp(join(tmpdir(), "ultrastar-inspect-one-"));
  const two = await mkdtemp(join(tmpdir(), "ultrastar-inspect-two-"));
  roots.push(one, two);
  await writeSong(join(one, "Same"));
  await writeSong(join(two, "Copy"));
  const report = await Effect.runPromise(inspectLibrary([one, two]));
  expect(report.scanned).toBe(2);
  expect(report.issues).toEqual([]);
  expect(report.duplicates).toHaveLength(1);
  expect(report.duplicates[0]?.map((song) => song.songDir).sort()).toEqual(
    [join(one, "Same"), join(two, "Copy")].sort(),
  );
});

test("tracked folders count as missing in any root, never outside the roots", async () => {
  const one = await mkdtemp(join(tmpdir(), "ultrastar-inspect-one-"));
  const two = await mkdtemp(join(tmpdir(), "ultrastar-inspect-two-"));
  roots.push(one, two);
  await writeSong(join(one, "Here"));
  const report = await Effect.runPromise(
    inspectLibrary(
      [one, two],
      [join(one, "Here"), join(two, "Gone"), join(tmpdir(), "elsewhere", "Gone")],
    ),
  );
  expect(
    report.issues.filter((issue) => issue.code === "trackedMissing"),
  ).toEqual([
    { file: join(two, "Gone", "song.txt"), severity: "error", code: "trackedMissing" },
  ]);
});

test("entries sharing one folder are reported as duplicateEntry", async () => {
  const one = await mkdtemp(join(tmpdir(), "ultrastar-inspect-one-"));
  roots.push(one);
  await writeSong(join(one, "Twice"));
  const dir = join(one, "Twice");
  const report = await Effect.runPromise(
    inspectLibrary([one], [dir], [[dir, dir, dir]]),
  );
  expect(report.issues).toEqual([
    {
      file: join(dir, "song.txt"),
      severity: "warning",
      code: "duplicateEntry",
      songDir: dir,
      entries: 3,
    },
  ]);
});

test("reports walking and checking progress, and survives a throwing callback", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-inspect-"));
  roots.push(root);
  for (const folder of ["One", "Two"]) {
    await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, folder, "song.txt"), "#ARTIST:A\nE\n");
  }
  const seen: unknown[] = [];
  await Effect.runPromise(
    inspectLibrary([root], [], [], (p) => seen.push(p)),
  );
  expect(seen).toEqual([
    { phase: "walking", current: 0 },
    { phase: "walking", current: 1 },
    { phase: "walking", current: 2 },
    { phase: "checking", current: 0, total: 2 },
    { phase: "checking", current: 1, total: 2 },
    { phase: "checking", current: 2, total: 2 },
  ]);
  const report = await Effect.runPromise(
    inspectLibrary([root], [], [], () => {
      throw new Error("closed window");
    }),
  );
  expect(report.scanned).toBe(2);
});

/** One song folder with the given song.txt body and media files; returns its issues. */
const inspectOne = async (body: string, media: string[] = ["audio.mp3"]) => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-inspect-one-song-"));
  roots.push(root);
  const dir = join(root, "Song");
  await mkdir(dir, { recursive: true });
  for (const name of media) await writeFile(join(dir, name), "data");
  await writeFile(
    join(dir, "song.txt"),
    `#ARTIST:A\n#TITLE:T\n#BPM:120\n#MP3:audio.mp3\n${body}E\n`,
  );
  return (await Effect.runPromise(inspectLibrary([root]))).issues;
};

test("backgroundMissingIsSilentWhenVideoPresent", async () => {
  const issues = await inspectOne(
    "#VIDEO:video.mp4\n#BACKGROUND:A - T [BG].jpg\n: 0 4 1 a\n",
    ["audio.mp3", "video.mp4"],
  );
  expect(issues).toEqual([]);
});

test("backgroundMissingReportedWithoutVideo", async () => {
  for (const [header, media] of [
    ["", ["audio.mp3"]],
    ["#VIDEO:video.mp4\n", ["audio.mp3"]],
    ["#VIDEO:../video.mp4\n", ["audio.mp3"]],
  ] as const) {
    const issues = await inspectOne(
      `${header}#BACKGROUND:A - T [BG].jpg\n: 0 4 1 a\n`,
      [...media],
    );
    expect(
      issues.filter((i) => i.code === "mediaMissing" && i.media === "background"),
    ).toHaveLength(1);
  }
});

test("duet voices are checked for overlaps each on their own", async () => {
  const issues = await inspectOne(
    "P1\n: 0 8 1 a\n: 10 8 1 b\nP2\n: 2 8 1 c\n: 12 8 1 d\n",
  );
  expect(issues).toEqual([]);
});

test("a block of notes out of order is one overlap, not one per later note", async () => {
  const issues = await inspectOne(
    ": 0 2 1 a\n: 4 2 1 b\n: 100 4 1 c\n: 8 2 1 d\n: 12 2 1 e\n: 16 2 1 f\n",
  );
  expect(issues).toEqual([
    expect.objectContaining({ code: "noteOverlap", track: 1, note: 4 }),
  ]);
  expect(issues[0]?.fixable).toBeUndefined();
});

test("an overlap with the previous note is reported at the later note", async () => {
  const issues = await inspectOne(": 0 8 1 a\n: 4 2 1 b\n: 6 2 1 c\n");
  expect(issues).toEqual([
    expect.objectContaining({
      code: "noteOverlap",
      track: 1,
      note: 2,
      fixable: true,
    }),
  ]);
});

test("a zero-length freestyle note in a duet's second voice stays invalid", async () => {
  // Little Mix "Woman Like Me [DUET]": the voices parse apart correctly; the
  // findings are real "F <beat> 0 0" lines, which the length rule rejects.
  const issues = await inspectOne(
    "P1\n: 0 4 -7 I\nF 10 0 0 ~\n- 20\n: 30 4 -7 a\nP2\nF -15 0 0  \n- 300\n: 310 4 -2 b\n",
  );
  expect(
    issues.map((i) => [i.code, i.track, i.note]),
  ).toEqual([
    ["noteInvalid", 1, 2],
    ["noteInvalid", 2, 1],
  ]);
});

test("a long note with two short notes inside is one fixable finding", async () => {
  const issues = await inspectOne(": 0 20 1 a\n: 4 2 1 b\n: 10 2 1 c\n");
  expect(issues).toEqual([
    expect.objectContaining({
      code: "noteOverlap",
      note: 2,
      fixable: true,
    }),
  ]);
});

const videoGapSong = async (gap: string, videoGap: string, extra = "") => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-inspect-videogap-"));
  roots.push(root);
  const dir = join(root, "Artist - Song");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "video.mp4"), "video");
  await writeFile(
    join(dir, "song.txt"),
    `#ARTIST:A\n#TITLE:S\n#BPM:120\n#GAP:${gap}\n#VIDEOGAP:${videoGap}\n${extra}#MP3:video.mp4\n#VIDEO:video.mp4\n: 0 4 12 Hi\nE\n`,
  );
  return (await Effect.runPromise(inspectLibrary([root]))).issues;
};

test("an unfolded video offset is a warning the repair can fix", async () => {
  const issues = await videoGapSong("1000", "2.5");

  expect(issues.map((issue) => [issue.code, issue.severity])).toEqual([
    ["videoGapUnshifted", "warning"],
  ]);
});

test("an offset that would push GAP below 0 is reported as unfixable", async () => {
  const issues = await videoGapSong("1000", "-2");

  expect(issues.map((issue) => [issue.code, issue.severity])).toEqual([
    ["videoGapUnfixable", "warning"],
  ]);
});

test("a folded offset or a zero offset is no finding", async () => {
  expect(await videoGapSong("3500", "0", "#DLHVIDEOGAP:2.5\n")).toEqual([]);
  expect(await videoGapSong("1000", "0")).toEqual([]);
});

test("finds a song file by any name and reports ambiguous folders (#56)", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-inspect-named-"));
  roots.push(root);
  const txt =
    "#ARTIST:Named\n#TITLE:Song\n#BPM:120\n#MP3:audio.mp3\n: 0 4 12 Hi\nE\n";
  const named = join(root, "Named");
  await mkdir(named, { recursive: true });
  await writeFile(join(named, "audio.mp3"), "audio");
  await writeFile(join(named, "Named - Song.txt"), txt);
  await writeFile(join(named, "readme.txt"), "just some notes\n");
  const both = join(root, "Both");
  await mkdir(both, { recursive: true });
  await writeFile(join(both, "audio.mp3"), "audio");
  await writeFile(join(both, "A.txt"), txt);
  await writeFile(join(both, "B.txt"), txt.replace("Named", "Other"));
  const report = await Effect.runPromise(
    inspectLibrary([root], [named, both]),
  );
  expect(report.scanned).toBe(1);
  expect(report.issues).toEqual([
    {
      file: join(both, "A.txt"),
      severity: "warning",
      code: "songFileAmbiguous",
      songDir: both,
      names: ["A.txt", "B.txt"],
    },
  ]);
});

test("folders and media whose names start with two dots are inside", async () => {
  const one = await mkdtemp(join(tmpdir(), "ultrastar-inspect-dots-"));
  roots.push(one);
  const dir = join(one, "...And You Will Know Us");
  await writeSong(dir);
  await writeFile(join(dir, "...Intro.mp3"), "audio");
  // safeSongFile returns the real path (the temp dir may be an 8.3 short name).
  expect(await safeSongFile(dir, "...Intro.mp3")).toBe(
    join(realpathSync.native(dir), "...Intro.mp3"),
  );
  const report = await Effect.runPromise(
    inspectLibrary([one], [join(one, "...Gone")]),
  );
  expect(report.issues.map((issue) => issue.code)).toContain("trackedMissing");
});
