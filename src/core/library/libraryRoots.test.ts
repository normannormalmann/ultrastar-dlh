import { expect, test } from "bun:test";
import { join } from "node:path";
import type { AppConfig } from "../storage/config.ts";
import {
  entryDir,
  newRootId,
  normalizeLibraryConfig,
  rootForPath,
  validateNewRoot,
} from "./libraryRoots.ts";

const roots = [{ id: "r1", path: "D:\\Ultrastar" }];
const configured: AppConfig = {
  downloadDir: "D:\\Ultrastar",
  browser: "chrome",
  libraryRoots: roots,
  downloadRootId: "r1",
};

test("builds the root list from downloadDir, once", () => {
  const first = normalizeLibraryConfig(
    { downloadDir: "D:\\Ultrastar", browser: "chrome" },
    () => "r1",
  );
  expect(first).toEqual({ config: configured, changed: true });
  expect(normalizeLibraryConfig(first.config).changed).toBe(false);
});

test("appends a changed downloadDir as the new download root", () => {
  const { config, changed } = normalizeLibraryConfig(
    { ...configured, downloadDir: "E:\\Neu" },
    () => "r2",
  );
  expect(changed).toBe(true);
  expect(config.libraryRoots).toEqual([
    { id: "r1", path: "D:\\Ultrastar" },
    { id: "r2", path: "E:\\Neu" },
  ]);
  expect(config.downloadRootId).toBe("r2");
  expect(config.downloadDir).toBe("E:\\Neu");
});

test("retargets to an existing root instead of appending it twice", () => {
  const two = [...roots, { id: "r2", path: "E:\\Neu" }];
  const { config, changed } = normalizeLibraryConfig({
    ...configured,
    libraryRoots: two,
    downloadDir: "e:/neu/",
  });
  expect(changed).toBe(true);
  expect(config.libraryRoots).toEqual(two);
  expect(config.downloadRootId).toBe("r2");
  expect(config.downloadDir).toBe("E:\\Neu");
});

test("rootForPath ignores case and separator style", () => {
  expect(rootForPath(roots, "d:/ultrastar/A/B")).toEqual({
    root: roots[0]!,
    relDir: "A/B",
  });
  expect(rootForPath(roots, "D:\\Ultrastar2\\X")).toBeNull();
  expect(rootForPath(roots, "D:\\Ultrastar")).toBeNull();
});

test("rootForPath picks the longest matching root", () => {
  const nested = [
    { id: "drive", path: "D:\\" },
    { id: "sub", path: "D:\\Ultrastar\\" },
  ];
  expect(rootForPath(nested, "D:\\Ultrastar\\A")).toEqual({
    root: nested[1]!,
    relDir: "A",
  });
  expect(rootForPath(nested, "D:\\Other\\A")).toEqual({
    root: nested[0]!,
    relDir: "Other/A",
  });
});

test("entryDir joins the relative directory onto the root", () => {
  expect(entryDir(roots[0]!, "A/B")).toBe(join("D:\\Ultrastar", "A", "B"));
});

test("validateNewRoot rejects nested and duplicate folders", () => {
  expect(validateNewRoot(roots, "D:\\Ultrastar\\Sub")).toBe("nested");
  expect(validateNewRoot(roots, "D:\\")).toBe("nested");
  expect(validateNewRoot(roots, "d:\\ultrastar")).toBe("duplicate");
  expect(validateNewRoot(roots, "E:\\X")).toBe("ok");
});

test("newRootId returns 8 characters", () => {
  expect(newRootId()).toHaveLength(8);
  expect(newRootId()).not.toBe(newRootId());
});
