import { mkdirSync } from "node:fs";
import { shutdownVocalAnalysis } from "./vocalAnalysis.ts";
import { flushWrites } from "../../core/storage/atomicFile.ts";
import { join, resolve } from "node:path";
import {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  screen,
  shell,
  dialog,
} from "electron";
import {
  installMissingBinaries,
  prependManagedBinToPath,
  scheduleYtDlpUpdates,
  resolvePlatformBinaries,
} from "./binaries.ts";
import {
  creations,
  raeumeCoverWaisen,
  recoverUsdbUpdates,
  registerIpcHandlers,
  stems,
  usdbUpdates,
} from "./ipc.ts";
import { closeDialogOptions } from "./closeDialog.ts";
import { clearEditorOpen } from "./editor.ts";
import { MEDIA_SCHEME, serveMedia } from "./editorMedia.ts";
import { broadcast, initializeState, loadStartConfig, state } from "./state.ts";
import { initUpdater } from "./updater.ts";

if (process.env.ULTRASTAR_DATA_ROOT) {
  const name = process.env.ULTRASTAR_APP_NAME ?? "ultrastar-cli";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error("Invalid profile name");
  const profile = join(
    resolve(process.env.ULTRASTAR_DATA_ROOT),
    name,
    "desktop",
  );
  mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
}

// Must happen before "ready". stream lets <audio> seek through range
// requests; without it Chromium buffers the whole file first.
protocol.registerSchemesAsPrivileged([
  {
    scheme: MEDIA_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true,
    },
  },
]);

/**
 * E2E runs open real windows. With ULTRASTAR_E2E_DISPLAY=secondary they go
 * to a monitor other than the primary one and never take the focus, so a
 * test run does not get in the way of someone working. Playwright sends its
 * input straight to the page and needs no OS focus. Unset - the normal
 * case - nothing changes.
 */
const testPlatzierung = (): { x: number; y: number } | null => {
  if (process.env.ULTRASTAR_E2E_DISPLAY !== "secondary") return null;
  const primaer = screen.getPrimaryDisplay();
  const anderer = screen.getAllDisplays().find((d) => d.id !== primaer.id);
  const ziel = (anderer ?? primaer).workArea;
  return { x: ziel.x + 40, y: ziel.y + 40 };
};

const createWindow = (): BrowserWindow => {
  const platz = testPlatzierung();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    ...(platz ? { ...platz, show: false } : {}),
    backgroundColor: "#1e1e2e",
    autoHideMenuBar: true,
    // Dev mode: window icon from the repo; packaged builds get the icon from the executable
    ...(app.isPackaged
      ? {}
      : { icon: join(import.meta.dirname, "../../resources/icon.ico") }),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.on("will-prevent-unload", (event) => {
    const answer = dialog.showMessageBoxSync(
      win,
      closeDialogOptions(state.uiLanguage(), app.getLocale()),
    );
    if (answer === 1) event.preventDefault();
    else quitting = false;
  });

  if (platz) win.once("ready-to-show", () => win.showInactive());
  // A (re)loaded renderer shows no editor; a reload skips editor:close.
  win.webContents.on("did-start-loading", () => void clearEditorOpen());

  // Open external links in the system browser, not in the app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:$/.test(new URL(url).protocol)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    // Plain <a href> clicks: prevent navigation, open externally instead
    event.preventDefault();
    if (url.startsWith("http")) {
      void shell.openExternal(url);
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  }
  return win;
};

const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.quit();
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

if (primaryInstance)
  void app.whenReady().then(async () => {
    registerIpcHandlers(ipcMain);
    protocol.handle(MEDIA_SCHEME, serveMedia);
    // Wires the auto-updater and kicks off one background check.
    if (process.env.ULTRASTAR_OFFLINE !== "1") initUpdater();
    prependManagedBinToPath();
    // Before the first window on purpose: app:getInitialState carries the
    // restored creations, and the renderer asks for it the moment it mounts.
    await creations.initialisiere().catch((err: unknown) => {
      broadcast("event:error", {
        context: "erstellen",
        message: err instanceof Error ? err.message : String(err),
      });
    });
    // Orphans from a session that fetched candidates but never queued the job.
    // Swallowed: a cache sweep must not keep the window from opening.
    await raeumeCoverWaisen(creations.wartendeIds()).catch(() => {});
    // Also before the window: it carries the UI language (see loadStartConfig).
    await loadStartConfig();
    createWindow();
    const stateReady = initializeState();
    // The USDB handlers wait for this; it runs even if the load failed, so
    // they never wait forever (no online roots: nothing to recover).
    void stateReady.then(recoverUsdbUpdates, recoverUsdbUpdates);
    void stateReady.then(() => {
      // Spec: missing tools are installed automatically on first launch
      const { ytDlpAvailable, ffmpegAvailable, denoAvailable } = state.status;
      let install: Promise<void> = Promise.resolve();
      if (
        process.env.ULTRASTAR_OFFLINE !== "1" &&
        resolvePlatformBinaries(process.platform) !== undefined &&
        (ytDlpAvailable === false ||
          ffmpegAvailable === false ||
          denoAvailable === false)
      ) {
        install = installMissingBinaries().catch((err) => {
          broadcast("event:error", {
            context: "binaries",
            message: err instanceof Error ? err.message : String(err),
          });
        });
      }
      // After the install above, not beside it: the update check skips while
      // an install runs, and one that only fetches Deno leaves an outdated
      // yt-dlp in place.
      if (process.env.ULTRASTAR_OFFLINE !== "1")
        void install.then(scheduleYtDlpUpdates);
    });
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// No orphaned python worker: it would keep holding gigabytes of VRAM
// after the app window is gone.
let quitting = false;
app.on("before-quit", (event) => {
  if (quitting) return;
  event.preventDefault();
  void (async () => {
    await state.flushQueue();
    // Started together: each shutdown cancels synchronously before its first
    // await, so nothing still waiting for the GPU lock delays the exit.
    await Promise.all([
      creations.shutdown(),
      stems.shutdown(),
      // Its state is written after every song; this lets the song in
      // flight finish first.
      usdbUpdates().shutdown(),
      shutdownVocalAnalysis(),
    ]);
    await flushWrites();
    quitting = true;
    app.quit();
  })().catch((error) => {
    console.error("Shutdown failed", error);
  });
});
