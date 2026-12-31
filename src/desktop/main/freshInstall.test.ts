// The first start on a machine without any tools (issue #58), for real: it
// downloads yt-dlp, ffmpeg and Deno (several hundred MB) and asks yt-dlp
// which JavaScript runtime it found. Only runs with FRESH_INSTALL=1; CI does
// that on Windows and Linux.
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const enabled = process.env.FRESH_INSTALL === "1";
const userData = enabled ? mkdtempSync(join(tmpdir(), "fresh-install-")) : "";
const originalPath = process.env.PATH;

if (enabled) {
  mock.module("electron", () => ({
    app: { getVersion: () => "0.0.0-test", getPath: () => userData },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openPath: async () => "" },
    BrowserWindow: { getAllWindows: () => [] },
  }));
}

beforeAll(() => {
  if (!enabled) return;
  // Only what the OS itself brings: the runners have Node preinstalled.
  // Linux keeps /usr/bin, where yt-dlp finds python3 and the app tar.
  process.env.PATH =
    process.platform === "win32"
      ? `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}`
      : "/usr/bin:/bin";
});

afterAll(async () => {
  if (!enabled) return;
  process.env.PATH = originalPath;
  await rm(userData, { recursive: true, force: true });
});

/** The "[debug] JS runtimes: ..." line; yt-dlp prints it without a URL too. */
const jsRuntimes = (): string | undefined =>
  /JS runtimes: (.+)/
    .exec(spawnSync("yt-dlp", ["-v"], { encoding: "utf8" }).stderr)?.[1]
    ?.trim();

test.skipIf(!enabled)(
  "a fresh install ends with a yt-dlp that has a JavaScript runtime",
  async () => {
    const { binariesStatus, installMissingBinaries, prependManagedBinToPath } =
      await import("./binaries.ts");
    const { state } = await import("./state.ts");
    prependManagedBinToPath();
    const before = await binariesStatus();
    expect(before.ytDlp).toBe("missing");
    expect(before.deno).toBe("missing");

    await installMissingBinaries();

    const after = await binariesStatus();
    expect(after.ytDlp).toBe("managed");
    expect(after.ffmpeg).not.toBe("missing");
    expect(after.deno).toBe("managed");
    expect(state.status.denoAvailable).toBe(true);
    expect(jsRuntimes()).toStartWith("deno-");
  },
  900_000,
);
