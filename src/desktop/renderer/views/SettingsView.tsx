import type { FC } from "react";
import { useEffect, useState } from "react";
import {
  Bug,
  Check,
  Coffee,
  Download,
  Map as MapIcon,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import type {
  AppConfig,
  BinariesStatus,
  EnvironmentStatus,
  UpdateState,
} from "../../shared/ipcContract.ts";
import { bugReportUrl } from "../bugReport.ts";
import { FailureHint } from "../components/FailureHint.tsx";
import { LibraryRoots } from "../components/LibraryRoots.tsx";
import { MelodyManiaSection } from "../components/MelodyManiaSection.tsx";
import { thrownErrorText } from "../errorText.ts";
import { useIpcEvent } from "../hooks.ts";
import {
  aufloesenSprache,
  type Katalog,
  type Sprache,
  SPRACH_NAMEN,
  SPRACHEN,
  useSprache,
  useT,
} from "../i18n/index.tsx";
import { COFFEE_URL, GITHUB_URL } from "../supportPrompt.ts";
import { saveAutoApply, useAutoApply } from "../usdbAutoApply.ts";
import { formFromConfig, settingsFormDirty } from "./settingsForm.ts";

const BROWSERS = [
  "edge",
  "chrome",
  "firefox",
  "brave",
  "chromium",
  "opera",
  "vivaldi",
] as const;

const sourceLabel = (
  t: Katalog,
  s: "system" | "managed" | "missing",
): string =>
  s === "system"
    ? t.settings.sourceSystem
    : s === "managed"
      ? t.settings.sourceManaged
      : t.settings.sourceMissing;

const envLabel = (t: Katalog, s: EnvironmentStatus): string =>
  s.state === "ready"
    ? t.settings.envReady(
        s.torchVariante?.startsWith("cu") ? "GPU" : "CPU",
        s.pythonVersion ?? "?",
      )
    : s.state === "outdated"
      ? t.settings.envOutdated
      : s.state === "broken"
        ? t.settings.envBroken(s.fehler?.schritt ?? "?")
        : t.settings.envMissing;

const updateLabel = (t: Katalog, u: UpdateState): string => {
  switch (u.phase) {
    case "disabled":
      return t.settings.updateDisabled;
    case "checking":
      return t.settings.updateChecking;
    case "uptodate":
      return t.settings.updateUptodate;
    case "available":
      return t.settings.updateAvailable(u.version);
    case "downloading":
      return t.settings.updateDownloading(u.version);
    case "ready":
      return t.settings.updateReady(u.version);
    case "error":
      return "";
    default:
      return t.settings.updateNotChecked;
  }
};

/** Whether the USDB update check takes safe updates over by itself (default off). */
const UsdbAutoApplySetting: FC = () => {
  const t = useT();
  const autoApply = useAutoApply();
  return (
    <div data-tour="auto-apply" style={{ marginBottom: 18, maxWidth: 560 }}>
      <label className="row-inline" style={{ gap: 6 }}>
        <input
          type="checkbox"
          checked={autoApply}
          onChange={(e) => saveAutoApply(e.target.checked)}
        />
        {t.settings.usdbAutoApply}
      </label>
      <p className="muted" style={{ marginTop: 4 }}>
        {t.settings.usdbAutoApplyHint}
      </p>
    </div>
  );
};

export const SettingsView: FC<{
  initialConfig: AppConfig | null;
  version: string;
  update: UpdateState;
  /** Applies the picked language immediately, before the config is saved. */
  onSprache: (s: Sprache) => void;
  /** Starts the guided tour again. */
  onTour: () => void;
  /** Opens this version's what's new; absent when it has none. */
  onNews?: () => void;
}> = ({ initialConfig, version, update, onSprache, onTour, onNews }) => {
  const t = useT();
  const sprache = useSprache();
  // Owned by the library section; never a local copy that could go stale.
  const downloadDir = initialConfig?.downloadDir ?? "";
  const [startForm] = useState(() => formFromConfig(initialConfig));
  const [browser, setBrowser] = useState(startForm.browser);
  const [genreProvider, setGenreProvider] = useState(startForm.genreProvider);
  const [lastfmApiKey, setLastfmApiKey] = useState(startForm.lastfmApiKey);
  const [folderLayout, setFolderLayout] = useState(startForm.folderLayout);
  const [downloadConcurrency, setDownloadConcurrency] = useState(
    startForm.downloadConcurrency,
  );
  const [videoQuality, setVideoQuality] = useState(startForm.videoQuality);
  // The tour switches views and so unmounts this form: unsaved edits would
  // be lost without a word, so the tour waits until they are saved.
  const unsaved = settingsFormDirty(
    {
      browser,
      genreProvider,
      lastfmApiKey,
      folderLayout,
      downloadConcurrency,
      videoQuality,
    },
    initialConfig,
  );
  const [saved, setSaved] = useState(false);
  const [binaries, setBinaries] = useState<BinariesStatus | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [env, setEnv] = useState<EnvironmentStatus | null>(null);
  const [envInstalling, setEnvInstalling] = useState(false);
  const [envError, setEnvError] = useState<string | null>(null);

  useEffect(() => {
    void window.ultrastar.binariesStatus().then(setBinaries);
    // Live-Updates (z.B. nach Erststart-Auto-Install im Main-Prozess)
    return window.ultrastar.on("event:binariesStatus", setBinaries);
  }, []);

  useEffect(() => {
    void window.ultrastar.environmentStatus().then(setEnv);
    return window.ultrastar.on("event:environmentStatus", setEnv);
  }, []);

  const binariesProgress = useIpcEvent("event:binariesProgress", null);
  const envProgress = useIpcEvent("event:environmentProgress", null);
  // An install started elsewhere (the create view, or before this view was
  // opened) is known here only through its progress events.
  const envBusy = envInstalling || envProgress !== null;

  const save = async (): Promise<void> => {
    await window.ultrastar.settingsSave({
      downloadDir,
      browser,
      genreProvider,
      lastfmApiKey: lastfmApiKey || undefined,
      folderLayout,
      downloadConcurrency,
      videoQuality,
      uiLanguage: sprache,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const install = async (force: boolean): Promise<void> => {
    setInstalling(true);
    setInstallError(null);
    try {
      await window.ultrastar.binariesInstall(force);
    } catch (e) {
      setInstallError(thrownErrorText(t, e));
    } finally {
      setInstalling(false);
    }
  };

  const envInstall = async (force: boolean): Promise<void> => {
    setEnvInstalling(true);
    setEnvError(null);
    try {
      setEnv(await window.ultrastar.environmentInstall(force));
    } catch (e) {
      setEnvError(thrownErrorText(t, e));
    } finally {
      setEnvInstalling(false);
    }
  };

  const anythingMissing =
    binaries !== null &&
    (binaries.ytDlp === "missing" ||
      binaries.ffmpeg === "missing" ||
      binaries.deno === "missing");
  const anythingManaged =
    binaries !== null &&
    (binaries.ytDlp === "managed" ||
      binaries.ffmpeg === "managed" ||
      binaries.deno === "managed");

  const beispielPfad = `${downloadDir || "…"}\\${
    folderLayout === "artist"
      ? "ABBA\\ABBA_-_Waterloo"
      : folderLayout === "letter"
        ? "A\\ABBA_-_Waterloo"
        : "ABBA_-_Waterloo"
  }`;

  return (
    <div>
      <h2>{t.settings.title}</h2>

      <LibraryRoots config={initialConfig} />
      <UsdbAutoApplySetting />

      <h3>{t.settings.cookieBrowser}</h3>
      <p className="muted" style={{ maxWidth: 560 }}>
        {t.settings.cookieBrowserHint}
      </p>
      <select
        className="input"
        style={{ width: 240, marginBottom: 18 }}
        value={browser}
        onChange={(e) => setBrowser(e.target.value)}
      >
        {BROWSERS.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
      </select>

      <h3>{t.settings.downloads}</h3>
      <label className="muted" htmlFor="folder-layout">
        {t.settings.folderLayoutLabel}
      </label>
      <select
        id="folder-layout"
        className="input"
        style={{ width: 360, display: "block", marginBottom: 4 }}
        value={folderLayout}
        onChange={(e) => setFolderLayout(e.target.value)}
      >
        <option value="flat">{t.settings.layoutFlat}</option>
        <option value="artist">{t.settings.layoutArtist}</option>
        <option value="letter">{t.settings.layoutLetter}</option>
      </select>
      <p className="muted" style={{ marginTop: 0 }}>
        {t.settings.example(beispielPfad)}
      </p>
      <div className="row" style={{ marginBottom: 18 }}>
        <label className="row-inline muted" style={{ gap: 6 }}>
          {t.settings.parallelDownloads}
          <select
            className="input"
            value={String(downloadConcurrency)}
            onChange={(e) => setDownloadConcurrency(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="row-inline muted" style={{ gap: 6 }}>
          {t.settings.videoQuality}
          <select
            className="input"
            value={videoQuality}
            onChange={(e) => setVideoQuality(e.target.value)}
          >
            <option value="720">{t.settings.quality720}</option>
            <option value="1080">{t.settings.quality1080}</option>
            <option value="best">{t.settings.qualityBest}</option>
          </select>
        </label>
      </div>

      <h3>{t.settings.genreSource}</h3>
      <p className="muted" style={{ maxWidth: 560 }}>
        {t.settings.genreSourceHint}
      </p>
      <select
        className="input"
        style={{ width: 240, marginBottom: 8 }}
        value={genreProvider}
        onChange={(e) => setGenreProvider(e.target.value)}
      >
        <option value="deezer">{t.settings.providerDeezer}</option>
        <option value="lastfm">{t.settings.providerLastfm}</option>
        <option value="musicbrainz">{t.settings.providerMusicbrainz}</option>
      </select>
      {genreProvider === "lastfm" && (
        <input
          className="input"
          style={{ width: 360, display: "block", marginBottom: 8 }}
          placeholder={t.settings.lastfmKeyPlaceholder}
          value={lastfmApiKey}
          onChange={(e) => setLastfmApiKey(e.target.value)}
        />
      )}

      <div className="row" style={{ marginBottom: 28 }}>
        <button
          className="btn primary"
          type="button"
          onClick={() => void save()}
        >
          {t.settings.save}
        </button>
        {saved && (
          <span className="check row-inline">
            <Check size={14} aria-hidden /> {t.settings.saved}
          </span>
        )}
      </div>

      <h3>{t.settings.tools}</h3>
      {binaries === null ? (
        <p className="muted">{t.settings.checking}</p>
      ) : (
        <>
          <p>
            yt-dlp: <strong>{sourceLabel(t, binaries.ytDlp)}</strong> · ffmpeg:{" "}
            <strong>{sourceLabel(t, binaries.ffmpeg)}</strong> · Deno:{" "}
            <strong>{sourceLabel(t, binaries.deno)}</strong>
          </p>
          <div className="row" style={{ marginBottom: 8 }}>
            <button
              className="btn"
              type="button"
              disabled={clearingCache}
              onClick={() => {
                setClearingCache(true);
                void window.ultrastar
                  .coversClearCache()
                  .then((r) =>
                    setCacheMessage(t.settings.coversDeleted(r.deletedFiles)),
                  )
                  .finally(() => setClearingCache(false));
              }}
            >
              <Trash2 size={14} aria-hidden />
              {t.settings.clearCoverCache}
            </button>
            {cacheMessage && <span className="muted">{cacheMessage}</span>}
          </div>
          <div className="row">
            {anythingMissing && (
              <button
                className="btn primary"
                type="button"
                disabled={installing}
                onClick={() => void install(false)}
              >
                {installing ? (
                  t.settings.installing
                ) : (
                  <>
                    <Download size={14} aria-hidden />
                    {t.settings.installMissingTools}
                  </>
                )}
              </button>
            )}
            {anythingManaged && (
              <button
                className="btn"
                type="button"
                disabled={installing}
                onClick={() => void install(true)}
              >
                {installing ? (
                  t.settings.updating
                ) : (
                  <>
                    <RefreshCw size={14} aria-hidden />
                    {t.settings.updateNow}
                  </>
                )}
              </button>
            )}
          </div>
          {anythingMissing && (
            <p className="muted">
              {t.settings.manualBefore}
              <a href="https://github.com/yt-dlp/yt-dlp#installation">yt-dlp</a>{" "}
              · <a href="https://www.gyan.dev/ffmpeg/builds/">ffmpeg</a> ·{" "}
              <a href="https://docs.deno.com/runtime/getting_started/installation/">
                Deno
              </a>
              {t.settings.manualAfter}
            </p>
          )}
          {binariesProgress && (
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted">{binariesProgress.name}</span>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.round(binariesProgress.percent * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
          {installError && <div className="error-banner">{installError}</div>}
        </>
      )}

      <h3 style={{ marginTop: 28 }}>{t.settings.aiEnv}</h3>
      {env === null ? (
        <p className="muted">{t.settings.checking}</p>
      ) : (
        <>
          <p>
            {t.settings.statusLabel} <strong>{envLabel(t, env)}</strong>
          </p>
          {env.state === "broken" && env.fehler && (
            <>
              <p className="muted" style={{ overflowWrap: "anywhere" }}>
                {t.settings.lastError(env.fehler.detail)}
              </p>
              <FailureHint detail={env.fehler.detail} />
            </>
          )}
          <div className="row">
            {env.state !== "ready" && (
              <button
                className="btn primary"
                type="button"
                disabled={envBusy}
                onClick={() => void envInstall(false)}
              >
                {envBusy ? (
                  t.settings.settingUp
                ) : (
                  <>
                    <Download size={14} aria-hidden />
                    {env.state === "outdated"
                      ? t.settings.updateNow
                      : env.state === "broken"
                        ? t.settings.retry
                        : t.settings.setupAiEnv}
                  </>
                )}
              </button>
            )}
            {env.state === "ready" && (
              <button
                className="btn"
                type="button"
                disabled={envBusy}
                onClick={() => void envInstall(true)}
              >
                <RefreshCw size={14} aria-hidden />
                {t.settings.reinstall}
              </button>
            )}
            {envBusy && (
              <button
                className="btn"
                type="button"
                onClick={() => void window.ultrastar.environmentCancel()}
              >
                {t.settings.cancel}
              </button>
            )}
          </div>
          {envProgress && (
            <div className="row" style={{ marginTop: 8 }}>
              <span className="muted" id="env-step">
                {(t.settings.step as Record<string, string>)[
                  envProgress.schritt
                ] ?? envProgress.schritt}
                {envProgress.detail ? ` – ${envProgress.detail}` : ""}
              </span>
              {envProgress.prozent !== null ? (
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-labelledby="env-step"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(envProgress.prozent * 100)}
                >
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.round(envProgress.prozent * 100)}%`,
                    }}
                  />
                </div>
              ) : (
                // Steps like the package install report no percentage.
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-labelledby="env-step"
                >
                  <div className="progress-fill indeterminate" />
                </div>
              )}
            </div>
          )}
          {envError && <div className="error-banner">{envError}</div>}
        </>
      )}

      <MelodyManiaSection />

      <h3 style={{ marginTop: 28 }}>{t.settings.language}</h3>
      <div className="row">
        <select
          className="input"
          style={{ width: 240 }}
          aria-label={t.settings.language}
          value={sprache}
          onChange={(e) => onSprache(aufloesenSprache(e.target.value))}
        >
          {SPRACHEN.map((code) => (
            <option key={code} value={code}>
              {SPRACH_NAMEN[code]}
            </option>
          ))}
        </select>
      </div>

      <h3 style={{ marginTop: 28 }}>{t.settings.app}</h3>
      <p className="muted">{t.settings.appVersion(version)}</p>

      <div className="row" style={{ marginTop: 8 }}>
        <button
          className="btn"
          type="button"
          onClick={() => void window.ultrastar.updateCheck()}
          disabled={
            update.phase === "checking" || update.phase === "downloading"
          }
        >
          <RefreshCw size={16} /> {t.settings.checkUpdates}
        </button>
        {update.phase === "available" && (
          <button
            className="btn primary"
            type="button"
            onClick={() => void window.ultrastar.updateDownload()}
          >
            <Download size={16} /> {t.settings.downloadVersion(update.version)}
          </button>
        )}
        {update.phase === "ready" && (
          <button
            className="btn primary"
            type="button"
            onClick={() => void window.ultrastar.updateInstall()}
          >
            <Check size={16} /> {t.settings.restartAndInstall}
          </button>
        )}
        <span className="muted">{updateLabel(t, update)}</span>
      </div>
      {update.phase === "downloading" && (
        <div className="row" style={{ marginTop: 8 }}>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.round(update.percent * 100)}%` }}
            />
          </div>
          <span className="muted">{Math.round(update.percent * 100)}%</span>
        </div>
      )}
      {update.phase === "error" && (
        <div className="error-banner">{update.message}</div>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <button
          className="btn"
          type="button"
          data-return-focus="tour-again"
          disabled={unsaved}
          onClick={onTour}
        >
          <MapIcon size={16} /> {t.tour.again}
        </button>
        {onNews && (
          <button
            className="btn"
            type="button"
            data-return-focus="show-news"
            disabled={unsaved}
            onClick={onNews}
          >
            <Sparkles size={16} /> {t.tour.showNews}
          </button>
        )}
        {unsaved && <span className="muted">{t.tour.saveFirst}</span>}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <a
          className="btn"
          href={bugReportUrl({
            version,
            userAgent: navigator.userAgent,
            uiLanguage: t.locale,
            binaries,
            env,
          })}
        >
          <Bug size={16} /> {t.settings.reportBug}
        </a>
        <span className="muted">{t.settings.reportBugHint}</span>
      </div>

      <h3 style={{ marginTop: 28 }}>{t.settings.supportProject}</h3>
      <div className="row">
        <a className="btn" href={GITHUB_URL}>
          <Star size={16} /> {t.support.star}
        </a>
        <a className="btn" href={COFFEE_URL}>
          <Coffee size={16} /> {t.support.coffee}
        </a>
      </div>
    </div>
  );
};

export default SettingsView;
