/**
 * The library's "refresh USDB quality data" action: button, one-line
 * explanation, progress with cancel and the result. It subscribes to its own
 * progress channel, so a tick re-renders this block and not the song list.
 */
import { BadgeCheck } from "lucide-react";
import { type FC, useState } from "react";
import type { UsdbQualityResult } from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useIpcEvent } from "../hooks.ts";
import { useT } from "../i18n/index.tsx";

export const UsdbQualityRefresh: FC<{
  /** Newest `usdbQualityAt` of the library, null when no entry has one. */
  lastAt: string | null;
}> = ({ lastAt }) => {
  const t = useT();
  const zahl = (n: number): string => n.toLocaleString(t.locale);
  // Main's progress says whether a refresh runs, also after a view change.
  const progress = useIpcEvent("event:usdbQualityProgress", null);
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState<UsdbQualityResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = starting || progress !== null;

  const run = async (): Promise<void> => {
    setStarting(true);
    setResult(null);
    setError(null);
    try {
      setResult(await window.ultrastar.usdbQualityRefresh());
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setStarting(false);
    }
  };

  const progressText = (): string => {
    if (!progress) return t.downloaded.qualityRefreshing;
    if (progress.phase === "saving") return t.downloaded.qualitySaving;
    const pages =
      progress.phase === "songcheck"
        ? t.downloaded.qualitySongcheckList
        : t.downloaded.qualityRatingList;
    return (
      pages(zahl(progress.done), zahl(progress.total)) +
      (progress.pauseMinutes !== undefined
        ? t.downloaded.qualityPaused(progress.pauseMinutes)
        : "")
    );
  };

  return (
    <div className="usdb-quality" style={{ marginBottom: 10 }}>
      <div className="row" style={{ marginBottom: 6 }}>
        <button
          className="btn"
          type="button"
          disabled={running}
          onClick={() => void run()}
        >
          <BadgeCheck size={14} aria-hidden />
          {running ? t.downloaded.qualityRefreshing : t.downloaded.qualityRefresh}
        </button>
        <span className="muted">
          {t.downloaded.qualityHint}
          {lastAt !== null &&
            t.downloaded.qualityLast(
              new Date(lastAt).toLocaleDateString(t.locale),
            )}
        </span>
      </div>
      {running && (
        <div className="row" role="status" style={{ marginBottom: 6 }}>
          <span className="muted">{progressText()}</span>
          {progress && progress.phase !== "saving" && (
            <>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%`,
                  }}
                />
              </div>
              <button
                className="btn small"
                type="button"
                onClick={() => void window.ultrastar.usdbQualityCancel()}
              >
                {t.downloaded.cancel}
              </button>
            </>
          )}
        </div>
      )}
      {error && <div className="error-banner">{error}</div>}
      {result && !running && (
        <p className="muted">
          {t.downloaded.qualityResult(zahl(result.updated), zahl(result.pages))}
          {result.songcheckComplete ? "" : t.downloaded.qualitySongcheckOpen}
          {result.cancelled ? t.downloaded.enrichCancelled : ""}
        </p>
      )}
    </div>
  );
};

export default UsdbQualityRefresh;
