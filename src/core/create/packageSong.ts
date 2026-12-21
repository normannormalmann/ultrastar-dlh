// src/core/create/packageSong.ts
// The last step: turn song_data.json plus the acquired media into a
// playable UltraStar folder. The folder is finished inside the job scratch
// dir and only then moved into the library, so a crash never leaves half a
// song behind for the library scan to trip over.
import { ORIGINAL_PITCH_FILE, VOCALS_FILE } from "../edit/originalVocal.ts";
import { existsSync } from "node:fs";
import {
  copyFile,
  cp,
  mkdir,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Effect } from "effect";
import { findCover } from "../api/artwork/coverArtArchive.ts";
import { type FolderLayout, songRelativePath } from "../download/naming.ts";
import { type StemFiles, stemFileNames } from "../library/stemHeaders.ts";
import {
  type AcquiredMedia,
  ffmpegStandard,
  probeSampleRateStandard,
} from "./media.ts";
import type { SongData } from "./songData.ts";
import { renderSongTxt } from "./writeSongTxt.ts";
import {
  buildSyncHints,
  SYNC_HINTS_FILE,
  serializeSyncHints,
} from "../edit/syncHints.ts";

export type PackageError = {
  kind: "TargetNotWritable" | "MoveFailed";
  detail: string;
};

export type PackageMeta = {
  artist: string;
  title: string;
  genre?: string;
  year?: number;
  creator?: string;
};

export type PackageDeps = {
  findCoverFn?: typeof findCover;
  /** Injected so the test can make the move fail without a full disk. */
  verschiebe?: (von: string, nach: string) => Promise<void>;
  /** The stem encode; tests pass a fake ffmpeg. */
  runFfmpeg?: (args: string[]) => Promise<void>;
  /** Sample rate of the song's audio, which the stems keep. */
  probeSampleRate?: (pfad: string) => Promise<number>;
};

/** Written by the sidecar next to song_data.json, beside vocals.wav. */
export const INSTRUMENTAL_FILE = "instrumental.wav";

export type PackageOptions = {
  songData: SongData;
  medien: AcquiredMedia;
  meta: PackageMeta;
  libraryDir: string;
  layout: FolderLayout;
  jobDir: string;
  /**
   * The UI's image choice. Absent means "decide automatically" (the findCover
   * path below), NOT "no image" - that is what "keins" is for.
   */
  coverWahl?: { pfad: string } | "keins";
  deps?: PackageDeps;
};

/**
 * A free folder name next to an existing one. The user chose "put it
 * beside it" over overwriting: an existing folder may hold hand-corrected
 * note work. Consequence, stated openly: the duplicate's leaf name differs,
 * so the library's done-marker will not recognise it as the same song.
 */
export const freierZielpfad = async (
  libraryDir: string,
  relPath: string,
): Promise<{ pfad: string; dirName: string }> => {
  const teile = relPath.split("/");
  const blatt = teile.pop() as string;
  const eltern = teile.join("/");
  // Bounded: if existsSync kept saying true (a permission error, a corrupt
  // library) an open loop would spin the main process forever.
  for (let n = 1; n <= 1000; n += 1) {
    const name = n === 1 ? blatt : `${blatt} (${n})`;
    const rel = eltern ? `${eltern}/${name}` : name;
    const pfad = join(libraryDir, rel);
    if (!existsSync(pfad)) return { pfad, dirName: name };
  }
  throw new Error(`Kein freier Ordnername fuer "${blatt}" gefunden.`);
};

/**
 * rename fails across drives (EXDEV) - the library often lives elsewhere.
 * Only EXDEV falls back to copying: any other error (a lock, a folder that
 * appeared after freierZielpfad looked) has to surface. cp() defaults to
 * force:true and would otherwise merge into and overwrite an existing song
 * folder - the very thing freierZielpfad exists to prevent.
 */
export const verschiebeStandard = async (
  von: string,
  nach: string,
  renameFn: typeof rename = rename,
): Promise<void> => {
  try {
    await renameFn(von, nach);
    return;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
  }
  // freierZielpfad checked this, but a window remains until here. Measured,
  // not assumed: errorOnExist only guards individual FILES - cp() walks
  // straight into an existing directory and merges. And the rollback below
  // would then delete a folder that is not ours. So refuse up front.
  if (existsSync(nach)) {
    throw new Error(`Zielordner existiert bereits: ${nach}`);
  }
  try {
    await cp(von, nach, { recursive: true, force: false, errorOnExist: true });
  } catch (e) {
    // A copy that died halfway would leave a half song for the library
    // scan to trip over. Safe now: nach was ours alone.
    await rm(nach, { recursive: true, force: true });
    throw e;
  }
  await rm(von, { recursive: true, force: true });
};

/**
 * What the package lacks, as a code: the caller (the desktop main process)
 * does not know the UI language, the renderer turns the code into a
 * sentence. "coverChosenMissing": the user picked an image that is gone;
 * "coverNotFound": no candidate at all.
 */
export type PackageWarning =
  | "coverChosenMissing"
  | "coverNotFound"
  | "stemsNotCreated";

/**
 * Encodes the pipeline's vocals and instrumental WAVs into the song folder
 * as OGG, the same way the library stem run does (libvorbis q5 at the source
 * audio's sample rate, neither trimmed nor padded). Best-effort: any failure
 * returns null and leaves no stem behind - both files or neither, so the txt
 * never references a lone stem. The library run picks such a song up later.
 * The part files sit in the target folder, so the renames never cross a drive.
 */
const packStems = async (
  jobDir: string,
  zielDir: string,
  quellAudio: string,
  namen: StemFiles,
  runFfmpeg: (args: string[]) => Promise<void>,
  probeSampleRate: (pfad: string) => Promise<number>,
): Promise<StemFiles | null> => {
  const wavs = [VOCALS_FILE, INSTRUMENTAL_FILE].map((f) => join(jobDir, f));
  if (!wavs.every((w) => existsSync(w))) return null;
  const ziele = [namen.vocals, namen.instrumental].map((n) => join(zielDir, n));
  const teile = [namen.vocals, namen.instrumental].map((n) =>
    join(zielDir, `.${n}.part.ogg`),
  );
  const fertig: string[] = [];
  try {
    const rate = String(await probeSampleRate(quellAudio));
    for (const [i, wav] of wavs.entries()) {
      await runFfmpeg([
        "-nostdin",
        "-loglevel",
        "error",
        "-i",
        wav,
        "-ar",
        rate,
        "-c:a",
        "libvorbis",
        "-q:a",
        "5",
        "-f",
        "ogg",
        teile[i] as string,
      ]);
    }
    // Both encodes succeeded: publish the pair back to back.
    for (const [i, teil] of teile.entries()) {
      await rename(teil, ziele[i] as string);
      fertig.push(ziele[i] as string);
    }
    return namen;
  } catch {
    for (const datei of [...teile, ...fertig]) {
      await unlink(datei).catch(() => {});
    }
    return null;
  }
};

export const assemblePackage = (
  opts: PackageOptions,
): Effect.Effect<
  { songDir: string; dirName: string; warnungen: PackageWarning[] },
  PackageError
> =>
  Effect.gen(function* () {
    const warnungen: PackageWarning[] = [];
    const findCoverFn = opts.deps?.findCoverFn ?? findCover;
    const verschiebe = opts.deps?.verschiebe ?? verschiebeStandard;
    const runFfmpeg =
      opts.deps?.runFfmpeg ?? ((args: string[]) => ffmpegStandard(args));
    const probeSampleRate =
      opts.deps?.probeSampleRate ?? probeSampleRateStandard;
    const rohbau = join(opts.jobDir, "paket");

    // The Cover Art Archive outranks the thumbnail: a real album cover is
    // square and unlettered, a video thumbnail is neither. With an explicit
    // choice from the UI that ranking is already settled - asking the network
    // again would be a second, contradicting decision.
    const wahl = opts.coverWahl;
    const gewaehltFehlt = typeof wahl === "object" && !existsSync(wahl.pfad);
    if (gewaehltFehlt) {
      warnungen.push("coverChosenMissing");
    }
    const gewaehlterPfad =
      typeof wahl === "object" && !gewaehltFehlt ? wahl.pfad : null;

    const roh =
      wahl === undefined
        ? yield* findCoverFn(opts.meta.artist, opts.meta.title)
        : null;
    // An empty body would write a 0-byte cover.jpg and still set #COVER.
    const gefunden = roh !== null && roh.length > 0 ? roh : null;
    const kandidat =
      wahl === undefined ? (opts.medien.coverKandidat ?? null) : null;
    const hatCover =
      gewaehlterPfad !== null || gefunden !== null || kandidat !== null;
    if (!hatCover && wahl === undefined) {
      warnungen.push("coverNotFound");
    }

    const mediendatei = opts.medien.videoPath
      ? "video.mp4"
      : `audio${extname(opts.medien.audioPath) || ".mp3"}`;

    yield* Effect.tryPromise({
      try: async () => {
        await rm(rohbau, { recursive: true, force: true });
        await mkdir(rohbau, { recursive: true });
        await copyFile(
          opts.medien.videoPath ?? opts.medien.audioPath,
          join(rohbau, mediendatei),
        );
        if (gewaehlterPfad) {
          await copyFile(gewaehlterPfad, join(rohbau, "cover.jpg"));
        } else if (gefunden) {
          await writeFile(join(rohbau, "cover.jpg"), gefunden);
        } else if (kandidat) {
          await copyFile(kandidat, join(rohbau, "cover.jpg"));
        }
        for (const artifact of [ORIGINAL_PITCH_FILE, VOCALS_FILE]) {
          const source = join(opts.jobDir, artifact);
          if (existsSync(source))
            await copyFile(source, join(rohbau, artifact));
        }
        // The folder is fresh, so the agreed names cannot be taken: the
        // song's own files are song.txt, video.mp4/audio.*, cover.jpg and
        // the pipeline artifacts.
        const stems = await packStems(
          opts.jobDir,
          rohbau,
          opts.medien.audioPath,
          stemFileNames(opts.meta.artist, opts.meta.title),
          runFfmpeg,
          probeSampleRate,
        );
        if (!stems) warnungen.push("stemsNotCreated");
        const txt = renderSongTxt(opts.songData, {
          artist: opts.meta.artist,
          title: opts.meta.title,
          mp3: mediendatei,
          vocals: stems?.vocals,
          instrumental: stems?.instrumental,
          genre: opts.meta.genre,
          year: opts.meta.year,
          creator: opts.meta.creator,
          cover: hatCover ? "cover.jpg" : undefined,
          video: opts.medien.videoPath ? mediendatei : undefined,
        });
        await writeFile(join(rohbau, "song.txt"), txt, "utf8");
        // The pipeline's doubts, for the correction editor. A confident
        // creation gets no file at all.
        const hints = buildSyncHints(opts.songData);
        if (hints.length > 0) {
          await writeFile(
            join(rohbau, SYNC_HINTS_FILE),
            serializeSyncHints(hints),
            "utf8",
          );
        }
      },
      catch: (e): PackageError => ({
        kind: "TargetNotWritable",
        detail: e instanceof Error ? e.message : String(e),
      }),
    });

    const relPath = songRelativePath(
      opts.meta.artist,
      opts.meta.title,
      opts.layout,
    );
    const ziel = yield* Effect.tryPromise({
      try: async () => {
        const frei = await freierZielpfad(opts.libraryDir, relPath);
        await mkdir(dirname(frei.pfad), { recursive: true });
        return frei;
      },
      catch: (e): PackageError => ({
        kind: "TargetNotWritable",
        detail: e instanceof Error ? e.message : String(e),
      }),
    });

    yield* Effect.tryPromise({
      try: () => verschiebe(rohbau, ziel.pfad),
      catch: (e): PackageError => ({
        kind: "MoveFailed",
        detail: e instanceof Error ? e.message : String(e),
      }),
    });

    return { songDir: ziel.pfad, dirName: ziel.dirName, warnungen };
  });
