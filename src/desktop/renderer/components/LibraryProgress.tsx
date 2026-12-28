/**
 * Progress lines of the library view. Each subscribes to its own channel, so
 * a progress tick re-renders only the line and not the song list.
 */
import type { FC } from "react";
import { useIpcEvent } from "../hooks.ts";
import { useT } from "../i18n/index.tsx";

export const EnrichProgress: FC = () => {
  const t = useT();
  const progress = useIpcEvent("event:genreEnrichProgress", null);
  if (!progress) return null;
  return (
    <div className="row" style={{ marginBottom: 10 }}>
      <span className="muted">
        {t.downloaded.enrichProgress(
          progress.current,
          progress.total,
          progress.enriched,
        )}
      </span>
      <button
        className="btn small"
        type="button"
        onClick={() => void window.ultrastar.genresCancel()}
      >
        {t.downloaded.cancel}
      </button>
    </div>
  );
};

const ProgressLine: FC<{ text: string; current: number; total: number }> = ({
  text,
  current,
  total,
}) => (
  <div className="row" style={{ marginBottom: 10 }}>
    <span className="muted">{text}</span>
    <div className="progress-track">
      <div
        className="progress-fill"
        style={{ width: `${Math.round((current / Math.max(total, 1)) * 100)}%` }}
      />
    </div>
  </div>
);

/** Archive import and library refresh. */
export const ScanProgress: FC = () => {
  const t = useT();
  const zahl = (n: number): string => n.toLocaleString(t.locale);
  const importProgress = useIpcEvent("event:archiveImportProgress", null);
  const refreshProgress = useIpcEvent("event:libraryRefreshProgress", null);
  return (
    <>
      {importProgress && (
        <ProgressLine
          text={t.downloaded.scanningArchive(
            zahl(importProgress.current),
            zahl(importProgress.total),
          )}
          current={importProgress.current}
          total={importProgress.total}
        />
      )}
      {refreshProgress && (
        <ProgressLine
          text={t.downloaded.checkingLibrary(
            zahl(refreshProgress.current),
            zahl(refreshProgress.total),
          )}
          current={refreshProgress.current}
          total={refreshProgress.total}
        />
      )}
    </>
  );
};
