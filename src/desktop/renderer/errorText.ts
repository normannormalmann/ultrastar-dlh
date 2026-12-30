// src/desktop/renderer/errorText.ts
// Turns what the main process reports into text in the UI language. Coded
// errors are translated; anything else (an OS message, a server reply) is
// shown as it came, because there is nothing to translate it from.
import { errorCodeOf, errorDetailOf } from "../shared/appErrors.ts";
import type { AppError } from "../shared/ipcContract.ts";
import type { Katalog } from "./i18n/index.tsx";

/**
 * A code with its untranslated detail. The USDB pause carries the minutes
 * left as its detail and words them.
 */
const codeWithDetail = (
  t: Katalog,
  code: keyof Katalog["errors"]["code"],
  detail: string | null | undefined,
): string =>
  code === "usdbPause" && detail && /^\d+$/.test(detail)
    ? t.errors.usdbPauseMinutes(Number(detail))
    : t.errors.code[code] + (detail ? `: ${detail}` : "");

export const appErrorText = (t: Katalog, err: AppError): string =>
  err.code ? codeWithDetail(t, err.code, err.detail) : err.message;

/**
 * A bare error code (a batch failure, a restore result) as text; a USDB
 * pause row carries its minutes as "usdbPause|3". An unknown code is shown
 * as `fallback`'s text when one is given, else as it came.
 */
export const codeText = (
  t: Katalog,
  code: string,
  fallback?: keyof Katalog["errors"]["code"],
): string => {
  const [bare = code, detail] = code.startsWith("usdbPause|")
    ? code.split("|")
    : [code];
  return Object.hasOwn(t.errors.code, bare)
    ? codeWithDetail(t, bare as keyof Katalog["errors"]["code"], detail)
    : fallback === undefined
      ? code
      : t.errors.code[fallback];
};

/** The banner's "[context]" label; unknown contexts are shown verbatim. */
export const errorContextLabel = (t: Katalog, context: string): string =>
  t.errors.context[context] ?? context;

/** For a rejected window.ultrastar call. */
export const thrownErrorText = (t: Katalog, e: unknown): string => {
  const code = errorCodeOf(e);
  if (code) {
    return codeWithDetail(t, code, errorDetailOf(e));
  }
  return e instanceof Error ? e.message : String(e);
};
