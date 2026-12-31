import type { BinariesStatus, EnvironmentStatus } from "../shared/ipcContract.ts";

const NEW_ISSUE_URL =
  "https://github.com/normannormalmann/ultrastar-dlh/issues/new";

export type BugReportContext = {
  version: string;
  /** navigator.userAgent: carries the OS and the Electron version. */
  userAgent: string;
  uiLanguage: string;
  binaries: BinariesStatus | null;
  env: EnvironmentStatus | null;
};

/** "Windows NT 10.0; Win64; x64" out of a Chromium user agent. */
const osFrom = (userAgent: string): string =>
  /\(([^)]+)\)/.exec(userAgent)?.[1] ?? "unknown";

const electronFrom = (userAgent: string): string =>
  /Electron\/([\d.]+)/.exec(userAgent)?.[1] ?? "unknown";

/**
 * A new GitHub issue with the facts every report needs already filled in.
 * The body is English on purpose: it is what the maintainer reads, not UI
 * text. It carries states only - no paths, no error output - so nothing
 * personal leaves the machine without the user typing it.
 */
export const bugReportUrl = (ctx: BugReportContext): string => {
  const b = ctx.binaries;
  const body = [
    "## What happened?",
    "",
    "",
    "## Steps to reproduce",
    "1. ",
    "",
    "## What did you expect?",
    "",
    "",
    "## Environment",
    `- App: ${ctx.version}`,
    `- System: ${osFrom(ctx.userAgent)}`,
    `- Electron: ${electronFrom(ctx.userAgent)}`,
    `- Language: ${ctx.uiLanguage}`,
    `- Tools: yt-dlp ${b?.ytDlp ?? "?"}, ffmpeg ${b?.ffmpeg ?? "?"}, Deno ${b?.deno ?? "?"}`,
    `- AI environment: ${ctx.env?.state ?? "?"}${ctx.env?.torchVariante ? ` (${ctx.env.torchVariante})` : ""}`,
  ].join("\n");
  const params = new URLSearchParams({ labels: "bug", body });
  return `${NEW_ISSUE_URL}?${params.toString()}`;
};
