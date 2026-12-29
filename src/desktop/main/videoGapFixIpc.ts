// src/desktop/main/videoGapFixIpc.ts
// library:fixVideoGap, the library check's repair for songs whose USDB video
// offset is not folded into the timeline yet (core/library/videoGapFix.ts).
// Electron-free, so it is testable; the wired instance lives in ipc.ts.

import { realpath } from "node:fs/promises";
import type { LibraryRoot } from "../../core/library/libraryRoots.ts";
import { fixVideoGap } from "../../core/library/videoGapFix.ts";
import { CodedError, errorCodeOf } from "../shared/appErrors.ts";
import type { VideoGapFixResult } from "../shared/ipcContract.ts";
import { insideLibrary, realSongDir } from "./editor.ts";

export type VideoGapFixDeps = {
  /** The roots reachable at the last library load (state.onlineRootList). */
  onlineRoots: () => LibraryRoot[];
  /** The USDB run or one of its manual batches is busy. */
  usdbBusy: () => boolean;
  stemsRunning: () => boolean;
  editorOpen: (songDir: string) => boolean;
  /** Sends event:trashChanged. */
  changed: () => void;
  fix?: typeof fixVideoGap;
};

export const createVideoGapFix = (deps: VideoGapFixDeps) => {
  /**
   * Real root and real folder, the folder strictly inside its own root (as
   * the USDB run's locate): the trash entry is recorded relative to it.
   */
  const locate = async (
    songDir: string,
  ): Promise<{ root: string; songDir: string } | null> => {
    const listed = deps.onlineRoots().map((root) => root.path);
    const real = await realSongDir(listed, songDir);
    if (!real) return null;
    for (const path of listed) {
      const root = await realpath(path).catch(() => null);
      if (root && insideLibrary(root, real)) return { root, songDir: real };
    }
    return null;
  };

  /** Why song files must not be written right now, or null. */
  const busy = (): "usdbUpdatesRunning" | "stemsRunning" | null =>
    deps.usdbBusy()
      ? "usdbUpdatesRunning"
      : deps.stemsRunning()
        ? "stemsRunning"
        : null;

  /**
   * Song by song; one that fails does not stop the others. The whole call
   * is refused while the USDB run or the stem separation may write song files;
   * if one of them starts during a long run, the songs not reached yet are
   * reported with that code.
   */
  const fix = async (songDirs: string[]): Promise<VideoGapFixResult[]> => {
    const refused = busy();
    if (refused) throw new CodedError(refused);
    const results: VideoGapFixResult[] = [];
    let trashed = false;
    try {
      for (const [index, songDir] of songDirs.entries()) {
        const stop = busy();
        if (stop) {
          for (const rest of songDirs.slice(index))
            results.push({ songDir: rest, ok: false, errorCode: stop });
          break;
        }
        try {
          const where = await locate(songDir);
          if (!where) {
            results.push({ songDir, ok: false, errorCode: "folderOutsideLibrary" });
            continue;
          }
          if (deps.editorOpen(songDir) || deps.editorOpen(where.songDir)) {
            results.push({ songDir, ok: false, errorCode: "editorOpen" });
            continue;
          }
          const outcome = await (deps.fix ?? fixVideoGap)(where);
          if (outcome === "fixed") trashed = true;
          results.push({ songDir, ok: true });
        } catch (error) {
          results.push({
            songDir,
            ok: false,
            errorCode: errorCodeOf(error) ?? "usdbSongFailed",
          });
        }
      }
    } finally {
      if (trashed) deps.changed();
    }
    return results;
  };

  return { fix };
};
