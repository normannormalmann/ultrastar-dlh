// src/desktop/main/editor.ts
// IPC side of the correction editor. Results travel as { ok, error.code }
// rather than thrown errors: ipcMain.handle flattens a rejection into a
// message string, and the renderer needs the code to say it in its language.
import { existsSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, join } from "node:path";
import { Effect, Either } from "effect";
import { loadSongForEdit, saveEditedSong } from "../../core/edit/songFile.ts";
import type {
  EditorLoadResult,
  EditorSaveRequest,
  EditorSaveResult,
  FixOverlapsResult,
} from "../shared/ipcContract.ts";
import { safeSongFile } from "../../core/library/inspect.ts";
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

export const loadForEditor = async (
  roots: readonly string[],
  songDir: unknown,
): Promise<EditorLoadResult> => {
  const ordner = await realSongDir(roots, songDir);
  if (ordner === null) {
    return { ok: false, error: { code: "outsideLibrary" } };
  }
  if (!(await safeSongFile(ordner, "song.txt")))
    return { ok: false, error: { code: "notFound" } };
  const ergebnis = await Effect.runPromise(
    Effect.either(loadSongForEdit(ordner, existsSync)),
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
  if (!(await safeSongFile(ordner, "song.txt")))
    return { ok: false, error: { code: "notFound" } };
  const ergebnis = await serializeFile(join(ordner, "song.txt"), () =>
    Effect.runPromise(
      Effect.either(saveEditedSong(ordner, req.song, req.revision)),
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
    if (ordner === null || !(await safeSongFile(ordner, "song.txt"))) {
      result.failed += 1;
      continue;
    }
    const ergebnis = await serializeFile(join(ordner, "song.txt"), () =>
      Effect.runPromise(Effect.either(fixSongOverlaps(ordner))),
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
