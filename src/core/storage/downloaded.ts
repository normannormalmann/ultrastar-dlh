import { readFile, stat } from "node:fs/promises";
import { Effect } from "effect";
import { resolveDataFilePath } from "./paths.ts";
import { atomicWrite, serializeFile } from "./atomicFile.ts";
export type DownloadedEntry = {
  apiId: number;
  artist: string;
  title: string;
  dirName: string;
  songDir: string;
  downloadedAt: string; // ISO
  /** Library root (`LibraryRoot.id`) the folder lives in; absent until migrated. */
  rootId?: string;
  /** Folder below the root, "/"-separated; set together with rootId. */
  relDir?: string;
  language?: string;
  genre?: string;
  edition?: string;
  creator?: string;
  year?: number;
  bpm?: number;
  realBpm?: number;
  explicit?: boolean;
  /** USDB rating, 0.5 to 5 in half stars; absent when unrated or unknown. */
  rating?: number;
  /** USDB view count. */
  views?: number;
  /** USDB lists the song with golden notes. */
  goldenNotes?: boolean;
  /** Checked by the USDB team; absent while unknown, which is not "no". */
  songcheck?: boolean;
  /** ISO time the USDB quality fields above were read. */
  usdbQualityAt?: string;
};

/** The USDB quality fields of an entry. */
export type UsdbQuality = Pick<
  DownloadedEntry,
  "rating" | "views" | "goldenNotes" | "songcheck" | "usdbQualityAt"
>;

const QUALITY_FIELDS = [
  "rating",
  "views",
  "goldenNotes",
  "songcheck",
  "usdbQualityAt",
] as const satisfies readonly (keyof UsdbQuality)[];

const optionalString = (value: unknown): boolean =>
  value === undefined || typeof value === "string";

const optionalBoolean = (value: unknown): boolean =>
  value === undefined || typeof value === "boolean";

export const isRating = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value <= 5;

export const isViews = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

/**
 * What a USDB list row says about a song's quality, as entry fields. Values
 * that are not what USDB can deliver are left out (a queued song travelled
 * through the renderer). `songcheck` is only ever true here: a row without
 * the mark comes from a search that did not ask for it.
 */
export const qualityOfSong = (
  song: {
    rating?: unknown;
    views?: unknown;
    goldenNotes?: unknown;
    songcheck?: unknown;
  },
  at: string,
): UsdbQuality => {
  const quality: UsdbQuality = {
    ...(isRating(song.rating) ? { rating: song.rating } : {}),
    ...(isViews(song.views) ? { views: song.views } : {}),
    ...(typeof song.goldenNotes === "boolean"
      ? { goldenNotes: song.goldenNotes }
      : {}),
    ...(song.songcheck === true ? { songcheck: true } : {}),
  };
  return Object.keys(quality).length > 0
    ? { ...quality, usdbQualityAt: at }
    : quality;
};

/**
 * `next` with the USDB quality fields it lacks taken from `previous`, when
 * both name the same USDB song: an entry written again (repair, another
 * download of the song) keeps what is known. Returns `next` itself when
 * there is nothing to take over.
 */
export const keepUsdbQuality = <E extends DownloadedEntry>(
  next: E,
  previous: DownloadedEntry | undefined,
): E => {
  if (!previous || previous.apiId !== next.apiId) return next;
  const kept: Partial<Record<keyof UsdbQuality, unknown>> = {};
  for (const field of QUALITY_FIELDS)
    if (next[field] === undefined && previous[field] !== undefined)
      kept[field] = previous[field];
  return Object.keys(kept).length > 0 ? ({ ...next, ...kept } as E) : next;
};

const readEntriesFromDisk = async (
  path: string,
): Promise<DownloadedEntry[]> => {
  try {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    if (
      !Array.isArray(value) ||
      !value.every(
        (e) =>
          e &&
          Number.isSafeInteger(e.apiId) &&
          typeof e.songDir === "string" &&
          typeof e.artist === "string" &&
          typeof e.title === "string" &&
          typeof e.dirName === "string" &&
          optionalString(e.rootId) &&
          optionalString(e.relDir) &&
          (e.rating === undefined || isRating(e.rating)) &&
          (e.views === undefined || isViews(e.views)) &&
          optionalBoolean(e.goldenNotes) &&
          optionalBoolean(e.songcheck) &&
          optionalString(e.usdbQualityAt),
      )
    )
      throw new Error("Invalid downloaded.json; refusing to overwrite it");
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
};

/**
 * Compact JSON: at ~29,000 entries indentation alone costs megabytes.
 * In-memory flags (`offline`, `missing` of a resolved entry) never reach
 * the file.
 */
const serializeEntries = (entries: DownloadedEntry[]): string =>
  JSON.stringify(
    entries.map((entry) => {
      if (!("offline" in entry) && !("missing" in entry)) return entry;
      const { offline: _offline, missing: _missing, ...stored } =
        entry as DownloadedEntry & { offline?: unknown; missing?: unknown };
      return stored;
    }),
  );

const error = (e: unknown): Error =>
  e instanceof Error ? e : new Error(String(e));
export const loadDownloadedEntries: Effect.Effect<DownloadedEntry[], Error> =
  Effect.gen(function* () {
    const path = yield* resolveDataFilePath("downloaded.json");
    return yield* Effect.tryPromise({
      try: () => readEntriesFromDisk(path),
      catch: error,
    });
  });

/** Writes the given list as is, compact and without reading the file first. */
export const writeDownloadedCompact = (
  entries: DownloadedEntry[],
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const path = yield* resolveDataFilePath("downloaded.json");
    const snapshot = serializeEntries(entries);
    yield* Effect.tryPromise({
      try: () => serializeFile(path, () => atomicWrite(path, snapshot)),
      catch: error,
    });
  });

export const saveDownloadedEntries = writeDownloadedCompact;

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return false;
      throw e;
    },
  );

/**
 * Copies downloaded.json to `downloaded.json.<suffix>` unless that copy
 * already exists. False when nothing was written (copy present, or no
 * downloaded.json yet). Runs in the file's write queue, so the copy never
 * catches a half-finished write.
 */
export const backupDownloadedOnce = (
  suffix: "before-1.9.0",
): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const path = yield* resolveDataFilePath("downloaded.json");
    const backup = `${path}.${suffix}`;
    return yield* Effect.tryPromise({
      try: () =>
        serializeFile(path, async () => {
          if (await exists(backup)) return false;
          const bytes = await readFile(path).catch(
            (e: NodeJS.ErrnoException) => {
              if (e.code === "ENOENT") return null;
              throw e;
            },
          );
          if (bytes === null) return false;
          await atomicWrite(backup, bytes);
          return true;
        }),
      catch: error,
    });
  });

export const updateDownloadedEntries = (
  update: (entries: DownloadedEntry[]) => DownloadedEntry[],
): Effect.Effect<DownloadedEntry[], Error> =>
  Effect.gen(function* () {
    const path = yield* resolveDataFilePath("downloaded.json");
    return yield* Effect.tryPromise({
      try: () =>
        serializeFile(path, async () => {
          const existing = await readEntriesFromDisk(path);
          const updated = update(existing);
          await atomicWrite(path, serializeEntries(updated));
          return updated;
        }),
      catch: error,
    });
  });

/**
 * Puts the entry first and drops the others of the same songDir. An entry
 * without a root (repair, terminal version) takes over the root fields of
 * the entry it replaces: same songDir, same place below the root. The USDB
 * quality fields of a replaced entry of the same song stay (keepUsdbQuality).
 */
export const appendDownloadedEntry = (
  entry: DownloadedEntry,
): Effect.Effect<DownloadedEntry[], Error> =>
  updateDownloadedEntries((existing) => {
    const replaced = existing.find(
      (e) => e.songDir === entry.songDir && e.rootId !== undefined,
    );
    const placed =
      entry.rootId === undefined && replaced
        ? { ...entry, rootId: replaced.rootId, relDir: replaced.relDir }
        : entry;
    const stored = keepUsdbQuality(
      placed,
      existing.find(
        (e) => e.songDir === entry.songDir && e.apiId === entry.apiId,
      ),
    );
    return [stored, ...existing.filter((e) => e.songDir !== entry.songDir)];
  });
