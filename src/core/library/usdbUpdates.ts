// src/core/library/usdbUpdates.ts
// Shared pieces of the USDB update check: revisions, USDB's text as a
// song.txt and the baseline snapshot (usdbSource.json) with its reads and
// writes. The check itself lives in usdbClassify.ts, the apply in
// usdbApply.ts.
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedLyrics } from "../api/usdb/lyrics.ts";
import { codedError } from "../codedError.ts";
import { safeSongFile } from "../edit/songFile.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";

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

/**
 * True when `name` in the folder is absent or a plain file. A link (or a
 * junction) there is refused: the baseline is read and written by name.
 */
const plainOrAbsent = async (songDir: string, name: string): Promise<boolean> => {
  try {
    const info = await lstat(join(songDir, name));
    return info.isFile() && !info.isSymbolicLink();
  } catch {
    return true;
  }
};

/**
 * The stored USDB text, if the folder's baseline belongs to this apiId.
 * Throws `usdbSongUnavailable` when usdbSource.json is a link.
 */
export const readBaseline = async (
  songDir: string,
  apiId: number,
): Promise<string | undefined> => {
  if (!(await plainOrAbsent(songDir, USDB_SOURCE_FILE)))
    throw codedError("usdbSongUnavailable");
  try {
    const b = JSON.parse(
      await readFile(join(songDir, USDB_SOURCE_FILE), "utf8"),
    ) as { apiId?: unknown; remoteText?: unknown };
    return b.apiId === apiId && typeof b.remoteText === "string"
      ? b.remoteText
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Stores the baseline, but only if the song file (`songFile`, as it was
 * compared) is still the revision that was compared. False if it changed
 * meanwhile; throws `usdbSongUnavailable` when it or usdbSource.json became
 * a link out of the folder.
 */
export const writeBaselineIfUnchanged = (
  songDir: string,
  apiId: number,
  remote: NonNullable<ParsedLyrics>,
  readRevision: string,
  songFile: string,
): Promise<boolean> =>
  serializeFile(join(songDir, songFile), async () => {
    const path = await safeSongFile(songDir, songFile);
    if (!path) throw codedError("usdbSongUnavailable");
    if (revisionOf(await readFile(path)) !== readRevision) return false;
    if (!(await plainOrAbsent(songDir, USDB_SOURCE_FILE)))
      throw codedError("usdbSongUnavailable");
    await atomicWrite(
      join(songDir, USDB_SOURCE_FILE),
      JSON.stringify(sourceSnapshot(apiId, remote)),
    );
    return true;
  });
