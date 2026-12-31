import type { Song } from "../../core/api/usdb/search.ts";
import { sanitizeForPath } from "../../core/download/naming.ts";
import { pathKey } from "../../core/library/inspect.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import {
  type DownloadedEntry,
  keepUsdbQuality,
} from "../../core/storage/downloaded.ts";

const bump = <K>(counts: Map<K, number>, key: K, delta: number): void => {
  const next = (counts.get(key) ?? 0) + delta;
  if (next > 0) counts.set(key, next);
  else counts.delete(key);
};

/** Newest downloadedAt first; on a tie the earlier entry in file order. */
const newest = (list: ResolvedEntry[]): ResolvedEntry | undefined => {
  let best: ResolvedEntry | undefined;
  for (const entry of list) {
    if (entry.missing) continue;
    if (!best || entry.downloadedAt > best.downloadedAt) best = entry;
  }
  return best;
};

/**
 * Better to keep: present over missing, then the id the folder's
 * usdbSource.json records, then a USDB id, then newer.
 */
const beats = (
  a: ResolvedEntry,
  b: ResolvedEntry,
  recordedId: number | undefined,
): boolean => {
  if (!a.missing !== !b.missing) return !a.missing;
  if ((a.apiId === recordedId) !== (b.apiId === recordedId))
    return a.apiId === recordedId;
  if (a.apiId > 0 !== b.apiId > 0) return a.apiId > 0;
  return a.downloadedAt > b.downloadedAt;
};

const OPTIONAL_FIELDS = [
  "language",
  "genre",
  "edition",
  "creator",
  "year",
  "bpm",
  "realBpm",
  "explicit",
] as const;

const blank = (value: unknown): boolean =>
  value === undefined || value === null || value === "";

/**
 * The kept entry with its empty optional fields filled from the dropped ones,
 * newest first. Nothing is overwritten; returns `kept` itself when there is
 * nothing to fill.
 */
export const fillFromDropped = <E extends DownloadedEntry>(
  kept: E,
  dropped: readonly DownloadedEntry[],
): E => {
  const donors = [...dropped].sort((a, b) =>
    b.downloadedAt.localeCompare(a.downloadedAt),
  );
  const filled: Partial<Record<keyof DownloadedEntry, unknown>> = {};
  for (const field of OPTIONAL_FIELDS) {
    if (!blank(kept[field])) continue;
    const donor = donors.find((entry) => !blank(entry[field]));
    if (donor) filled[field] = donor[field];
  }
  // Root and folder below it only travel together.
  if (kept.rootId === undefined) {
    const donor = donors.find((entry) => entry.rootId !== undefined);
    if (donor) {
      filled.rootId = donor.rootId;
      filled.relDir = donor.relDir;
    }
  }
  const merged =
    Object.keys(filled).length > 0 ? ({ ...kept, ...filled } as E) : kept;
  // USDB quality belongs to one USDB song: only a donor with the same id gives.
  return donors.reduce<E>(
    (entry, donor) => keepUsdbQuality(entry, donor),
    merged,
  );
};

/**
 * The different USDB ids of a folder's present entries, when nothing says
 * which one its files belong to; the bulk cleanup leaves such a folder alone.
 */
export const conflictingIds = (
  list: readonly ResolvedEntry[],
  recordedId?: number,
): number[] | undefined => {
  const ids = new Set(
    list.filter((e) => !e.missing && e.apiId > 0).map((e) => e.apiId),
  );
  if (ids.size < 2 || (recordedId !== undefined && ids.has(recordedId)))
    return undefined;
  return [...ids].sort((a, b) => a - b);
};

/**
 * What "forget" does with the stored entries of one folder: `original` stays,
 * as `kept` (filled), and `dropped` goes. None for a single entry.
 * recordedId is the apiId from the folder's usdbSource.json, if readable.
 */
export const collapseEntries = <E extends ResolvedEntry>(
  list: readonly E[],
  recordedId?: number,
): { original: E; kept: E; dropped: E[] } | undefined => {
  if (list.length < 2) return undefined;
  const original = list.reduce((best, entry) =>
    beats(entry, best, recordedId) ? entry : best,
  );
  const dropped = list.filter((entry) => entry !== original);
  return { original, kept: fillFromDropped(original, dropped), dropped };
};

/**
 * Main's in-memory copy of downloaded.json, resolved against the roots. It
 * keeps every stored entry (also duplicates and missing ones, so a write
 * loses nothing) and the "already downloaded" lookups, updated per change
 * instead of rebuilt per batch.
 */
export class LibraryIndex {
  /** Every entry in file order: what a write stores. */
  #all: ResolvedEntry[];
  /** Entries per folder (pathKey of songDir). */
  #byKey = new Map<string, ResolvedEntry[]>();
  /** Counts of non-missing entries per apiId and per lower-case dirName. */
  #ids = new Map<number, number>();
  #dirs = new Map<string, number>();
  #visible: ResolvedEntry[] | null = null;

  constructor(entries: ResolvedEntry[]) {
    this.#all = [...entries];
    for (const entry of this.#all) this.#add(entry);
  }

  #add(entry: ResolvedEntry): void {
    const key = pathKey(entry.songDir);
    const list = this.#byKey.get(key);
    if (list) list.push(entry);
    else this.#byKey.set(key, [entry]);
    this.#count(entry, 1);
  }

  #count(entry: ResolvedEntry, delta: number): void {
    if (entry.missing) return;
    bump(this.#ids, entry.apiId, delta);
    bump(this.#dirs, entry.dirName.toLowerCase(), delta);
  }

  /** Replaces every entry of the entry's folder and puts it first. */
  upsert(entry: ResolvedEntry): void {
    this.remove(entry.songDir);
    this.#all.unshift(entry);
    this.#add(entry);
    this.#visible = null;
  }

  /** Drops every entry of the folder (songDir or its pathKey). */
  remove(songDirKey: string): void {
    const key = pathKey(songDirKey);
    const list = this.#byKey.get(key);
    if (!list) return;
    this.#byKey.delete(key);
    for (const entry of list) this.#count(entry, -1);
    const dropped = new Set(list);
    this.#all = this.#all.filter((entry) => !dropped.has(entry));
    this.#visible = null;
  }

  /**
   * Drops the surplus entries of a folder (rule: collapseEntries). A folder
   * with a single entry keeps it. Files are never touched.
   */
  forget(
    songDir: string,
    recordedId?: number,
  ): { kept: ResolvedEntry | undefined; removed: number } {
    const key = pathKey(songDir);
    const recorded = new Map<string, number>();
    if (recordedId !== undefined) recorded.set(key, recordedId);
    const { kept, removed } = this.#collapse([key], recorded);
    return { kept: kept[0], removed };
  }

  /**
   * forget for every folder duplicates() reports, in one pass, except those
   * with conflictingIds. recorded maps a folder's pathKey to the apiId in its
   * usdbSource.json.
   */
  forgetDuplicates(recorded: ReadonlyMap<string, number> = new Map()): {
    folders: number;
    removed: number;
    skippedConflicts: number;
  } {
    const groups = this.duplicates();
    const keys = groups.flatMap((group) => {
      const key = pathKey((group[0] as ResolvedEntry).songDir);
      return conflictingIds(group, recorded.get(key)) ? [] : [key];
    });
    const { kept, removed } = this.#collapse(keys, recorded);
    return {
      folders: kept.length,
      removed,
      skippedConflicts: groups.length - keys.length,
    };
  }

  #collapse(
    keys: string[],
    recorded: ReadonlyMap<string, number>,
  ): { kept: ResolvedEntry[]; removed: number } {
    const kept: ResolvedEntry[] = [];
    /** Entry in #all to its successor; null drops it. */
    const changes = new Map<ResolvedEntry, ResolvedEntry | null>();
    let removed = 0;
    for (const key of keys) {
      const plan = collapseEntries(
        this.#byKey.get(key) ?? [],
        recorded.get(key),
      );
      if (!plan) continue;
      for (const entry of plan.dropped) {
        this.#count(entry, -1);
        changes.set(entry, null);
      }
      changes.set(plan.original, plan.kept);
      this.#byKey.set(key, [plan.kept]);
      kept.push(plan.kept);
      removed += plan.dropped.length;
    }
    if (removed === 0) return { kept, removed };
    this.#all = this.#all.flatMap((entry) => {
      const next = changes.get(entry);
      return next === undefined ? [entry] : next === null ? [] : [next];
    });
    this.#visible = null;
    return { kept, removed };
  }

  /** Every stored entry of a folder, missing ones included. */
  entriesOf(songDir: string): readonly ResolvedEntry[] {
    return this.#byKey.get(pathKey(songDir)) ?? [];
  }

  /** Every stored entry, file order. Do not mutate. */
  all(): ResolvedEntry[] {
    return this.#all;
  }

  /** One row per folder (newest downloadedAt), without missing entries. */
  visible(): ResolvedEntry[] {
    if (this.#visible) return this.#visible;
    const shown = new Set<ResolvedEntry>();
    for (const list of this.#byKey.values()) {
      const best = newest(list);
      if (best) shown.add(best);
    }
    this.#visible = this.#all.filter((entry) => shown.has(entry));
    return this.#visible;
  }

  /** The visible entry of a folder, if any. */
  entryFor(songDir: string): ResolvedEntry | undefined {
    const list = this.#byKey.get(pathKey(songDir));
    return list ? newest(list) : undefined;
  }

  /**
   * apiId or derived folder name (case-insensitive because of NTFS), over
   * reachable and offline folders. Missing entries do not count.
   */
  isDownloaded(song: Pick<Song, "apiId" | "artist" | "title">): boolean {
    return (
      this.#ids.has(song.apiId) ||
      this.#dirs.has(
        sanitizeForPath(`${song.artist} - ${song.title}`).toLowerCase(),
      )
    );
  }

  /** Folders with more than one non-missing entry, newest first. */
  duplicates(): ResolvedEntry[][] {
    const groups: ResolvedEntry[][] = [];
    for (const list of this.#byKey.values()) {
      const present = list.filter((entry) => !entry.missing);
      if (present.length < 2) continue;
      groups.push(
        present.sort((a, b) =>
          a.downloadedAt === b.downloadedAt
            ? 0
            : a.downloadedAt > b.downloadedAt
              ? -1
              : 1,
        ),
      );
    }
    return groups;
  }
}
