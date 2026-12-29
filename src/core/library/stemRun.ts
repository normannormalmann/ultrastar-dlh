import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { songLockPath } from "../storage/fsUtil.ts";
import { safeSongFile } from "./inspect.ts";
import {
  type ScannedSong,
  type ScanProgress,
  scanUltraStarSongs,
} from "./songScan.ts";
import {
  type StemFiles,
  stemFileNames,
  stemState,
  withStemHeaders,
} from "./stemHeaders.ts";

/** Error kinds a separator may report; anything else is `pipeline_failed`. */
const SEPARATOR_REASONS = [
  "audio_unreadable",
  "device_error",
  "env_missing",
  "pipeline_failed",
] as const;

/**
 * Every reason a txt can fail with: the separator kinds above, `unreadable` /
 * `writeFailed` (txt I/O) and the scan skips `noAudioHeader` /
 * `audioMissing`.
 */
export const STEM_FAILURE_REASONS = [
  ...SEPARATOR_REASONS,
  "unreadable",
  "writeFailed",
  "noAudioHeader",
  "audioMissing",
] as const;

export type StemFailureReason = (typeof STEM_FAILURE_REASONS)[number];

export const isStemFailureReason = (v: unknown): v is StemFailureReason =>
  (STEM_FAILURE_REASONS as readonly unknown[]).includes(v);

/** Why a txt did not get stems. */
export type StemFailure = { file: string; reason: StemFailureReason };

/**
 * Progress of one run, persisted after every group. `done` and `failed` hold
 * txt paths handled by this run only: whether a txt still needs stems is
 * always derived from the files (stemState), never from `done`. A txt in
 * `failed` is not retried when the same run resumes; a fresh run (state
 * null) tries it again, so failures are not permanent.
 */
export type StemRunState = {
  /** The library roots the run scanned; it resumes only with the same list. */
  roots: string[];
  done: string[];
  failed: StemFailure[];
};

const stringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/**
 * A stored run state, or null when it is not one. A state written before
 * the multi-root library has `root: string`: it is read as `roots: [root]`.
 */
export const readStemRunState = (value: unknown): StemRunState | null => {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const roots = stringList(v.roots)
    ? v.roots
    : typeof v.root === "string"
      ? [v.root]
      : null;
  if (
    roots === null ||
    !stringList(v.done) ||
    !Array.isArray(v.failed) ||
    !v.failed.every(
      (f) =>
        typeof f === "object" &&
        f !== null &&
        typeof (f as Record<string, unknown>).file === "string" &&
        isStemFailureReason((f as Record<string, unknown>).reason),
    )
  )
    return null;
  return { roots, done: v.done, failed: v.failed as StemFailure[] };
};

export type StemSeparator = (
  job: {
    audioPath: string;
    outDir: string;
    vocalsName: string;
    instrumentalName: string;
  },
  onProgress: (stage: string, percent: number) => void,
) => Promise<void>;

/** Songs of one folder sharing one audio file: separated once, outDir = songDir. */
export type StemGroup = {
  audioPath: string;
  songDir: string;
  songs: ScannedSong[];
  /**
   * Header values of "done" txts in the same folder with the same audio
   * that set both stems: reused (after re-checking the files) instead of
   * separating again.
   */
  existing?: StemFiles[];
};

export type StemPlan = {
  groups: StemGroup[];
  /** Songs whose txt already references an existing stem file. */
  alreadyDone: number;
  /** State to run with: the given one (if it has the same roots) plus scan skips. */
  state: StemRunState;
};

const MB = 1024 * 1024;

/** Disk space estimate for the two OGG stems at the highest Vorbis quality: 25 MiB per song. */
/** The library scan, then one stem check per song found. */
export type StemPlanProgress =
  | ScanProgress
  | { phase: "checking"; done: number; total: number };

export const estimateBytes = (songs: number): number => songs * 25 * MB;

const win32 = process.platform === "win32";
const pathKey = (path: string): string => (win32 ? path.toLowerCase() : path);

const addFailure = (
  state: StemRunState,
  file: string,
  reason: StemFailureReason,
) => {
  state.failed = state.failed.filter((f) => f.file !== file);
  state.failed.push({ file, reason });
};

const addDone = (state: StemRunState, file: string) => {
  state.failed = state.failed.filter((f) => f.file !== file);
  if (!state.done.includes(file)) state.done.push(file);
};

/** The same roots, in any order (pathKey: case-insensitive on Windows). */
const sameRoots = (a: readonly string[], b: readonly string[]): boolean => {
  const keys = (list: readonly string[]) =>
    list.map((root) => pathKey(resolve(root))).sort().join("\0");
  return keys(a) === keys(b);
};

/**
 * Scans the library and groups every open song by (folder, audio file).
 * Songs whose txt already has a working stem header count as alreadyDone and
 * are never touched; txts already in state.failed are left out (resume).
 * Scan skips (noAudioHeader / audioMissing) are added to state.failed, so
 * the caller's report lists them.
 */
export const planStemRun = (
  roots: readonly string[],
  state: StemRunState | null,
  onProgress?: (progress: StemPlanProgress) => void,
): Effect.Effect<StemPlan, never> =>
  Effect.gen(function* () {
    const { songs, skipped } = yield* scanUltraStarSongs(roots, onProgress);
    const next: StemRunState =
      state && sameRoots(state.roots, roots)
        ? { roots: [...roots], done: [...state.done], failed: [...state.failed] }
        : { roots: [...roots], done: [], failed: [] };
    for (const skip of skipped) addFailure(next, skip.file, skip.reason);
    const failed = new Set(next.failed.map((f) => f.file));

    const groups = new Map<string, StemGroup>();
    const existing = new Map<string, StemFiles[]>();
    let alreadyDone = 0;
    let checked = 0;
    for (const song of songs) {
      onProgress?.({ phase: "checking", done: checked++, total: songs.length });
      const bytes = yield* Effect.promise(() =>
        readFile(song.file).catch(() => null),
      );
      if (!bytes) {
        addFailure(next, song.file, "unreadable");
        continue;
      }
      const key = `${pathKey(song.songDir)}\0${pathKey(song.audioPath)}`;
      if ((yield* Effect.promise(() => stemState(bytes, song.songDir))) === "done") {
        alreadyDone++;
        const files = stemHeaderValues(bytes);
        if (files) existing.set(key, [...(existing.get(key) ?? []), files]);
        continue;
      }
      if (failed.has(song.file)) continue;
      const group = groups.get(key);
      if (group) group.songs.push(song);
      else
        groups.set(key, {
          audioPath: song.audioPath,
          songDir: song.songDir,
          songs: [song],
        });
    }
    onProgress?.({ phase: "checking", done: checked, total: songs.length });
    for (const [key, group] of groups) {
      const files = existing.get(key);
      if (files) group.existing = files;
    }
    return { groups: [...groups.values()], alreadyDone, state: next };
  });

const HEADER = /^#\s*(VOCALS|INSTRUMENTAL)\s*:(.*)$/i;

/** Both stem header values of a txt's header block, or null if one is missing. */
const stemHeaderValues = (bytes: Uint8Array): StemFiles | null => {
  let vocals = "";
  let instrumental = "";
  for (const line of decodeSongBytes(bytes).text.split(/\r?\n/)) {
    if (!line.startsWith("#")) {
      if (line.trim()) break;
      continue;
    }
    const match = HEADER.exec(line);
    const value = match?.[2]?.trim();
    if (!match || !value) continue;
    if (match[1]?.toUpperCase() === "VOCALS") vocals ||= value;
    else instrumental ||= value;
  }
  return vocals && instrumental ? { vocals, instrumental } : null;
};

/** The first recorded sibling pair whose two files both still exist. */
const reusableStems = async (group: StemGroup): Promise<StemFiles | null> => {
  for (const files of group.existing ?? []) {
    const [v, i] = await Promise.all([
      safeSongFile(group.songDir, files.vocals),
      safeSongFile(group.songDir, files.instrumental),
    ]);
    if (v && i) return files;
  }
  return null;
};

/** Paths (pathKey'd) named by a #VOCALS/#INSTRUMENTAL line of any txt in dir. */
const referencedFiles = async (dir: string): Promise<Set<string>> => {
  const refs = new Set<string>();
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".txt")) continue;
    let text: string;
    try {
      text = decodeSongBytes(await readFile(join(dir, entry.name))).text;
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const value = HEADER.exec(line)?.[2]?.trim();
      if (value) refs.add(pathKey(resolve(dir, value)));
    }
  }
  return refs;
};

type Entry = "free" | "file" | "other";
const entryAt = async (path: string): Promise<Entry> => {
  try {
    const info = await stat(path);
    return info.isFile() && info.size > 0 ? "file" : "other";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "free" : "other";
  }
};

/**
 * Picks the stem names for a group: "<Artist> - <Title> [Vocals].ogg" (as
 * sanitized folder names are built), with " (2)", " (3)" … on both names
 * together while either is taken. A pair that exists completely and is
 * referenced by no txt in the folder is an orphan from an interrupted run and
 * is adopted instead of separating again — unless this run produced it
 * (`produced`, pathKey'd): then it holds another audio's stems whose txt
 * writes failed, and adopting it would give a txt the wrong stems.
 */
const pickNames = async (
  group: StemGroup,
  produced: ReadonlySet<string>,
): Promise<{ vocals: string; instrumental: string; adopt: boolean }> => {
  const first = group.songs[0] as ScannedSong;
  const refs = await referencedFiles(group.songDir);
  for (let n = 1; ; n++) {
    const { vocals, instrumental } = stemFileNames(first.artist, first.title, n);
    const paths = [vocals, instrumental].map((f) => join(group.songDir, f));
    const [v, i] = await Promise.all(paths.map(entryAt));
    if (v === "free" && i === "free") return { vocals, instrumental, adopt: false };
    const unreferenced = paths.every((p) => {
      const key = pathKey(resolve(p));
      return !refs.has(key) && !produced.has(key);
    });
    if (v === "file" && i === "file" && unreferenced)
      return { vocals, instrumental, adopt: true };
  }
};

const errorKind = (error: unknown): StemFailureReason => {
  const kind =
    typeof error === "object" && error !== null && "kind" in error
      ? error.kind
      : undefined;
  return (SEPARATOR_REASONS as readonly unknown[]).includes(kind)
    ? (kind as StemFailureReason)
    : "pipeline_failed";
};

/**
 * Processes the groups in order: separate once (or adopt orphans), then
 * write the headers into every still-open txt of the group. Stems are always
 * complete before a txt is written. State is saved after every group; an
 * abort takes effect before the next group. onSong gets the 0-based group
 * index, the group count and the group's first song.
 */
export const runStemGroups = async (opts: {
  groups: StemGroup[];
  state: StemRunState;
  separate: StemSeparator;
  saveState: (s: StemRunState) => Promise<void>;
  signal: AbortSignal;
  onSong: (index: number, total: number, song: ScannedSong) => void;
  onProgress?: (stage: string, percent: number) => void;
}): Promise<StemRunState> => {
  const state: StemRunState = {
    roots: [...opts.state.roots],
    done: [...opts.state.done],
    failed: [...opts.state.failed],
  };
  const onProgress = opts.onProgress ?? (() => {});
  const produced = new Set<string>();
  for (const [index, group] of opts.groups.entries()) {
    if (opts.signal.aborted) break;
    opts.onSong(index, opts.groups.length, group.songs[0] as ScannedSong);
    await runGroup(group, state, {
      separate: opts.separate,
      onProgress,
      signal: opts.signal,
      produced,
    });
    await opts.saveState(state);
  }
  return state;
};

/** The txts of a group that still need headers, read fresh from disk. */
const openSongs = async (songs: ScannedSong[]): Promise<ScannedSong[]> => {
  const open: ScannedSong[] = [];
  for (const song of songs) {
    const bytes = await readFile(song.file).catch(() => null);
    if (bytes && (await stemState(bytes, song.songDir)) === "done") continue;
    open.push(song);
  }
  return open;
};

const runGroup = async (
  group: StemGroup,
  state: StemRunState,
  ctx: {
    separate: StemSeparator;
    onProgress: (stage: string, percent: number) => void;
    signal: AbortSignal;
    produced: Set<string>;
  },
): Promise<void> => {
  const open = await openSongs(group.songs);
  if (open.length === 0) return;
  let names: StemFiles;
  try {
    // Stems a sibling txt already uses for this audio: just reference them.
    const reused = await reusableStems(group);
    if (reused) names = reused;
    else {
      const picked = await pickNames(group, ctx.produced);
      if (!picked.adopt)
        await ctx.separate(
          {
            audioPath: group.audioPath,
            outDir: group.songDir,
            vocalsName: picked.vocals,
            instrumentalName: picked.instrumental,
          },
          ctx.onProgress,
        );
      names = picked;
      for (const name of [picked.vocals, picked.instrumental])
        ctx.produced.add(pathKey(resolve(group.songDir, name)));
    }
  } catch (error) {
    // A cancel kills the worker mid-separation: not a failure of the song,
    // so the txts stay open and the resumed run handles them.
    if (ctx.signal.aborted) return;
    const reason = errorKind(error);
    for (const song of open) addFailure(state, song.file, reason);
    return;
  }
  for (const song of open) {
    // Read, check and write as one step: a USDB apply or an editor save of
    // the same txt goes through serializeFile too, keyed on the real folder
    // (songLockPath), so a linked library path still shares their lock.
    await serializeFile(await songLockPath(song.file), async () => {
      const bytes = await readFile(song.file).catch(() => null);
      if (!bytes) {
        addFailure(state, song.file, "unreadable");
        return;
      }
      // Something else may have set working stems meanwhile: leave it alone.
      if ((await stemState(bytes, song.songDir)) === "done") return;
      try {
        await atomicWrite(song.file, withStemHeaders(bytes, names));
        addDone(state, song.file);
      } catch {
        addFailure(state, song.file, "writeFailed");
      }
    });
  }
};
