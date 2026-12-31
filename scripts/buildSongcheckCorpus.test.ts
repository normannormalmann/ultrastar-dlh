import { describe, expect, test } from "bun:test";
import {
  collectIds,
  orderCandidates,
  selectSongs,
  type Verdict,
} from "./buildSongcheckCorpus.ts";

const noPause = async (): Promise<void> => {};

describe("collectIds", () => {
  test("reads every page the list says it has, without duplicates", async () => {
    const starts: number[] = [];
    const ids = await collectIds(async (start) => {
      starts.push(start);
      return { totalPages: 3, ids: [start + 2, start + 1, 1] };
    }, noPause);
    expect(starts).toEqual([0, 100, 200]);
    expect(ids).toEqual([1, 2, 101, 102, 201, 202]);
  });
  test("a single page needs a single request", async () => {
    let calls = 0;
    await collectIds(async () => {
      calls++;
      return { totalPages: 1, ids: [5] };
    }, noPause);
    expect(calls).toBe(1);
  });
  test("an empty page in the middle is an error, not the end of the list", async () => {
    await expect(
      collectIds(
        async (start) => ({ totalPages: 3, ids: start === 0 ? [1] : [] }),
        noPause,
      ),
    ).rejects.toThrow();
  });
  test("an empty list is empty", async () => {
    expect(
      await collectIds(async () => ({ totalPages: 0, ids: [] }), noPause),
    ).toEqual([]);
  });
});

describe("orderCandidates", () => {
  const c = (artist: string, title: string) => ({
    apiId: 1,
    artist,
    title,
    songDir: "x",
  });
  test("played songs come first, the most played first", () => {
    const list = [c("A", "never"), c("B", "once"), c("C", "often")];
    const plays: Record<string, number> = { once: 1, often: 4 };
    expect(
      orderCandidates(list, (x) => plays[x.title] ?? 0).map((x) => x.title),
    ).toEqual(["often", "once", "never"]);
  });
  test("the rest keeps the same order on every run, whatever the input order", () => {
    const list = [c("A", "1"), c("A", "2"), c("B", "3"), c("C", "4")];
    const a = orderCandidates(list, () => 0).map((x) => x.title);
    const b = orderCandidates([...list].reverse(), () => 0).map((x) => x.title);
    expect(a).toEqual(b);
  });
});

describe("selectSongs", () => {
  // 40 candidates in a fixed order; every third one is not usable.
  const ordered = Array.from({ length: 40 }, (_, i) => ({
    apiId: i,
    artist: `Artist ${i}`,
    title: `Title ${i}`,
    songDir: `X:/lib/${i}`,
  }));
  const judge = async (c: { apiId: number }): Promise<Verdict> =>
    c.apiId % 3 === 2
      ? { reason: c.apiId % 2 === 0 ? "duet" : "no audio" }
      : { language: c.apiId % 2 === 0 ? "en" : "de" };
  const valid = ordered.filter((c) => c.apiId % 3 !== 2).map((c) => c.apiId);
  const ids = (songs: { apiId: number }[]): number[] => songs.map((s) => s.apiId);

  /** The loop this function replaced, kept here as the reference. */
  const before = async (count: number) => {
    const songs: { apiId: number; language: string }[] = [];
    const skipped = new Map<string, number>();
    for (const c of ordered) {
      if (songs.length >= count) break;
      const verdict = await judge(c);
      if ("reason" in verdict) {
        skipped.set(verdict.reason, (skipped.get(verdict.reason) ?? 0) + 1);
        continue;
      }
      songs.push({ ...c, language: verdict.language });
    }
    return { songs, skipped };
  };

  test("--skip 0 gives exactly what the script gave before", async () => {
    for (const count of [0, 1, 7, 20, 100]) {
      const old = await before(count);
      const now = await selectSongs(ordered, judge, 0, count);
      expect(now.songs).toEqual(old.songs as typeof now.songs);
      expect([...now.leftOut]).toEqual([...old.skipped]);
      expect(now.skipped).toBe(0);
    }
  });

  test("takes the first valid songs of the order, with their language", async () => {
    const { songs } = await selectSongs(ordered, judge, 0, 5);
    expect(ids(songs)).toEqual(valid.slice(0, 5));
    expect(songs[0]).toEqual({ ...ordered[0], language: "en" } as (typeof songs)[number]);
    expect(songs[1]?.language).toBe("de");
  });

  test("a development set and a test set never share a song", async () => {
    for (const n of [1, 5, 10, 13]) {
      const dev = await selectSongs(ordered, judge, 0, n);
      const held = await selectSongs(ordered, judge, n, n);
      const both = ids(dev.songs).filter((id) => ids(held.songs).includes(id));
      expect(both).toEqual([]);
      // The test set starts exactly where the development set ended.
      expect(ids(held.songs)).toEqual(valid.slice(n, 2 * n));
      expect([...ids(dev.songs), ...ids(held.songs)]).toEqual(valid.slice(0, 2 * n));
      expect(held.skipped).toBe(n);
    }
  });

  test("songs that are not valid count neither as skipped nor as taken", async () => {
    // Valid ids in order: 0 1 3 4 6 7 ... - skipping two must pass 2 as well.
    const { songs, leftOut } = await selectSongs(ordered, judge, 2, 2);
    expect(ids(songs)).toEqual([3, 4]);
    expect(leftOut.get("duet")).toBe(1);
  });

  test("the corpus is simply shorter when the library runs out", async () => {
    const all = await selectSongs(ordered, judge, 0, 1000);
    expect(ids(all.songs)).toEqual(valid);
    const tail = await selectSongs(ordered, judge, valid.length - 3, 150);
    expect(ids(tail.songs)).toEqual(valid.slice(-3));
    const none = await selectSongs(ordered, judge, 1000, 150);
    expect(none.songs).toEqual([]);
    expect(none.skipped).toBe(valid.length);
  });

  test("does not judge more songs than it needs", async () => {
    let calls = 0;
    await selectSongs(
      ordered,
      async (c) => {
        calls++;
        return judge(c);
      },
      2,
      2,
    );
    // Ids 0..4 are needed to pass two valid songs and take two more.
    expect(calls).toBe(5);
  });

  test("refuses a skip or count that is no whole number from 0 up", async () => {
    for (const [skip, count] of [
      [-1, 5],
      [1.5, 5],
      [Number.NaN, 5],
      [0, -1],
      [0, Number.NaN],
    ] as const)
      await expect(selectSongs(ordered, judge, skip, count)).rejects.toThrow();
  });
});
