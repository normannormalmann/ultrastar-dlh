import { existsSync } from "node:fs";
import { INCOMPLETE_MARKER } from "../library/freePath.ts";
import { scanSongFiles, pathKey } from "../library/inspect.ts";
import { basename, dirname } from "node:path";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import {
  type DownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
} from "../storage/downloaded.ts";
import { parseTxtHeaders, stableHash, type TxtHeaders } from "./repairSongs.ts";
import {
  entryDir,
  type LibraryRoot,
  rootForPath,
} from "../library/libraryRoots.ts";

export type ImportResult = {
  imported: number;
  importedWithoutVideo: number;
  skipped: number;
  refreshed: number;
};

export type ImportProgress = { current: number; total: number };

/** Folders checked in parallel per wave — I/O-bound, speeds up large archives significantly. */
const SCAN_CONCURRENCY = 32;

/** Only the metadata fields of a header set (without artist/title). */
export const entryMetadata = (h: TxtHeaders): Partial<DownloadedEntry> => ({
  ...(h.language ? { language: h.language } : {}),
  ...(h.genre ? { genre: h.genre } : {}),
  ...(h.edition ? { edition: h.edition } : {}),
  ...(h.creator ? { creator: h.creator } : {}),
  ...(h.year !== undefined ? { year: h.year } : {}),
  ...(h.bpm !== undefined ? { bpm: h.bpm } : {}),
});

type ProbeResult =
  | { kind: "song"; entry: DownloadedEntry; hasVideo: boolean }
  | { kind: "refresh"; dirName: string; meta: TxtHeaders }
  | { kind: "skipped" }
  | { kind: "not-a-song" };

/** Headers of the song file the scan found (any name, #56; Windows-1252 too). */
const readHeaders = async (file: string): Promise<TxtHeaders | null> => {
  try {
    return parseTxtHeaders(decodeSongBytes(await readFile(file)).text);
  } catch {
    return null;
  }
};

const probeNewFolder = async (
  songDir: string,
  name: string,
  file: string,
): Promise<ProbeResult> => {
  // A download still running or cut off: the next download of the song
  // takes this folder over, so it must not become a library entry.
  if (existsSync(join(songDir, INCOMPLETE_MARKER))) return { kind: "not-a-song" };
  const meta = await readHeaders(file);
  if (meta === null) return { kind: "not-a-song" };

  let hasVideo = false;
  try {
    hasVideo = (await stat(join(songDir, "video.mp4"))).size > 0;
  } catch {
    // no video → hasVideo stays false
  }

  return {
    kind: "song",
    hasVideo,
    entry: {
      apiId: stableHash(pathKey(songDir)),
      artist: meta.artist || name,
      title: meta.title || name,
      dirName: name,
      songDir,
      downloadedAt: new Date().toISOString(),
      ...entryMetadata(meta),
    },
  };
};

/**
 * Keys of the folder an entry names: its stored songDir and, when its root
 * is known, the folder below that root (the stored path may be out of date).
 */
const entryKeys = (entry: DownloadedEntry, roots: LibraryRoot[]): string[] => {
  const keys = [pathKey(entry.songDir)];
  const root = roots.find((r) => r.id === entry.rootId);
  if (root && entry.relDir !== undefined)
    keys.push(pathKey(entryDir(root, entry.relDir)));
  return keys;
};

/**
 * Bring an existing archive into tracking — without network access.
 * Scans every given root, one after the other. New song folders are
 * imported with their root's id and relative folder; already-tracked
 * entries WITHOUT a language field get their metadata backfilled (counts
 * as refreshed).
 */
export const importArchive = (
  roots: LibraryRoot[],
  onProgress?: (p: ImportProgress) => void,
): Effect.Effect<ImportResult, Error> =>
  Effect.gen(function* () {
    const candidates = yield* Effect.tryPromise({
      try: async () => {
        const found: { name: string; songDir: string; file: string }[] = [];
        for (const root of roots)
          for (const file of await scanSongFiles(root.path))
            found.push({ name: basename(dirname(file)), songDir: dirname(file), file });
        return found;
      },
      catch: (e) =>
        e instanceof Error ? e : new Error("Failed to read download dir"),
    });

    const existing = yield* loadDownloadedEntries;
    const trackedByName = new Map<string, DownloadedEntry>();
    for (const entry of existing)
      for (const key of entryKeys(entry, roots))
        if (!trackedByName.has(key)) trackedByName.set(key, entry);

    const total = candidates.length;
    let importedWithoutVideo = 0;
    let skipped = 0;
    const newEntries: DownloadedEntry[] = [];
    const refreshMeta = new Map<string, TxtHeaders>();

    for (let i = 0; i < candidates.length; i += SCAN_CONCURRENCY) {
      const chunk = candidates.slice(i, i + SCAN_CONCURRENCY);
      const results = yield* Effect.tryPromise({
        try: () =>
          Promise.all(
            chunk.map(async (candidate): Promise<ProbeResult> => {
              const { name, songDir, file } = candidate;
              const tracked = trackedByName.get(pathKey(songDir));
              if (tracked) {
                if (tracked.language) return { kind: "skipped" };
                const meta = await readHeaders(file);
                if (meta === null) return { kind: "skipped" };
                return { kind: "refresh", dirName: pathKey(songDir), meta };
              }
              return probeNewFolder(songDir, name, file);
            }),
          ),
        catch: (e) =>
          e instanceof Error ? e : new Error("Failed to scan archive"),
      });

      for (const r of results) {
        if (r.kind === "skipped") {
          skipped++;
        } else if (r.kind === "refresh") {
          refreshMeta.set(r.dirName, r.meta);
        } else if (r.kind === "song") {
          if (!r.hasVideo) importedWithoutVideo++;
          const located = rootForPath(roots, r.entry.songDir);
          newEntries.push(
            located
              ? { ...r.entry, rootId: located.root.id, relDir: located.relDir }
              : r.entry,
          );
        }
      }
      onProgress?.({ current: Math.min(i + SCAN_CONCURRENCY, total), total });
    }

    if (newEntries.length > 0 || refreshMeta.size > 0) {
      yield* updateDownloadedEntries((current) => {
        const updated = current.map((e) => {
          const meta = entryKeys(e, roots)
            .map((key) => refreshMeta.get(key))
            .find((found) => found !== undefined);
          // Existing fields win: metadata first, then the entry layered on top
          return meta ? { ...entryMetadata(meta), ...e } : e;
        });
        const known = new Set(current.flatMap((entry) => entryKeys(entry, roots)));
        return [
          ...updated,
          ...newEntries.filter((entry) => !known.has(pathKey(entry.songDir))),
        ];
      });
    }

    return {
      imported: newEntries.length,
      importedWithoutVideo,
      skipped,
      refreshed: refreshMeta.size,
    };
  });
