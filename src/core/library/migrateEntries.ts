import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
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

const same = (a: string | undefined, b: string): boolean =>
  a !== undefined &&
  a.trim().normalize("NFC").toLowerCase() ===
    b.trim().normalize("NFC").toLowerCase();

/** usdbSource.json's apiId, or null when the file is absent or unreadable. */
const usdbApiId = async (fs: MigrateFs, dir: string): Promise<number | null> => {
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

/** Whether `dir` holds a song and that song is the entry's. */
const matches = async (
  fs: MigrateFs,
  dir: string,
  entry: DownloadedEntry,
): Promise<boolean> => {
  const txts = (await fs.listTxt(dir)).sort();
  const first = txts[0];
  if (first === undefined) return false;
  const apiId = await usdbApiId(fs, dir);
  if (apiId !== null) return apiId === entry.apiId;
  const bytes = await fs.readText(join(dir, first));
  if (bytes === null) return false;
  const song = parseSongTxt(decodeSongBytes(bytes).text);
  return (
    same(headerValue(song, "ARTIST"), entry.artist) &&
    same(headerValue(song, "TITLE"), entry.title)
  );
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
 */
export const migrateEntries = (
  entries: DownloadedEntry[],
  roots: LibraryRoot[],
  online: Set<string>,
  fs: MigrateFs = nodeMigrateFs,
): Effect.Effect<
  { entries: DownloadedEntry[]; report: MigrationReport },
  never
> =>
  Effect.gen(function* () {
    const onlineRoots = roots.filter((root) => online.has(root.id));
    const outcomes = yield* Effect.forEach(
      entries,
      (entry) =>
        Effect.promise(() =>
          migrateOne(entry, roots, onlineRoots, fs).catch(
            // A failing custom fs must not lose the entry.
            (): Outcome => ({ entry, kind: "notFound" }),
          ),
        ),
      { concurrency: MIGRATION_CONCURRENCY },
    );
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
