import { afterAll, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { serializeFile } from "../storage/atomicFile.ts";
import {
  estimateBytes,
  planStemRun,
  readStemRunState,
  type StemPlanProgress,
  runStemGroups,
  type StemRunState,
  type StemSeparator,
} from "./stemRun.ts";

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

const body = "#BPM:120\n#GAP:0\n: 0 4 5 la\nE\n";
const txt = (headers: string[]) => `${headers.join("\n")}\n${body}`;
const tmp = async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-stemrun-"));
  roots.push(root);
  return root;
};

/** Writes a song folder with one audio file and the given txts. */
const song = async (
  root: string,
  dir: string,
  txts: Record<string, string[]>,
  audio = "x.mp3",
) => {
  await mkdir(join(root, dir), { recursive: true });
  await writeFile(join(root, dir, audio), "audio");
  for (const [name, headers] of Object.entries(txts))
    await writeFile(join(root, dir, name), txt(headers));
};

type Call = { audioPath: string; outDir: string; vocalsName: string; instrumentalName: string };

/** Fake separator: writes both stems, or fails for audio paths matching `failOn`. */
const fakeSeparator = (opts: { failOn?: RegExp; after?: (n: number) => void } = {}) => {
  const calls: Call[] = [];
  const separate: StemSeparator = async (job, onProgress) => {
    calls.push(job);
    opts.after?.(calls.length);
    if (opts.failOn?.test(job.audioPath))
      throw Object.assign(new Error("boom"), { kind: "audio_unreadable" });
    onProgress("separating", 50);
    await writeFile(join(job.outDir, job.vocalsName), "vocals");
    await writeFile(join(job.outDir, job.instrumentalName), "instrumental");
  };
  return { calls, separate };
};

const run = async (
  root: string,
  separate: StemSeparator,
  opts: { state?: StemRunState | null; signal?: AbortSignal } = {},
) => {
  const plan = await Effect.runPromise(planStemRun([root], opts.state ?? null));
  const saved: StemRunState[] = [];
  const state = await runStemGroups({
    groups: plan.groups,
    state: plan.state,
    separate,
    saveState: async (s) => {
      saved.push(structuredClone(s));
    },
    signal: opts.signal ?? new AbortController().signal,
    onSong: () => {},
  });
  return { plan, state, saved };
};

const headersOf = async (file: string) =>
  (await readFile(file, "utf8"))
    .split("\n")
    .filter((l) => l.startsWith("#VOCALS:") || l.startsWith("#INSTRUMENTAL:"));

test("sharedAudioSeparatesOnce", async () => {
  const root = await tmp();
  await song(root, "a", {
    "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"],
    "song (duet).txt": ["#TITLE:B (Duet)", "#ARTIST:A", "#MP3:x.mp3"],
  });
  const fake = fakeSeparator();
  const { plan, state } = await run(root, fake.separate);
  expect(plan.groups).toHaveLength(1);
  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]?.outDir).toBe(join(root, "a"));
  // Names come from the first song in sorted order ("song (duet).txt").
  expect(fake.calls[0]?.vocalsName).toBe("A_-_B_(Duet) [Vocals].ogg");
  expect(fake.calls[0]?.instrumentalName).toBe("A_-_B_(Duet) [Instrumental].ogg");
  for (const name of ["song.txt", "song (duet).txt"])
    expect(await headersOf(join(root, "a", name))).toEqual([
      "#VOCALS:A_-_B_(Duet) [Vocals].ogg",
      "#INSTRUMENTAL:A_-_B_(Duet) [Instrumental].ogg",
    ]);
  expect(state.done.sort()).toEqual(
    [join(root, "a", "song (duet).txt"), join(root, "a", "song.txt")].sort(),
  );
  expect(state.failed).toEqual([]);
});

test("orphanStemsAreAdoptedWithoutSeparation", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  await writeFile(join(root, "a", "A_-_B [Vocals].ogg"), "v");
  await writeFile(join(root, "a", "A_-_B [Instrumental].ogg"), "i");
  const fake = fakeSeparator();
  const { state } = await run(root, fake.separate);
  expect(fake.calls).toHaveLength(0);
  expect(await headersOf(join(root, "a", "song.txt"))).toEqual([
    "#VOCALS:A_-_B [Vocals].ogg",
    "#INSTRUMENTAL:A_-_B [Instrumental].ogg",
  ]);
  expect(state.done).toEqual([join(root, "a", "song.txt")]);
});

test("existingStemsAreNotTouched", async () => {
  const root = await tmp();
  await song(root, "a", {
    "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3", "#VOCALS:mine.ogg"],
  });
  await writeFile(join(root, "a", "mine.ogg"), "v");
  const before = await readFile(join(root, "a", "song.txt"));
  const fake = fakeSeparator();
  const { plan, state } = await run(root, fake.separate);
  expect(plan.groups).toEqual([]);
  expect(plan.alreadyDone).toBe(1);
  expect(fake.calls).toHaveLength(0);
  expect(await readFile(join(root, "a", "song.txt"))).toEqual(before);
  expect(state.done).toEqual([]);
});

test("failureDoesNotStopRun", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:bad.mp3"] }, "bad.mp3");
  await song(root, "b", { "song.txt": ["#TITLE:D", "#ARTIST:C", "#MP3:x.mp3"] });
  const fake = fakeSeparator({ failOn: /bad\.mp3$/ });
  const { state, saved } = await run(root, fake.separate);
  expect(fake.calls).toHaveLength(2);
  expect(state.failed).toEqual([
    { file: join(root, "a", "song.txt"), reason: "audio_unreadable" },
  ]);
  expect(state.done).toEqual([join(root, "b", "song.txt")]);
  expect(saved).toHaveLength(2);
  // The failed txt is untouched.
  expect(await headersOf(join(root, "a", "song.txt"))).toEqual([]);
});

test("separatorErrorWithoutKindIsPipelineFailed", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  const { state } = await run(root, async () => {
    throw new Error("plain");
  });
  expect(state.failed).toEqual([
    { file: join(root, "a", "song.txt"), reason: "pipeline_failed" },
  ]);
});

test("an unknown separator error kind is reported as pipeline_failed", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  const { state } = await run(root, async () => {
    throw { kind: "SomethingNew" };
  });
  expect(state.failed).toEqual([
    { file: join(root, "a", "song.txt"), reason: "pipeline_failed" },
  ]);
});

test("abortStopsBeforeNextGroupAndResumes", async () => {
  const root = await tmp();
  for (const dir of ["a", "b", "c"])
    await song(root, dir, { "song.txt": ["#TITLE:T", `#ARTIST:${dir}`, "#MP3:x.mp3"] });
  const controller = new AbortController();
  const first = fakeSeparator({ after: () => controller.abort() });
  const one = await run(root, first.separate, { signal: controller.signal });
  expect(first.calls).toHaveLength(1);
  expect(one.state.done).toEqual([join(root, "a", "song.txt")]);
  expect(one.saved.at(-1)).toEqual(one.state);

  const second = fakeSeparator();
  const two = await run(root, second.separate, { state: one.saved.at(-1) });
  expect(two.plan.groups).toHaveLength(2);
  expect(two.plan.alreadyDone).toBe(1);
  expect(second.calls.map((c) => c.outDir)).toEqual([join(root, "b"), join(root, "c")]);
  expect(two.state.done).toEqual(
    ["a", "b", "c"].map((d) => join(root, d, "song.txt")),
  );
});

test("resumeSkipsFailuresOfTheSameRunButFreshRunRetriesThem", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  const state: StemRunState = {
    roots: [root],
    done: [],
    failed: [{ file: join(root, "a", "song.txt"), reason: "device_error" }],
  };
  const resumed = await Effect.runPromise(planStemRun([root], state));
  expect(resumed.groups).toEqual([]);
  expect(resumed.state.failed).toEqual(state.failed);
  const fresh = await Effect.runPromise(planStemRun([root], null));
  expect(fresh.groups).toHaveLength(1);
});

test("nameClashGetsSuffix", async () => {
  const root = await tmp();
  // An existing, referenced pair under the target name ...
  await song(root, "a", {
    "old.txt": [
      "#TITLE:B",
      "#ARTIST:A",
      "#MP3:x.mp3",
      "#VOCALS:A_-_B [Vocals].ogg",
      "#INSTRUMENTAL:A_-_B [Instrumental].ogg",
    ],
  });
  await writeFile(join(root, "a", "A_-_B [Vocals].ogg"), "old v");
  await writeFile(join(root, "a", "A_-_B [Instrumental].ogg"), "old i");
  // ... and a lone unreferenced vocals file under the (2) name.
  await writeFile(join(root, "a", "y.mp3"), "audio");
  await writeFile(join(root, "a", "A_-_B (2) [Vocals].ogg"), "lone");
  await writeFile(join(root, "a", "zz.txt"), txt(["#TITLE:B", "#ARTIST:A", "#MP3:y.mp3"]));
  const fake = fakeSeparator();
  await run(root, fake.separate);
  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]?.vocalsName).toBe("A_-_B (3) [Vocals].ogg");
  expect(fake.calls[0]?.instrumentalName).toBe("A_-_B (3) [Instrumental].ogg");
  expect(await readFile(join(root, "a", "A_-_B [Vocals].ogg"), "utf8")).toBe("old v");
  expect(await readFile(join(root, "a", "A_-_B (2) [Vocals].ogg"), "utf8")).toBe("lone");
  expect(await headersOf(join(root, "a", "zz.txt"))).toEqual([
    "#VOCALS:A_-_B (3) [Vocals].ogg",
    "#INSTRUMENTAL:A_-_B (3) [Instrumental].ogg",
  ]);
});

test("cp1252TxtSharingAudioIsConvertedToUtf8", async () => {
  const root = await tmp();
  await mkdir(join(root, "a"));
  await writeFile(join(root, "a", "x.mp3"), "audio");
  // First (sorted) song is UTF-8 with a non-cp1252 title, the second is cp1252.
  await writeFile(join(root, "a", "a.txt"), txt(["#TITLE:日本", "#ARTIST:A", "#MP3:x.mp3"]));
  const cp1252 = Buffer.concat([
    Buffer.from("#TITLE:Caf"),
    Buffer.from([0xe9]),
    Buffer.from(`\n#ARTIST:A\n#MP3:x.mp3\n${body}`),
  ]);
  await writeFile(join(root, "a", "b.txt"), cp1252);
  const fake = fakeSeparator();
  const { state } = await run(root, fake.separate);
  expect(fake.calls).toHaveLength(1);
  expect(state.done).toEqual([join(root, "a", "a.txt"), join(root, "a", "b.txt")]);
  expect(state.failed).toEqual([]);
  const b = await readFile(join(root, "a", "b.txt"));
  expect(Array.from(b.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  expect(b.toString("utf8")).toContain("#TITLE:Café\n");
  const files = await readdir(join(root, "a"));
  expect(files.filter((f) => f.endsWith(".ogg"))).toHaveLength(2);
  expect(files.every((f) => /^[\x20-\x7e]+$/.test(f))).toBe(true);
});

test("scanSkipsAreReportedAsFailures", async () => {
  const root = await tmp();
  await mkdir(join(root, "a"));
  await writeFile(join(root, "a", "song.txt"), txt(["#TITLE:B", "#ARTIST:A"]));
  await mkdir(join(root, "b"));
  await writeFile(join(root, "b", "song.txt"), txt(["#TITLE:D", "#ARTIST:C", "#MP3:gone.mp3"]));
  const plan = await Effect.runPromise(planStemRun([root], null));
  expect(plan.groups).toEqual([]);
  expect(plan.state).toEqual({
    roots: [root],
    done: [],
    failed: [
      { file: join(root, "a", "song.txt"), reason: "noAudioHeader" },
      { file: join(root, "b", "song.txt"), reason: "audioMissing" },
    ],
  });
  // Resuming does not duplicate them.
  const again = await Effect.runPromise(planStemRun([root], plan.state));
  expect(again.state.failed).toHaveLength(2);
});

test("estimateBytesIsTwentyFiveMegabytesPerSong", () => {
  expect(estimateBytes(3)).toBe(3 * 25 * 1024 * 1024);
});

test("siblingAddedAfterFinishedRunReusesExistingStems", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  const first = fakeSeparator();
  await run(root, first.separate);
  expect(first.calls).toHaveLength(1);
  await writeFile(join(root, "a", "song (2).txt"), txt(["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"]));
  const second = fakeSeparator();
  const { state } = await run(root, second.separate);
  expect(second.calls).toHaveLength(0);
  expect(state.done).toEqual([join(root, "a", "song (2).txt")]);
  expect(await headersOf(join(root, "a", "song (2).txt"))).toEqual([
    "#VOCALS:A_-_B [Vocals].ogg",
    "#INSTRUMENTAL:A_-_B [Instrumental].ogg",
  ]);
  const oggs = (await readdir(join(root, "a"))).filter((f) => f.endsWith(".ogg"));
  expect(oggs).toHaveLength(2);
});

test("crashBetweenTxtsResumesWithoutSeparating", async () => {
  const root = await tmp();
  // State after a crash: stems written, only txt 1 got its headers.
  await song(root, "a", {
    "a.txt": [
      "#TITLE:B",
      "#ARTIST:A",
      "#MP3:x.mp3",
      "#VOCALS:A_-_B [Vocals].ogg",
      "#INSTRUMENTAL:A_-_B [Instrumental].ogg",
    ],
    "b.txt": ["#TITLE:B (Duet)", "#ARTIST:A", "#MP3:x.mp3"],
  });
  await writeFile(join(root, "a", "A_-_B [Vocals].ogg"), "v");
  await writeFile(join(root, "a", "A_-_B [Instrumental].ogg"), "i");
  const fake = fakeSeparator();
  const state: StemRunState = { roots: [root], done: [join(root, "a", "a.txt")], failed: [] };
  const { state: after } = await run(root, fake.separate, { state });
  expect(fake.calls).toHaveLength(0);
  expect(after.done).toEqual([join(root, "a", "a.txt"), join(root, "a", "b.txt")]);
  expect(await headersOf(join(root, "a", "b.txt"))).toEqual([
    "#VOCALS:A_-_B [Vocals].ogg",
    "#INSTRUMENTAL:A_-_B [Instrumental].ogg",
  ]);
});

test("siblingWithOnlyOneStemHeaderIsNotReused", async () => {
  const root = await tmp();
  await song(root, "a", {
    "a.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3", "#VOCALS:mine.ogg"],
    "b.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"],
  });
  await writeFile(join(root, "a", "mine.ogg"), "v");
  const fake = fakeSeparator();
  await run(root, fake.separate);
  expect(fake.calls).toHaveLength(1);
  expect(fake.calls[0]?.vocalsName).toBe("A_-_B [Vocals].ogg");
});

test("abortDuringSeparationLeavesTxtsOpen", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  await song(root, "b", { "song.txt": ["#TITLE:D", "#ARTIST:C", "#MP3:x.mp3"] });
  const controller = new AbortController();
  const killed: StemSeparator = async () => {
    controller.abort();
    throw Object.assign(new Error("killed"), { kind: "pipeline_failed" });
  };
  const one = await run(root, killed, { signal: controller.signal });
  expect(one.state.failed).toEqual([]);
  expect(one.state.done).toEqual([]);
  const fake = fakeSeparator();
  const two = await run(root, fake.separate, { state: one.saved.at(-1) });
  expect(two.plan.groups).toHaveLength(2);
  expect(fake.calls).toHaveLength(2);
  expect(two.state.done).toHaveLength(2);
});

test("stemsProducedThisRunAreNeverAdopted", async () => {
  const root = await tmp();
  await song(root, "a", { "a.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  await writeFile(join(root, "a", "y.mp3"), "audio 2");
  await writeFile(join(root, "a", "b.txt"), txt(["#TITLE:B", "#ARTIST:A", "#MP3:y.mp3"]));
  // The first group's only txt cannot be written: it vanishes during
  // separation (same effect as an encoding failure: stems stay unreferenced).
  const fake = fakeSeparator();
  const separate: StemSeparator = async (job, onProgress) => {
    await fake.separate(job, onProgress);
    if (job.audioPath.endsWith("x.mp3")) await rm(join(root, "a", "a.txt"));
  };
  const { state } = await run(root, separate);
  expect(fake.calls.map((c) => c.vocalsName)).toEqual([
    "A_-_B [Vocals].ogg",
    "A_-_B (2) [Vocals].ogg",
  ]);
  expect(state.failed).toEqual([{ file: join(root, "a", "a.txt"), reason: "unreadable" }]);
  expect(await headersOf(join(root, "a", "b.txt"))).toEqual([
    "#VOCALS:A_-_B (2) [Vocals].ogg",
    "#INSTRUMENTAL:A_-_B (2) [Instrumental].ogg",
  ]);
});

test("planReportsCheckingProgressUpToEverySong", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:T1", "#ARTIST:A", "#MP3:x.mp3"] });
  await song(root, "b", { "song.txt": ["#TITLE:T2", "#ARTIST:A", "#MP3:x.mp3"] });
  const events: StemPlanProgress[] = [];
  await Effect.runPromise(planStemRun([root], null, (p) => events.push(p)));
  const checking = events.filter((e) => e.phase === "checking");
  expect(checking.at(-1)).toEqual({ phase: "checking", done: 2, total: 2 });
  expect(events[0]?.phase).toBe("listing");
});

test("planCountsSongsFromEveryRoot", async () => {
  const one = await tmp();
  const two = await tmp();
  await song(one, "a", { "song.txt": ["#TITLE:T1", "#ARTIST:A", "#MP3:x.mp3"] });
  await song(two, "b", { "song.txt": ["#TITLE:T2", "#ARTIST:B", "#MP3:x.mp3"] });
  await song(two, "c", { "song.txt": ["#TITLE:T3", "#ARTIST:C"] });
  const plan = await Effect.runPromise(planStemRun([one, two], null));
  expect(plan.groups.map((g) => g.songDir).sort()).toEqual(
    [join(one, "a"), join(two, "b")].sort(),
  );
  expect(plan.state.roots).toEqual([one, two]);
  expect(plan.state.failed).toEqual([
    { file: join(two, "c", "song.txt"), reason: "noAudioHeader" },
  ]);
});

test("resumesOnlyWithTheSameRootList", async () => {
  const one = await tmp();
  const two = await tmp();
  await song(one, "a", { "song.txt": ["#TITLE:T1", "#ARTIST:A", "#MP3:x.mp3"] });
  const failed = [{ file: join(one, "a", "song.txt"), reason: "device_error" as const }];
  const same = await Effect.runPromise(
    planStemRun([one, two], { roots: [two, one], done: [], failed }),
  );
  expect(same.groups).toEqual([]);
  const other = await Effect.runPromise(
    planStemRun([one, two], { roots: [one], done: [], failed }),
  );
  expect(other.groups).toHaveLength(1);
  expect(other.state.failed).toEqual([]);
});

test("anOldStateWithOneRootIsReadAsARootListAndResumed", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:T1", "#ARTIST:A", "#MP3:x.mp3"] });
  const failed = [{ file: join(root, "a", "song.txt"), reason: "device_error" as const }];
  const old = readStemRunState({ root, done: [], failed });
  expect(old).toEqual({ roots: [root], done: [], failed });
  const resumed = await Effect.runPromise(planStemRun([root], old));
  expect(resumed.groups).toEqual([]);
  expect(resumed.state.failed).toEqual(failed);
  expect(readStemRunState({ roots: [root], done: [], failed })).toEqual({
    roots: [root],
    done: [],
    failed,
  });
  expect(readStemRunState({ root: 3, done: [], failed: [] })).toBeNull();
  expect(readStemRunState({ roots: [root], done: [], failed: [{ file: "x", reason: "mystery" }] })).toBeNull();
  expect(readStemRunState(null)).toBeNull();
});

test("the stem header write waits for another writer of the same txt", async () => {
  const root = await tmp();
  await song(root, "a", { "song.txt": ["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3"] });
  const file = join(root, "a", "song.txt");
  let other: Promise<void> | null = null;
  const fake = fakeSeparator({
    // While the separator runs, another writer (a USDB apply) takes the
    // file and sets stems of its own, a little later.
    after: () => {
      other = serializeFile(file, async () => {
        await new Promise((r) => setTimeout(r, 50));
        await writeFile(join(root, "a", "mine.ogg"), "v");
        await writeFile(file, txt(["#TITLE:B", "#ARTIST:A", "#MP3:x.mp3", "#VOCALS:mine.ogg"]));
      });
    },
  });
  const { state } = await run(root, fake.separate);
  await other;
  expect(state.done).toEqual([]);
  expect(await headersOf(file)).toEqual(["#VOCALS:mine.ogg"]);
});
