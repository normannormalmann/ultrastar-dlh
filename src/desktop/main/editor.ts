// src/desktop/main/editor.ts
// IPC side of the correction editor. Results travel as { ok, error.code }
// rather than thrown errors: ipcMain.handle flattens a rejection into a
// message string, and the renderer needs the code to say it in its language.
import { existsSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, join } from "node:path";
import { Effect, Either } from "effect";
import {
  loadSongForEdit,
  resolveSongFile,
  type SongFileError,
  saveEditedSong,
} from "../../core/edit/songFile.ts";
import type {
  EditorLoadResult,
  EditorSaveRequest,
  EditorSaveResult,
  FixOverlapsResult,
} from "../shared/ipcContract.ts";
import { pathKey, safeSongFile } from "../../core/library/inspect.ts";
import { fixSongOverlaps } from "../../core/library/fixOverlaps.ts";
import {
  ORIGINAL_PITCH_FILE,
  VOCALS_FILE,
  parseOriginalPitch,
} from "../../core/edit/originalVocal.ts";
import { serializeFile } from "../../core/storage/atomicFile.ts";
import { registerMedia } from "./editorMedia.ts";

/**
 * The renderer names the folder. Only folders inside the library are
 * opened, so the editor can not be talked into rewriting some other .txt.
 */
export const insideLibrary = (
  libraryDir: string,
  songDir: unknown,
): songDir is string => {
  if (typeof songDir !== "string" || songDir.trim() === "" || !libraryDir) {
    return false;
  }
  const rel = relative(resolve(libraryDir), resolve(songDir));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

/**
 * insideLibrary on the resolved paths: a junction or symlink inside the
 * library would otherwise lead the editor to a folder anywhere on disk.
 * Valid when the folder lies below one of the given roots, both as written
 * and after realpath (the real folder may lie in another listed root).
 * Callers pass the reachable roots only. Returns the real folder, or null.
 */
export const realSongDir = async (
  roots: readonly string[],
  songDir: unknown,
): Promise<string | null> => {
  if (!roots.some((root) => insideLibrary(root, songDir))) return null;
  const real = (path: string): Promise<string | null> =>
    realpath(path).catch(() => null);
  const [ordner, ...bibliotheken] = await Promise.all([
    real(songDir as string),
    ...roots.map(real),
  ]);
  if (ordner === null || ordner === undefined) return null;
  return bibliotheken.some(
    (bibliothek) => bibliothek !== null && insideLibrary(bibliothek, ordner),
  )
    ? ordner
    : null;
};

/**
 * Folders the editor shows right now, as pathKey of the real folder and of
 * the spelling the renderer used. The USDB update run leaves these alone.
 */
const openFolders: { real: string; asked: string }[] = [];
/** Opens and closes resolve paths asynchronously; this keeps their order. */
let openQueue: Promise<void> = Promise.resolve();

const enqueue = (task: () => Promise<void>): Promise<void> => {
  const run = openQueue.then(task, task);
  openQueue = run.catch(() => {});
  return run;
};

/** editor:load: the folder counts as open until markEditorClosed. */
export const markEditorOpen = (
  roots: readonly string[],
  songDir: unknown,
): Promise<void> =>
  enqueue(async () => {
    const real = await realSongDir(roots, songDir);
    if (real === null) return;
    const entry = { real: pathKey(real), asked: pathKey(songDir as string) };
    if (!openFolders.some((f) => f.real === entry.real && f.asked === entry.asked))
      openFolders.push(entry);
  });

/** editor:close: releases every record of that real folder. */
export const markEditorClosed = (
  roots: readonly string[],
  songDir: unknown,
): Promise<void> =>
  enqueue(async () => {
    const real = await realSongDir(roots, songDir);
    const keys = new Set([
      ...(real === null ? [] : [pathKey(real)]),
      ...(typeof songDir === "string" && songDir !== "" ? [pathKey(songDir)] : []),
    ]);
    for (let i = openFolders.length - 1; i >= 0; i--) {
      const f = openFolders[i] as (typeof openFolders)[number];
      if (keys.has(f.real) || keys.has(f.asked)) openFolders.splice(i, 1);
    }
  });

/** True while the editor shows this folder (either spelling). */
export const isEditorOpen = (dir: string): boolean => {
  const key = pathKey(dir);
  return openFolders.some((f) => f.real === key || f.asked === key);
};

/**
 * A fresh renderer has no editor open. Queued like open and close, so an
 * open the old page sent just before the reload cannot outlive the clear.
 */
export const clearEditorOpen = (): Promise<void> =>
  enqueue(async () => {
    openFolders.length = 0;
  });

/**
 * The song file of a real song folder, whatever it is called (issue #56):
 * its name, or the error the editor shows. Missing, empty or a link out of
 * the folder is notFound.
 */
export const songFileFor = async (
  ordner: string,
): Promise<{ name: string } | { error: SongFileError }> => {
  const found = await resolveSongFile(ordner);
  if (found.kind === "ambiguous") return { error: { code: "ambiguous" } };
  if (found.kind === "none" || !(await safeSongFile(ordner, found.name)))
    return { error: { code: "notFound" } };
  return { name: found.name };
};

export const loadForEditor = async (
  roots: readonly string[],
  songDir: unknown,
): Promise<EditorLoadResult> => {
  const ordner = await realSongDir(roots, songDir);
  if (ordner === null) {
    return { ok: false, error: { code: "outsideLibrary" } };
  }
  const datei = await songFileFor(ordner);
  if ("error" in datei) return { ok: false, error: datei.error };
  const ergebnis = await Effect.runPromise(
    Effect.either(loadSongForEdit(ordner, existsSync, datei.name)),
  );
  if (Either.isLeft(ergebnis)) return { ok: false, error: ergebnis.left };
  const { song, revision, audioPath, converted } = ergebnis.right;
  const safeAudio = audioPath
    ? await safeSongFile(ordner, relative(ordner, audioPath))
    : null;
  const trace = await safeSongFile(ordner, ORIGINAL_PITCH_FILE);
  const originalPitch =
    trace && (await stat(trace)).size < 32_000_000
      ? await readFile(trace, "utf8")
          .then((text) => parseOriginalPitch(JSON.parse(text)))
          .catch(() => null)
      : null;
  const vocals = await safeSongFile(
    ordner,
    originalPitch?.vocalFile ?? VOCALS_FILE,
  );
  return {
    originalPitch,
    vocalUrl: vocals ? registerMedia(vocals) : null,
    ok: true,
    song,
    revision,
    converted,
    mediaUrl: safeAudio === null ? null : registerMedia(safeAudio),
  };
};

export const saveFromEditor = async (
  roots: readonly string[],
  req: EditorSaveRequest,
): Promise<EditorSaveResult> => {
  const ordner = await realSongDir(roots, req?.songDir);
  if (ordner === null || typeof req.revision !== "string") {
    return { ok: false, error: { code: "outsideLibrary" } };
  }
  const datei = await songFileFor(ordner);
  if ("error" in datei) return { ok: false, error: datei.error };
  const ergebnis = await serializeFile(join(ordner, datei.name), () =>
    Effect.runPromise(
      Effect.either(saveEditedSong(ordner, req.song, req.revision, datei.name)),
    ),
  );
  return Either.isLeft(ergebnis)
    ? { ok: false, error: ergebnis.left }
    : { ok: true, revision: ergebnis.right.revision };
};

/**
 * The library hint list's bulk repair. Every folder goes through the same
 * checks as an editor save; one that fails is counted, never thrown.
 */
export const fixOverlapsInLibrary = async (
  roots: readonly string[],
  songDirs: unknown,
): Promise<FixOverlapsResult> => {
  const result: FixOverlapsResult = { songs: 0, notes: 0, failed: 0, fixed: [] };
  if (!Array.isArray(songDirs)) return result;
  for (const songDir of songDirs) {
    const ordner = await realSongDir(roots, songDir);
    const datei = ordner === null ? null : await songFileFor(ordner);
    if (ordner === null || datei === null || "error" in datei) {
      result.failed += 1;
      continue;
    }
    const ergebnis = await serializeFile(join(ordner, datei.name), () =>
      Effect.runPromise(Effect.either(fixSongOverlaps(ordner, datei.name))),
    );
    if (Either.isLeft(ergebnis)) result.failed += 1;
    else if (ergebnis.right.notes > 0) {
      result.fixed.push(songDir);
      result.songs += 1;
      result.notes += ergebnis.right.notes;
    }
  }
  return result;
};
