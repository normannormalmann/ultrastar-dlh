import { execFile } from "node:child_process";
import { Effect } from "effect";
import { codedError } from "../../codedError.ts";
import { checkDenoAvailable } from "./check.ts";

export const isPreviewUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(".googlevideo.com") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};

/** Resolve an expiring stream URL; media is streamed by Chromium, never added to the library. */
export const resolveYoutubePreview = (
  videoId: string,
): Effect.Effect<string, Error> =>
  Effect.tryPromise({
    try: () =>
      new Promise<string>((resolve, reject) => {
        if (!/^[\w-]{11}$/.test(videoId)) {
          reject(codedError("previewInvalidId"));
          return;
        }
        execFile(
          "yt-dlp",
          [
            "--no-playlist",
            "--no-warnings",
            "--get-url",
            "-f",
            "bestaudio[ext=m4a]/bestaudio",
            "--",
            `https://www.youtube.com/watch?v=${videoId}`,
          ],
          { timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true },
          (error, stdout, stderr) => {
            if (error) {
              // --no-warnings hides the challenge warnings; the lack of
              // formats is what remains of them.
              const noFormats = stderr.includes(
                "Requested format is not available",
              );
              void (
                noFormats
                  ? Effect.runPromise(checkDenoAvailable)
                  : Promise.resolve(true)
              ).then((deno) =>
                reject(
                  codedError(deno ? "previewLoadFailed" : "jsRuntimeMissing"),
                ),
              );
              return;
            }
            const url = stdout.trim();
            if (!isPreviewUrl(url)) {
              reject(codedError("previewUnsupported"));
              return;
            }
            resolve(url);
          },
        );
      }),
    catch: (error) =>
      error instanceof Error ? error : new Error(String(error)),
  });
