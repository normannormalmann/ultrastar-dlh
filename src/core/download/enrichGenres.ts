import { pathKey, safeSongFile } from "../library/inspect.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { decodeSongBytes, songFileName } from "../edit/songFile.ts";
import { encodeSongLike } from "../library/videoGapFix.ts";
import { Effect } from "effect";
import type { GenreLookupResult } from "../api/genres/provider.ts";
import {
  type DownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
} from "../storage/downloaded.ts";
import { applyHeader } from "./repairSongs.ts";

export type EnrichProgress = {
  current: number;
  total: number;
  enriched: number;
};

export type EnrichResult = {
  processed: number;
  enriched: number;
  notFound: number;
  txtPatched: number;
  txtFailed: number;
  cancelled: boolean;
};

export type EnrichOptions = {
  minDelayMs?: number;
  persistEvery?: number;
  onProgress?: (p: EnrichProgress) => void;
  shouldCancel?: () => boolean;
};

const MAX_CONSECUTIVE_ERRORS = 5;

/**
 * Sets #GENRE in the song file of a folder, whatever it is called (#56).
 * Under the lock every song file writer takes (serializeFile on the real
 * path), atomic, and in the file's own encoding: a Windows-1252 file stays
 * Windows-1252, a BOM stays. Throws when the folder has no (unambiguous)
 * song file or the genre cannot be written in its encoding; the file is
 * then unchanged.
 */
export const patchGenre = async (songDir: string, genre: string): Promise<void> => {
  const real = await realpath(songDir);
  const name = await songFileName(real);
  if (name === null) throw new Error(`No song file in ${songDir}`);
  const path = join(real, name);
  await serializeFile(path, async () => {
    if (!(await safeSongFile(real, name))) throw new Error(`Not a song file: ${path}`);
    const bytes = await readFile(path);
    const text = decodeSongBytes(bytes).text;
    const next = applyHeader(text, "GENRE", genre);
    if (next !== text) await atomicWrite(path, encodeSongLike(bytes, next));
  });
};

/**
 * Fills in missing genres (and year/realBpm/explicit, where provided).
 * Resumable: already-enriched entries are skipped; persists every
 * persistEvery (default 50) entries.
 *
 * Merge-on-persist: only changed entries are kept in `changed`. On persist,
 * the current entry list is reloaded and the changes are layered on top —
 * so songs downloaded concurrently aren't lost.
 */
export const enrichGenres = (
  lookup: (
    artist: string,
    title: string,
  ) => Effect.Effect<GenreLookupResult, Error>,
  opts: EnrichOptions = {},
): Effect.Effect<EnrichResult, Error> =>
  Effect.gen(function* () {
    const persistEvery = opts.persistEvery ?? 50;
    const all = yield* loadDownloadedEntries;
    const todo = all.filter((e) => !e.genre);

    // Only changed entries live here; persist merges them onto the live store.
    const changed = new Map<string, DownloadedEntry>();

    let processed = 0;
    let enriched = 0;
    let notFound = 0;
    let txtPatched = 0;
    let txtFailed = 0;
    let consecutiveErrors = 0;
    let dirtySinceSave = 0;
    let cancelled = false;

    const persist = () =>
      updateDownloadedEntries((live) =>
        live.map((entry) => changed.get(pathKey(entry.songDir)) ?? entry),
      );

    for (const entry of todo) {
      if (opts.shouldCancel?.()) {
        cancelled = true;
        break;
      }

      const result = yield* lookup(entry.artist, entry.title).pipe(
        Effect.map((r) => ({ ok: true as const, r })),
        Effect.catchAll((e) => Effect.succeed({ ok: false as const, e })),
      );
      processed++;

      if (!result.ok) {
        consecutiveErrors++;
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          yield* persist();
          return yield* Effect.fail(
            new Error(
              `Anreicherung abgebrochen: ${MAX_CONSECUTIVE_ERRORS} Fehler in Folge (zuletzt: ${result.e.message})`,
            ),
          );
        }
      } else {
        consecutiveErrors = 0;
        if (result.r === null) {
          notFound++;
        } else {
          const updated: DownloadedEntry = {
            ...entry,
            genre: result.r.genre,
            ...(entry.year === undefined && result.r.year !== undefined
              ? { year: result.r.year }
              : {}),
            ...(result.r.realBpm !== undefined
              ? { realBpm: result.r.realBpm }
              : {}),
            ...(result.r.explicit !== undefined
              ? { explicit: result.r.explicit }
              : {}),
          };
          changed.set(pathKey(entry.songDir), updated);
          enriched++;
          dirtySinceSave++;

          // Best-effort patch of the song file
          const genre = result.r.genre;
          const patched = yield* Effect.tryPromise({
            try: async () => {
              await patchGenre(entry.songDir, genre);
              return true;
            },
            catch: (e) =>
              e instanceof Error ? e : new Error("txt patch failed"),
          }).pipe(Effect.catchAll(() => Effect.succeed(false)));
          if (patched) txtPatched++;
          else txtFailed++;

          if (dirtySinceSave >= persistEvery) {
            yield* persist();
            dirtySinceSave = 0;
          }
        }
      }

      opts.onProgress?.({ current: processed, total: todo.length, enriched });

      if (opts.minDelayMs && opts.minDelayMs > 0) {
        yield* Effect.promise(
          () => new Promise((r) => setTimeout(r, opts.minDelayMs)),
        );
      }
    }

    if (dirtySinceSave > 0) yield* persist();

    return { processed, enriched, notFound, txtPatched, txtFailed, cancelled };
  });
