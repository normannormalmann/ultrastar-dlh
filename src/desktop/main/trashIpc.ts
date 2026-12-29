// src/desktop/main/trashIpc.ts
// The app trash over IPC. The renderer names a library root by its id;
// only a root found online at the last library load is used, and its real
// path (like the USDB apply, which fills the trash) is what core/ gets.
// Electron-free, so it is testable; the wired instance lives in ipc.ts.

import { realpath } from "node:fs/promises";
import type { LibraryRoot } from "../../core/library/libraryRoots.ts";
import { deleteTrash, listTrash } from "../../core/library/trash.ts";
import { restoreVideoGapFix } from "../../core/library/videoGapFix.ts";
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

export const createTrashIpc = (deps: TrashIpcDeps) => {
  /** Real path of an online root; "libraryRootOffline" otherwise. */
  const rootPath = async (rootId: string): Promise<string> => {
    const root = deps.onlineRoots().find((r) => r.id === rootId);
    const real = root ? await realpath(root.path).catch(() => null) : null;
    if (!real) throw new CodedError("libraryRootOffline");
    return real;
  };

  /**
   * One root's trash, or that of every online root when rootId is
   * undefined. A root that went offline since the last load is left out of
   * the full list (and refused when named).
   */
  const list = async (rootId?: string): Promise<TrashRootList[]> => {
    if (rootId !== undefined)
      return [{ rootId, ops: await listTrash(await rootPath(rootId)) }];
    const lists: TrashRootList[] = [];
    for (const root of deps.onlineRoots()) {
      const real = await realpath(root.path).catch(() => null);
      if (real) lists.push({ rootId: root.id, ops: await listTrash(real) });
    }
    return lists;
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
    } finally {
      deps.changed();
    }
  };

  return { list, restore, remove };
};
