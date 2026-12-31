import { execFile, spawn } from "node:child_process";
import { Effect } from "effect";

/**
 * Check if yt-dlp is available by running `yt-dlp --version`.
 * Succeeds with true when exit code is 0; otherwise false. Never fails.
 */
export const checkYtDlpAvailable: Effect.Effect<boolean, never, never> =
  Effect.tryPromise({
    try: async () =>
      await new Promise<boolean>((resolve) => {
        const child = spawn("yt-dlp", ["--version"], {
          stdio: ["ignore", "ignore", "ignore"],
          timeout: 10_000,
          windowsHide: true,
        });
        child.on("error", () => resolve(false));
        child.on("close", (code) => resolve(code === 0));
      }),
    catch: (e) => (e instanceof Error ? e : new Error("yt-dlp check failed")),
  }).pipe(Effect.catchAll(() => Effect.succeed(false)));

/**
 * Check if ffmpeg is available by running `ffmpeg -version`.
 * Succeeds with true when exit code is 0; otherwise false. Never fails.
 */
export const checkFfmpegAvailable: Effect.Effect<boolean, never, never> =
  Effect.tryPromise({
    try: async () =>
      await new Promise<boolean>((resolve) => {
        const child = spawn("ffmpeg", ["-version"], {
          stdio: ["ignore", "ignore", "ignore"],
          timeout: 10_000,
          windowsHide: true,
        });
        child.on("error", () => resolve(false));
        child.on("close", (code) => resolve(code === 0));
      }),
    catch: (e) => (e instanceof Error ? e : new Error("ffmpeg check failed")),
  }).pipe(Effect.catchAll(() => Effect.succeed(false)));

/** The oldest Deno yt-dlp accepts: https://github.com/yt-dlp/yt-dlp/wiki/EJS */
const MIN_DENO_VERSION = [2, 3, 0] as const;

/** Whether `deno --version` output names a version yt-dlp accepts. */
export const isSupportedDeno = (versionOutput: string): boolean => {
  const m = /^deno (\d+)\.(\d+)\.(\d+)/m.exec(versionOutput);
  if (!m) return false;
  for (const [i, min] of MIN_DENO_VERSION.entries()) {
    const have = Number(m[i + 1]);
    if (have !== min) return have > min;
  }
  return true;
};

/**
 * Check for a Deno that yt-dlp can use. yt-dlp needs a JavaScript runtime to
 * solve YouTube's challenges, and Deno is the only one it uses by default.
 * One that is too old counts as missing: yt-dlp ignores it. Never fails.
 */
export const checkDenoAvailable: Effect.Effect<boolean, never, never> =
  Effect.promise(
    () =>
      new Promise<boolean>((resolve) => {
        execFile(
          "deno",
          ["--version"],
          { timeout: 15_000, windowsHide: true },
          (error, stdout) => resolve(!error && isSupportedDeno(stdout)),
        );
      }),
  );
