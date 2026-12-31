// scripts/cleanEvalLeftovers.ts
// Removes what EARLIER versions of evaluate-pipeline.ts left in the song
// folders of a corpus. They wrote their work files next to the reference:
// .eval-lyrics.txt, .eval-audio.wav, .eval-song-data.json and, because the
// pipeline publishes them next to its output, vocals.wav, instrumental.wav
// and originalPitch.json - about 100 MB per song. The evaluation keeps all
// of that outside the library now.
//
//   bun run scripts/cleanEvalLeftovers.ts <manifest.json> [<manifest.json> ...]
//       [--delete]
//
// Without --delete nothing is changed: the script lists what it would
// remove, with counts and bytes. Only the folders named in the manifests
// are looked at, and only their top level.
//
// Before --delete: let the current evaluate-pipeline.ts run over the corpus
// once. It copies a song's .eval-audio.wav into its shared area instead of
// extracting the audio again, and the pipeline's stage cache is keyed by
// the audio's bytes - only the copy is certain to hit what earlier runs
// cached. And never while an evaluation of the old kind is still running.
//
// What is never touched: synced-lyrics.lrc (the evaluation still reads it,
// and the app may use it), song.txt, covers, videos, audio, and anything
// this list does not name.
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";

/** Work files of the old evaluation: nothing else writes this prefix. */
const EVAL_PREFIX = ".eval-";
/** What the pipeline published next to the old evaluation's output. */
const PUBLISHED = ["vocals.wav", "instrumental.wav", "originalPitch.json"];
const PITCH_FILE = "originalpitch.json";
/** Marks a song this app created: it owns its stems and its pitch track. */
const OWN_SONG_MARKER = "sync-hints.json";
/** Headers through which a song.txt can claim one of the published files. */
const AUDIO_HEADERS = ["VOCALS", "INSTRUMENTAL", "MP3", "AUDIO"];

export type FolderView = {
  /** Names of the FILES at the top level of the song folder. */
  files: readonly string[];
  /** Content of song.txt; null when there is none or it cannot be read. */
  songTxt: string | null;
  /**
   * Content of originalPitch.json; null when there is none or it cannot be
   * read. Needed because the editor's vocal analysis writes a file of the
   * same name into a downloaded song's folder.
   */
  originalPitchText: string | null;
};

const fileNamesInHeaders = (songTxt: string): Set<string> => {
  const names = new Set<string>();
  for (const raw of songTxt.split("\n")) {
    const m = /^#([A-Za-z0-9]+):(.*)$/.exec(raw.replace(/\r$/, "").trim());
    if (!m?.[1] || !AUDIO_HEADERS.includes(m[1].toUpperCase())) continue;
    const value = (m[2] ?? "").trim();
    if (value) names.add(basename(value.replace(/\\/g, "/")).toLowerCase());
  }
  return names;
};

/**
 * The files of one song folder that are leftovers of the old evaluation.
 *
 * - `.eval-*` files: always.
 * - vocals.wav, instrumental.wav, originalPitch.json: only when nothing
 *   says the folder owns them. All three stay when the folder has a
 *   sync-hints.json (the app created the song), when song.txt names one of
 *   them in #VOCALS/#INSTRUMENTAL/#MP3/#AUDIO, or when there is no readable
 *   song.txt to prove the opposite.
 * - originalPitch.json also stays when it is not the pipeline's bare
 *   `{ midiOffset, points }`: the editor's analysis of a downloaded song
 *   adds sourceHash/analysisVersion/vocalFile, and a file that cannot be
 *   read is not known to be ours. A stem that file names stays with it.
 *
 * Names are compared without regard to case (Windows). The result uses the
 * spelling of the listing.
 */
export const leftoversToDelete = (folder: FolderView): string[] => {
  const remove = folder.files.filter((name) =>
    name.toLowerCase().startsWith(EVAL_PREFIX),
  );

  const lower = folder.files.map((name) => name.toLowerCase());
  if (lower.includes(OWN_SONG_MARKER)) return remove;
  if (folder.songTxt === null) return remove;
  const published = PUBLISHED.map((name) => name.toLowerCase());
  const claimed = fileNamesInHeaders(folder.songTxt);
  if (published.some((name) => claimed.has(name))) return remove;

  const keep = new Set<string>();
  if (lower.includes(PITCH_FILE)) {
    let trace: unknown = null;
    try {
      trace =
        folder.originalPitchText === null
          ? null
          : JSON.parse(folder.originalPitchText);
    } catch {
      trace = null;
    }
    const fields =
      typeof trace === "object" && trace !== null && !Array.isArray(trace)
        ? (trace as Record<string, unknown>)
        : null;
    const pipelineOnly =
      fields !== null &&
      Object.keys(fields).every((k) => k === "midiOffset" || k === "points");
    if (!pipelineOnly) {
      keep.add(PITCH_FILE);
      if (typeof fields?.vocalFile === "string")
        keep.add(fields.vocalFile.toLowerCase());
    }
  }
  for (const name of folder.files) {
    const key = name.toLowerCase();
    if (published.includes(key) && !keep.has(key)) remove.push(name);
  }
  return remove;
};

/** Larger than any pitch track; a bigger file is not read and so is kept. */
const MAX_PITCH_BYTES = 32_000_000;

const megabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  const doDelete = argv.includes("--delete");
  const manifests = argv.filter((a) => !a.startsWith("--"));
  if (manifests.length === 0) {
    console.error(
      "Usage: bun run scripts/cleanEvalLeftovers.ts <manifest.json> [<manifest.json> ...] [--delete]\n" +
        "Lists what earlier evaluation runs left in the song folders; --delete removes it.",
    );
    process.exit(2);
  }

  const folders = new Set<string>();
  for (const path of manifests) {
    const manifest = JSON.parse(await readFile(path, "utf8")) as {
      songs: { songDir: string }[];
    };
    for (const song of manifest.songs) folders.add(song.songDir);
  }

  // Keyed without regard to case, shown in the first spelling met.
  const perName = new Map<
    string,
    { name: string; count: number; bytes: number }
  >();
  let totalFiles = 0;
  let totalBytes = 0;
  let affected = 0;
  let missing = 0;
  let failed = 0;
  for (const dir of folders) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(
      () => null,
    );
    if (entries === null) {
      missing++;
      console.log(`${dir}: folder not readable, left alone`);
      continue;
    }
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const read = async (
      wanted: string,
      limit: number,
    ): Promise<string | null> => {
      const name = files.find((f) => f.toLowerCase() === wanted);
      if (!name) return null;
      try {
        if ((await stat(join(dir, name))).size > limit) return null;
        return await readFile(join(dir, name), "utf8");
      } catch {
        return null;
      }
    };
    const remove = leftoversToDelete({
      files,
      songTxt: await read("song.txt", MAX_PITCH_BYTES),
      originalPitchText: await read(PITCH_FILE, MAX_PITCH_BYTES),
    });
    if (remove.length === 0) continue;
    affected++;
    let folderBytes = 0;
    for (const name of remove) {
      const bytes = (await stat(join(dir, name))).size;
      if (doDelete) {
        try {
          await rm(join(dir, name));
        } catch (error) {
          failed++;
          console.log(
            `${join(dir, name)}: not deleted (${error instanceof Error ? error.message : String(error)})`,
          );
          continue;
        }
      }
      folderBytes += bytes;
      const sum = perName.get(name.toLowerCase()) ?? {
        name,
        count: 0,
        bytes: 0,
      };
      perName.set(name.toLowerCase(), {
        name: sum.name,
        count: sum.count + 1,
        bytes: sum.bytes + bytes,
      });
    }
    totalFiles += remove.length;
    totalBytes += folderBytes;
    console.log(`${dir}: ${remove.join(", ")} (${megabytes(folderBytes)})`);
  }

  console.log("");
  for (const sum of [...perName.values()].sort((a, b) => b.bytes - a.bytes))
    console.log(`${sum.name}: ${sum.count} files, ${megabytes(sum.bytes)}`);
  console.log(
    `${doDelete ? "Deleted" : "Would delete"}: ${totalFiles - failed} files, ${megabytes(totalBytes)} (${totalBytes} bytes) in ${affected} of ${folders.size} folders`,
  );
  if (missing > 0) console.log(`Folders not readable: ${missing}`);
  if (failed > 0) console.log(`Files that could not be deleted: ${failed}`);
  if (!doDelete && totalFiles > 0)
    console.log("Dry run. Run again with --delete to remove them.");
  process.exit(failed > 0 ? 1 : 0);
};

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
