import type { MelodyManiaInstallResult } from "../shared/ipcContract.ts";

/**
 * Which hint follows an install: "done" only when the mod is really enabled,
 * "manual" when the settings file could not be edited (no EnabledMods key,
 * failed write), "gameRunning" when the game was open and left alone.
 */
export const installHint = (
  result: MelodyManiaInstallResult,
): "done" | "manual" | "gameRunning" => {
  if (result.gameRunning) return "gameRunning";
  return result.enabled ? "done" : "manual";
};
