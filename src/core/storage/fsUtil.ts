// src/core/storage/fsUtil.ts
// Small file-system helpers the library modules share (trash, USDB apply,
// video gap repair, logs), so each answers "is it there", "which errno" and
// "the same path" the same way.

import { realpathSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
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
 * The path serializeFile queues a file under: the real path of its nearest
 * existing folder plus the rest, so a junction, a subst drive, an 8.3 short
 * name (C:\Users\RUNNER~1) or another spelling of the same folder shares one
 * queue with every other writer, however each one named the file. The
 * nearest existing folder (not just the parent) keeps the key stable while
 * an operation creates the folder. Synchronous on purpose: the queue order
 * is fixed when serializeFile is called. `realpathSync.native` because the
 * plain variant keeps short names, unlike the async realpath every
 * containment check uses.
 */
export const lockPath = (file: string): string => {
  const full = resolve(file);
  const rest = [basename(full)];
  let dir = dirname(full);
  for (;;) {
    try {
      return join(realpathSync.native(dir), ...rest);
    } catch {
      const up = dirname(dir);
      if (up === dir) return full;
      rest.unshift(basename(dir));
      dir = up;
    }
  }
};
