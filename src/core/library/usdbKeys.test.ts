import { expect, test } from "bun:test";
import { openAppliedEntries, resultKey } from "./usdbKeys.ts";
import type { UsdbAppliedEntry } from "./usdbStore.ts";

test("resultKey is lower case with / separators", () => {
  expect(resultKey("R1", "Artist\\Song", 42)).toBe("r1/artist/song#42");
});

test("openAppliedEntries keeps the latest entry per song that is not undone", () => {
  const entry = (key: string, at: string, undone = false): UsdbAppliedEntry => ({
    at,
    key,
    category: "content",
    auto: false,
    trashOpIds: [],
    rootId: "r",
    writtenRevision: at,
    baselineBefore: null,
    songFile: "song.txt",
    ...(undone ? { undoneAt: "later" } : {}),
  });
  const log = [
    entry("a", "1"),
    entry("b", "2"),
    entry("a", "3"),
    entry("c", "4"),
    entry("c", "4", true),
  ];
  expect(openAppliedEntries(log).map((e) => [e.key, e.at])).toEqual([
    ["a", "3"],
    ["b", "2"],
  ]);
});
