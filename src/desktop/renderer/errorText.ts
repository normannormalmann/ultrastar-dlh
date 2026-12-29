// src/desktop/renderer/errorText.ts
// Turns what the main process reports into text in the UI language. Coded
// errors are translated; anything else (an OS message, a server reply) is
// shown as it came, because there is nothing to translate it from.
import { errorCodeOf, errorDetailOf } from "../shared/appErrors.ts";
import type { AppError } from "../shared/ipcContract.ts";
import type { Katalog } from "./i18n/index.tsx";

export const appErrorText = (t: Katalog, err: AppError): string =>
  err.code
    ? t.errors.code[err.code] + (err.detail ? `: ${err.detail}` : "")
    : err.message;

/**
 * A bare error code (a batch failure, a restore result) as text. An unknown
 * code is shown as `fallback`'s text when one is given, else as it came.
 */
export const codeText = (
  t: Katalog,
  code: string,
  fallback?: keyof Katalog["errors"]["code"],
): string =>
  Object.hasOwn(t.errors.code, code)
    ? t.errors.code[code as keyof Katalog["errors"]["code"]]
    : fallback === undefined
      ? code
      : t.errors.code[fallback];

/** The banner's "[context]" label; unknown contexts are shown verbatim. */
export const errorContextLabel = (t: Katalog, context: string): string =>
  t.errors.context[context] ?? context;

/** For a rejected window.ultrastar call. */
export const thrownErrorText = (t: Katalog, e: unknown): string => {
  const code = errorCodeOf(e);
  if (code) {
    const detail = errorDetailOf(e);
    return t.errors.code[code] + (detail ? `: ${detail}` : "");
  }
  return e instanceof Error ? e.message : String(e);
};
