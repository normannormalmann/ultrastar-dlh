import { expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Effect } from "effect";
import {
  downloadYoutubeVideoWithProgress,
  isCookieExtractionFailure,
  isJsChallengeFailure,
  validateOutputPath,
  videoSortArg,
} from "./download.ts";

test("maps quality settings to yt-dlp -S arguments", () => {
  expect(videoSortArg("720")).toBe("ext,res:720");
  expect(videoSortArg("1080")).toBe("ext,res:1080");
  expect(videoSortArg("best")).toBe("ext");
  expect(videoSortArg(undefined)).toBe("ext,res:1080"); // default unchanged
});

test("treats a locked or unreadable browser cookie store as a cookie failure", () => {
  // The message the user sees when Chrome holds a lock on its profile:
  // https://github.com/yt-dlp/yt-dlp/issues/7271
  expect(
    isCookieExtractionFailure(
      "yt-dlp download failed (code 1): ERROR: Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info",
    ),
  ).toBe(true);
  expect(
    isCookieExtractionFailure("ERROR: Failed to decrypt with DPAPI"),
  ).toBe(true);
  expect(
    isCookieExtractionFailure(
      "ERROR: could not find chrome cookies database in /home/x",
    ),
  ).toBe(true);
});

test("does not treat an ordinary download failure as a cookie failure", () => {
  expect(isCookieExtractionFailure("ERROR: Video unavailable")).toBe(false);
  expect(
    isCookieExtractionFailure("ERROR: Sign in to confirm you are not a bot"),
  ).toBe(false);
});

test("a folder name with dots is a valid output path", () => {
  for (const path of [
    "D:/Lib/Hmm.. - Song/video.mp4",
    "D:\\Lib\\Title...\\video.mp4",
    "D:/Lib/A - B/video.123.part.mp4",
  ])
    expect(() => validateOutputPath(path)).not.toThrow();
});

test("a path that climbs out with .. is refused", () => {
  for (const path of [
    "D:/Lib/A - B/../../outside/video.mp4",
    "D:\\Lib\\..\\video.mp4",
    "../video.mp4",
    "D:/Lib/A - B/.hidden.mp4",
    "",
  ])
    expect(() => validateOutputPath(path)).toThrow();
});

// The log of issue #58: Windows 10 without Node or Deno.
const NO_RUNTIME = [
  "WARNING: [youtube] kXYiU_JCYtU: Signature solving failed: Some (or all) formats may be missing. Ensure you have a supported JavaScript runtime and challenge solver script distribution installed.",
  "WARNING: [youtube] kXYiU_JCYtU: n challenge solving failed: Some (or all) formats may be missing. Ensure you have a supported JavaScript runtime and challenge solver script distribution installed.",
  "WARNING: Only images are available for download. use --list-formats to see them",
  "ERROR: [youtube] kXYiU_JCYtU: Requested format is not available. Use --list-formats for a list of available formats",
];

test("recognises unsolved YouTube challenges, but not a sign-in demand", () => {
  expect(isJsChallengeFailure(NO_RUNTIME.join(" | "))).toBe(true);
  expect(
    isJsChallengeFailure(
      "WARNING: [youtube] No supported JavaScript runtime could be found. | ERROR: [youtube] x: Sign in to confirm you’re not a bot.",
    ),
  ).toBe(false);
  expect(
    isJsChallengeFailure("ERROR: [youtube] x: Requested format is not available"),
  ).toBe(false);
});

/** Runs a download against stand-ins for yt-dlp and deno (POSIX scripts). */
const failWith = async (
  scripts: Record<string, string>,
  cookiesBrowser?: string,
): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "yt-dlp-stub-"));
  const path = process.env.PATH;
  try {
    for (const [name, body] of Object.entries(scripts)) {
      await writeFile(join(dir, name), `#!/bin/sh\n${body}\n`);
      await chmod(join(dir, name), 0o755);
    }
    process.env.PATH = [dir, "/usr/bin", "/bin"].join(delimiter);
    const result = await Effect.runPromise(
      Effect.either(
        downloadYoutubeVideoWithProgress(
          "https://youtu.be/kXYiU_JCYtU",
          join(dir, "video.mp4"),
          () => {},
          cookiesBrowser,
        ),
      ),
    );
    return result._tag === "Left" ? result.left.message : "ok";
  } finally {
    process.env.PATH = path;
    await rm(dir, { recursive: true, force: true });
  }
};
const challengeFails = `cat >&2 <<'LOG'\n${NO_RUNTIME.join("\n")}\nLOG\nexit 1`;
const OLD_DENO = "echo 'deno 1.46.3 (stable, release, x)'";
const NEW_DENO = "echo 'deno 2.9.10 (stable, release, x)'";
const posixTest = test.skipIf(process.platform === "win32");

posixTest("names the missing runtime when Deno is absent or too old", async () => {
  // A stub that is too old also shadows a Deno installed on this machine.
  expect(await failWith({ "yt-dlp": challengeFails, deno: OLD_DENO })).toBe(
    "US_ERR:jsRuntimeMissing",
  );
});

posixTest("keeps yt-dlp's own message when Deno is there", async () => {
  expect(
    await failWith({ "yt-dlp": challengeFails, deno: NEW_DENO }),
  ).toContain("n challenge solving failed");
});

posixTest("unreadable cookies do not hide the missing runtime", async () => {
  const script = `case "$*" in *--cookies-from-browser*) echo 'ERROR: Failed to decrypt with DPAPI' >&2; exit 1;; esac\n${challengeFails}`;
  expect(await failWith({ "yt-dlp": script, deno: OLD_DENO }, "chrome")).toBe(
    "US_ERR:jsRuntimeMissing",
  );
});
