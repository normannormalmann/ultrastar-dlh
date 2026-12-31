export type Platform = "linux" | "mac" | "windows" | "unknown";

export function detectPlatform(): Platform {
  const p = process.platform;
  if (p === "linux") return "linux";
  if (p === "darwin") return "mac";
  if (p === "win32") return "windows";
  return "unknown";
}

export function ffmpegInstallHint(): string {
  switch (detectPlatform()) {
    case "windows":
      return "Install with `winget install Gyan.FFmpeg` or `choco install ffmpeg`.";
    case "mac":
      return "Install with `brew install ffmpeg`.";
    case "linux":
      return "Install with your package manager, e.g. `apt install ffmpeg`.";
    default:
      return "See https://ffmpeg.org/download.html";
  }
}

export function ytDlpInstallHint(): string {
  const plat = detectPlatform();
  switch (plat) {
    case "mac":
      return "Install with `brew install yt-dlp` or `pipx install yt-dlp`.";
    case "windows":
      return "Install with `winget install yt-dlp.yt-dlp` or `choco install yt-dlp` or `pipx install yt-dlp`.";
    case "linux":
      return "Install with your package manager, e.g. `apt install yt-dlp` (Debian/Ubuntu), `dnf install yt-dlp` (Fedora), `pacman -S yt-dlp` (Arch), or `pipx install yt-dlp`.";
    default:
      return "Install with your package manager or `pipx install yt-dlp`. See https://github.com/yt-dlp/yt-dlp#installation";
  }
}

export function denoInstallHint(): string {
  switch (detectPlatform()) {
    case "windows":
      return "Install with `winget install DenoLand.Deno`.";
    case "mac":
      return "Install with `brew install deno`.";
    default:
      return "See https://docs.deno.com/runtime/getting_started/installation/";
  }
}
