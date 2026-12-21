// src/desktop/main/installGuard.ts
// The AI environment install replaces the python env a running sidecar
// imports from. Every job that keeps a sidecar process busy refuses it.
// Song creation is not listed: it has never been guarded against the
// install, and that is left as it is for now.
import type { AppErrorCode } from "../shared/appErrors.ts";

/** The code that refuses the install, or null when it may run. */
export const installBlocker = (busy: {
  vocalAnalysis: boolean;
  stems: boolean;
}): AppErrorCode | null => {
  if (busy.vocalAnalysis) return "vocalAnalysisBusy";
  if (busy.stems) return "stemsBusy";
  return null;
};
