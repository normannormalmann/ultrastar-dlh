import { join, win32 } from "node:path";
import type { AppConfig } from "../storage/config.ts";
import { pathKey } from "./inspect.ts";

/** A library folder. The id survives a change of drive letter or path. */
export type LibraryRoot = { id: string; path: string };

export const newRootId = (): string => crypto.randomUUID().slice(0, 8);

/** Drive letter or UNC path: Windows semantics, whatever platform we run on. */
const isWindowsPath = (path: string): boolean => /^([a-z]:|\\\\)/i.test(path);

/** Absolute path with "/" separators and no trailing one, case preserved. */
const slashed = (path: string): string =>
  (isWindowsPath(path) ? win32.resolve(path) : path)
    .replaceAll("\\", "/")
    .replace(/\/+$/, "");

/** Comparison key: pathKey, made case-insensitive for Windows paths too. */
const rootKey = (path: string): string =>
  slashed(
    isWindowsPath(path) ? win32.resolve(path).toLowerCase() : pathKey(path),
  );

const isInside = (childKey: string, parentKey: string): boolean =>
  childKey.startsWith(`${parentKey}/`);

/**
 * Keeps libraryRoots, downloadRootId and downloadDir consistent. downloadDir
 * wins when it disagrees, because the terminal version only writes that field.
 * An existing root's path is never rewritten.
 */
export const normalizeLibraryConfig = (
  config: AppConfig,
  newId: () => string = newRootId,
): { config: AppConfig; changed: boolean } => {
  const roots = config.libraryRoots ?? [];
  const current = roots.find((root) => root.id === config.downloadRootId);
  const wanted = config.downloadDir ? rootKey(config.downloadDir) : null;

  let target =
    wanted === null
      ? (current ?? roots[0])
      : current && rootKey(current.path) === wanted
        ? current
        : roots.find((root) => rootKey(root.path) === wanted);
  let nextRoots = roots;
  if (!target) {
    if (wanted === null) return { config, changed: false };
    target = { id: newId(), path: config.downloadDir };
    nextRoots = [...roots, target];
  }

  const changed =
    nextRoots !== config.libraryRoots ||
    target.id !== config.downloadRootId ||
    target.path !== config.downloadDir;
  if (!changed) return { config, changed };
  return {
    config: {
      ...config,
      libraryRoots: nextRoots,
      downloadRootId: target.id,
      downloadDir: target.path,
    },
    changed,
  };
};

/**
 * The root a directory lies in, with its "/"-separated path below that root.
 * The longest matching root wins; a root itself is not inside any root.
 */
export const rootForPath = (
  roots: LibraryRoot[],
  absPath: string,
): { root: LibraryRoot; relDir: string } | null => {
  const key = rootKey(absPath);
  if (roots.some((root) => rootKey(root.path) === key)) return null;
  let best: { root: LibraryRoot; depth: number } | null = null;
  for (const root of roots) {
    const parent = rootKey(root.path);
    if (!isInside(key, parent)) continue;
    const depth = parent.split("/").length;
    if (!best || depth > best.depth) best = { root, depth };
  }
  if (!best) return null;
  return {
    root: best.root,
    relDir: slashed(absPath).split("/").slice(best.depth).join("/"),
  };
};

export const entryDir = (root: LibraryRoot, relDir: string): string =>
  join(root.path, ...relDir.split("/"));

/** Whether a folder can be added next to the existing roots. */
export const validateNewRoot = (
  roots: LibraryRoot[],
  path: string,
): "ok" | "nested" | "duplicate" => {
  const key = rootKey(path);
  const keys = roots.map((root) => rootKey(root.path));
  if (keys.includes(key)) return "duplicate";
  return keys.some((other) => isInside(key, other) || isInside(other, key))
    ? "nested"
    : "ok";
};
