import { fetchChecksum, verifyFileChecksum } from "../../core/checksum.ts";
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm, stat } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { Effect } from "effect";
import { app } from "electron";
import {
  checkDenoAvailable,
  checkFfmpegAvailable,
  checkYtDlpAvailable,
} from "../../core/api/youtube/check.ts";
import { extractZipSafely } from "../../core/archive.ts";
import type {
  BinariesProgress,
  BinariesStatus,
  BinarySource,
} from "../shared/ipcContract.ts";
import { broadcast, state } from "./state.ts";

const execFileAsync = promisify(execFile);

type ArchiveType = "zip" | "tar.xz";

type BinaryName = NonNullable<BinariesProgress>["name"];

type ArchivedBinary = {
  url: string;
  exeName: string;
  archiveType: ArchiveType;
  archiveExt: string;
  pathInArchive: string;
};

type PlatformBinaryConfig = {
  ytDlp: { url: string; exeName: string };
  ffmpeg: ArchivedBinary;
  /** The JavaScript runtime yt-dlp solves YouTube's challenges with. */
  deno: ArchivedBinary;
};

/** Known download sources per platform. Auto-install is unsupported if a platform is missing here. */
const PLATFORM_BINARIES: Partial<
  Record<NodeJS.Platform, PlatformBinaryConfig>
> = {
  win32: {
    ytDlp: {
      url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
      exeName: "yt-dlp.exe",
    },
    ffmpeg: {
      url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip",
      exeName: "ffmpeg.exe",
      archiveType: "zip",
      archiveExt: "zip",
      pathInArchive: "ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe",
    },
    deno: {
      url: "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip",
      exeName: "deno.exe",
      archiveType: "zip",
      archiveExt: "zip",
      pathInArchive: "deno.exe",
    },
  },
  linux: {
    ytDlp: {
      url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
      exeName: "yt-dlp",
    },
    ffmpeg: {
      url: "https://github.com/BtbN/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-linux64-gpl.tar.xz",
      exeName: "ffmpeg",
      archiveType: "tar.xz",
      archiveExt: "tar.xz",
      pathInArchive: "ffmpeg-master-latest-linux64-gpl/bin/ffmpeg",
    },
    deno: {
      url: "https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip",
      exeName: "deno",
      archiveType: "zip",
      archiveExt: "zip",
      pathInArchive: "deno",
    },
  },
};

/** Exported for tests: takes the platform as a parameter instead of reading process.platform. */
export const resolvePlatformBinaries = (
  platform: NodeJS.Platform,
): PlatformBinaryConfig | undefined => PLATFORM_BINARIES[platform];

export const managedBinDir = (): string => join(app.getPath("userData"), "bin");

let installRunning = false;

/** Prepend userData/bin to PATH so core spawns can find it. */
export const prependManagedBinToPath = (): void => {
  process.env.PATH = `${managedBinDir()}${delimiter}${process.env.PATH ?? ""}`;
};

const fileExists = async (p: string): Promise<boolean> => {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
};

const classify = async (
  exeName: string,
  availableOnPath: boolean,
): Promise<BinarySource> => {
  if (await fileExists(join(managedBinDir(), exeName))) return "managed";
  if (availableOnPath) return "system";
  return "missing";
};

export const binariesStatus = async (): Promise<BinariesStatus> => {
  const [yt, ff, deno] = await Promise.all([
    Effect.runPromise(checkYtDlpAvailable),
    Effect.runPromise(checkFfmpegAvailable),
    Effect.runPromise(checkDenoAvailable),
  ]);
  const config = resolvePlatformBinaries(process.platform);
  return {
    ytDlp: await classify(config?.ytDlp.exeName ?? "yt-dlp", yt),
    ffmpeg: await classify(config?.ffmpeg.exeName ?? "ffmpeg", ff),
    // Unlike the other two, one that does not run (or that yt-dlp would
    // ignore as too old) is missing even if its file exists.
    deno: deno
      ? await classify(config?.deno.exeName ?? "deno", true)
      : "missing",
  };
};

/** Where each project publishes the checksum of its release asset. */
export const checksumUrlFor = (name: BinaryName, url: string): string =>
  name === "deno"
    ? `${url}.sha256sum`
    : new URL(name === "yt-dlp" ? "SHA2-256SUMS" : "checksums.sha256", url)
        .href;

/** Download with progress broadcast; only writes to the destination after success. */
const downloadFile = async (
  url: string,
  dest: string,
  name: BinaryName,
): Promise<void> => {
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(600_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: ${response.status} ${url}`);
  }
  const total = Number(response.headers.get("content-length") ?? 0);
  let received = 0;
  const tmp = `${dest}.download`;

  const progress = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (total > 0) {
        broadcast("event:binariesProgress", {
          name,
          percent: Math.min(1, received / total),
        });
      }
      controller.enqueue(chunk);
    },
  });

  await pipeline(
    Readable.fromWeb(
      response.body.pipeThrough(
        progress,
      ) as unknown as import("node:stream/web").ReadableStream<Uint8Array>,
    ),
    createWriteStream(tmp),
  );
  const checksum = await fetchChecksum(
    checksumUrlFor(name, url),
    new URL(url).pathname.split("/").pop() as string,
  );
  try {
    await verifyFileChecksum(tmp, checksum);
    await rename(tmp, dest);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
};

/**
 * Extract an archive. zip goes through core's validated staging extractor;
 * tar.xz (Linux ffmpeg builds) goes through the system tar, since Node has
 * no built-in xz decoder and tar with xz support ships on virtually every
 * Linux distro (AppImages already run directly on the host anyway, just
 * like the PATH resolution of yt-dlp/ffmpeg itself).
 */
const extractArchive = async (
  archivePath: string,
  destDir: string,
  archiveType: ArchiveType,
): Promise<void> => {
  await mkdir(destDir, { recursive: true });
  if (archiveType === "zip") {
    await extractZipSafely(archivePath, destDir);
    return;
  }
  await execFileAsync("tar", ["-xJf", archivePath, "-C", destDir]);
};

const installArchived = async (
  name: "ffmpeg" | "deno",
  config: ArchivedBinary,
  bin: string,
): Promise<void> => {
  const archivePath = join(bin, `${name}-download.${config.archiveExt}`);
  const extractDir = join(bin, `${name}-extract`);
  await downloadFile(config.url, archivePath, name);
  try {
    await extractArchive(archivePath, extractDir, config.archiveType);
    const finalPath = join(bin, config.exeName);
    await rename(join(extractDir, config.pathInArchive), finalPath);
    if (process.platform === "linux") await chmod(finalPath, 0o755);
  } finally {
    await rm(extractDir, { recursive: true, force: true });
    await rm(archivePath, { force: true });
  }
};

const versionParts = (v: string): number[] | null => {
  const parts = v.trim().split(".");
  return parts.every((p) => /^\d+$/.test(p)) ? parts.map(Number) : null;
};

/**
 * yt-dlp versions are dates ("2026.12.15", nightlies add a fourth part).
 * An unknown latest version never triggers an update; a missing or
 * unreadable installed one always does.
 */
export const needsYtDlpUpdate = (
  installed: string | null,
  latest: string | null,
): boolean => {
  const want = latest === null ? null : versionParts(latest);
  if (!want) return false;
  const have = installed === null ? null : versionParts(installed);
  if (!have) return true;
  for (let i = 0; i < Math.max(have.length, want.length); i++) {
    const a = have[i] ?? 0;
    const b = want[i] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
};

const installedYtDlpVersion = async (): Promise<string | null> => {
  try {
    const { stdout } = await execFileAsync("yt-dlp", ["--version"], {
      timeout: 15_000,
      windowsHide: true,
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
};

const latestYtDlpVersion = async (): Promise<string | null> => {
  try {
    const res = await fetch(
      "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest",
      {
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!res.ok) return null;
    const { tag_name } = (await res.json()) as { tag_name?: unknown };
    return typeof tag_name === "string" ? tag_name : null;
  } catch {
    return null;
  }
};

/**
 * YouTube changes often and an old yt-dlp then fails on every download, so
 * the yt-dlp in use is kept current: if it is older than the latest release
 * (or missing), the latest one is installed into the app's bin folder, which
 * comes first on PATH. A system installation is shadowed, never touched.
 * Failures are logged only; the next scheduled check tries again (on
 * Windows the exe cannot be replaced while a download is running it).
 */
export const updateYtDlpIfOutdated = async (): Promise<void> => {
  const config = resolvePlatformBinaries(process.platform);
  if (!config || installRunning) return;
  const [installed, latest] = await Promise.all([
    installedYtDlpVersion(),
    latestYtDlpVersion(),
  ]);
  if (!needsYtDlpUpdate(installed, latest)) return;
  installRunning = true;
  try {
    const bin = managedBinDir();
    await mkdir(bin, { recursive: true });
    const dest = join(bin, config.ytDlp.exeName);
    await downloadFile(config.ytDlp.url, dest, "yt-dlp");
    if (process.platform === "linux") await chmod(dest, 0o755);
    const after = await binariesStatus();
    broadcast("event:binariesStatus", after);
    state.setStatus({ ytDlpAvailable: after.ytDlp !== "missing" });
    console.info(`yt-dlp updated: ${installed ?? "none"} -> ${latest}`);
  } catch (err) {
    console.warn("yt-dlp update failed:", err);
  } finally {
    broadcast("event:binariesProgress", null);
    installRunning = false;
  }
};

const YT_DLP_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Checks now and every six hours while the app runs. */
export const scheduleYtDlpUpdates = (): void => {
  void updateYtDlpIfOutdated();
  setInterval(() => void updateYtDlpIfOutdated(), YT_DLP_CHECK_INTERVAL_MS);
};

/**
 * Install missing binaries (Windows/Linux). Throws if the platform is
 * unsupported.
 * force=true also re-downloads app-managed binaries (the update feature);
 * system installations are never touched.
 */
export const installMissingBinaries = async (force = false): Promise<void> => {
  if (installRunning) return; // an install run is already active
  const config = resolvePlatformBinaries(process.platform);
  if (!config) {
    throw new Error(
      "Automatic install is only supported on Windows and Linux. Please install yt-dlp, ffmpeg and Deno manually.",
    );
  }
  const isLinux = process.platform === "linux";
  installRunning = true;
  try {
    const bin = managedBinDir();
    await mkdir(bin, { recursive: true });
    const status = await binariesStatus();

    if (status.ytDlp === "missing" || (force && status.ytDlp === "managed")) {
      const dest = join(bin, config.ytDlp.exeName);
      await downloadFile(config.ytDlp.url, dest, "yt-dlp");
      if (isLinux) await chmod(dest, 0o755);
    }

    if (status.ffmpeg === "missing" || (force && status.ffmpeg === "managed")) {
      await installArchived("ffmpeg", config.ffmpeg, bin);
    }

    if (status.deno === "missing" || (force && status.deno === "managed")) {
      await installArchived("deno", config.deno, bin);
    }
  } finally {
    // Also after a failure: the tools installed before it are usable, and
    // downloads stay blocked until the status says so.
    broadcast("event:binariesProgress", null);
    const after = await binariesStatus();
    broadcast("event:binariesStatus", after);
    state.setStatus({
      ytDlpAvailable: after.ytDlp !== "missing",
      ffmpegAvailable: after.ffmpeg !== "missing",
      denoAvailable: after.deno !== "missing",
    });
    installRunning = false;
  }
};
