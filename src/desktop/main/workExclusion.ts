// src/desktop/main/workExclusion.ts
// Which long jobs must not run side by side. Downloads (queue, single
// songs, the "entire database" fetch) and the video repair ask USDB outside
// the update run's one-request-per-second clock, and the repair downloads
// into song folders a USDB media reload may swap. So the USDB run and its
// manual batches refuse while those work, and those refuse while it works.

import type { AppErrorCode } from "../shared/appErrors.ts";

export type WorkState = {
  /** The USDB run or a manual apply, keep-local or undo batch. */
  usdbBusy: () => boolean;
  /** Queue, single downloads or the bulk search into the queue. */
  downloadsBusy: () => boolean;
  /** The library's video repair (scanAndRepairVideos). */
  repairBusy: () => boolean;
};

export const createWorkExclusion = (work: WorkState) => ({
  /** The code the USDB run and its batches refuse with, or null. */
  blockerForUsdb: (): AppErrorCode | null =>
    work.repairBusy()
      ? "videoRepairRunning"
      : work.downloadsBusy()
        ? "downloadsRunning"
        : null,
  /** The code downloads and the video repair refuse with, or null. */
  blockerForDownloads: (): AppErrorCode | null =>
    work.usdbBusy() ? "usdbUpdatesRunning" : null,
});
