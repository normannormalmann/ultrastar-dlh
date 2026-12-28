import type { FailedDownload, Song } from "../../shared/ipcContract.ts";

/** The queue entry for "retry" in the failed list: a redownload stays one. */
export const retrySong = (failed: FailedDownload): Song => ({
  apiId: failed.apiId,
  artist: failed.artist,
  title: failed.title,
  languages: [],
  ...(failed.redownload ? { redownload: true } : {}),
});
