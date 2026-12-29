import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  INCOMPLETE_MARKER,
  claimDownloadFolder,
  releaseDownloadFolder,
} from "./freePath.ts";

let base = "";
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "free-path-"));
});
afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

test("a finished download keeps its folder name and loses the marker", async () => {
  const lib = join(base, "done");
  const claim = await claimDownloadFolder(lib, "A - B");
  expect(claim.dirName).toBe("A - B");
  expect(existsSync(join(claim.pfad, INCOMPLETE_MARKER))).toBe(true);
  await releaseDownloadFolder(claim.pfad, true);
  expect(existsSync(join(claim.pfad, INCOMPLETE_MARKER))).toBe(false);
  // A complete folder is never taken over.
  const next = await claimDownloadFolder(lib, "A - B");
  expect(next.dirName).toBe("A - B (2)");
  await releaseDownloadFolder(next.pfad, true);
});

test("an interrupted download's folder is taken over, not doubled", async () => {
  const lib = join(base, "interrupted");
  const left = join(lib, "A - B");
  await mkdir(left, { recursive: true });
  await writeFile(join(left, INCOMPLETE_MARKER), "");
  await writeFile(join(left, "video.mp4.part"), "half");

  const claim = await claimDownloadFolder(lib, "A - B");
  expect(claim.pfad).toBe(left);
  expect(await readdir(left)).toEqual([INCOMPLETE_MARKER]);
  await releaseDownloadFolder(claim.pfad, true);
});

test("a folder still being downloaded in this session is left alone", async () => {
  const lib = join(base, "parallel");
  const first = await claimDownloadFolder(lib, "A - B");
  await writeFile(join(first.pfad, "song.txt"), "writing");
  const second = await claimDownloadFolder(lib, "A - B");
  expect(second.dirName).toBe("A - B (2)");
  expect(existsSync(join(first.pfad, "song.txt"))).toBe(true);
  await releaseDownloadFolder(first.pfad, true);
  await releaseDownloadFolder(second.pfad, true);
});

test("a folder without the marker is never taken over", async () => {
  const lib = join(base, "foreign");
  await mkdir(join(lib, "A - B"), { recursive: true });
  await writeFile(join(lib, "A - B", "song.txt"), "hand-corrected");
  const claim = await claimDownloadFolder(lib, "A - B");
  expect(claim.dirName).toBe("A - B (2)");
  expect(existsSync(join(lib, "A - B", "song.txt"))).toBe(true);
  await releaseDownloadFolder(claim.pfad, true);
});
