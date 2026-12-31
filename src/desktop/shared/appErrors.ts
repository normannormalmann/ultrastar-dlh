// src/desktop/shared/appErrors.ts
// Errors the main process can name but should not word: it does not know
// the UI language. It sends a code, the renderer turns it into a sentence.

import { CORE_ERROR_CODES, codedMessage } from "../../core/codedError.ts";

export const APP_ERROR_CODES = [
  "archiveImportBusy",
  "repairBusy",
  "genreEnrichRunning",
  "genreEnrichBusy",
  "usdbQualityRunning",
  "usdbQualityBusy",
  "lastfmKeyMissing",
  "envSetupRunning",
  "aiEnvMissing",
  "aiEnvOutdated",
  "workerCrashLimit",
  "stemsCrashLimit",
  "stemsBusy",
  "queueSaveFailed",
  "toolsMissing",
  "downloadRootOffline",
  // Warnings from core/: the package was built or the song downloaded, but
  // without the piece named here.
  "coverChosenMissing",
  "coverNotFound",
  "stemsNotCreated",
  "coverDownloadFailed",
  "trackingFailed",
  "creationBusy",
  "vocalAnalysisRunning",
  "vocalAnalysisBusy",
  "aiEnvNotReady",
  "analysisNoAudio",
  "folderOutsideLibrary",
  "previewBusy",
  "previewNotFound",
  "usdbLoginRequired",
  "melodyManiaMissing",
  // USDB update run (usdbUpdates.ts).
  "usdbRemoteUnreadable",
  "usdbSongFailed",
  "usdbUndoChangedSince",
  "editorOpen",
  "stemsRunning",
  "usdbUpdatesRunning",
  "usdbRequestsFailing",
  // USDB asked for a pause; the detail is the minutes left (usdbUpdates.ts).
  "usdbPause",
  "downloadsRunning",
  "videoRepairRunning",
  // App trash (trashIpc.ts).
  "libraryRootOffline",
  "trashRestoreFailed",
  // Library folders (Settings).
  "nested",
  "duplicate",
  "lastRoot",
  "notChosen",
  "folderNotEmpty",
  "folderInsideInstall",
  // Thrown by core/ itself, see core/codedError.ts.
  ...CORE_ERROR_CODES,
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

/**
 * For errors thrown inside an ipcMain.handle handler. Electron passes only
 * the message string on ("Error invoking remote method …: Error: …"), so
 * the code travels inside it behind a marker.
 */
export class CodedError extends Error {
  /** `detail` travels along untranslated (errorDetailOf). */
  constructor(
    readonly code: AppErrorCode,
    detail?: string,
  ) {
    super(codedMessage(code, detail));
  }
}

const istCode = (v: string): v is AppErrorCode =>
  (APP_ERROR_CODES as readonly string[]).includes(v);

/** The code inside a rejected invoke, or null for any other error. */
export const errorCodeOf = (e: unknown): AppErrorCode | null => {
  const text = e instanceof Error ? e.message : String(e);
  const m = /US_ERR:([A-Za-z]+)/.exec(text);
  return m && istCode(m[1] as string) ? (m[1] as AppErrorCode) : null;
};

/** Untranslated text a coded error carries along, e.g. a process log tail. */
export const errorDetailOf = (e: unknown): string | null => {
  const text = e instanceof Error ? e.message : String(e);
  const m = /US_ERR:[A-Za-z]+\|([\s\S]+)$/.exec(text);
  return m ? (m[1] as string).trim() || null : null;
};
