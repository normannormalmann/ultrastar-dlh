import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { sanitizeForPath } from "../download/naming.ts";
import { decodeSongBytes } from "../edit/songFile.ts";
import { atomicWrite } from "../storage/atomicFile.ts";
import { type ScannedSong, scanUltraStarSongs } from "./songScan.ts";
import { stemState, withStemHeaders } from "./stemHeaders.ts";

/**
 * Why a txt did not get stems. Reasons: a separator error `kind`
 * (`audio_unreadable`, `device_error`, `env_missing`, `pipeline_failed`, or
 * whatever kind the separator reports), `pipeline_failed` for errors without
 * a kind, `encoding` (headers not representable in the txt's encoding),
 * `unreadable` / `writeFailed` (txt I/O), and the scan skips `noAudioHeader`
 * / `audioMissing`.
 */
export type StemFailure = { file: string; reason: string };

/**
 * Progress of one run, persisted after every group. `done` and `failed` hold
 * txt paths handled by this run only: whether a txt still needs stems is
 * always derived from the files (stemState), never from `done`. A txt in
 * `failed` is not retried when the same run resumes; a fresh run (state
 * null) tries it again, so failures are not permanent.
 */
export type StemRunState = { root: string; done: string[]; failed: StemFailure[] };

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
};

export type StemPlan = {
  groups: StemGroup[];
  /** Songs whose txt already references an existing stem file. */
  alreadyDone: number;
  /** State to run with: the given one (if it belongs to root) plus scan skips. */
  state: StemRunState;
};

const MB = 1024 * 1024;

/** Disk space estimate for the two OGG stems: 10 MiB per song. */
export const estimateBytes = (songs: number): number => songs * 10 * MB;

const win32 = process.platform === "win32";
const pathKey = (path: string): string => (win32 ? path.toLowerCase() : path);

const addFailure = (state: StemRunState, file: string, reason: string) => {
  state.failed = state.failed.filter((f) => f.file !== file);
  state.failed.push({ file, reason });
};

const addDone = (state: StemRunState, file: string) => {
  state.failed = state.failed.filter((f) => f.file !== file);
  if (!state.done.includes(file)) state.done.push(file);
};

/**
 * Scans the library and groups every open song by (folder, audio file).
 * Songs whose txt already has a working stem header count as alreadyDone and
 * are never touched; txts already in state.failed are left out (resume).
 * Scan skips (noAudioHeader / audioMissing) are added to state.failed, so
 * the caller's report lists them.
 */
export const planStemRun = (
  root: string,
  state: StemRunState | null,
): Effect.Effect<StemPlan, never> =>
  Effect.gen(function* () {
    const { songs, skipped } = yield* scanUltraStarSongs(root);
    const next: StemRunState =
      state && state.root === root
        ? { root, done: [...state.done], failed: [...state.failed] }
        : { root, done: [], failed: [] };
    for (const skip of skipped) addFailure(next, skip.file, skip.reason);
    const failed = new Set(next.failed.map((f) => f.file));

    const groups = new Map<string, StemGroup>();
    let alreadyDone = 0;
    for (const song of songs) {
      const bytes = yield* Effect.promise(() =>
        readFile(song.file).catch(() => null),
      );
      if (!bytes) {
        addFailure(next, song.file, "unreadable");
        continue;
      }
      if ((yield* Effect.promise(() => stemState(bytes, song.songDir))) === "done") {
        alreadyDone++;
        continue;
      }
      if (failed.has(song.file)) continue;
      const key = `${pathKey(song.songDir)}\0${pathKey(song.audioPath)}`;
      const group = groups.get(key);
      if (group) group.songs.push(song);
      else
        groups.set(key, {
          audioPath: song.audioPath,
          songDir: song.songDir,
          songs: [song],
        });
    }
    return { groups: [...groups.values()], alreadyDone, state: next };
  });

const HEADER = /^#\s*(VOCALS|INSTRUMENTAL)\s*:(.*)$/i;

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
 * is adopted instead of separating again.
 */
const pickNames = async (
  group: StemGroup,
): Promise<{ vocals: string; instrumental: string; adopt: boolean }> => {
  const first = group.songs[0] as ScannedSong;
  const base = sanitizeForPath(`${first.artist} - ${first.title}`);
  const refs = await referencedFiles(group.songDir);
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : ` (${n})`;
    const vocals = `${base}${suffix} [Vocals].ogg`;
    const instrumental = `${base}${suffix} [Instrumental].ogg`;
    const paths = [vocals, instrumental].map((f) => join(group.songDir, f));
    const [v, i] = await Promise.all(paths.map(entryAt));
    if (v === "free" && i === "free") return { vocals, instrumental, adopt: false };
    const unreferenced = paths.every((p) => !refs.has(pathKey(resolve(p))));
    if (v === "file" && i === "file" && unreferenced)
      return { vocals, instrumental, adopt: true };
  }
};

const errorKind = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "kind" in error &&
  typeof error.kind === "string" &&
  error.kind
    ? error.kind
    : "pipeline_failed";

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
    root: opts.state.root,
    done: [...opts.state.done],
    failed: [...opts.state.failed],
  };
  const onProgress = opts.onProgress ?? (() => {});
  for (const [index, group] of opts.groups.entries()) {
    if (opts.signal.aborted) break;
    opts.onSong(index, opts.groups.length, group.songs[0] as ScannedSong);
    await runGroup(group, state, opts.separate, onProgress);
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
  separate: StemSeparator,
  onProgress: (stage: string, percent: number) => void,
): Promise<void> => {
  const open = await openSongs(group.songs);
  if (open.length === 0) return;
  let names: { vocals: string; instrumental: string };
  try {
    const picked = await pickNames(group);
    if (!picked.adopt)
      await separate(
        {
          audioPath: group.audioPath,
          outDir: group.songDir,
          vocalsName: picked.vocals,
          instrumentalName: picked.instrumental,
        },
        onProgress,
      );
    names = picked;
  } catch (error) {
    const reason = errorKind(error);
    for (const song of open) addFailure(state, song.file, reason);
    return;
  }
  for (const song of open) {
    const bytes = await readFile(song.file).catch(() => null);
    if (!bytes) {
      addFailure(state, song.file, "unreadable");
      continue;
    }
    // Something else may have set working stems meanwhile: leave it alone.
    if ((await stemState(bytes, song.songDir)) === "done") continue;
    const result = withStemHeaders(bytes, names);
    if (!result.ok) {
      addFailure(state, song.file, result.reason);
      continue;
    }
    try {
      await atomicWrite(song.file, result.bytes);
      addDone(state, song.file);
    } catch {
      addFailure(state, song.file, "writeFailed");
    }
  }
};
