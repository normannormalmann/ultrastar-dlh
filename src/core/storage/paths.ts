import { mkdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Effect } from "effect";
import envPaths from "env-paths";

/**
 * Get the app name from environment variable or use default.
 * This allows users to customize the app name for different configurations.
 */
const getAppName = (): string => {
  // Check environment variable first
  const envAppName = process.env.ULTRASTAR_APP_NAME || process.env.APP_NAME;
  if (envAppName && envAppName.trim().length > 0) {
    return envAppName.trim();
  }

  // Default app name
  return "ultrastar-cli";
};

export const getCacheDir = (
  appName?: string,
): Effect.Effect<string, Error, never> =>
  Effect.tryPromise({
    try: async () => {
      // Use provided appName, or get from environment/default
      const finalAppName = appName ?? getAppName();
      if (
        !/^[A-Za-z0-9._-]+$/.test(finalAppName) ||
        finalAppName === "." ||
        finalAppName === ".."
      )
        throw new Error("Invalid application profile name");
      const paths = envPaths(finalAppName, { suffix: "" });
      const dir = process.env.ULTRASTAR_DATA_ROOT
        ? join(resolve(process.env.ULTRASTAR_DATA_ROOT), finalAppName)
        : paths.cache;
      await mkdir(dir, { recursive: true });
      return dir;
    },
    catch: (e) =>
      e instanceof Error ? e : new Error("Failed to ensure cache dir"),
  });

/**
 * True if `inner` is `outer` or lies below it (`strict`: only below it).
 * Lexical, on resolved paths; callers that must not follow links compare
 * real paths. A name that merely starts with two dots ("...And You") is
 * inside: only ".." itself or a "../" prefix leaves.
 */
export const isWithin = (
  outer: string,
  inner: string,
  options: { strict?: boolean } = {},
): boolean => {
  const back = relative(resolve(outer), resolve(inner));
  if (back === "") return !options.strict;
  return !(back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back));
};

export const resolveDataFilePath = (
  fileName: string,
): Effect.Effect<string, Error, never> =>
  Effect.gen(function* () {
    const dir = yield* getCacheDir();
    return join(dir, fileName);
  });
