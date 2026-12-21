import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { app } from "electron";
import {
  enableMod,
  installMod,
  MOD_NAME,
  melodyManiaDataDir,
  type ModStatus,
  modStatus,
} from "../../core/melodyMania/modInstall.ts";
import { CodedError } from "../shared/appErrors.ts";

/** Packaged builds carry the mod as an extraResource; dev uses the repo. */
const bundledModDir = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "melody-mania-mod", MOD_NAME)
    : join(app.getAppPath(), "melody-mania-mod", MOD_NAME);

const dataDir = (): string | null =>
  melodyManiaDataDir(process.platform, homedir());

const run = (file: string, args: string[]): Promise<string | null> =>
  new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (error, stdout) =>
      resolve(error ? null : stdout),
    );
  });

/** Whether the game is running; false when that cannot be determined. */
export const isMelodyManiaRunning = async (): Promise<boolean> => {
  if (process.platform === "win32") {
    const out = await run("tasklist", [
      "/FI",
      "IMAGENAME eq Melody Mania.exe",
      "/NH",
    ]);
    return out?.includes("Melody Mania.exe") ?? false;
  }
  if (process.platform === "linux") {
    return (await run("pgrep", ["-f", "Melody Mania"])) !== null;
  }
  return false;
};

export type InstallDeps = {
  dataDir: string | null;
  bundledDir: string;
  isRunning: () => Promise<boolean>;
};

/**
 * Copies the mod and, while the game is closed, enables it in the game's
 * settings. A running game would overwrite Settings.json on exit, so then the
 * user enables it in the game instead.
 */
export const installModForApp = async (
  deps: InstallDeps,
): Promise<{ enabled: boolean; gameRunning: boolean }> => {
  const { dataDir: dir, bundledDir } = deps;
  if (dir === null) throw new CodedError("melodyManiaMissing");
  const status = await Effect.runPromise(modStatus(dir, bundledDir));
  if (status.state === "gameMissing") throw new CodedError("melodyManiaMissing");
  await Effect.runPromise(installMod(dir, bundledDir));
  if (await deps.isRunning()) return { enabled: status.enabled, gameRunning: true };
  return { enabled: await Effect.runPromise(enableMod(dir)), gameRunning: false };
};

export const melodyManiaStatus = async (): Promise<ModStatus> => {
  const dir = dataDir();
  if (dir === null) return { state: "gameMissing", enabled: false };
  return Effect.runPromise(modStatus(dir, bundledModDir()));
};

export const melodyManiaInstallMod = () =>
  installModForApp({
    dataDir: dataDir(),
    bundledDir: bundledModDir(),
    isRunning: isMelodyManiaRunning,
  });
