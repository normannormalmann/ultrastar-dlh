import { describe, expect, test } from "bun:test";
import { collectIds, orderCandidates } from "./buildSongcheckCorpus.ts";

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
