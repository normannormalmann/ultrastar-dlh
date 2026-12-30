import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isWithin, locateSongDir } from "./paths.ts";

const root = join("lib", "root");

test("isWithin accepts names that merely start with two dots", () => {
  expect(isWithin(root, join(root, "...And You Will Know Us"))).toBe(true);
  expect(isWithin(root, join(root, "..Intro.mp3"), { strict: true })).toBe(true);
});

test("isWithin rejects the parent, siblings and other drives", () => {
  expect(isWithin(root, join(root, ".."))).toBe(false);
  expect(isWithin(root, join(root, "..", "other"))).toBe(false);
  expect(isWithin(root, join(root, "..", "root2"))).toBe(false);
});

test("isWithin counts the folder itself unless strict", () => {
  expect(isWithin(root, root)).toBe(true);
  expect(isWithin(root, root, { strict: true })).toBe(false);
});

test("locateSongDir finds the first root holding the real folder", async () => {
  // Real paths come back: build the expectations from the real temp dir
  // (it may be an 8.3 short name such as C:\Users\RUNNER~1).
  const base = realpathSync.native(await mkdtemp(join(tmpdir(), "locate-")));
  try {
    const a = join(base, "a");
    const b = join(base, "b");
    await mkdir(join(a, "Song"), { recursive: true });
    await mkdir(b);
    const found = await locateSongDir([b, join(base, "gone"), a], join(a, "Song"));
    expect(found?.songDir.toLowerCase()).toBe(join(a, "Song").toLowerCase());
    expect(found?.root.toLowerCase()).toBe(a.toLowerCase());
    // The root itself, a missing folder and a folder outside every root are not songs.
    expect(await locateSongDir([a], a)).toBeNull();
    expect(await locateSongDir([a], join(a, "None"))).toBeNull();
    expect(await locateSongDir([b], join(a, "Song"))).toBeNull();
    // Through a link the real paths count.
    const link = join(base, "link");
    try {
      await symlink(a, link, "junction");
    } catch {
      return; // No link rights here.
    }
    const linked = await locateSongDir([link], join(link, "Song"));
    expect(linked?.root.toLowerCase()).toBe(a.toLowerCase());
    expect(linked?.songDir.toLowerCase()).toBe(join(a, "Song").toLowerCase());
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
