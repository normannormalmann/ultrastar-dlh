import { expect, test } from "bun:test";
import type { LibraryIssue } from "../../../core/library/inspect.ts";
import {
  fixableOverlaps,
  groupIssues,
  songDirOf,
  songDirsOf,
  withoutFixedOverlaps,
  videoGapOutcome,
  withoutFixedVideoGaps,
} from "./issueGroups.ts";

const issue = (over: Partial<LibraryIssue>): LibraryIssue => ({
  file: "D:\\Lib\\A\\song.txt",
  severity: "warning",
  code: "noteOverlap",
  ...over,
});

test("groups by kind, media apart, errors first, duplicate entries left out", () => {
  const groups = groupIssues([
    issue({ code: "mediaMissing", media: "background" }),
    issue({ code: "noteOverlap", severity: "error", note: 1 }),
    issue({ code: "mediaMissing", media: "audio", severity: "error" }),
    issue({ code: "duplicateEntry" }),
    issue({ code: "noteOverlap", severity: "error", note: 2 }),
    issue({ code: "mediaMissing", media: "video" }),
    issue({ code: "unreadable", severity: "error" }),
  ]);
  expect(groups.map((g) => [g.key, g.severity, g.issues.length])).toEqual([
    ["unreadable", "error", 1],
    ["mediaMissing:audio", "error", 1],
    ["noteOverlap", "error", 2],
    ["mediaMissing:video", "warning", 1],
    ["mediaMissing:background", "warning", 1],
  ]);
});

test("songDirOf takes the folder of the file, either separator", () => {
  expect(songDirOf(issue({ file: "D:\\Lib\\A B\\song.txt" }))).toBe(
    "D:\\Lib\\A B",
  );
  expect(songDirOf(issue({ file: "/lib/a/song.txt" }))).toBe("/lib/a");
  expect(
    songDirsOf([
      issue({ file: "/lib/a/song.txt" }),
      issue({ file: "/lib/a/song.txt" }),
      issue({ file: "/lib/b/song.txt" }),
    ]),
  ).toEqual(["/lib/a", "/lib/b"]);
});

test("fixableOverlaps counts notes and songs; withoutFixedOverlaps drops them", () => {
  const issues = [
    issue({ file: "/l/a/song.txt", note: 2, fixable: true }),
    issue({ file: "/l/a/song.txt", note: 5, fixable: true }),
    issue({ file: "/l/a/song.txt", note: 9 }),
    issue({ file: "/l/b/song.txt", note: 3, fixable: true }),
    issue({ file: "/l/c/song.txt", note: 3 }),
    issue({ file: "/l/a/song.txt", code: "noteInvalid", fixable: true }),
  ];
  expect(fixableOverlaps(issues)).toEqual({
    notes: 3,
    songDirs: ["/l/a", "/l/b"],
  });
  expect(
    withoutFixedOverlaps(issues, ["/l/a"]).map((i) => [i.file, i.note]),
  ).toEqual([
    ["/l/a/song.txt", 9],
    ["/l/b/song.txt", 3],
    ["/l/c/song.txt", 3],
    ["/l/a/song.txt", undefined],
  ]);
});

test("video offset hints come last; fixed ones leave the list", () => {
  const unshifted: LibraryIssue = {
    file: "D:/Lib/A/song.txt",
    severity: "warning",
    code: "videoGapUnshifted",
  };
  const unfixable: LibraryIssue = {
    file: "D:/Lib/B/song.txt",
    severity: "warning",
    code: "videoGapUnfixable",
  };
  const cover: LibraryIssue = {
    file: "D:/Lib/C/song.txt",
    severity: "warning",
    code: "mediaMissing",
    media: "cover",
  };
  expect(groupIssues([unfixable, unshifted, cover]).map((g) => g.key)).toEqual([
    "mediaMissing:cover",
    "videoGapUnshifted",
    "videoGapUnfixable",
  ]);
  expect(withoutFixedVideoGaps([unshifted, unfixable, cover], ["D:/Lib/A"])).toEqual([
    unfixable,
    cover,
  ]);
});

test("unchanged songs are settled but not counted as fixed", () => {
  expect(
    videoGapOutcome([
      { songDir: "a", ok: true },
      { songDir: "b", ok: true, unchanged: true },
      { songDir: "c", ok: false, errorCode: "editorOpen" },
    ]),
  ).toEqual({
    fixed: 1,
    settled: ["a", "b"],
    failures: [{ songDir: "c", ok: false, errorCode: "editorOpen" }],
  });
});
