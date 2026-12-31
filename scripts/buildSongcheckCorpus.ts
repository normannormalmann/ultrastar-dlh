// scripts/buildSongcheckCorpus.ts
// Builds a reference corpus from the songs in the library that USDB's team
// has checked ("songcheck"). A reference is only worth measuring against if
// it is right itself, and a random draw from the library is not: of 89
// references checked against their audio, 13 were shifted by more than
// 150 ms, among them songs rated five stars.
//
//   bun run scripts/buildSongcheckCorpus.ts [--count 80] [--skip 0]
//       [--ids scripts/songcheck-ids-corpus.json] [--refresh]
//       [--database <Melody Mania Database.json>]
//       [--out scripts/songcheck-corpus.json]
//
// The songcheck flag is no column of USDB's list, only a search filter, so
// the list of checked songs is read page by page (one request every 1.5 s)
// and kept in --ids; --refresh reads it again. Which library folder belongs
// to which USDB song comes from the app's own index (downloaded.json).
// Songs that were played to the end in Melody Mania come first, the rest in
// a stable order that does not follow the alphabet.
//
// --skip leaves out the first n VALID songs of that order before --count
// is taken, so two sets that never share a song come from the same order:
//   --count 150                                             (development)
//   --skip 150 --count 150 --out scripts/songcheck-test-corpus.json  (test)
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { searchSongs } from "../src/core/api/usdb/search.ts";
import { ensureSession } from "../src/core/session.ts";
import { loadDownloadedEntries } from "../src/core/storage/downloaded.ts";
import { judgeSong, playedSongs, songKey } from "./buildPlayedCorpus.ts";

const PAGE_SIZE = 100;
const PAUSE_MS = 1500;

export type Candidate = {
  apiId: number;
  artist: string;
  title: string;
  songDir: string;
};

/**
 * The order songs enter the corpus in: played ones first (most played
 * first), then the others by a hash of their name, so the corpus is the
 * same on every run and not half of one artist.
 */
export const orderCandidates = <T extends Candidate>(
  candidates: T[],
  playedCount: (c: T) => number,
): T[] => {
  const hash = (c: T): string =>
    createHash("sha256").update(`${c.artist}\n${c.title}`).digest("hex");
  return [...candidates].sort(
    (a, b) =>
      playedCount(b) - playedCount(a) || hash(a).localeCompare(hash(b)),
  );
};

/** All ids of a paged list; `page(start)` returns one page and the page count. */
export const collectIds = async (
  page: (start: number) => Promise<{ totalPages: number; ids: number[] }>,
  pause: () => Promise<void>,
): Promise<number[]> => {
  const ids = new Set<number>();
  let pages = 1;
  for (let i = 0; i < pages; i++) {
    if (i > 0) await pause();
    const result = await page(i * PAGE_SIZE);
    pages = Math.max(pages, result.totalPages);
    for (const id of result.ids) ids.add(id);
    // A list that ends early must not be read as complete.
    if (result.ids.length === 0 && i < pages - 1)
      throw new Error(`Page ${i + 1} of ${pages} came back empty`);
  }
  return [...ids].sort((a, b) => a - b);
};

export type Verdict = { language: string } | { reason: string };

/**
 * Walks the fixed order and takes `count` valid songs after leaving out the
 * first `skip` valid ones. A song that is not valid (no audio, a duet, ...)
 * counts for neither, so `skip: n` starts exactly where `count: n` ended.
 */
export const selectSongs = async <T extends Candidate>(
  ordered: readonly T[],
  judge: (candidate: T) => Promise<Verdict>,
  skip: number,
  count: number,
): Promise<{
  songs: (T & { language: string })[];
  /** Why songs were left out, with how many each (up to the last one taken). */
  leftOut: Map<string, number>;
  /** Valid songs passed over because of `skip`. */
  skipped: number;
}> => {
  if (!Number.isInteger(skip) || skip < 0) throw new Error("Invalid --skip");
  if (!Number.isInteger(count) || count < 0) throw new Error("Invalid --count");
  const songs: (T & { language: string })[] = [];
  const leftOut = new Map<string, number>();
  let skipped = 0;
  for (const c of ordered) {
    if (songs.length >= count) break;
    const verdict = await judge(c);
    if ("reason" in verdict) {
      leftOut.set(verdict.reason, (leftOut.get(verdict.reason) ?? 0) + 1);
      continue;
    }
    if (skipped < skip) {
      skipped++;
      continue;
    }
    songs.push({ ...c, language: verdict.language });
  }
  return { songs, leftOut, skipped };
};

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};

const main = async (): Promise<void> => {
  const idsFile = arg("ids", "scripts/songcheck-ids-corpus.json");
  const out = arg("out", "scripts/songcheck-corpus.json");
  const count = Number(arg("count", "80"));
  const skip = Number(arg("skip", "0"));

  let ids: number[] | null = process.argv.includes("--refresh")
    ? null
    : await readFile(idsFile, "utf8").then(
        (t) => JSON.parse(t) as number[],
        () => null,
      );
  if (ids === null) {
    const session = await Effect.runPromise(ensureSession);
    ids = await collectIds(
      async (start) => {
        const page = await Effect.runPromise(
          searchSongs(
            { songcheck: true, limit: PAGE_SIZE, start, order: "interpret", ud: "asc" },
            session.cookie,
          ),
        );
        process.stderr.write(
          `\rsongcheck list: ${start / PAGE_SIZE + 1}/${page.totalPages}   `,
        );
        return { totalPages: page.totalPages, ids: page.songs.map((s) => s.apiId) };
      },
      () => new Promise((r) => setTimeout(r, PAUSE_MS)),
    );
    process.stderr.write("\n");
    await writeFile(idsFile, `${JSON.stringify(ids)}\n`, "utf8");
  }
  const checked = new Set(ids);
  console.log(`${checked.size} songs on USDB carry the songcheck`);

  const played = new Map<string, number>();
  const database = arg(
    "database",
    join(
      process.env.USERPROFILE ?? "",
      "AppData",
      "LocalLow",
      "melodymania",
      "Melody Mania",
      "Database.json",
    ),
  );
  const statistics = await readFile(database, "utf8").then(
    (t) => JSON.parse(t.replace(/^\uFEFF/, "")),
    () => ({}),
  );
  for (const p of playedSongs(statistics, 1))
    played.set(songKey(p.artist, p.title), p.finished);

  const library = (await Effect.runPromise(loadDownloadedEntries)).filter(
    (e) => checked.has(e.apiId),
  );
  console.log(`${library.length} of them are in the library`);

  const ordered = orderCandidates(
    library.map((e) => ({
      apiId: e.apiId,
      artist: e.artist,
      title: e.title,
      songDir: e.songDir,
    })),
    (c) => played.get(songKey(c.artist, c.title)) ?? 0,
  );

  const {
    songs,
    leftOut: skipped,
    skipped: passedOver,
  } = await selectSongs(
    ordered,
    async (c) => {
      const txt = await readFile(join(c.songDir, "song.txt"), "utf8").catch(
        () => null,
      );
      return txt === null
        ? { reason: "no song.txt in the folder" }
        : judgeSong(c.songDir, txt);
    },
    skip,
    count,
  );
  const playedIn = songs.filter((c) =>
    played.has(songKey(c.artist, c.title)),
  ).length;
  if (skip > 0)
    console.log(`${passedOver} valid songs passed over (--skip ${skip})`);

  await writeFile(
    out,
    `${JSON.stringify(
      {
        hinweis:
          "Built by scripts/buildSongcheckCorpus.ts: library songs USDB's team has checked. Does not belong in the repository (song titles, local paths).",
        songs,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const byLanguage = new Map<string, number>();
  for (const s of songs)
    byLanguage.set(s.language, (byLanguage.get(s.language) ?? 0) + 1);
  console.log(
    `${songs.length} songs in the corpus (${playedIn} of them played): ${out}`,
  );
  console.log(
    `Languages: ${[...byLanguage].map(([l, n]) => `${l} ${n}`).join(", ")}`,
  );
  for (const [reason, n] of skipped) console.log(`Left out, ${reason}: ${n}`);
};

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
