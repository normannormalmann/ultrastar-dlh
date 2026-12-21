import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { atomicWrite } from "../storage/atomicFile.ts";

/** Folder name of the mod; Melody Mania lists enabled mods by this name. */
export const MOD_NAME = "VocalsHotkeys";

const SETTINGS_FILE = "Settings.json";
const BACKUP_FILE = "Settings.json.bak-dlh";

/** Unity's persistentDataPath for Melody Mania, or null on unsupported platforms. */
export const melodyManiaDataDir = (
  platform: NodeJS.Platform,
  home: string,
): string | null => {
  if (platform === "win32") {
    return join(home, "AppData", "LocalLow", "melodymania", "Melody Mania");
  }
  if (platform === "linux") {
    return join(home, ".config", "unity3d", "melodymania", "Melody Mania");
  }
  return null;
};

export type ModStatus = {
  state: "gameMissing" | "notInstalled" | "outdated" | "installed";
  enabled: boolean;
};

const ENABLED_MODS = /("EnabledMods"\s*:\s*\[)([^\]]*)(\])/;

/**
 * Adds `name` to the EnabledMods array as a minimal text edit, so every other
 * byte of the game's settings file stays as the game wrote it. Returns null
 * when the file has no EnabledMods array to edit.
 */
export const withModEnabled = (
  settingsJson: string,
  name: string,
): string | null => {
  const match = ENABLED_MODS.exec(settingsJson);
  if (!match) return null;
  const [whole, open, body, close] = match as unknown as [string, string, string, string];
  if (body.includes(`"${name}"`)) return settingsJson;

  let nextBody: string;
  if (body.trim() === "") {
    nextBody = `"${name}"`;
  } else {
    // Keep the existing layout: a multi-line array gets a new line with the
    // indentation of its last entry, a single-line array ", name".
    const lastEntry = /(\r?\n)([ \t]*)"[^"]*"(\s*)$/.exec(body);
    if (lastEntry) {
      const [, newline, indent] = lastEntry as unknown as [string, string, string];
      const trailing = body.slice(body.trimEnd().length);
      nextBody = `${body.trimEnd()},${newline}${indent}"${name}"${trailing}`;
    } else {
      nextBody = `${body.trimEnd()}, "${name}"${body.slice(body.trimEnd().length)}`;
    }
  }
  const index = match.index;
  return (
    settingsJson.slice(0, index) +
    open +
    nextBody +
    close +
    settingsJson.slice(index + whole.length)
  );
};

const readText = (path: string) =>
  Effect.tryPromise(() => readFile(path, "utf8")).pipe(
    Effect.option,
    Effect.map((text) => (text._tag === "Some" ? text.value : null)),
  );

const modVersion = (modDir: string) =>
  readText(join(modDir, "modinfo.yml")).pipe(
    Effect.map((text) => (text ? (/^version:\s*(\S+)/m.exec(text)?.[1] ?? null) : null)),
  );

const isEnabled = (dataDir: string) =>
  readText(join(dataDir, SETTINGS_FILE)).pipe(
    Effect.map((text) => {
      if (!text) return false;
      const match = ENABLED_MODS.exec(text);
      return match ? (match[2] ?? "").includes(`"${MOD_NAME}"`) : false;
    }),
  );

const exists = (path: string) =>
  Effect.tryPromise(() => readdir(path)).pipe(
    Effect.as(true),
    Effect.orElseSucceed(() => false),
  );

/** Where the mod stands in the game's data folder. Never fails. */
export const modStatus = (
  dataDir: string,
  bundledModDir: string,
): Effect.Effect<ModStatus> =>
  Effect.gen(function* () {
    if (!(yield* exists(dataDir))) return { state: "gameMissing", enabled: false };
    const enabled = yield* isEnabled(dataDir);
    const installed = yield* modVersion(join(dataDir, "Mods", MOD_NAME));
    if (installed === null) return { state: "notInstalled", enabled };
    const bundled = yield* modVersion(bundledModDir);
    return { state: installed === bundled ? "installed" : "outdated", enabled };
  });

/** Copies the bundled mod into the game's Mods folder, replacing an older copy. */
export const installMod = (
  dataDir: string,
  bundledModDir: string,
): Effect.Effect<void, { code: "copyFailed" }> =>
  Effect.tryPromise({
    try: async () => {
      const target = join(dataDir, "Mods", MOD_NAME);
      await mkdir(target, { recursive: true });
      for (const entry of await readdir(bundledModDir, { withFileTypes: true })) {
        if (entry.isFile()) {
          await copyFile(join(bundledModDir, entry.name), join(target, entry.name));
        }
      }
    },
    catch: () => ({ code: "copyFailed" as const }),
  });

/**
 * Lists the mod in the game's EnabledMods. Only call while Melody Mania is
 * closed: the game rewrites Settings.json when it exits. The first call keeps
 * the user's original file as a backup. True when the mod is listed afterwards.
 */
export const enableMod = (dataDir: string): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const path = join(dataDir, SETTINGS_FILE);
    const text = yield* readText(path);
    if (text === null) return false;
    const next = withModEnabled(text, MOD_NAME);
    if (next === null) return false;
    if (next === text) return true;
    const backup = join(dataDir, BACKUP_FILE);
    yield* Effect.tryPromise(() => writeFile(backup, text, { flag: "wx" })).pipe(
      Effect.ignore,
    );
    return yield* Effect.tryPromise(() => atomicWrite(path, next)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  });
