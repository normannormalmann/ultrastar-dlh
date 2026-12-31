// The song folder must be chosen by the user, and it must not lie in the
// app's install folder: the installer replaces that folder on every update,
// songs included. Electron-free, so it is testable.
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join, posix, win32 } from "node:path";
import type { AppConfig } from "../../core/storage/config.ts";
import { CodedError } from "../shared/appErrors.ts";
import type { FolderChoice } from "../shared/ipcContract.ts";

/** Whether `child` is `parent` itself or lies below it. */
export const isInsideDir = (
  parent: string,
  child: string,
  platform: NodeJS.Platform = process.platform,
): boolean => {
  // The path rules of the platform asked about, not of the one running:
  // the tests judge Windows paths on Linux too.
  const path = platform === "win32" ? win32 : posix;
  const fold = (p: string): string =>
    platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p);
  const rel = path.relative(fold(parent), fold(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

/**
 * What the user has to decide before the app is usable, if anything:
 * - a library folder inside the install folder has to move (whoever chose
 *   it, the next update would delete it),
 * - a profile that never confirmed a folder has to do so once.
 * `installDir` is null in an unpackaged run: nothing is replaced there.
 */
export const decideFolderChoice = (input: {
  config: Pick<
    AppConfig,
    "downloadDir" | "libraryRoots" | "libraryChoicePending"
  > | null;
  installDir: string | null;
  suggested: string;
  platform?: NodeJS.Platform;
}): FolderChoice => {
  const { config, installDir, suggested, platform } = input;
  const paths =
    (config?.libraryRoots?.length ?? 0) > 0
      ? (config?.libraryRoots ?? []).map((r) => r.path)
      : config?.downloadDir
        ? [config.downloadDir]
        : [];
  const inside =
    installDir === null
      ? undefined
      : paths.find((p) => isInsideDir(installDir, p, platform));
  if (inside !== undefined)
    return { reason: "insideInstall", suggested, current: inside };
  if (config?.libraryChoicePending)
    return { reason: "firstStart", suggested, current: null };
  return null;
};

const entriesOf = (dir: string): Promise<string[]> =>
  readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });

/**
 * Moves everything in `from` into `to`. `to` must be empty or absent, so
 * nothing can be overwritten; the check comes before the first move. Across
 * drives a rename is not possible: the entry is copied and then removed,
 * and a failed copy leaves the original where it was.
 */
export const moveFolderContents = async (
  from: string,
  to: string,
): Promise<number> => {
  if ((await entriesOf(to)).length > 0) throw new CodedError("folderNotEmpty");
  const entries = await entriesOf(from);
  await mkdir(to, { recursive: true });
  for (const name of entries) {
    const source = join(from, name);
    const target = join(to, name);
    try {
      await rename(source, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
      await cp(source, target, {
        recursive: true,
        errorOnExist: true,
        force: false,
        preserveTimestamps: true,
      });
      await rm(source, { recursive: true, force: true });
    }
  }
  return entries.length;
};
