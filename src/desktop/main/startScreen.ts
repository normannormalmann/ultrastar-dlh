// Which screen greets the user at start (welcome, what's new or none) and
// what closing it stores. Electron-free, so it is testable.
import { readFile, stat } from "node:fs/promises";
import type { AppConfig } from "../../core/storage/config.ts";
import type {
  OnboardingStep,
  StartScreen,
} from "../shared/ipcContract.ts";
import { compareVersions } from "../shared/whatsNewVersions.ts";

export { compareVersions };

/** A major.minor.patch version, optionally with a suffix. */
const isVersion = (value: unknown): value is string =>
  typeof value === "string" && /^\d+\.\d+\.\d+/.test(value);

/**
 * Fresh profile or a welcome still pending → welcome. Otherwise the newest
 * entry that is not newer than the app and newer than the last version seen
 * (none seen: older than everything) → that what's new. A patch release
 * without its own entry thus shows the minor's entry only to someone who
 * never saw it. A lastSeenVersion that is no version (hand-edited
 * config.json) counts as missing.
 */
export const decideStartScreen = (input: {
  appVersion: string;
  profileExisted: boolean;
  config: Pick<AppConfig, "lastSeenVersion" | "welcomePending"> | null;
  whatsNewVersions: readonly string[];
}): StartScreen => {
  const { appVersion, profileExisted, config, whatsNewVersions } = input;
  if (!profileExisted || config?.welcomePending) return { kind: "welcome" };
  const stored: unknown = config?.lastSeenVersion;
  const lastSeen = isVersion(stored) ? stored : undefined;
  const candidates = whatsNewVersions
    .filter(
      (v) =>
        compareVersions(v, appVersion) <= 0 &&
        (lastSeen === undefined || compareVersions(v, lastSeen) > 0),
    )
    .sort(compareVersions);
  const newest = candidates.at(-1);
  return newest === undefined ? null : { kind: "whatsNew", version: newest };
};

/**
 * decideStartScreen that never throws: it runs before the first window, and
 * an exception there would keep the app from opening at all.
 */
export const decideStartScreenSafely = (
  input: Parameters<typeof decideStartScreen>[0],
): StartScreen => {
  try {
    return decideStartScreen(input);
  } catch (error) {
    console.error("Start screen decision failed:", error);
    return null;
  }
};

/**
 * The config after a start screen or the tour was closed (in any way).
 * Without a loaded config only the onboarding fields: saveConfig merges
 * with the file, so stored settings (say, after a passing read error at
 * start) are not overwritten with defaults.
 */
export const applyOnboardingSeen = (
  config: AppConfig | null,
  what: OnboardingStep,
  appVersion: string,
): AppConfig => {
  const current = config ?? ({} as AppConfig);
  switch (what) {
    case "welcome":
      return { ...current, welcomePending: false, lastSeenVersion: appVersion };
    case "whatsNew":
      return { ...current, lastSeenVersion: appVersion };
    case "tour":
      return { ...current, tourDone: true };
  }
};

/**
 * Whether this profile was in use before this start: config.json exists, or
 * downloaded.json holds entries. Must run before main's first config write.
 * A downloaded.json that cannot be read counts as existing, so an old user
 * never gets the welcome by mistake.
 */
export const profileExistedIn = async (
  configPath: string,
  downloadedPath: string,
): Promise<boolean> => {
  const exists = await stat(configPath).then(
    () => true,
    (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
  );
  if (exists) return true;
  let text: string;
  try {
    text = await readFile(downloadedPath, "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
  if (text.trim() === "") return false;
  try {
    const value: unknown = JSON.parse(text);
    return !Array.isArray(value) || value.length > 0;
  } catch {
    return true;
  }
};
