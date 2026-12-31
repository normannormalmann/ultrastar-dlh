/**
 * Logic of the library view, kept free of React so it can be tested. Built
 * for tens of thousands of entries: whatever depends only on the entry is
 * computed once in prepareEntries.
 */
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import type { EventPayloads, UltrastarApi } from "../../shared/ipcContract.ts";

export type SortKey =
  | "newest"
  | "artist"
  | "title"
  | "year"
  | "rating"
  | "views";

export type LibraryQuery = {
  text: string;
  language: string;
  genre: string;
  /** Raw input values, "" for no bound. */
  yearFrom: string;
  yearTo: string;
  sortBy: SortKey;
  /**
   * USDB quality filters. Each needs the data it asks for: an entry that
   * has none is hidden while (and only while) such a filter is on.
   */
  songcheckOnly?: boolean;
  goldenOnly?: boolean;
  /** Least USDB rating in stars; 0 or absent for no bound. */
  minRating?: number;
  /** Facet label of entries without a language or genre. */
  unknownLabel: string;
};

export type PreparedEntry = {
  entry: ResolvedEntry;
  /** Lower-case artist and title, separated by a newline. */
  searchText: string;
  /** Empty when unknown. */
  languages: string[];
  genres: string[];
};

export type Facet = Array<[value: string, count: number]>;
export type Facets = { languages: Facet; genres: Facet };

export type LibraryDelta = EventPayloads["event:downloadedDelta"];

/** Split multi-value fields ("Japanese, German") into individual values. */
const splitValues = (raw: string | undefined): string[] =>
  raw
    ? raw
        .split(/[,;/]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    : [];

export const prepareEntries = (entries: ResolvedEntry[]): PreparedEntry[] =>
  entries.map((entry) => ({
    entry,
    searchText: `${entry.artist}\n${entry.title}`.toLowerCase(),
    languages: splitValues(entry.language),
    genres: splitValues(entry.genre),
  }));

const count = (counts: Map<string, number>, values: string[]): void => {
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
};

const facet = (
  counts: Map<string, number>,
  unknownLabel: string,
  collator: Intl.Collator,
): Facet =>
  [...counts.entries()].sort((a, b) => {
    if (a[0] === unknownLabel) return 1;
    if (b[0] === unknownLabel) return -1;
    return collator.compare(a[0], b[0]);
  });

const comparators = (
  collator: Intl.Collator,
): Record<SortKey, (a: ResolvedEntry, b: ResolvedEntry) => number> => ({
  // ISO timestamps order correctly as plain strings.
  newest: (a, b) =>
    a.downloadedAt < b.downloadedAt
      ? 1
      : a.downloadedAt > b.downloadedAt
        ? -1
        : 0,
  artist: (a, b) => collator.compare(a.artist, b.artist),
  title: (a, b) => collator.compare(a.title, b.title),
  year: (a, b) =>
    (a.year ?? Number.MAX_SAFE_INTEGER) - (b.year ?? Number.MAX_SAFE_INTEGER),
  // Highest first, entries without the value last; equal ratings by views.
  rating: (a, b) =>
    (b.rating ?? -1) - (a.rating ?? -1) || (b.views ?? -1) - (a.views ?? -1),
  views: (a, b) => (b.views ?? -1) - (a.views ?? -1),
});

/**
 * Filtered and sorted rows plus the language and genre options. Each facet
 * ignores its own filter, so the other choices stay selectable.
 */
export const buildLibraryView = (
  prepared: PreparedEntry[],
  q: LibraryQuery,
  collator: Intl.Collator,
): { rows: ResolvedEntry[]; facets: Facets } => {
  const text = q.text.trim().toLowerCase();
  const from = q.yearFrom ? Number.parseInt(q.yearFrom, 10) : null;
  const to = q.yearTo ? Number.parseInt(q.yearTo, 10) : null;
  const minRating = q.minRating ?? 0;
  const unknown = [q.unknownLabel];
  const rows: ResolvedEntry[] = [];
  const languageCounts = new Map<string, number>();
  const genreCounts = new Map<string, number>();

  for (const item of prepared) {
    const { year } = item.entry;
    if (text && !item.searchText.includes(text)) continue;
    if (from !== null && (year === undefined || year < from)) continue;
    if (to !== null && (year === undefined || year > to)) continue;
    if (q.songcheckOnly && item.entry.songcheck !== true) continue;
    if (q.goldenOnly && item.entry.goldenNotes !== true) continue;
    if (minRating > 0 && (item.entry.rating ?? 0) < minRating) continue;
    const languages = item.languages.length > 0 ? item.languages : unknown;
    const genres = item.genres.length > 0 ? item.genres : unknown;
    const languageOk = !q.language || languages.includes(q.language);
    const genreOk = !q.genre || genres.includes(q.genre);
    if (genreOk) count(languageCounts, languages);
    if (languageOk) count(genreCounts, genres);
    if (languageOk && genreOk) rows.push(item.entry);
  }
  rows.sort(comparators(collator)[q.sortBy]);

  return {
    rows,
    facets: {
      languages: facet(languageCounts, q.unknownLabel, collator),
      genres: facet(genreCounts, q.unknownLabel, collator),
    },
  };
};

/** Upserted entries replace those of the same folder and come first. */
export const applyDelta = (
  list: ResolvedEntry[],
  { upsert, remove }: LibraryDelta,
): ResolvedEntry[] => {
  const gone = new Set([...remove, ...upsert.map((e) => e.songDir)]);
  return [...upsert, ...list.filter((e) => !gone.has(e.songDir))];
};

/**
 * Keeps a list in step with main. A delta sent before the subscription
 * would be lost, so the full list is requested once after subscribing.
 * Deltas arriving while that answer is on its way are replayed on top of
 * it. Returns the unsubscribe function.
 */
export const followDownloaded = (
  api: Pick<UltrastarApi, "on" | "getEventState">,
  setList: (update: (list: ResolvedEntry[]) => ResolvedEntry[]) => void,
): (() => void) => {
  let active = true;
  /** True once a full list is in; a later snapshot is not needed then. */
  let synced = false;
  let pending: LibraryDelta[] = [];
  const offFull = api.on("event:downloadedChanged", (list) => {
    synced = true;
    pending = [];
    setList(() => list);
  });
  const offDelta = api.on("event:downloadedDelta", (delta) => {
    if (!synced) pending.push(delta);
    setList((list) => applyDelta(list, delta));
  });
  void api
    .getEventState("event:downloadedChanged")
    .then((snapshot) => {
      if (!active || synced || !snapshot) return;
      synced = true;
      const replay = pending;
      pending = [];
      setList(() => replay.reduce(applyDelta, snapshot));
    })
    .catch(() => {});
  return () => {
    active = false;
    offFull();
    offDelta();
  };
};

/**
 * Entries "clean up all" will remove: one folder keeps one entry, and rows
 * with conflicting USDB ids are skipped.
 */
export const cleanableSurplus = (
  issues: readonly { entries?: number; conflictIds?: number[] }[],
): number =>
  issues.reduce(
    (sum, issue) => sum + (issue.conflictIds ? 0 : (issue.entries ?? 2) - 1),
    0,
  );
