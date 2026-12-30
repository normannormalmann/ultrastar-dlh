import { expect, test } from "bun:test";
import { parseLyrics } from "../api/usdb/lyrics.ts";
import { mergeUsdbUpdate } from "./usdbMerge.ts";
import {
  remoteRevision,
  remoteTextOf,
  revisionOf,
  sourceSnapshot,
} from "./usdbUpdates.ts";

const remote = parseLyrics(
  "<textarea>#ARTIST:A\n#TITLE:Part 1: Finale\n#BPM:120\n#MP3:remote.mp3\n: 0 4 12 A\nE\n</textarea>",
)!;
const mergeUsdbText = (localText: string): string =>
  mergeUsdbUpdate(localText, remoteTextOf(remote)).text;

test("USDB merge preserves local media and colon-containing headers", () => {
  expect(remote.headers.title).toBe("Part 1: Finale");
  const text = mergeUsdbText(
    "#ARTIST:A\n#TITLE:B\n#MP3:local.mp4\n#VIDEO:local.mp4\n#BPM:100\n: 0 2 2 A\nE\n",
  );
  expect(text).toContain("#MP3:local.mp4");
  expect(text).toContain("#VIDEO:local.mp4");
  expect(text).toContain("#BPM:120");
  expect(text).toContain(": 0 4 12 A");
});

test("the baseline snapshot carries USDB's text and revision", () => {
  const snapshot = sourceSnapshot(7, remote);
  expect(snapshot.apiId).toBe(7);
  expect(snapshot.remoteText).toBe(remoteTextOf(remote));
  expect(snapshot.remoteText).toContain("#MP3:remote.mp3");
  expect(snapshot.remoteRevision).toBe(remoteRevision(remote));
  // Line endings of the page do not change the revision.
  expect(
    remoteRevision({ ...remote, lyrics: remote.lyrics.replace(/\n/g, "\r\n") }),
  ).toBe(remoteRevision(remote));
  expect(revisionOf("a")).not.toBe(revisionOf("b"));
});

const stemLines =
  "#VOCALS:A - B [Vocals].ogg\n#INSTRUMENTAL:A - B [Instrumental].ogg\n";

test("applying a USDB version keeps both stem headers", () => {
  const merged = mergeUsdbText(
    `#MP3:mine.mp4\n${stemLines}#BPM:100\n: 0 2 2 A\nE\n`,
  );
  expect(merged).toContain("#VOCALS:A - B [Vocals].ogg");
  expect(merged).toContain("#INSTRUMENTAL:A - B [Instrumental].ogg");
  expect(merged).toContain(": 0 4 12 A");
});
