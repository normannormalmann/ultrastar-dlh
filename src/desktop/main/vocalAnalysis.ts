import { existsSync } from "node:fs";
import { relative } from "node:path";
import { Effect } from "effect";
import { analyzeOriginalVocal } from "../../core/create/vocalAnalysis.ts";
import {
  envPythonBin,
  sidecarFingerprint,
} from "../../core/create/environment.ts";
import { loadSongForEdit } from "../../core/edit/songFile.ts";
import { safeSongFile } from "../../core/library/inspect.ts";
import { realSongDir, loadForEditor, songFileFor } from "./editor.ts";
import {
  creationWorkDir,
  environmentStatusForApp,
  managedEnvDir,
  sidecarDir,
} from "./environment.ts";
import { broadcast } from "./state.ts";
import { withGpu } from "./gpuLock.ts";
import { CodedError } from "../shared/appErrors.ts";

let active: {
  folder: string;
  controller: AbortController;
  done: Promise<unknown>;
} | null = null;
export const vocalAnalysisRunning = () => active !== null;
export const cancelVocalAnalysis = (folder?: string) => {
  if (!folder || active?.folder === folder) active?.controller.abort();
};
export const shutdownVocalAnalysis = async () => {
  cancelVocalAnalysis();
  await active?.done.catch(() => {});
};

export const analyzeForEditor = (
  roots: readonly string[],
  folder: string,
  midiOffset: 48 | 60,
  prepare: () => Promise<void>,
) => {
  if (active) throw new CodedError("vocalAnalysisRunning");
  const controller = new AbortController();
  const done = (async () => {
    try {
      await prepare();
      const real = await realSongDir(roots, folder);
      const datei = real ? await songFileFor(real) : null;
      if (!real || !datei || "error" in datei)
        throw new CodedError("folderOutsideLibrary");
      if ((await environmentStatusForApp()).state !== "ready")
        throw new CodedError("aiEnvNotReady");
      const song = await Effect.runPromise(
        loadSongForEdit(real, existsSync, datei.name),
      );
      const audio = song.audioPath
        ? await safeSongFile(real, relative(real, song.audioPath))
        : null;
      if (!audio) throw new CodedError("analysisNoAudio");
      const analysisVersion = await sidecarFingerprint(sidecarDir());
      // Waits behind a stem separation or a creation job instead of
      // loading a second set of models into the same VRAM. No yield hook:
      // the analysis is a one-shot process that frees its VRAM on exit.
      // A cancel while waiting leaves the lock queue at once.
      await withGpu(
        "vocalAnalysis",
        async () => {
          if (controller.signal.aborted)
            throw new CodedError("analysisCancelled");
          await Effect.runPromise(
            analyzeOriginalVocal({
              songDir: real,
              audioPath: audio,
              midiOffset,
              python: envPythonBin(managedEnvDir()),
              workDir: creationWorkDir(),
              analysisVersion,
              signal: controller.signal,
              onProgress: (stage, percent) =>
                broadcast("event:vocalAnalysis", {
                  songDir: folder,
                  stage,
                  percent,
                }),
            }),
          );
        },
        controller.signal,
      ).catch((error: unknown) => {
        // The lock rejects a dropped waiter with kind Cancelled; the
        // renderer knows the coded error.
        if (controller.signal.aborted && !(error instanceof CodedError))
          throw new CodedError("analysisCancelled");
        throw error;
      });
      return await loadForEditor(roots, folder);
    } finally {
      active = null;
      broadcast("event:vocalAnalysis", null);
    }
  })();
  active = { folder, controller, done };
  return done;
};
