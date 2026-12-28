import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { type ScanProgress, scanUltraStarSongs } from "./songScan.ts";

const roots: string[] = [];
afterAll(async () => {
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

const body = "#BPM:120\n#GAP:0\n: 0 4 5 la\nE\n";
const txt = (headers: string[]) => `${headers.join("\n")}\n${body}`;
const tmp = async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-songscan-"));
  roots.push(root);
  return root;
};
const scan = (root: string) => Effect.runPromise(scanUltraStarSongs(root));

test("findsSongTxtAndForeignNames", async () => {
  const root = await tmp();
  await mkdir(join(root, "a"));
  await mkdir(join(root, "b"));
  await writeFile(join(root, "a", "song.txt"), txt(["#TITLE:T1", "#ARTIST:A1", "#MP3:x.mp3"]));
  await writeFile(join(root, "a", "x.mp3"), "audio");
  await writeFile(join(root, "b", "A - B.txt"), txt(["#TITLE:B", "#ARTIST:A", "#MP3:y.mp3"]));
  await writeFile(join(root, "b", "y.mp3"), "audio");
  const { songs, skipped } = await scan(root);
  expect(skipped).toEqual([]);
  expect(songs.map((s) => s.title)).toEqual(["T1", "B"]);
  expect(songs[0]?.artist).toBe("A1");
  expect(songs[0]?.songDir).toBe(join(root, "a"));
});

test("ignoresReadme", async () => {
  const root = await tmp();
  await writeFile(join(root, "readme.txt"), "just some words\n");
  const { songs, skipped } = await scan(root);
  expect(songs).toEqual([]);
  expect(skipped).toEqual([]);
});

test("audioWinsOverMp3", async () => {
  const root = await tmp();
  await writeFile(join(root, "song.txt"), txt(["#TITLE:T", "#ARTIST:A", "#MP3:old.mp3", "#AUDIO:new.ogg"]));
  await writeFile(join(root, "old.mp3"), "a");
  await writeFile(join(root, "new.ogg"), "b");
  const { songs } = await scan(root);
  expect(songs[0]?.audioPath.endsWith("new.ogg")).toBe(true);
});

test("reportsMissingAudio", async () => {
  const root = await tmp();
  await writeFile(join(root, "song.txt"), txt(["#TITLE:T", "#ARTIST:A", "#MP3:gone.mp3"]));
  const { songs, skipped } = await scan(root);
  expect(songs).toEqual([]);
  expect(skipped).toEqual([{ file: join(root, "song.txt"), reason: "audioMissing" }]);
});

test("reportsNoAudioHeader", async () => {
  const root = await tmp();
  await writeFile(join(root, "song.txt"), txt(["#TITLE:T", "#ARTIST:A"]));
  const { skipped } = await scan(root);
  expect(skipped.map((s) => s.reason)).toEqual(["noAudioHeader"]);
});

test("rejectsAudioOutsideFolder", async () => {
  const root = await tmp();
  await mkdir(join(root, "s"));
  await writeFile(join(root, "x.mp3"), "audio");
  await writeFile(join(root, "s", "song.txt"), txt(["#TITLE:T", "#ARTIST:A", "#AUDIO:../x.mp3"]));
  const { songs, skipped } = await scan(root);
  expect(songs).toEqual([]);
  expect(skipped.map((s) => s.reason)).toEqual(["audioMissing"]);
});

test("blankAudioFallsBackToMp3", async () => {
  const root = await tmp();
  await writeFile(join(root, "song.txt"), txt(["#TITLE:T", "#ARTIST:A", "#AUDIO:  ", "#MP3:x.mp3"]));
  await writeFile(join(root, "x.mp3"), "audio");
  const { songs, skipped } = await scan(root);
  expect(skipped).toEqual([]);
  expect(songs[0]?.audioPath.endsWith("x.mp3")).toBe(true);
});

test("reportsListingThenReadingProgress", async () => {
  const root = await tmp();
  await mkdir(join(root, "a"));
  await mkdir(join(root, "b"));
  await writeFile(join(root, "a", "song.txt"), txt(["#TITLE:T1", "#ARTIST:A1", "#MP3:x.mp3"]));
  await writeFile(join(root, "a", "x.mp3"), "audio");
  await writeFile(join(root, "b", "song.txt"), txt(["#TITLE:T2", "#ARTIST:A2", "#MP3:y.mp3"]));
  const events: ScanProgress[] = [];
  await Effect.runPromise(scanUltraStarSongs(root, (p) => events.push(p)));
  const listing = events.filter((e) => e.phase === "listing");
  const reading = events.filter((e) => e.phase === "reading");
  // Every listing event comes before the first reading event.
  expect(events.findIndex((e) => e.phase === "reading")).toBe(listing.length);
  // Root plus a and b.
  expect(listing.at(-1)).toEqual({ phase: "listing", folders: 3 });
  expect(reading.at(-1)).toEqual({ phase: "reading", done: 2, total: 2 });
});
