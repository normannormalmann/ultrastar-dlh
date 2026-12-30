import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Pencil,
  RefreshCw,
  Timer,
  Wrench,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type {
  LibraryIssue,
  LibraryReport,
  LibrarySong,
} from "../../../core/library/inspect.ts";
import type { VideoGapFixResult } from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { type Katalog, useT } from "../i18n/index.tsx";
import { onSongFilesChanged } from "../libraryChanges.ts";
import { useIpcEvent } from "../hooks.ts";
import { cleanableSurplus } from "../views/libraryView.ts";
import { useOpenEditor } from "./editor/openEditor.ts";
import {
  fixableOverlaps,
  groupIssues,
  type IssueGroup,
  songDirOf,
  songDirsOf,
  withoutFixedOverlaps,
  videoGapOutcome,
  withoutFixedVideoGaps,
} from "./issueGroups.ts";
import { StemTools } from "./StemTools.tsx";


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
              className="btn"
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
              className="btn"
              onClick={() => setConfirming(false)}
            >
              {t.library.confirmNo}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn"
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
                className="btn"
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

const PAGE = 100;

/** A long list shows PAGE rows more per click, inside its own box. */
const Paged = <T,>({
  items,
  more,
  children,
}: {
  items: readonly T[];
  more: string;
  children: (shown: readonly T[]) => ReactNode;
}) => {
  const [limit, setLimit] = useState(PAGE);
  return (
    <>
      {children(items.slice(0, limit))}
      {items.length > limit && (
        <button
          type="button"
          className="btn"
          onClick={() => setLimit((value) => value + PAGE)}
        >
          {more}
        </button>
      )}
    </>
  );
};

/**
 * One kind of finding: a bordered box, closed by default, whose header
 * keeps the group's actions in reach while the rows stay folded away.
 */
const GroupBox = ({
  heading,
  error,
  actions,
  children,
}: {
  heading: string;
  error: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className={`library-issue-group${error ? " is-error" : ""}`}>
      <div className="library-issue-group-header">
        <h3>
          <button
            type="button"
            className="library-issue-group-toggle"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <Chevron size={16} aria-hidden />
            {heading}
          </button>
        </h3>
        {actions}
      </div>
      {open && <div className="library-issue-group-body">{children}</div>}
    </section>
  );
};

const folderName = (songDir: string): string =>
  songDir.split(/[\\/]/).pop() ?? songDir;

const OpenFolderButton = ({
  songDir,
  onError,
}: {
  songDir: string;
  onError: (e: unknown) => void;
}) => {
  const t = useT();
  return (
    <button
      type="button"
      className="btn"
      onClick={() => void window.ultrastar.openFolder(songDir).catch(onError)}
    >
      <FolderOpen size={14} aria-hidden />
      {t.library.openFolder}
    </button>
  );
};

/** Rows of one group, with the per-row way to deal with that kind. */
const IssueRows = ({
  issues,
  onError,
  videoGap,
}: {
  issues: readonly LibraryIssue[];
  onError: (e: unknown) => void;
  /** The per-song video offset repair, for videoGapUnshifted rows. */
  videoGap?: { disabled: boolean; onFix: (songDirs: string[]) => void };
}) => {
  const t = useT();
  const openEditor = useOpenEditor();
  return (
    <Paged items={issues} more={t.library.moreIssues}>
      {(shown) => (
        <ul className="library-issue-rows">
          {shown.map((issue) => {
            const songDir = songDirOf(issue);
            const editable =
              issue.code === "noteOverlap" ||
              issue.code === "noteInvalid" ||
              issue.code === "unreadable";
            return (
              <li key={issueKey(issue)}>
                {issueText(t, issue)}
                <br />
                <small>{issue.file}</small>
                <div className="row">
                  {editable && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        openEditor({ songDir, heading: folderName(songDir) })
                      }
                    >
                      <Pencil size={14} aria-hidden />
                      {t.library.openInEditor}
                    </button>
                  )}
                  {issue.code === "mediaMissing" && (
                    <OpenFolderButton songDir={songDir} onError={onError} />
                  )}
                  {issue.code === "videoGapUnshifted" && videoGap && (
                    <button
                      type="button"
                      className="btn"
                      disabled={videoGap.disabled}
                      onClick={() => videoGap.onFix([songDir])}
                    >
                      <Timer size={14} aria-hidden />
                      {t.library.fixVideoGap}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Paged>
  );
};

/** "Fix simple overlaps" with its inline two-step confirmation. */
const FixOverlapsAction = ({
  issues,
  disabled,
  onFix,
}: {
  issues: readonly LibraryIssue[];
  disabled: boolean;
  onFix: (songDirs: string[]) => void;
}) => {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const { notes, songDirs } = fixableOverlaps(issues);
  if (confirming)
    return (
      <span className="row">
        <span>{t.library.confirmFixOverlaps(notes, songDirs.length)}</span>
        <button
          type="button"
          className="btn"
          disabled={disabled}
          onClick={() => {
            setConfirming(false);
            onFix(songDirs);
          }}
        >
          {t.library.confirmYes}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setConfirming(false)}
        >
          {t.library.confirmNo}
        </button>
      </span>
    );
  return (
    <button
      type="button"
      className="btn"
      disabled={disabled || notes === 0}
      onClick={() => setConfirming(true)}
    >
      <Wrench size={14} aria-hidden />
      {disabled ? t.library.fixingOverlaps : t.library.fixOverlaps}
    </button>
  );
};

/** "Fix all" for the video offset group, with an inline confirmation. */
const FixVideoGapAction = ({
  issues,
  disabled,
  onFix,
}: {
  issues: readonly LibraryIssue[];
  disabled: boolean;
  onFix: (songDirs: string[]) => void;
}) => {
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const songDirs = songDirsOf(issues);
  if (confirming)
    return (
      <span className="row">
        <span>{t.library.confirmFixVideoGap(songDirs.length)}</span>
        <button
          type="button"
          className="btn"
          disabled={disabled}
          onClick={() => {
            setConfirming(false);
            onFix(songDirs);
          }}
        >
          {t.library.confirmYes}
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => setConfirming(false)}
        >
          {t.library.confirmNo}
        </button>
      </span>
    );
  return (
    <button
      type="button"
      className="btn"
      disabled={disabled || songDirs.length === 0}
      onClick={() => setConfirming(true)}
    >
      <Timer size={14} aria-hidden />
      {disabled ? t.library.fixingVideoGap : t.library.fixVideoGapAll}
    </button>
  );
};

/** Songs the video offset repair left as they were, with the reason. */
const VideoGapFailures = ({
  failures,
}: {
  failures: readonly VideoGapFixResult[];
}) => {
  const t = useT();
  if (failures.length === 0) return null;
  return (
    <ul className="library-issue-rows" role="status">
      {failures.map((failure) => (
        <li key={failure.songDir}>
          {failure.errorCode
            ? t.errors.code[failure.errorCode]
            : t.errors.code.usdbSongFailed}
          <br />
          <small>{failure.songDir}</small>
        </li>
      ))}
    </ul>
  );
};

/** Possible song duplicates: each group's folders side by side. */
const SongDuplicates = ({
  groups,
  onError,
}: {
  groups: LibrarySong[][];
  onError: (e: unknown) => void;
}) => {
  const t = useT();
  return (
    <GroupBox
      heading={t.library.groupHeading(t.library.songDuplicates, groups.length)}
      error={false}
    >
      <p className="muted">{t.library.duplicateHint}</p>
      <Paged items={groups} more={t.library.moreDuplicates}>
        {(shown) =>
          shown.map((group) => (
            <div key={group[0]?.file} className="library-song-duplicate">
              <strong>
                {group[0]?.artist} – {group[0]?.title}
              </strong>{" "}
              <span className="muted">({t.library.folders(group.length)})</span>
              <div className="library-duplicate-folders">
                {group.map((song) => (
                  <div key={song.file}>
                    <small>{song.songDir}</small>
                    <OpenFolderButton songDir={song.songDir} onError={onError} />
                  </div>
                ))}
              </div>
            </div>
          ))
        }
      </Paged>
    </GroupBox>
  );
};

export const LibraryTools = () => {
  const t = useT();
  const [report, setReport] = useState<LibraryReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fixing, setFixing] = useState(false);
  const [redownloading, setRedownloading] = useState(false);
  const [fixResult, setFixResult] = useState<string | null>(null);
  const [fixingVideoGap, setFixingVideoGap] = useState(false);
  const [videoGapResult, setVideoGapResult] = useState<string | null>(null);
  const [videoGapFailures, setVideoGapFailures] = useState<
    VideoGapFixResult[]
  >([]);
  const [redownloadResult, setRedownloadResult] = useState<string | null>(
    null,
  );
  const [forgetting, setForgetting] = useState(false);
  const [cleaned, setCleaned] = useState<number | null>(null);
  // Also true when the run was started before the view was left.
  const inspecting = useIpcEvent("event:inspectProgress", null) !== null;

  // Changed song files (trash restore, USDB apply or undo) make the report
  // stale. It stays shown with a hint; checking again is the user's call,
  // a full check of a large library takes long.
  const [stale, setStale] = useState(false);
  useEffect(() => onSongFilesChanged(() => setStale(true)), []);
  // The background USDB run applies updates by itself.
  const autoApplied =
    useIpcEvent("event:usdbUpdatesProgress", null)?.autoApplied ?? 0;
  useEffect(() => {
    if (autoApplied > 0) setStale(true);
  }, [autoApplied]);
  /** A fix at work: its status line must not be cleared by a new check. */
  const working = fixing || fixingVideoGap || redownloading || forgetting;

  const inspect = async () => {
    setBusy(true);
    setError("");
    // A change during the check may be missing from its report.
    setStale(false);
    try {
      setReport(await window.ultrastar.libraryInspect());
      setCleaned(null);
      setFixResult(null);
      setRedownloadResult(null);
      setVideoGapResult(null);
      setVideoGapFailures([]);
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setBusy(false);
    }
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
  const showError = (e: unknown): void => setError(thrownErrorText(t, e));
  const fixOverlaps = async (songDirs: string[]) => {
    setFixing(true);
    setError("");
    try {
      const result = await window.ultrastar.libraryFixOverlaps(songDirs);
      setFixResult(
        t.library.fixedOverlaps(result.notes, result.songs, result.failed),
      );
      setReport(
        (previous) =>
          previous && {
            ...previous,
            issues: withoutFixedOverlaps(previous.issues, result.fixed),
          },
      );
    } catch (e) {
      showError(e);
    } finally {
      setFixing(false);
    }
  };
  const fixVideoGap = async (songDirs: string[]) => {
    setFixingVideoGap(true);
    setError("");
    try {
      const results = await window.ultrastar.libraryFixVideoGap(songDirs);
      const { fixed, settled, failures } = videoGapOutcome(results);
      setVideoGapResult(t.library.fixedVideoGap(fixed, failures.length));
      setVideoGapFailures(failures);
      setReport(
        (previous) =>
          previous && {
            ...previous,
            issues: withoutFixedVideoGaps(previous.issues, settled),
          },
      );
    } catch (e) {
      showError(e);
    } finally {
      setFixingVideoGap(false);
    }
  };
  const redownload = async (songDirs: string[]) => {
    setRedownloading(true);
    setError("");
    try {
      const result = await window.ultrastar.libraryRedownload(songDirs);
      setRedownloadResult(
        t.library.redownloaded(
          result.added,
          result.skippedExisting,
          result.notFound,
        ),
      );
    } catch (e) {
      showError(e);
    } finally {
      setRedownloading(false);
    }
  };
  const groupActions = (group: IssueGroup): ReactNode => {
    if (group.key === "noteOverlap")
      return (
        <FixOverlapsAction
          issues={group.issues}
          disabled={fixing}
          onFix={(songDirs) => void fixOverlaps(songDirs)}
        />
      );
    if (group.key === "videoGapUnshifted")
      return (
        <FixVideoGapAction
          issues={group.issues}
          disabled={fixingVideoGap}
          onFix={(songDirs) => void fixVideoGap(songDirs)}
        />
      );
    if (group.key === "mediaMissing:audio")
      return (
        <button
          type="button"
          className="btn"
          title={t.library.redownloadHint}
          disabled={redownloading}
          aria-busy={redownloading}
          onClick={() => void redownload(songDirsOf(group.issues))}
        >
          <RefreshCw size={14} aria-hidden />
          {redownloading ? t.library.redownloading : t.library.redownload}
        </button>
      );
    return null;
  };
  const duplicateEntries =
    report?.issues.filter((issue) => issue.code === "duplicateEntry") ?? [];
  const issues =
    report?.issues.filter((issue) => issue.code !== "duplicateEntry") ?? [];
  return (
    <section className="library-tools" aria-label={t.library.label}>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={busy || inspecting || working}
          onClick={() => void inspect()}
        >
          {busy || inspecting ? t.library.inspecting : t.library.inspect}
        </button>
        <InspectStatus />
      </div>
      {report && stale && !busy && !inspecting && (
        <p role="status" className="row">
          <span className="muted">{t.library.stale}</span>
          <button
            type="button"
            className="btn"
            disabled={working}
            onClick={() => void inspect()}
          >
            <RefreshCw size={14} aria-hidden />
            {t.library.inspectAgain}
          </button>
        </p>
      )}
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
          {fixResult && <p role="status">{fixResult}</p>}
          {redownloadResult && <p role="status">{redownloadResult}</p>}
          {videoGapResult && <p role="status">{videoGapResult}</p>}
          <VideoGapFailures failures={videoGapFailures} />
          {duplicateEntries.length > 0 && (
            <DuplicateEntries
              issues={duplicateEntries}
              disabled={forgetting}
              onForget={(songDir) => void forget(songDir)}
              onForgetAll={() => void forgetAll()}
            />
          )}
          {groupIssues(issues).map((group) => (
            <GroupBox
              key={group.key}
              heading={t.library.groupHeading(
                t.library.group[group.key],
                group.issues.length,
              )}
              error={group.severity === "error"}
              actions={groupActions(group)}
            >
              {group.key === "noteOverlap" && (
                <p className="muted">{t.library.fixOverlapsHint}</p>
              )}
              {group.key === "mediaMissing:audio" && (
                <p className="muted">{t.library.redownloadHint}</p>
              )}
              {group.key === "videoGapUnshifted" && (
                <p className="muted">{t.library.videoGapHint}</p>
              )}
              {group.key === "videoGapUnfixable" && (
                <p className="muted">{t.library.videoGapUnfixableHint}</p>
              )}
              <IssueRows
                issues={group.issues}
                onError={showError}
                videoGap={{
                  disabled: fixingVideoGap,
                  onFix: (songDirs) => void fixVideoGap(songDirs),
                }}
              />
            </GroupBox>
          ))}
          {report.duplicates.length > 0 && (
            <SongDuplicates groups={report.duplicates} onError={showError} />
          )}
        </details>
      )}
      <StemTools />
    </section>
  );
};
