// src/desktop/main/trashIpc.ts
// The app trash over IPC. The renderer names a library root by its id;
// only a root found online at the last library load is used, and its real
// path (like the USDB apply, which fills the trash) is what core/ gets.
// Electron-free, so it is testable; the wired instance lives in ipc.ts.

import { realpath } from "node:fs/promises";
import type { LibraryRoot } from "../../core/library/libraryRoots.ts";
import { deleteTrash, listTrash } from "../../core/library/trash.ts";
import { restoreVideoGapFix } from "../../core/library/videoGapFix.ts";
import { errnoCode, isLockError } from "../../core/storage/fsUtil.ts";
import { CodedError, errorCodeOf } from "../shared/appErrors.ts";
import type {
  TrashRestoreResult,
  TrashRootList,
} from "../shared/ipcContract.ts";

export type TrashIpcDeps = {
  /** The roots reachable at the last library load (state.onlineRootList). */
  onlineRoots: () => LibraryRoot[];
  /** Sends event:trashChanged. */
  changed: () => void;
};

/**
 * A raw file-system error of a whole trash call as a code: a denied access
 * and a busy file are told apart; anything else passes as it is.
 */
export const codeTrashError = (error: unknown): unknown =>
  errnoCode(error) === "EACCES"
    ? new CodedError("trashAccessDenied")
    : isLockError(error)
      ? new CodedError("fileLocked")
      : error;

export const createTrashIpc = (deps: TrashIpcDeps) => {
  /** Real path of an online root; "libraryRootOffline" otherwise. */
  const rootPath = async (rootId: string): Promise<string> => {
    const root = deps.onlineRoots().find((r) => r.id === rootId);
    const real = root ? await realpath(root.path).catch(() => null) : null;
    if (!real) throw new CodedError("libraryRootOffline");
    return real;
  };

  /** One root's trash; a root that went offline since the last load is refused. */
  const list = async (rootId: string): Promise<TrashRootList[]> => {
    const root = await rootPath(rootId);
    try {
      return [{ rootId, ops: await listTrash(root) }];
    } catch (error) {
      throw codeTrashError(error);
    }
  };

  /**
   * Restores op by op. A blocked op (an origin is taken) and a failed one
   * (e.g. a locked file) do not stop the others; each reports its own
   * result.
   */
  const restore = async (
    rootId: string,
    opIds: string[],
  ): Promise<TrashRestoreResult[]> => {
    const root = await rootPath(rootId);
    const results: TrashRestoreResult[] = [];
    try {
      for (const opId of opIds) {
        try {
          // A plain restore for every other reason; a videoGapFix op
          // swaps places with the song file that followed it.
          results.push({ opId, ...(await restoreVideoGapFix(root, opId)) });
        } catch (error) {
          results.push({
            opId,
            restored: 0,
            blocked: [],
            error: errorCodeOf(error) ?? "trashRestoreFailed",
          });
        }
      }
    } finally {
      if (opIds.length > 0) deps.changed();
    }
    return results;
  };

  const remove = async (
    rootId: string,
    opIds: string[] | "all",
  ): Promise<void> => {
    const root = await rootPath(rootId);
    try {
      await deleteTrash(root, opIds);
    } catch (error) {
      throw codeTrashError(error);
    } finally {
      deps.changed();
    }
  };

  return { list, restore, remove };
};
