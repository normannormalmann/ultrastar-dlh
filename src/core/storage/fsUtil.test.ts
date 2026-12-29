import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  errnoCode,
  isFile,
  isFree,
  isLockError,
  lstatOrNull,
  readOrNull,
  relativeSlashed,
  samePath,
} from "./fsUtil.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "fsutil-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("isFile, isFree, lstatOrNull and readOrNull tell file, folder and nothing apart", async () => {
  await writeFile(join(dir, "a.txt"), "A");
  await mkdir(join(dir, "sub"));
  expect(await isFile(join(dir, "a.txt"))).toBe(true);
  expect(await isFile(join(dir, "sub"))).toBe(false);
  expect(await isFile(join(dir, "none"))).toBe(false);
  expect(await isFree(join(dir, "none"))).toBe(true);
  expect(await isFree(join(dir, "sub"))).toBe(false);
  expect(await lstatOrNull(join(dir, "none"))).toBeNull();
  expect((await readOrNull(join(dir, "a.txt")))?.toString()).toBe("A");
  expect(await readOrNull(join(dir, "none"))).toBeNull();
  await expect(readOrNull(join(dir, "sub"))).rejects.toThrow();
});

test("errno helpers", () => {
  const error = Object.assign(new Error("x"), { code: "EBUSY" });
  expect(errnoCode(error)).toBe("EBUSY");
  expect(errnoCode(null)).toBeUndefined();
  expect(isLockError(error)).toBe(true);
  expect(isLockError(Object.assign(new Error("x"), { code: "ENOENT" }))).toBe(false);
});

test("relativeSlashed and samePath", () => {
  expect(relativeSlashed(dir, join(dir, "A", "B"))).toBe("A/B");
  expect(samePath(join(dir, "x"), join(dir, "y", "..", "x"))).toBe(true);
  expect(samePath(join(dir, "x"), join(dir, "y"))).toBe(false);
  if (process.platform === "win32")
    expect(samePath(join(dir, "X"), join(dir, "x"))).toBe(true);
});
