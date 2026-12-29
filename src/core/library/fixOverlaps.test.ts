import { afterAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { parseSongTxt } from "../edit/songTxt.ts";
import { fixSongOverlaps, shortenSimpleOverlaps } from "./fixOverlaps.ts";

const dirs: string[] = [];
afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

const lengths = (text: string) =>
  parseSongTxt(text).tracks.map((t) => t.notes.map((n) => n.length));

test("shortens the previous note when the next one starts after it", () => {
  const { song, notes } = shortenSimpleOverlaps(
    parseSongTxt(": 0 8 1 a\n: 4 2 1 b\n: 5 4 1 c\n: 20 2 1 d\nE\n"),
  );
  expect(notes).toBe(2);
  expect(song.tracks[0]?.notes.map((n) => n.length)).toEqual([4, 1, 4, 2]);
});

test("leaves same-start and earlier-start overlaps alone", () => {
  const text = ": 0 8 1 a\n: 0 2 1 b\n: 40 4 1 c\n: 10 2 1 d\nE\n";
  const { song, notes } = shortenSimpleOverlaps(parseSongTxt(text));
  expect(notes).toBe(0);
  expect(song.tracks.map((t) => t.notes.map((n) => n.length))).toEqual(
    lengths(text),
  );
});

test("treats duet voices apart", () => {
  const { song, notes } = shortenSimpleOverlaps(
    parseSongTxt("P1\n: 0 8 1 a\n: 10 2 1 b\nP2\n: 2 8 1 c\n: 6 2 1 d\nE\n"),
  );
  expect(notes).toBe(1);
  expect(song.tracks.map((t) => t.notes.map((n) => n.length))).toEqual([
    [8, 2],
    [4, 2],
  ]);
});

const songDir = async (text: string): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-fix-overlaps-"));
  dirs.push(root);
  const dir = join(root, "Song");
  await mkdir(dir);
  await writeFile(join(dir, "song.txt"), text);
  return dir;
};

test("writes the fix, keeps line endings, and backs up once", async () => {
  const original =
    "#ARTIST:A\r\n#TITLE:T\r\n#BPM:120\r\n: 0 8 1 a\r\n: 4 2 1 b\r\nE\r\n";
  const dir = await songDir(original);
  expect(await Effect.runPromise(fixSongOverlaps(dir))).toEqual({ notes: 1 });
  const fixed = await readFile(join(dir, "song.txt"), "utf8");
  expect(fixed).toContain(": 0 4 1 a\r\n");
  expect(fixed).not.toMatch(/[^\r]\n/);
  expect(await readFile(join(dir, "song.txt.bak"), "utf8")).toBe(original);

  await writeFile(
    join(dir, "song.txt"),
    "#ARTIST:A\r\n#TITLE:T\r\n#BPM:120\r\n: 0 8 1 a\r\n: 6 2 1 b\r\nE\r\n",
  );
  expect(await Effect.runPromise(fixSongOverlaps(dir))).toEqual({ notes: 1 });
  expect(await readFile(join(dir, "song.txt.bak"), "utf8")).toBe(original);
});

test("does not touch a file without simple overlaps", async () => {
  const original = "#ARTIST:A\n#TITLE:T\n#BPM:120\n: 0 8 1 a\n: 0 2 1 b\nE\n";
  const dir = await songDir(original);
  expect(await Effect.runPromise(fixSongOverlaps(dir))).toEqual({ notes: 0 });
  expect(await readFile(join(dir, "song.txt"), "utf8")).toBe(original);
  expect(
    await readFile(join(dir, "song.txt.bak"), "utf8").catch(() => null),
  ).toBeNull();
});

test("shortening a long note resolves both short notes inside it", () => {
  const { song, notes } = shortenSimpleOverlaps(
    parseSongTxt(": 0 20 1 a\n: 4 2 1 b\n: 10 2 1 c\nE\n"),
  );
  expect(notes).toBe(1);
  const list = song.tracks[0]?.notes ?? [];
  expect(list.map((n) => n.length)).toEqual([4, 2, 2]);
  // No note reaches into any later one, not only into its neighbour.
  for (const [i, note] of list.entries())
    for (const later of list.slice(i + 1))
      expect(later.beat).toBeGreaterThanOrEqual(note.beat + note.length);
});
