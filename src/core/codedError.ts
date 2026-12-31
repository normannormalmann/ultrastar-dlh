// src/core/codedError.ts
// Errors core can name but should not word: it does not know the UI
// language. The code travels inside the message behind a marker, because
// that string is all that survives Effect.runPromise and ipcMain.handle on
// the way to the renderer, which turns it into a sentence.

export const CORE_ERROR_CODES = [
  "analysisCancelled",
  "analysisTimeout",
  "analysisFailed",
  "analysisNoPitch",
  "analysisAudioChanged",
  "previewInvalidId",
  "previewLoadFailed",
  "previewUnsupported",
  "jsRuntimeMissing",
  "usdbNoSong",
  "usdbLocalChanged",
  "fileLocked",
  "usdbVideoStartsLate",
  "usdbShiftUnsupported",
  "usdbVideoTooShort",
  "usdbNoVideoLink",
  "diskFull",
  "usdbRollbackIncomplete",
  "usdbMediaShared",
  "usdbSongUnavailable",
  "trashAccessDenied",
] as const;

export type CoreErrorCode = (typeof CORE_ERROR_CODES)[number];

export const ERROR_MARKER = "US_ERR:";

/** The message format shared with desktop/shared/appErrors.ts. */
export const codedMessage = (code: string, detail?: string): string =>
  `${ERROR_MARKER}${code}${detail ? `|${detail}` : ""}`;

/** `detail` is appended untranslated, e.g. the tail of a process log. */
export const codedError = (code: CoreErrorCode, detail?: string): Error =>
  new Error(codedMessage(code, detail));
