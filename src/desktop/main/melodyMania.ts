import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { app } from "electron";
import {
  enableMod,
  installMod,
  melodyManiaDataDir,
  type ModStatus,
  modStatus,
} from "../../core/melodyMania/modInstall.ts";
import { CodedError } from "../shared/appErrors.ts";

/** Folder with one subfolder per mod: an extraResource when packaged, the repo in dev. */
const bundledModRoot = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "melody-mania-mod")
    : join(app.getAppPath(), "melody-mania-mod");

const dataDir = (): string | null =>
  melodyManiaDataDir(process.platform, homedir());

export type ProbeResult = { code: number; stdout: string } | null;
export type Probe = (file: string, args: string[]) => Promise<ProbeResult>;

/** Runs a command; null when it could not be started at all. */
const probe: Probe = (file, args) =>
  new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (error, stdout) => {
      if (!error) return resolve({ code: 0, stdout });
      const code = (error as { code?: unknown }).code;
      resolve(typeof code === "number" ? { code, stdout } : null);
    });
  });

/**
 * Whether the game is running. A probe that fails counts as running: the
 * app then leaves the game's settings alone and shows the manual hint,
 * instead of editing a file the running game overwrites on exit.
 */
export const isMelodyManiaRunning = async (
  platform: NodeJS.Platform = process.platform,
  run: Probe = probe,
): Promise<boolean> => {
  if (platform === "win32") {
    const out = await run("tasklist", [
      "/FI",
      "IMAGENAME eq Melody Mania.exe",
      "/NH",
    ]);
    return out === null || out.code !== 0 || out.stdout.includes("Melody Mania.exe");
  }
  if (platform === "linux") {
    // pgrep exits 1 when nothing matches.
    const out = await run("pgrep", ["-f", "Melody Mania"]);
    return out === null || out.code !== 1;
  }
  return false;
};

export type InstallDeps = {
  dataDir: string | null;
  bundledDir: string;
  isRunning: () => Promise<boolean>;
};

/**
 * Copies the mods and, while the game is closed, enables them in the game's
 * settings. A running game would overwrite Settings.json on exit, so then the
 * user enables them in the game instead.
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
  return Effect.runPromise(modStatus(dir, bundledModRoot()));
};

export const melodyManiaInstallMod = () =>
  installModForApp({
    dataDir: dataDir(),
    bundledDir: bundledModRoot(),
    isRunning: () => isMelodyManiaRunning(),
  });
