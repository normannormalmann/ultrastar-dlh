import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  codeFsError,
  errnoCode,
  isFile,
  isFree,
  isLockError,
  lstatOrNull,
  pathKey,
  readOrNull,
  relativeSlashed,
  samePath,
  songLockPath,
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
  expect(isLockError(Object.assign(new Error("x"), { code: "EACCES" }))).toBe(false);
});

test("codeFsError: busy is fileLocked, a denied access is trashAccessDenied, the rest stays", () => {
  const errno = (code: string) => Object.assign(new Error(code), { code });
  expect((codeFsError(errno("EBUSY")) as Error).message).toBe("US_ERR:fileLocked");
  expect((codeFsError(errno("EPERM")) as Error).message).toBe("US_ERR:fileLocked");
  expect((codeFsError(errno("EACCES")) as Error).message).toBe("US_ERR:trashAccessDenied");
  const other = errno("ENOENT");
  expect(codeFsError(other)).toBe(other);
});

test("relativeSlashed and samePath", () => {
  expect(relativeSlashed(dir, join(dir, "A", "B"))).toBe("A/B");
  expect(samePath(join(dir, "x"), join(dir, "y", "..", "x"))).toBe(true);
  expect(samePath(join(dir, "x"), join(dir, "y"))).toBe(false);
  if (process.platform === "win32")
    expect(samePath(join(dir, "X"), join(dir, "x"))).toBe(true);
});

test("songLockPath maps a linked folder and its real path to one lock key", async () => {
  const real = join(dir, "Real");
  await mkdir(real);
  await writeFile(join(real, "song.txt"), "S");
  const alias = join(dir, "Alias");
  await symlink(real, alias, "junction");
  const viaAlias = await songLockPath(join(alias, "song.txt"));
  const viaReal = await songLockPath(join(real, "song.txt"));
  expect(pathKey(viaAlias)).toBe(pathKey(viaReal));
  // A missing folder falls back to the path as given.
  expect(await songLockPath(join(dir, "none", "song.txt"))).toBe(join(dir, "none", "song.txt"));
});
