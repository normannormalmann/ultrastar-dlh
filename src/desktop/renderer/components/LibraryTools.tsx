import { useEffect, useMemo, useRef, useState } from "react";
import type { ResolvedEntry } from "../../shared/ipcContract.ts";
import type {
  LibraryIssue,
  LibraryReport,
} from "../../../core/library/inspect.ts";
import type { UsdbUpdate } from "../../../core/library/usdbUpdates.ts";
import { thrownErrorText } from "../errorText.ts";
import { type Katalog, useT } from "../i18n/index.tsx";
import { useIpcEvent } from "../hooks.ts";
import { cleanableSurplus } from "../views/libraryView.ts";
import { StemTools } from "./StemTools.tsx";

type Update = UsdbUpdate & { proposedText?: string };

/** One finding as a sentence in the UI language. */
const issueText = (t: Katalog, issue: LibraryIssue): string =>
  t.library.issue[issue.code](
    issue,
    issue.media ? t.library.media[issue.media] : "",
  );

const issueKey = (issue: LibraryIssue): string =>
  [
    issue.file,
    issue.code,
    issue.media ?? "",
    issue.track ?? "",
    issue.note ?? "",
  ].join("|");

/** Progress of a running inspection, next to its button. */
const InspectStatus = () => {
  const t = useT();
  const progress = useIpcEvent("event:inspectProgress", null);
  if (!progress) return null;
  const zahl = (n: number): string => n.toLocaleString(t.locale);
  return (
    <span role="status">
      {progress.phase === "walking"
        ? t.library.inspectWalking(zahl(progress.current))
        : t.library.inspectChecking(
            zahl(progress.current),
            zahl(progress.total ?? 0),
          )}
    </span>
  );
};

/**
 * Folders with more than one list entry, apart from the file findings, with
 * a bulk cleanup that asks once inside the button row.
 */
const DuplicateEntries = ({
  issues,
  disabled,
  onForget,
  onForgetAll,
}: {
  issues: LibraryIssue[];
  disabled: boolean;
  onForget: (songDir: string) => void;
  onForgetAll: () => void;
}) => {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const zahl = (n: number): string => n.toLocaleString(t.locale);
  const surplus = cleanableSurplus(issues);
  return (
    <section className="library-duplicate-entries">
      <h3>{t.library.duplicateEntries(zahl(issues.length))}</h3>
      <p className="muted">{t.library.duplicateEntriesHint}</p>
      <div className="row">
        {confirming ? (
          <>
            <span>{t.library.confirmForgetAll(surplus, zahl(surplus))}</span>
            <button
              type="button"
              className="btn small"
              disabled={disabled}
              onClick={() => {
                setConfirming(false);
                onForgetAll();
              }}
            >
              {t.library.confirmYes}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setConfirming(false)}
            >
              {t.library.confirmNo}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn small"
            disabled={disabled || surplus === 0}
            onClick={() => setConfirming(true)}
          >
            {t.library.forgetAll}
          </button>
        )}
      </div>
      <details open={issues.length <= 10}>
        <summary>{t.library.showEntries}</summary>
        <ul>
          {issues.map((issue) => (
            <li key={issueKey(issue)}>
              {issueText(t, issue)}
              {issue.conflictIds && (
                <>
                  <br />
                  <strong>
                    {t.library.usdbConflict(issue.conflictIds.join(", "))}
                  </strong>
                </>
              )}
              <br />
              <small>{issue.file}</small>{" "}
              <button
                type="button"
                className="btn small"
                disabled={disabled}
                onClick={() => onForget(issue.songDir ?? "")}
              >
                {t.library.forgetEntry}
              </button>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
};

export const LibraryTools = ({ entries }: { entries: ResolvedEntry[] }) => {
  const t = useT();
  const [report, setReport] = useState<LibraryReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [updates, setUpdates] = useState<Update[]>([]);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [limit, setLimit] = useState(100);
  const [applying, setApplying] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState(false);
  const [cleaned, setCleaned] = useState<number | null>(null);
  // Also true when the run was started before the view was left.
  const inspecting = useIpcEvent("event:inspectProgress", null) !== null;
  const cancel = useRef(false);
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );

  // Offline folders cannot be checked; they would only show up as errors.
  const usdbSongs = useMemo(
    () => entries.filter((e) => e.apiId > 0 && !e.offline),
    [entries],
  );

  const inspect = async () => {
    setBusy(true);
    setError("");
    setCleaned(null);
    try {
      setReport(await window.ultrastar.libraryInspect());
      setLimit(100);
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setBusy(false);
    }
  };
  const checkUpdates = async () => {
    cancel.current = false;
    setChecking(true);
    setUpdates([]);
    setError("");
    const songs = usdbSongs;
    setProgress({ current: 0, total: songs.length });
    for (const [index, song] of songs.entries()) {
      if (cancel.current) break;
      try {
        const result = await window.ultrastar.libraryUsdbCheck(song.songDir);
        if (!cancel.current && result.status !== "current")
          setUpdates((previous) => [...previous, result]);
      } catch (e) {
        if (!cancel.current)
          setUpdates((previous) => [
            ...previous,
            { ...song, status: "error", message: thrownErrorText(t, e) },
          ]);
      }
      if (cancel.current) break;
      setProgress({ current: index + 1, total: songs.length });
      // Keep a large archive from hammering USDB.
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    setChecking(false);
  };
  // No confirmation: only the list entry goes, never a file.
  const forget = async (songDir: string) => {
    setForgetting(true);
    setError("");
    try {
      await window.ultrastar.libraryForgetEntry(songDir);
      setReport(
        (previous) =>
          previous && {
            ...previous,
            issues: previous.issues.filter(
              (issue) =>
                issue.code !== "duplicateEntry" || issue.songDir !== songDir,
            ),
          },
      );
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setForgetting(false);
    }
  };
  const forgetAll = async () => {
    setForgetting(true);
    setError("");
    try {
      const { removed } = await window.ultrastar.libraryForgetDuplicates();
      setCleaned(removed);
      setReport(
        (previous) =>
          previous && {
            ...previous,
            issues: previous.issues.filter(
              (issue) =>
                issue.code !== "duplicateEntry" || issue.conflictIds,
            ),
          },
      );
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setForgetting(false);
    }
  };
  const duplicateEntries =
    report?.issues.filter((issue) => issue.code === "duplicateEntry") ?? [];
  const issues =
    report?.issues.filter((issue) => issue.code !== "duplicateEntry") ?? [];
  const apply = async (update: Update, keepLocal = false) => {
    if (!update.localRevision || !update.remoteRevision) return;
    setApplying(update.songDir);
    setError("");
    try {
      await window.ultrastar.libraryUsdbApply({
        songDir: update.songDir,
        localRevision: update.localRevision,
        remoteRevision: update.remoteRevision,
        keepLocal,
      });
      setUpdates((previous) =>
        previous.filter((item) => item.songDir !== update.songDir),
      );
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setApplying(null);
    }
  };
  return (
    <section className="library-tools" aria-label={t.library.label}>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={busy || inspecting}
          onClick={() => void inspect()}
        >
          {busy || inspecting ? t.library.inspecting : t.library.inspect}
        </button>
        <InspectStatus />
        <button
          type="button"
          className="btn"
          disabled={checking}
          onClick={() => void checkUpdates()}
        >
          {t.library.checkUpdates(usdbSongs.length)}
        </button>
        {checking && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              cancel.current = true;
            }}
          >
            {t.library.stopCheck}
          </button>
        )}
        {progress && (
          <span role="status">
            {t.library.usdbProgress(progress.current, progress.total, checking)}
          </span>
        )}
      </div>
      <p className="muted">{t.library.scope}</p>
      {error && (
        <p role="alert" className="editor-error">
          {error}
        </p>
      )}
      {report && (
        <details open>
          <summary>
            {t.library.summary(
              report.scanned,
              issues.length,
              report.duplicates.length,
            )}
          </summary>
          {report.issues.length === 0 && cleaned === null && (
            <p>{t.library.noIssues}</p>
          )}
          {cleaned !== null && (
            <p role="status">
              {t.library.cleaned(cleaned, cleaned.toLocaleString(t.locale))}
            </p>
          )}
          {duplicateEntries.length > 0 && (
            <DuplicateEntries
              issues={duplicateEntries}
              disabled={forgetting}
              onForget={(songDir) => void forget(songDir)}
              onForgetAll={() => void forgetAll()}
            />
          )}
          <ul>
            {issues.slice(0, limit).map((issue) => (
              <li key={issueKey(issue)}>
                <strong>{t.library.severity[issue.severity]}</strong>:{" "}
                {issueText(t, issue)}
                <br />
                <small>{issue.file}</small>
              </li>
            ))}
          </ul>
          {issues.length > limit && (
            <button
              type="button"
              className="btn"
              onClick={() => setLimit((value) => value + 100)}
            >
              {t.library.moreIssues}
            </button>
          )}
          {report.duplicates.slice(0, limit).map((group) => (
            <details key={group[0]?.file}>
              <summary>
                {group[0]?.artist} – {group[0]?.title} (
                {t.library.folders(group.length)})
              </summary>
              <p className="muted">{t.library.duplicateHint}</p>
              <ul>
                {group.map((song) => (
                  <li key={song.file}>
                    {song.songDir}{" "}
                    <button
                      type="button"
                      className="btn small"
                      onClick={() =>
                        void window.ultrastar
                          .openFolder(song.songDir)
                          .catch((e) => setError(thrownErrorText(t, e)))
                      }
                    >
                      {t.library.openFolder}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {report.duplicates.length > limit && (
            <button
              type="button"
              className="btn"
              onClick={() => setLimit((value) => value + 100)}
            >
              {t.library.moreDuplicates}
            </button>
          )}
        </details>
      )}
      {progress && !checking && updates.length === 0 && (
        <p>{t.library.noUpdates}</p>
      )}
      {updates.map((update) => (
        <details key={update.songDir}>
          <summary>
            {update.artist} – {update.title}:{" "}
            {update.status === "available"
              ? t.library.status.available
              : update.status === "unknown"
                ? t.library.status.unknown
                : t.library.status.error}
          </summary>
          <p>{update.songDir}</p>
          {update.message && <p>{update.message}</p>}
          {update.baseText && (
            <details>
              <summary>{t.library.baseVersion}</summary>
              <pre className="library-update-preview">{update.baseText}</pre>
            </details>
          )}
          {update.localText && (
            <details>
              <summary>{t.library.localVersion}</summary>
              <pre className="library-update-preview">{update.localText}</pre>
            </details>
          )}
          {update.conflict && <p role="alert">{t.library.conflict}</p>}
          {update.proposedText && (
            <>
              <p>
                {update.status === "unknown"
                  ? `${t.library.unknownBaseHint} `
                  : ""}
                {t.library.replaceHint}
              </p>
              <pre className="library-update-preview">
                {update.proposedText}
              </pre>
              <button
                type="button"
                className="btn"
                disabled={applying !== null}
                onClick={() => void apply(update)}
              >
                {applying === update.songDir
                  ? t.library.applying
                  : t.library.apply}
              </button>
              <button
                type="button"
                className="btn"
                disabled={applying !== null}
                onClick={() => void apply(update, true)}
              >
                {t.library.keepLocal}
              </button>
            </>
          )}
        </details>
      ))}
      <StemTools />
    </section>
  );
};
