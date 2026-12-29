// src/core/library/usdbUpdates.ts
// Shared pieces of the USDB update check: revisions, USDB's text as a
// song.txt and the baseline snapshot (usdbSource.json). The check itself
// lives in usdbClassify.ts, the apply in usdbApply.ts.
import { createHash } from "node:crypto";
import type { ParsedLyrics } from "../api/usdb/lyrics.ts";

export const USDB_SOURCE_FILE = "usdbSource.json";
export const revisionOf = (text: string | Uint8Array): string =>
  createHash("sha256").update(text).digest("hex");
export const remoteRevision = (parsed: NonNullable<ParsedLyrics>): string =>
  revisionOf(
    JSON.stringify({
      headers: Object.entries(parsed.headers).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
      lyrics: parsed.lyrics.replace(/\r/g, "").trim(),
    }),
  );
export const remoteTextOf = (remote: NonNullable<ParsedLyrics>): string =>
  `${Object.entries(remote.headers)
    .map(([key, value]) => `#${key.toUpperCase()}:${value}`)
    .join("\n")}\n${remote.lyrics.trim()}\n`;

export const sourceSnapshot = (
  apiId: number,
  remote: NonNullable<ParsedLyrics>,
) => ({
  schemaVersion: 2,
  apiId,
  remoteRevision: remoteRevision(remote),
  remoteText: remoteTextOf(remote),
  checkedAt: new Date().toISOString(),
});
