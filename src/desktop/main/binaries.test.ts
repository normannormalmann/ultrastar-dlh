import { expect, mock, test } from "bun:test";

// Vollstaendiger Mock wie in ipc.test.ts: mock.module leckt in bun ueber
// Testdateien hinweg — fehlt hier z.B. `dialog`, scheitert der Import von
// ipc.ts im Gesamtlauf, obwohl jede Datei einzeln gruen ist.
mock.module("electron", () => ({
  app: { getVersion: () => "0.0.0-test", getPath: () => "/tmp/test" },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => "" },
  BrowserWindow: { getAllWindows: () => [] },
}));

const { checksumUrlFor, resolvePlatformBinaries } = await import("./binaries.ts");

test("win32 config is unchanged (regression guard)", () => {
  const config = resolvePlatformBinaries("win32");
  expect(config?.ytDlp.exeName).toBe("yt-dlp.exe");
  expect(config?.ytDlp.url).toBe(
    "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
  );
  expect(config?.ffmpeg.exeName).toBe("ffmpeg.exe");
  expect(config?.ffmpeg.archiveType).toBe("zip");
  expect(config?.ffmpeg.pathInArchive).toBe(
    "ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe",
  );
});

test("linux config uses extension-less binaries and tar.xz", () => {
  const config = resolvePlatformBinaries("linux");
  expect(config?.ytDlp.exeName).toBe("yt-dlp");
  expect(config?.ytDlp.url).toBe(
    "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp",
  );
  expect(config?.ffmpeg.exeName).toBe("ffmpeg");
  expect(config?.ffmpeg.archiveType).toBe("tar.xz");
  expect(config?.ffmpeg.pathInArchive).toBe(
    "ffmpeg-master-latest-linux64-gpl/bin/ffmpeg",
  );
});

test("darwin has no auto-install config", () => {
  expect(resolvePlatformBinaries("darwin")).toBeUndefined();
});

const { needsYtDlpUpdate } = await import("./binaries.ts");

test("yt-dlp update: older date versions update, equal or newer do not", () => {
  expect(needsYtDlpUpdate("2025.01.15", "2026.12.15")).toBe(true);
  expect(needsYtDlpUpdate("2026.1.2", "2026.01.10")).toBe(true);
  expect(needsYtDlpUpdate("2026.12.15", "2026.12.15")).toBe(false);
  // Nightly builds carry a fourth part and are newer than the release.
  expect(needsYtDlpUpdate("2026.12.15.232850", "2026.12.15")).toBe(false);
  expect(needsYtDlpUpdate("2027.01.01", "2026.12.15")).toBe(false);
});

test("yt-dlp update: missing binary updates, unknown latest never does", () => {
  expect(needsYtDlpUpdate(null, "2026.12.15")).toBe(true);
  expect(needsYtDlpUpdate("2025.01.15", null)).toBe(false);
  expect(needsYtDlpUpdate("kaputt", "2026.12.15")).toBe(true);
});

test("Deno is installed next to yt-dlp on both platforms (issue #58)", () => {
  const win = resolvePlatformBinaries("win32")?.deno;
  expect(win?.exeName).toBe("deno.exe");
  expect(win?.pathInArchive).toBe("deno.exe");
  expect(win?.url).toEndWith("/deno-x86_64-pc-windows-msvc.zip");
  const linux = resolvePlatformBinaries("linux")?.deno;
  expect(linux?.exeName).toBe("deno");
  expect(linux?.archiveType).toBe("zip");
  expect(linux?.url).toEndWith("/deno-x86_64-unknown-linux-gnu.zip");
});

test("each project's checksum is looked up where it is published", () => {
  const base = "https://github.com/o/r/releases/latest/download";
  expect(checksumUrlFor("yt-dlp", `${base}/yt-dlp.exe`)).toBe(
    `${base}/SHA2-256SUMS`,
  );
  expect(checksumUrlFor("ffmpeg", `${base}/ffmpeg.zip`)).toBe(
    `${base}/checksums.sha256`,
  );
  expect(checksumUrlFor("deno", `${base}/deno.zip`)).toBe(
    `${base}/deno.zip.sha256sum`,
  );
});
