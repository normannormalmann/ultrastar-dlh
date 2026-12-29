import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readJsonArray, serializeFile, writeJson } from "./atomicFile.ts";

test("failed writes leave later transactions usable and successful writes remain ordered", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-atomic-"));
  try {
    const path = join(root, "data.json");
    await mkdir(path);
    await expect(writeJson(path, { value: 0 })).rejects.toBeDefined();
    await rm(path, { recursive: true });
    await Promise.all([
      writeJson(path, { value: 1 }),
      writeJson(path, { value: 2 }),
    ]);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ value: 2 });
    const order: number[] = [];
    await Promise.all([
      serializeFile(path, async () => {
        await new Promise((r) => setTimeout(r, 5));
        order.push(1);
      }),
      serializeFile(path, async () => {
        order.push(2);
      }),
    ]);
    expect(order).toEqual([1, 2]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("readJsonArray: missing is empty, an array is read, anything else is set aside", async () => {
  const root = await mkdtemp(join(tmpdir(), "ultrastar-jsonarray-"));
  try {
    const path = join(root, "list.json");
    expect(await readJsonArray(path)).toEqual([]);
    await writeFile(path, JSON.stringify([1, "a"]));
    expect(await readJsonArray(path)).toEqual([1, "a"]);
    await writeFile(path, "{not json");
    expect(await readJsonArray(path)).toEqual([]);
    const names = await readdir(root);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^list\.json\.broken-\d+$/);
    await writeFile(path, JSON.stringify({ an: "object" }));
    expect(await readJsonArray(path, join(root, "aside.json"))).toEqual([]);
    expect(await readFile(join(root, "aside.json"), "utf8")).toBe('{"an":"object"}');
    await mkdir(join(root, "dir.json"));
    await expect(readJsonArray(join(root, "dir.json"))).rejects.toBeDefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("serializeFile queues two spellings of one path together", async () => {
  const root = join(tmpdir(), "ultrastar-serialize");
  const order: string[] = [];
  let release!: () => void;
  const first = serializeFile(join(root, "a.json"), async () => {
    await new Promise<void>((r) => {
      release = r;
    });
    order.push("first");
  });
  const other =
    process.platform === "win32"
      ? join(root, "sub", "..", "A.JSON")
      : join(root, "sub", "..", "a.json");
  const second = serializeFile(other, async () => {
    order.push("second");
  });
  await new Promise((r) => setTimeout(r, 10));
  expect(order).toEqual([]);
  release();
  await Promise.all([first, second]);
  expect(order).toEqual(["first", "second"]);
});
