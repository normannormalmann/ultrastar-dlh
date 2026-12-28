import { afterAll, expect, test } from "bun:test";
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
