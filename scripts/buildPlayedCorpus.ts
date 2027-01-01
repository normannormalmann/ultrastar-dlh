// scripts/buildPlayedCorpus.ts
// Builds a reference corpus from the songs that were actually sung: Melody
// Mania keeps a statistic per song, and a song that was played to its end is
// one whose notes somebody found good enough to sing. That is a better test
// set than a random draw from 29,000 folders, which is full of odd editions.
//
//   bun run scripts/buildPlayedCorpus.ts --root D:/Ultrastar
//       [--database <Database.json>] [--min-finished 1]
//       [--out scripts/played-corpus.json]
//
// Each entry carries its own language (from #LANGUAGE), so one corpus can
// mix German and English songs. Left out, with the reason printed: songs
// without a folder in the library, duets (one voice cannot be measured
// against two), songs this app created itself (their notes are the
// pipeline's own output, not a reference), languages the pipeline has no
// model for, and songs too short to measure.
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseReferenceTxt } from "../src/core/create/evaluate.ts";
import { SPRACHEN } from "../src/core/create/languages.ts";
import { findeAudio } from "./evaluate-pipeline.ts";

const MIN_SYLLABLES = 40;

export type Played = { artist: string; title: string; finished: number };

type Statistic = {
  TimesFinished?: number;
  SongArtist?: string;
  SongTitle?: string;
};

/** The songs finished at least `minFinished` times, most played first. */
export const playedSongs = (
  database: { LocalStatistics?: Record<string, Statistic> },
  minFinished: number,
): Played[] =>
  Object.values(database.LocalStatistics ?? {})
    .filter(
      (s) =>
        (s.TimesFinished ?? 0) >= minFinished &&
        Boolean(s.SongArtist) &&
        Boolean(s.SongTitle),
    )
    .map((s) => ({
      artist: s.SongArtist as string,
      title: s.SongTitle as string,
      finished: s.TimesFinished as number,
    }))
    .sort(
      (a, b) =>
        b.finished - a.finished ||
        `${a.artist} ${a.title}`.localeCompare(`${b.artist} ${b.title}`),
    );

/** Artist and title as one key: case, accents and punctuation do not count. */
const keyPart = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const songKey = (artist: string, title: string): string =>
  `${keyPart(artist)}|${keyPart(title)}`;

/** The pipeline's code for a #LANGUAGE value, or null when it has no model. */
export const languageCode = (tag: string | null): string | null => {
  if (!tag) return null;
  const wanted = tag.trim().toLowerCase();
  return (
    SPRACHEN.find(
      (s) => s.tag.toLowerCase() === wanted || s.code === wanted,
    )?.code ?? null
  );
};

export const header = (txt: string, name: string): string | null =>
  new RegExp(`^#${name}:(.*)$`, "m").exec(txt)?.[1]?.trim() || null;

export const isDuet = (txt: string): boolean => /^P\s*\d/m.test(txt);

/**
 * Whether a song folder can serve as a reference: its language code, or the
 * reason why not. A song this app created is told by its sync-hints.json;
 * originalPitch.json and the stems do not tell, an evaluation run leaves
 * them in every folder it measured.
 */
export const judgeSong = async (
  songDir: string,
  txt: string,
): Promise<{ language: string } | { reason: string }> => {
  if (isDuet(txt)) return { reason: "duet" };
  if (await exists(join(songDir, "sync-hints.json")))
    return { reason: "created by this app (no independent reference)" };
  const language = languageCode(header(txt, "LANGUAGE"));
  if (language === null)
    return {
      reason: `language without a model (${header(txt, "LANGUAGE") ?? "none"})`,
    };
  if (!header(txt, "BPM")) return { reason: "no #BPM" };
  if (parseReferenceTxt(txt).syllables.length < MIN_SYLLABLES)
    return { reason: "too few syllables" };
  if (!(await findeAudio(songDir, txt))) return { reason: "no audio" };
  return { language };
};

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};

const main = async (): Promise<void> => {
  const root = arg("root", "");
  if (!root) {
    console.error(
      "Usage: bun run scripts/buildPlayedCorpus.ts --root <library folder>\n" +
        "       [--database <Database.json>] [--min-finished 1] [--out scripts/played-corpus.json]",
    );
    process.exit(2);
  }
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
  const out = arg("out", "scripts/played-corpus.json");
  const played = playedSongs(
    JSON.parse((await readFile(database, "utf8")).replace(/^\uFEFF/, "")),
    Number(arg("min-finished", "1")),
  );
  const wanted = new Map(played.map((p) => [songKey(p.artist, p.title), p]));

  // One pass over the library: which folder holds which played song.
  const folders = new Map<string, { songDir: string; txt: string }[]>();
  for (const name of await readdir(root)) {
    const songDir = join(root, name);
    const txt = await readFile(join(songDir, "song.txt"), "utf8").catch(
      () => null,
    );
    if (txt === null) continue;
    const artist = header(txt, "ARTIST");
    const title = header(txt, "TITLE");
    if (!artist || !title) continue;
    const key = songKey(artist, title);
    if (!wanted.has(key)) continue;
    folders.set(key, [...(folders.get(key) ?? []), { songDir, txt }]);
  }

  const songs: {
    artist: string;
    title: string;
    songDir: string;
    language: string;
  }[] = [];
  const skipped = new Map<string, string[]>();
  const skip = (reason: string, p: Played): void => {
    skipped.set(reason, [...(skipped.get(reason) ?? []), `${p.artist} - ${p.title}`]);
  };
  for (const [key, p] of wanted) {
    const found = folders.get(key) ?? [];
    if (found.length === 0) {
      skip("no folder in the library", p);
      continue;
    }
    if (found.length > 1) {
      skip("several folders with this artist and title", p);
      continue;
    }
    const { songDir, txt } = found[0] as { songDir: string; txt: string };
    const verdict = await judgeSong(songDir, txt);
    if ("reason" in verdict) {
      skip(verdict.reason, p);
      continue;
    }
    const { language } = verdict;
    songs.push({
      artist: header(txt, "ARTIST") as string,
      title: header(txt, "TITLE") as string,
      songDir,
      language,
    });
  }

  await writeFile(
    out,
    `${JSON.stringify(
      {
        hinweis:
          "Built by scripts/buildPlayedCorpus.ts from the play statistics. Does not belong in the repository (song titles, local paths).",
        songs,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(`${played.length} played songs, ${songs.length} in the corpus: ${out}`);
  const byLanguage = new Map<string, number>();
  for (const s of songs)
    byLanguage.set(s.language, (byLanguage.get(s.language) ?? 0) + 1);
  console.log(
    `Languages: ${[...byLanguage].map(([l, n]) => `${l} ${n}`).join(", ")}`,
  );
  for (const [reason, names] of skipped)
    console.log(`Left out, ${reason} (${names.length}): ${names.join("; ")}`);
};

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
