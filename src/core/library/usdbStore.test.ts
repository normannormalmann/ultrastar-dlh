import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendApplied,
  appendResult,
  compactResults,
  dueForCheck,
  loadApplied,
  loadResults,
  resultKey,
  type UsdbAppliedEntry,
  type UsdbResult,
} from "./usdbStore.ts";

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "usdbStore-"));
  file = join(dir, "log.jsonl");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const result = (apiId: number, extra: Partial<UsdbResult> = {}): UsdbResult => ({
  key: resultKey("root", `Artist - Song ${apiId}`, apiId),
  rootId: "root",
  relDir: `Artist - Song ${apiId}`,
  apiId,
  artist: "Artist",
  title: `Song ${apiId}`,
  checkedAt: "2026-12-29T10:00:00.000Z",
  outcome: "classified",
  category: "identical",
  ...extra,
});

const applied = (
  apiId: number,
  extra: Partial<UsdbAppliedEntry> = {},
): UsdbAppliedEntry => ({
  at: "2026-12-29T10:00:00.000Z",
  key: resultKey("root", "Song", apiId),
  category: "metadataOnly",
  auto: true,
  trashOpIds: [`op-${apiId}`],
  rootId: "root",
  songFile: "song.txt",
  writtenRevision: "new",
  baselineBefore: null,
  ...extra,
});

const lines = async () =>
  (await readFile(file, "utf8")).split("\n").filter((line) => line !== "");

describe("resultKey", () => {
  test("is lower-case and uses forward slashes", () => {
    expect(resultKey("Root-A", "Pop\\ABBA - Waterloo", 12)).toBe(
      "root-a/pop/abba - waterloo#12",
    );
  });
});

describe("results", () => {
  test("a missing file is an empty map", async () => {
    expect((await loadResults(file)).size).toBe(0);
  });

  test("an unreadable file is an empty map", async () => {
    await mkdir(file);
    expect((await loadResults(file)).size).toBe(0);
  });

  test("the last line per key wins", async () => {
    await appendResult(file, result(1, { outcome: "error" }));
    await appendResult(file, result(2));
    await appendResult(file, result(1, { category: "timing" }));
    const loaded = await loadResults(file);
    expect(loaded.size).toBe(2);
    expect(loaded.get(result(1).key)).toEqual(
      result(1, { category: "timing" }),
    );
  });

  test("concurrent appends all arrive", async () => {
    await Promise.all(
      Array.from({ length: 50 }, (_, i) => appendResult(file, result(i))),
    );
    expect((await loadResults(file)).size).toBe(50);
  });

  test("a torn last line and junk lines are skipped", async () => {
    await appendResult(file, result(1));
    await appendFile(file, 'null\n[1]\n{"key":5}\n{"key":"root/x#3","che');
    const loaded = await loadResults(file);
    expect([...loaded.keys()]).toEqual([result(1).key]);
  });

  test("appending after a torn line keeps the new record", async () => {
    await writeFile(file, '{"key":"root/x#3","che');
    await appendResult(file, result(1));
    expect([...(await loadResults(file)).keys()]).toEqual([result(1).key]);
  });

  test("compacting keeps exactly one line per key", async () => {
    await appendResult(file, result(1, { outcome: "error" }));
    await appendResult(file, result(2));
    await appendResult(file, result(1));
    await appendFile(file, '{"torn');
    const before = await loadResults(file);
    await compactResults(file);
    expect(await lines()).toHaveLength(2);
    expect(await loadResults(file)).toEqual(before);
    expect(await readdir(dir)).toEqual(["log.jsonl"]);
    await appendResult(file, result(3));
    expect((await loadResults(file)).size).toBe(3);
  });

  test("compacting a missing file creates nothing", async () => {
    await compactResults(file);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("applied log", () => {
  test("a missing file is an empty list", async () => {
    expect(await loadApplied(file)).toEqual([]);
  });

  test("an undo line replaces its entry and keeps the order", async () => {
    await appendApplied(file, applied(1));
    await appendApplied(file, applied(2));
    const undone = applied(1, { undoneAt: "2026-12-29T11:00:00.000Z" });
    await appendApplied(file, undone);
    expect(await loadApplied(file)).toEqual([undone, applied(2)]);
    expect(await lines()).toHaveLength(3);
  });

  test("applying the same song again is a separate entry", async () => {
    const again = applied(1, { at: "2026-12-30T10:00:00.000Z" });
    await appendApplied(file, applied(1));
    await appendApplied(file, again);
    expect(await loadApplied(file)).toEqual([applied(1), again]);
  });

  test("a torn line is skipped and left in the file", async () => {
    await writeFile(file, '{"torn');
    await appendApplied(file, applied(1));
    expect(await loadApplied(file)).toEqual([applied(1)]);
    expect((await readFile(file, "utf8")).startsWith('{"torn\n')).toBe(true);
  });

  test("a read error is reported, not taken for an empty log", async () => {
    await mkdir(file);
    await expect(loadApplied(file)).rejects.toThrow();
  });
});

describe("dueForCheck", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 86_400_000).toISOString();

  test("never checked or failed", () => {
    expect(dueForCheck(undefined, now)).toBe(true);
    expect(
      dueForCheck(result(1, { outcome: "error", checkedAt: daysAgo(0) }), now),
    ).toBe(true);
  });

  test("older than 30 days", () => {
    expect(dueForCheck(result(1, { checkedAt: daysAgo(29) }), now)).toBe(false);
    expect(dueForCheck(result(1, { checkedAt: daysAgo(31) }), now)).toBe(true);
  });

  test("resolved counts as checked", () => {
    expect(
      dueForCheck(
        result(1, { outcome: "resolved", checkedAt: daysAgo(29) }),
        now,
      ),
    ).toBe(false);
  });

  test("an unreadable date is checked again", () => {
    expect(dueForCheck(result(1, { checkedAt: "?" }), now)).toBe(true);
  });
});
