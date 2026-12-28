import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { app } from "electron";
import { downloadCoverById } from "../../core/api/usdb/cover.ts";
import { safeSongFile } from "../../core/library/inspect.ts";
import { realSongDir } from "./editor.ts";
import { state } from "./state.ts";

const DISK_LIMIT_BYTES = 200 * 1024 * 1024; // 200 MB (Spec)
const MEMORY_LIMIT_ENTRIES = 200;
const MAX_PARALLEL_FETCHES = 4;
const LIMIT_CHECK_MS = 60_000;

export type CacheFile = { path: string; size: number; mtimeMs: number };

/** Pure: picks the oldest files for deletion until the limit is respected. */
export const selectEvictions = (
  files: CacheFile[],
  limitBytes: number,
): string[] => {
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total <= limitBytes) return [];
  const sorted = [...files].sort((a, b) => a.mtimeMs - b.mtimeMs);
  const evict: string[] = [];
  let remaining = total;
  for (const f of sorted) {
    if (remaining <= limitBytes) break;
    evict.push(f.path);
    remaining -= f.size;
  }
  return evict;
};

const coversDir = (): string => join(app.getPath("userData"), "covers");

const enforceDiskLimit = async (dir: string): Promise<void> => {
  try {
    const names = await readdir(dir);
    const files: CacheFile[] = [];
    for (const name of names) {
      const p = join(dir, name);
      const s = await stat(p);
      if (s.isFile()) files.push({ path: p, size: s.size, mtimeMs: s.mtimeMs });
    }
    for (const p of selectEvictions(files, DISK_LIMIT_BYTES)) {
      await rm(p, { force: true });
    }
  } catch {
    // Cache maintenance must never fail the request
  }
};

/** Runs at most `max` tasks at once; the others wait in call order. */
const createLimiter = (max: number) => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    // A finished task hands its slot straight to the next one.
    if (running < max) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
};

/** Simple memory LRU based on Map insertion order. */
const createLru = <K>() => {
  const entries = new Map<K, string>();
  const set = (key: K, value: string): void => {
    entries.delete(key);
    entries.set(key, value);
    if (entries.size > MEMORY_LIMIT_ENTRIES) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) entries.delete(oldest);
    }
  };
  return {
    set,
    get: (key: K): string | undefined => {
      const value = entries.get(key);
      if (value !== undefined) set(key, value); // LRU touch
      return value;
    },
    clear: () => entries.clear(),
  };
};

const jpegDataUrl = (bytes: Uint8Array): string =>
  `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`;

/**
 * The song folder a renderer path names, if it lies in one of the roots and
 * holds a cover.jpg of its own. Security: no arbitrary file access.
 */
export const verifiedCoverFolder = async (
  roots: readonly string[],
  songDir: unknown,
): Promise<string | null> => {
  const folder = await realSongDir(roots, songDir);
  return folder && (await safeSongFile(folder, "cover.jpg")) ? folder : null;
};

export type CoversDeps = {
  /** Disk cache of the USDB covers. */
  cacheDir: () => string;
  fetchCover: (apiId: number) => Promise<Uint8Array | null>;
  /** The checked folder behind a renderer path (verifiedCoverFolder). */
  songFolder: (songDir: string) => Promise<string | null>;
  now?: () => number;
  enforceLimit?: (dir: string) => Promise<void>;
};

export const createCovers = ({
  cacheDir,
  fetchCover,
  songFolder,
  now = Date.now,
  enforceLimit = enforceDiskLimit,
}: CoversDeps) => {
  const memoryCache = createLru<number>();
  const localMemoryCache = createLru<string>();
  const queued = createLimiter(MAX_PARALLEL_FETCHES);
  let limitCheckedAt = Number.NEGATIVE_INFINITY;

  /** Cover from the song folder (cover.jpg) as a data URL, else null. */
  const getLocal = async (songDir: string): Promise<string | null> => {
    const folder = await songFolder(songDir);
    if (!folder) return null;

    const cached = localMemoryCache.get(folder);
    if (cached) return cached;

    try {
      const dataUrl = jpegDataUrl(await readFile(join(folder, "cover.jpg")));
      localMemoryCache.set(folder, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  };

  /**
   * The cover as a JPEG data URL (song folder → memory → disk → network),
   * null if none exists.
   */
  const get = async (
    apiId: number,
    songDir?: string,
  ): Promise<string | null> => {
    const local = songDir ? await getLocal(songDir) : null;
    if (local) return local;

    const cached = memoryCache.get(apiId);
    if (cached) return cached;

    const dir = cacheDir();
    const file = join(dir, `${apiId}.jpg`);

    try {
      const dataUrl = jpegDataUrl(await readFile(file));
      memoryCache.set(apiId, dataUrl);
      return dataUrl;
    } catch {
      // not on disk → fetch from network
    }

    const fetched = await queued(() => fetchCover(apiId)).catch(() => null);
    if (!fetched) return null;

    const dataUrl = jpegDataUrl(fetched);
    memoryCache.set(apiId, dataUrl);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(file, fetched);
      // Lists the whole cache, so not after every single download.
      if (now() - limitCheckedAt >= LIMIT_CHECK_MS) {
        limitCheckedAt = now();
        void enforceLimit(dir);
      }
    } catch {
      // Disk cache is best-effort
    }
    return dataUrl;
  };

  /** Clear the disk and memory cover caches. Returns the number of deleted files. */
  const clear = async (): Promise<{ deletedFiles: number }> => {
    memoryCache.clear();
    localMemoryCache.clear();
    let deletedFiles = 0;
    try {
      const dir = cacheDir();
      for (const name of await readdir(dir)) {
        await rm(join(dir, name), { force: true, recursive: true });
        deletedFiles++;
      }
    } catch {
      // Directory doesn't exist → 0
    }
    return { deletedFiles };
  };

  return { get, getLocal, clear };
};

const covers = createCovers({
  cacheDir: () => join(app.getPath("userData"), "covers"),
  fetchCover: (apiId) =>
    Effect.runPromise(downloadCoverById(apiId, state.cookie)),
  songFolder: (songDir) =>
    verifiedCoverFolder(state.onlineRootPaths(), songDir),
});

export const getCoverDataUrl = covers.get;
export const getLocalCoverDataUrl = covers.getLocal;
export const clearCoverCaches = covers.clear;
