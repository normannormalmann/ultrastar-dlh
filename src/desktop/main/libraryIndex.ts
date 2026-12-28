import type { Song } from "../../core/api/usdb/search.ts";
import { sanitizeForPath } from "../../core/download/naming.ts";
import { pathKey } from "../../core/library/inspect.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";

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
 * The entry "forget" keeps when several stored entries name one folder: the
 * newest present one (else the newest at all); none for a single entry.
 */
export const entryToKeep = <E extends ResolvedEntry>(list: E[]): E | undefined => {
  if (list.length < 2) return undefined;
  let best: E | undefined;
  for (const entry of list) {
    if (
      !best ||
      (best.missing && !entry.missing) ||
      (!best.missing === !entry.missing && entry.downloadedAt > best.downloadedAt)
    )
      best = entry;
  }
  return best;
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
   * Drops the stored entry of a folder. When several name it, the one
   * entryToKeep picks stays and the others go. Files are never touched.
   */
  forget(songDir: string): { kept: ResolvedEntry | undefined; removed: number } {
    const key = pathKey(songDir);
    const list = this.#byKey.get(key);
    if (!list) return { kept: undefined, removed: 0 };
    const kept = entryToKeep(list);
    const dropped = new Set(list.filter((entry) => entry !== kept));
    for (const entry of dropped) this.#count(entry, -1);
    if (kept) this.#byKey.set(key, [kept]);
    else this.#byKey.delete(key);
    this.#all = this.#all.filter((entry) => !dropped.has(entry));
    this.#visible = null;
    return { kept, removed: dropped.size };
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
