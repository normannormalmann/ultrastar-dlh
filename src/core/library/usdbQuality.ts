// src/core/library/usdbQuality.ts
// USDB's quality marks for the whole library: rating, views, golden notes
// and the songcheck. Asking per song would take one request for each of
// tens of thousands of entries, so USDB's own lists are paged through
// instead, 100 rows a request: first the list with the songcheck filter on
// (a song is songchecked exactly when it is in there), then the unfiltered
// one (rating, views and golden notes of every song).
//
// "Not songchecked" is only ever concluded from a songcheck list that was
// read to its end and holds as many songs as USDB counted. A cancelled,
// failed or shifted read leaves that question open; what was read up to
// then (ratings, and the songs that are songchecked) is still usable.

import { Effect } from "effect";
import type { Page, SearchParams, Song } from "../api/usdb/search.ts";
import {
  type DownloadedEntry,
  isRating,
  isViews,
  updateDownloadedEntries,
} from "../storage/downloaded.ts";

/** USDB's largest page. */
export const QUALITY_PAGE_SIZE = 100;
/** Attempts per page before the run gives up (pauses do not count). */
const PAGE_ATTEMPTS = 3;
/** Pauses USDB may ask for within one run before it gives up. */
const MAX_PAUSES = 3;
/** No list is this long; a broken page count must not page forever. */
const MAX_PAGES = 5000;
/** The cancel flag is looked at this often while a pause is waited out. */
const PAUSE_SLICE_MS = 1000;

export type QualityPhase = "songcheck" | "ratings" | "saving";

export type QualityProgress = {
  phase: QualityPhase;
  /** Pages read and pages in all of the phase's list. */
  done: number;
  total: number;
  /** Set while a pause USDB asked for is waited out. */
  pauseMinutes?: number;
};

/** One page of USDB's list; the caller binds the cookie and the throttle. */
export type QualitySearch = (
  params: SearchParams,
) => Effect.Effect<Page, Error>;

export type QualityOptions = {
  onProgress?: (p: QualityProgress) => void;
  shouldCancel?: () => boolean;
  /**
   * How long to wait when `error` is USDB asking for a pause, else null.
   * Without it every error counts as a failed attempt.
   */
  pauseMsOf?: (error: Error) => number | null;
  sleep?: (ms: number) => Effect.Effect<void>;
};

/** How a read ended. "empty": USDB sent a first page without rows. */
export type QualityStop = "done" | "cancelled" | "failed" | "empty";

export type QualityRow = Pick<Song, "rating" | "views" | "goldenNotes">;

export type QualityData = {
  /** USDB ids seen in the songcheck list. */
  songchecked: Set<number>;
  /** The songcheck list was read whole: an id missing from it is not checked. */
  songcheckComplete: boolean;
  /** Rating, views and golden notes per USDB id of the unfiltered list. */
  rows: Map<number, QualityRow>;
  ratingsComplete: boolean;
  /** Requests answered with a page. */
  pages: number;
  stopped: QualityStop;
  /** The error that ended the read, for "failed". */
  error?: Error;
};

type ListRead = {
  songs: Map<number, Song>;
  complete: boolean;
  pages: number;
  stopped: QualityStop;
  error?: Error;
};

const defaultSleep = (ms: number): Effect.Effect<void> =>
  Effect.promise(() => new Promise<void>((r) => setTimeout(r, ms)));

/**
 * Sorted by artist rather than by last change: a song edited during the
 * read would otherwise jump to the front and push another one across a
 * page boundary that was already passed.
 */
const listParams = (songcheck: boolean, page: number): SearchParams => ({
  order: "interpret",
  ud: "asc",
  limit: QUALITY_PAGE_SIZE,
  start: page * QUALITY_PAGE_SIZE,
  ...(songcheck ? { songcheck: true } : {}),
});

/** Pages through one list. Never fails: the way it ended is in the result. */
const readList = (
  search: QualitySearch,
  phase: "songcheck" | "ratings",
  opts: QualityOptions,
  pauses: { left: number },
): Effect.Effect<ListRead> =>
  Effect.gen(function* () {
    const sleep = opts.sleep ?? defaultSleep;
    const cancelled = (): boolean => opts.shouldCancel?.() === true;
    const songs = new Map<number, Song>();
    let page = 0;
    let totalPages = 1;
    let totalSongs: number | undefined;
    const ended = (stopped: QualityStop, error?: Error): ListRead => ({
      songs,
      complete: false,
      pages: page,
      stopped,
      ...(error ? { error } : {}),
    });

    while (page < totalPages) {
      let result: Page | null = null;
      for (let attempt = 1; result === null; ) {
        if (cancelled()) return ended("cancelled");
        const answer = yield* search(listParams(phase === "songcheck", page)).pipe(
          Effect.map((found) => ({ ok: true as const, found })),
          Effect.catchAll((error) => Effect.succeed({ ok: false as const, error })),
        );
        if (answer.ok) {
          result = answer.found;
          break;
        }
        const pauseMs = opts.pauseMsOf?.(answer.error) ?? null;
        if (pauseMs === null) {
          if (attempt >= PAGE_ATTEMPTS) return ended("failed", answer.error);
          attempt += 1;
          continue;
        }
        // USDB asked for a pause: wait it out, then the same page again.
        if (pauses.left <= 0) return ended("failed", answer.error);
        pauses.left -= 1;
        for (let left = pauseMs; left > 0; left -= PAUSE_SLICE_MS) {
          if (cancelled()) return ended("cancelled");
          opts.onProgress?.({
            phase,
            done: page,
            total: totalPages,
            pauseMinutes: Math.max(1, Math.ceil(left / 60_000)),
          });
          yield* sleep(Math.min(left, PAUSE_SLICE_MS));
        }
      }

      // A logged-out session (or a changed page) lists nothing at all.
      if (page === 0 && result.songs.length === 0) return ended("empty");
      if (result.totalPages > 0)
        totalPages = Math.min(result.totalPages, MAX_PAGES);
      if (result.totalSongs !== undefined) totalSongs = result.totalSongs;
      for (const song of result.songs) songs.set(song.apiId, song);
      page += 1;
      opts.onProgress?.({ phase, done: page, total: totalPages });
    }

    return {
      songs,
      // Fewer songs than USDB counted: the list moved while it was read.
      complete: totalSongs !== undefined && songs.size >= totalSongs,
      pages: page,
      stopped: "done",
    };
  });

/**
 * Reads both lists. Never fails: `stopped` says how the read ended, and the
 * data holds whatever was read up to then. Ratings are not read after a
 * songcheck read that was cancelled or failed.
 */
export const collectUsdbQuality = (
  search: QualitySearch,
  opts: QualityOptions = {},
): Effect.Effect<QualityData> =>
  Effect.gen(function* () {
    const pauses = { left: MAX_PAUSES };
    const checked = yield* readList(search, "songcheck", opts, pauses);
    const data: QualityData = {
      songchecked: new Set(checked.songs.keys()),
      songcheckComplete: checked.complete,
      rows: new Map(),
      ratingsComplete: false,
      pages: checked.pages,
      stopped: checked.stopped,
      ...(checked.error ? { error: checked.error } : {}),
    };
    if (checked.stopped !== "done") return data;

    const all = yield* readList(search, "ratings", opts, pauses);
    for (const [apiId, song] of all.songs)
      data.rows.set(apiId, {
        rating: song.rating,
        views: song.views,
        goldenNotes: song.goldenNotes,
      });
    return {
      ...data,
      ratingsComplete: all.complete,
      pages: checked.pages + all.pages,
      stopped: all.stopped,
      ...(all.error ? { error: all.error } : {}),
    };
  });

/**
 * The entries with what `data` knows laid over them; `updated` counts the
 * changed ones. Only entries whose USDB id was seen change. An entry of the
 * unfiltered list gets that row's rating (none there means unrated), views
 * and golden notes; `songcheck` becomes true for an id of the songcheck
 * list and false only when that list is complete and the song was seen
 * without being in it. Anything else keeps its value.
 */
export const applyUsdbQuality = (
  entries: readonly DownloadedEntry[],
  data: Pick<QualityData, "songchecked" | "songcheckComplete" | "rows">,
  at: string,
): { entries: DownloadedEntry[]; updated: number } => {
  let updated = 0;
  const next = entries.map((entry) => {
    // Songs without a USDB id carry a negative hash.
    if (entry.apiId <= 0) return entry;
    const row = data.rows.get(entry.apiId);
    const checked = data.songchecked.has(entry.apiId);
    if (!row && !checked) return entry;
    const changed: DownloadedEntry = { ...entry, usdbQualityAt: at };
    if (row) {
      // What USDB sent is checked with the predicates the reader of
      // downloaded.json uses: one value it would reject (a page layout
      // change is enough) must not make the whole file unreadable. A value
      // that fails is treated as not sent.
      if (isRating(row.rating)) changed.rating = row.rating;
      else if (row.rating === undefined) delete changed.rating;
      if (isViews(row.views)) changed.views = row.views;
      if (typeof row.goldenNotes === "boolean")
        changed.goldenNotes = row.goldenNotes;
    }
    if (checked) changed.songcheck = true;
    else if (row && data.songcheckComplete) changed.songcheck = false;
    updated += 1;
    return changed;
  });
  return { entries: next, updated };
};

/**
 * Lays `data` over downloaded.json as it is now (read-modify-write, so
 * entries added while the lists were read stay). Resolves to the number of
 * entries updated; nothing is written when there is nothing to lay over.
 */
export const storeUsdbQuality = (
  data: Pick<QualityData, "songchecked" | "songcheckComplete" | "rows">,
  at: string,
): Effect.Effect<number, Error> =>
  Effect.gen(function* () {
    if (data.rows.size === 0 && data.songchecked.size === 0) return 0;
    let updated = 0;
    yield* updateDownloadedEntries((live) => {
      const applied = applyUsdbQuality(live, data, at);
      updated = applied.updated;
      return applied.entries;
    });
    return updated;
  });
