// src/desktop/main/trashIpc.ts
// The app trash over IPC. The renderer names a library root by its id;
// only a root found online at the last library load is used, and its real
// path (like the USDB apply, which fills the trash) is what core/ gets.
// Restoring an op an open USDB apply created is that apply's undo, so the
// USDB baseline, logs and library entry follow the files.
// Electron-free, so it is testable; the wired instance lives in ipc.ts.

import { realpath } from "node:fs/promises";
import type { LibraryRoot } from "../../core/library/libraryRoots.ts";
import { deleteTrash, listTrash } from "../../core/library/trash.ts";
import { restoreVideoGapFix } from "../../core/library/videoGapFix.ts";
import { codeFsError } from "../../core/storage/fsUtil.ts";
import { CodedError, errorCodeOf } from "../shared/appErrors.ts";
import type {
  TrashRestoreResult,
  TrashRootList,
  UsdbBatchResult,
} from "../shared/ipcContract.ts";

export type TrashIpcDeps = {
  /** The roots reachable at the last library load (state.onlineRootList). */
  onlineRoots: () => LibraryRoot[];
  /** Sends event:trashChanged. */
  changed: () => void;
  /**
   * The USDB update module (usdbUpdates.ts). Without it every op is
   * restored plainly.
   */
  usdb?: {
    /** The open apply an op belongs to: its result key and all its ops. */
    appliedOf: (
      rootId: string,
      opId: string,
    ) => Promise<{ key: string; opIds: string[] } | null>;
    /** The panel's undo of one song (usdbUpdates.undo). */
    undo: (key: string) => Promise<UsdbBatchResult>;
    /**
     * After a plain restore of such an op: the apply counts as undone;
     * `textBack` (the old song file is back) restores its baseline too.
     */
    settle: (key: string, textBack: boolean) => Promise<void>;
  };
};

/**
 * A raw file-system error of a whole trash call as a code: a denied access
 * and a busy file are told apart; anything else passes as it is.
 */
export const codeTrashError = (error: unknown): unknown => codeFsError(error);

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
   * Restores one op of an open USDB apply: the apply is undone as a whole
   * (all its ops), as from the panel. When the undo cannot run (the song
   * file changed or is gone, an op is missing) the op is restored plainly;
   * once something came back and no old song file of the apply is left in
   * the trash, the apply counts as undone (while one is left, its own
   * restore must still put the baseline back). Returns the results of the
   * undone ops, by id.
   */
  const restoreApplied = async (
    root: string,
    opId: string,
    applied: { key: string; opIds: string[] },
    usdb: NonNullable<TrashIpcDeps["usdb"]>,
  ): Promise<Map<string, Omit<TrashRestoreResult, "opId">>> => {
    const ops = await listTrash(root);
    const opOf = (id: string) => ops.find((o) => o.id === id);
    // A refusal of the whole undo (other work running) or an open editor
    // waits for a later try; it is no reason for a plain restore.
    let refused = false;
    const code = await usdb.undo(applied.key).then(
      (r) => (r.done > 0 ? null : (r.failed[0]?.code ?? "usdbSongFailed")),
      (error: unknown) => {
        refused = true;
        return errorCodeOf(error) ?? "usdbSongFailed";
      },
    );
    if (code === null)
      return new Map(
        applied.opIds.map((id) => [
          id,
          { restored: opOf(id)?.items.length ?? 0, blocked: [] },
        ]),
      );
    if (refused || code === "editorOpen")
      return new Map([[opId, { restored: 0, blocked: [], error: code }]]);
    const plain = await restoreVideoGapFix(root, opId);
    if (plain.restored > 0) {
      const textLeft = (await listTrash(root)).some(
        (o) => o.reason === "usdbText" && applied.opIds.includes(o.id),
      );
      if (!textLeft)
        await usdb.settle(applied.key, opOf(opId)?.reason === "usdbText");
    } else if (plain.blocked.length > 0)
      return new Map([[opId, { ...plain, error: code }]]);
    return new Map([[opId, plain]]);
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
    /** Ops an undo already put back, with their results. */
    const done = new Map<string, Omit<TrashRestoreResult, "opId">>();
    try {
      for (const opId of opIds) {
        try {
          const earlier = done.get(opId);
          const applied = earlier
            ? null
            : await deps.usdb?.appliedOf(rootId, opId);
          if (earlier) results.push({ opId, ...earlier });
          else if (applied && deps.usdb) {
            const out = await restoreApplied(root, opId, applied, deps.usdb);
            for (const [id, result] of out) done.set(id, result);
            results.push({ opId, ...(out.get(opId) ?? { restored: 0, blocked: [] }) });
          }
          // A plain restore for every other reason; a videoGapFix op
          // swaps places with the song file that followed it.
          else results.push({ opId, ...(await restoreVideoGapFix(root, opId)) });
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
