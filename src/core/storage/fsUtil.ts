// src/core/storage/fsUtil.ts
// Small file-system helpers the library modules share (trash, USDB apply,
// video gap repair, logs), so each answers "is it there", "which errno" and
// "the same path" the same way.

import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { codedError } from "../codedError.ts";

/** The errno code of a file-system error ("ENOENT", ...), if any. */
export const errnoCode = (error: unknown): string | undefined =>
  (error as NodeJS.ErrnoException | null | undefined)?.code;

/**
 * True for the errnos of a file another program holds open: EBUSY, and
 * EPERM, which Windows reports for a rename or delete of an open file.
 * EACCES (no permission) is not a lock (codeFsError).
 */
export const isLockError = (error: unknown): boolean =>
  ["EBUSY", "EPERM"].includes(errnoCode(error) ?? "");

/**
 * The one mapping of a file-system error for the user: a busy file is
 * `fileLocked`, a denied access `trashAccessDenied`; anything else is
 * returned as it is.
 */
export const codeFsError = (error: unknown): unknown =>
  errnoCode(error) === "EACCES"
    ? codedError("trashAccessDenied")
    : isLockError(error)
      ? codedError("fileLocked")
      : error;

/** True if a regular file (not a link) is at `path`. */
export const isFile = (path: string): Promise<boolean> =>
  lstat(path).then(
    (info) => info.isFile(),
    () => false,
  );

/** True if nothing is at `path`; any other lstat error counts as taken. */
export const isFree = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error) => errnoCode(error) === "ENOENT",
  );

/** lstat, or null when nothing is there. Other errors are thrown. */
export const lstatOrNull = (path: string) =>
  lstat(path).catch((error) => {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  });

/** The file's bytes, or null when it does not exist. Other errors are thrown. */
export const readOrNull = async (path: string): Promise<Buffer | null> => {
  try {
    return await readFile(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  }
};

/** A path with "/" instead of the platform separator. */
export const slashed = (path: string): string => path.split(sep).join("/");

/** `path` relative to `from`, with "/". */
export const relativeSlashed = (from: string, path: string): string =>
  slashed(relative(from, path));

/** Comparison key of a path: resolved, case-insensitive on Windows. */
export const pathKey = (path: string): string =>
  process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);

/** True if both paths name the same place (pathKey). */
export const samePath = (a: string, b: string): boolean =>
  pathKey(a) === pathKey(b);

/**
 * The path a song file writer locks (serializeFile): the real path of its
 * folder plus the file name, so a junction, a linked folder or another
 * spelling of the same folder shares one queue with every other writer.
 * Falls back to the path as given when the folder cannot be resolved.
 */
export const songLockPath = async (file: string): Promise<string> => {
  const dir = await realpath(dirname(file)).catch(() => null);
  return dir ? join(dir, basename(file)) : file;
};
