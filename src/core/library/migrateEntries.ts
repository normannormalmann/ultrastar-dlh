import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import type { DownloadedEntry } from "../storage/downloaded.ts";
import { entryDir, type LibraryRoot, rootForPath } from "./libraryRoots.ts";
import { USDB_SOURCE_FILE } from "./usdbUpdates.ts";

/** An entry as the app sees it: songDir derived from its root. */
export type ResolvedEntry = DownloadedEntry & {
  /** The root is known but not reachable right now. */
  offline?: boolean;
  /** No root assigned, or the root was removed from the list. */
  missing?: boolean;
};

export type MigrationReport = {
  /** songDir already lay under a root. */
  assigned: number;
  /** Found under a root by a path suffix and confirmed by its content. */
  found: number;
  /** Left unchanged. */
  notFound: number;
  /** songDir of the first unmatched entries, at most MAX_SAMPLES. */
  notFoundSamples: string[];
};

/** File access of the migration; tests may replace it. Neither call throws. */
export type MigrateFs = {
  /** The file's bytes, or null when it cannot be read. */
  readText(path: string): Promise<Buffer | null>;
  /** Names of the .txt files in a directory, [] when it cannot be read. */
  listTxt(dir: string): Promise<string[]>;
};

const MAX_SAMPLES = 50;
/** Longest path suffix tried: covers flat, artist and letter layouts. */
const MAX_SUFFIX = 3;
const MIGRATION_CONCURRENCY = 8;

export const nodeMigrateFs: MigrateFs = {
  readText: (path) => readFile(path).catch(() => null),
  listTxt: (dir) =>
    readdir(dir, { withFileTypes: true })
      .then((items) =>
        items
          .filter(
            (item) => item.isFile() && item.name.toLowerCase().endsWith(".txt"),
          )
          .map((item) => item.name),
      )
      .catch(() => []),
};

export const resolveEntries = (
  entries: DownloadedEntry[],
  roots: LibraryRoot[],
  online: Set<string>,
): ResolvedEntry[] => {
  const byId = new Map(roots.map((root) => [root.id, root]));
  return entries.map((entry) => {
    const root = entry.rootId === undefined ? undefined : byId.get(entry.rootId);
    if (!root || entry.relDir === undefined) return { ...entry, missing: true };
    const songDir = entryDir(root, entry.relDir);
    return online.has(root.id)
      ? { ...entry, songDir }
      : { ...entry, songDir, offline: true };
  });
};

/**
 * Path segments of a stored songDir, on "\" and "/". A drive ("J:") is not a
 * segment.
 */
const segmentsOf = (songDir: string): string[] =>
  songDir
    .split(/[\\/]+/)
    .filter((part, index) => part !== "" && !(index === 0 && /^[a-z]:$/i.test(part)));

/** Relative candidates, longest first; a single segment must be dirName. */
const candidatesOf = (entry: DownloadedEntry): string[] => {
  const segments = segmentsOf(entry.songDir);
  const candidates: string[] = [];
  for (let length = MAX_SUFFIX; length >= 1; length--) {
    if (segments.length < length) continue;
    const suffix = segments.slice(-length);
    // "." or ".." would point outside the root.
    if (suffix.some((part) => part === "." || part === "..")) continue;
    if (
      length === 1 &&
      suffix[0]?.toLowerCase() !== entry.dirName.toLowerCase()
    )
      continue;
    candidates.push(suffix.join("/"));
  }
  return candidates;
};

const comparable = (value: string): string =>
  value.trim().normalize("NFC").toLowerCase();

/**
 * Header value against entry value. An older writer cut header values at
 * the first ":" ("12:51" stored as "#TITLE:12"), so the entry value cut
 * there matches too, unless that cut leaves nothing.
 */
const same = (header: string | undefined, value: string): boolean => {
  if (header === undefined) return false;
  const stored = comparable(header);
  if (stored === comparable(value)) return true;
  const colon = value.indexOf(":");
  if (colon < 0) return false;
  const cut = comparable(value.slice(0, colon));
  return cut !== "" && stored === cut;
};

/** usdbSource.json's apiId, or null when the file is absent or unreadable. */
export const usdbApiId = async (
  fs: MigrateFs,
  dir: string,
): Promise<number | null> => {
  const bytes = await fs.readText(join(dir, USDB_SOURCE_FILE));
  if (bytes === null) return null;
  try {
    const value: unknown = JSON.parse(decodeSongBytes(bytes).text);
    const apiId = (value as { apiId?: unknown } | null)?.apiId;
    return typeof apiId === "number" && Number.isSafeInteger(apiId)
      ? apiId
      : null;
  } catch {
    return null;
  }
};

/**
 * The "#KEY:value" header block only, first value per key, keys uppercased.
 * A full parse would reject a folder over a malformed note line, which says
 * nothing about whose song it is; a non-song .txt simply has no headers.
 */
const readHeaders = (text: string): Map<string, string> => {
  const headers = new Map<string, string>();
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    if (!line.startsWith("#")) break;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(1, colon).trim().toUpperCase();
    if (!headers.has(key)) headers.set(key, line.slice(colon + 1));
  }
  return headers;
};

/** song.txt first, then the other .txt files alphabetically. */
const txtOrder = (names: string[]): string[] =>
  [...names].sort((a, b) => {
    const aSong = a.toLowerCase() === "song.txt";
    const bSong = b.toLowerCase() === "song.txt";
    if (aSong !== bSong) return aSong ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });

/**
 * Whether `dir` holds a song and that song is the entry's. Without a usable
 * usdbSource.json any .txt whose #ARTIST/#TITLE match will do: folders can
 * also hold duet parts or notes.
 */
const matches = async (
  fs: MigrateFs,
  dir: string,
  entry: DownloadedEntry,
): Promise<boolean> => {
  const txts = txtOrder(await fs.listTxt(dir));
  if (txts.length === 0) return false;
  const apiId = await usdbApiId(fs, dir);
  if (apiId !== null) return apiId === entry.apiId;
  for (const name of txts) {
    const bytes = await fs.readText(join(dir, name));
    if (bytes === null) continue;
    const headers = readHeaders(decodeSongBytes(bytes).text);
    if (
      same(headers.get("ARTIST"), entry.artist) &&
      same(headers.get("TITLE"), entry.title)
    )
      return true;
  }
  return false;
};

type Outcome = { entry: DownloadedEntry; kind: "kept" | "assigned" | "found" | "notFound" };

const migrateOne = async (
  entry: DownloadedEntry,
  roots: LibraryRoot[],
  onlineRoots: LibraryRoot[],
  fs: MigrateFs,
): Promise<Outcome> => {
  if (entry.rootId !== undefined) return { entry, kind: "kept" };
  const inside = rootForPath(roots, entry.songDir);
  if (inside)
    return {
      entry: { ...entry, rootId: inside.root.id, relDir: inside.relDir },
      kind: "assigned",
    };
  for (const relDir of candidatesOf(entry)) {
    for (const root of onlineRoots) {
      const dir = entryDir(root, relDir);
      if (await matches(fs, dir, entry))
        return {
          entry: { ...entry, rootId: root.id, relDir, songDir: dir },
          kind: "found",
        };
    }
  }
  return { entry, kind: "notFound" };
};

/**
 * One-time move of entries to root plus relative path. Only entries without
 * rootId are touched; nothing is ever dropped, and order is kept. An entry
 * outside every root is looked up by the last 3, 2 and 1 segments of its
 * songDir under each online root, and taken only when the folder's content
 * confirms it (usdbSource.json apiId, else #ARTIST/#TITLE).
 *
 * `onProgress` counts entries without rootId: one call per processed entry
 * and a final one with done === total (also when there is nothing to do).
 */
export const migrateEntries = (
  entries: DownloadedEntry[],
  roots: LibraryRoot[],
  online: Set<string>,
  fs: MigrateFs = nodeMigrateFs,
  onProgress?: (done: number, total: number) => void,
): Effect.Effect<
  { entries: DownloadedEntry[]; report: MigrationReport },
  never
> =>
  Effect.gen(function* () {
    const onlineRoots = roots.filter((root) => online.has(root.id));
    const total = entries.filter((entry) => entry.rootId === undefined).length;
    let done = 0;
    const outcomes = yield* Effect.forEach(
      entries,
      (entry) =>
        Effect.promise(async (): Promise<Outcome> => {
          const outcome = await migrateOne(
            entry,
            roots,
            onlineRoots,
            fs,
          ).catch(
            // A failing custom fs must not lose the entry.
            (): Outcome => ({ entry, kind: "notFound" }),
          );
          if (outcome.kind !== "kept") {
            done++;
            try {
              onProgress?.(done, total);
            } catch {
              // Progress reporting must never break the migration.
            }
          }
          return outcome;
        }),
      { concurrency: MIGRATION_CONCURRENCY },
    );
    try {
      onProgress?.(total, total);
    } catch {
      // See above.
    }
    const report: MigrationReport = {
      assigned: 0,
      found: 0,
      notFound: 0,
      notFoundSamples: [],
    };
    for (const { entry, kind } of outcomes) {
      if (kind === "kept") continue;
      report[kind]++;
      if (kind === "notFound" && report.notFoundSamples.length < MAX_SAMPLES)
        report.notFoundSamples.push(entry.songDir);
    }
    return { entries: outcomes.map((outcome) => outcome.entry), report };
  });
