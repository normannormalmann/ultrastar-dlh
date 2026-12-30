import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Eye,
  PenLine,
  Play,
  RefreshCw,
  Square,
  TriangleAlert,
  Undo2,
} from "lucide-react";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import { needsMediaReload } from "../../../core/library/usdbMediaReload.ts";
import type { UsdbAppliedEntry } from "../../../core/library/usdbStore.ts";
import { errorCodeOf } from "../../shared/appErrors.ts";
import { createCoalescer, systemTimers } from "../../shared/coalescer.ts";
import type {
  UsdbBatchResult,
  UsdbResultRow,
  UsdbResumableRun,
  UsdbUpdateDetail,
  UsdbUpdatesStartRequest,
} from "../../shared/ipcContract.ts";
import { codeText, thrownErrorText } from "../errorText.ts";
import { useIpcEvent } from "../hooks.ts";
import { useT } from "../i18n/index.tsx";
import { notifySongFilesChanged } from "../libraryChanges.ts";
import { useAutoApply } from "../usdbAutoApply.ts";
import { rowHint, rowSentence } from "./usdbUpdateText.ts";
import {
  factText,
  folderOfKey,
  groupRows,
  namesByKey,
  openApplied,
  sameRow,
  scopeOf,
  summaryOf,
  type UsdbGroup,
} from "./usdbUpdatesView.ts";

const PAGE = 100;
/** How often a running check reloads the list at most. */
const RUN_RELOAD_MS = 4000;

/** The action groups, shown open, in this order; "failed" is folded away. */
const ACTION_GROUPS = ["takeable", "review", "ownEdits"] as const;
const GROUP_ICON = {
  takeable: CircleCheck,
  review: Eye,
  ownEdits: PenLine,
} as const;

/** Asks for the next page once it scrolls into view; re-keyed per page. */
const LoadMore = ({ onMore }: { onMore: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver((seen) => {
      if (seen.some((e) => e.isIntersecting)) more.current();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} aria-hidden className="usdb-load-more" />;
};

const formatDate = (iso: string, locale: string): string =>
  new Date(iso).toLocaleString(locale, {
    dateStyle: "short",
    timeStyle: "short",
  });

/**
 * The technical side of one song: the stored facts, the media choice of a
 * timing update and the three texts, fresh from USDB.
 */
const RowDetail = ({
  row,
  media,
}: {
  row: UsdbResultRow;
  /** The media-reload choice, for updates that move notes against the audio. */
  media: { checked: boolean; onChange: (value: boolean) => void } | null;
}) => {
  const t = useT();
  const u = t.usdb;
  const [detail, setDetail] = useState<UsdbUpdateDetail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setDetail(null);
    setError("");
    window.ultrastar
      .usdbUpdatesDetail(row.key)
      .then((d) => {
        if (live) setDetail(d);
      })
      .catch((e) => {
        if (live) setError(thrownErrorText(t, e));
      });
    return () => {
      live = false;
    };
  }, [row.key, t]);
  return (
    <div className="usdb-row-detail">
      {media && (
        <p>
          <label className="usdb-check">
            <input
              type="checkbox"
              checked={media.checked}
              onChange={(e) => media.onChange(e.target.checked)}
            />{" "}
            {u.reloadMedia}
          </label>
          <br />
          <span className="muted">{u.reloadMediaHint}</span>
        </p>
      )}
      {row.facts && row.facts.length > 0 ? (
        <ul>
          {row.facts.map((fact, index) => (
            // Facts carry no id; their order is fixed per stored result.
            // biome-ignore lint/suspicious/noArrayIndexKey: stable list
            <li key={index}>{factText(t, fact)}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">{u.noFacts}</p>
      )}
      <p className="muted">
        {u.checkedAt(formatDate(row.checkedAt, t.locale))}
        {row.songDir && (
          <>
            <br />
            <small>{row.songDir}</small>
          </>
        )}
      </p>
      {error && (
        <p role="alert" className="editor-error">
          {error}
        </p>
      )}
      {!detail && !error && <p role="status">{u.loadingDetail}</p>}
      {detail && (
        <>
          {detail.baseText !== undefined ? (
            <details>
              <summary>{u.baseVersion}</summary>
              <pre className="library-update-preview">{detail.baseText}</pre>
            </details>
          ) : (
            <p className="muted">{u.noBase}</p>
          )}
          <details>
            <summary>{u.localVersion}</summary>
            <pre className="library-update-preview">{detail.localText}</pre>
          </details>
          <details open>
            <summary>{u.proposedVersion}</summary>
            <pre className="library-update-preview">{detail.proposedText}</pre>
          </details>
        </>
      )}
    </div>
  );
};

/** What a row's buttons need; one object per panel state, shared by all rows. */
type RowActions = {
  writeBlocked: boolean;
  busy: boolean;
  writeTitle: string | undefined;
  /** `reloadMedia`: the user chose to load video and sound again. */
  onApply: (key: string, reloadMedia: boolean) => void;
  onKeep: (key: string) => void;
};

type ResultRowProps = {
  row: UsdbResultRow;
  group: Exclude<UsdbGroup, "failed">;
  /** Error code of the last action on this song. */
  failure: string | undefined;
  actions: RowActions;
};

// Memoised: during a run the list reloads every few seconds with new row
// objects, and most rows render exactly as before.
const ResultRow = memo(function ResultRow({
  row,
  group,
  failure,
  actions,
}: ResultRowProps) {
  const t = useT();
  const u = t.usdb;
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [reloadMedia, setReloadMedia] = useState(false);
  const mediaChoice = needsMediaReload(row);
  const Chevron = open ? ChevronDown : ChevronRight;
  const own = group === "ownEdits";
  const hint = group === "review" ? rowHint(t, row) : null;
  // A refused action of this session, else one stored with the result.
  const errorCode =
    failure ?? (row.outcome === "error" ? row.errorCode : undefined);
  const apply = () => actions.onApply(row.key, mediaChoice && reloadMedia);
  return (
    <li className="usdb-row">
      <strong>
        {row.artist} – {row.title}
      </strong>
      <div className="usdb-row-sentence">{rowSentence(t, row)}</div>
      {hint && <div className="muted">{hint}</div>}
      {errorCode && (
        <p role="alert" className="editor-error">
          {codeText(t, errorCode, "usdbSongFailed")}
        </p>
      )}
      {confirm ? (
        <div
          className="row usdb-row-actions"
          role="group"
          onKeyDown={(e) => {
            if (e.key === "Escape") setConfirm(false);
          }}
        >
          <span>{u.confirmTakeUsdb}</span>
          <button
            type="button"
            className="btn"
            disabled={actions.writeBlocked}
            title={actions.writeTitle}
            onClick={() => {
              setConfirm(false);
              apply();
            }}
          >
            {u.takeUsdb}
          </button>
          <button
            type="button"
            className="btn"
            // The safe choice has the focus: Enter or Escape keeps the song.
            // biome-ignore lint/a11y/noAutofocus: a confirmation the user just opened
            autoFocus
            onClick={() => setConfirm(false)}
          >
            {t.library.confirmNo}
          </button>
        </div>
      ) : (
        <div className="row usdb-row-actions">
          <button
            type="button"
            className="library-issue-group-toggle"
            aria-expanded={open}
            aria-label={u.showDetail(row.artist, row.title)}
            onClick={() => {
              // The media choice lives in Details: closed, it no longer counts.
              if (open) setReloadMedia(false);
              setOpen(!open);
            }}
          >
            <Chevron size={16} aria-hidden /> {u.details}
          </button>
          <button
            type="button"
            className="btn"
            disabled={actions.writeBlocked}
            title={actions.writeTitle ?? u.applyHint}
            onClick={() => (own ? setConfirm(true) : apply())}
          >
            <Check size={14} aria-hidden /> {own ? u.takeUsdb : u.apply}
          </button>
          <button
            type="button"
            className="btn"
            disabled={actions.busy}
            title={actions.busy ? u.busyHint : u.keepHint}
            onClick={() => actions.onKeep(row.key)}
          >
            {own ? u.keepMine : u.keep}
          </button>
        </div>
      )}
      {open && (
        <RowDetail
          row={row}
          media={
            mediaChoice
              ? { checked: reloadMedia, onChange: setReloadMedia }
              : null
          }
        />
      )}
    </li>
  );
},
(a: ResultRowProps, b: ResultRowProps) =>
  sameRow(a.row, b.row) &&
  a.group === b.group &&
  a.failure === b.failure &&
  a.actions === b.actions);

/**
 * The USDB update check: start and progress, then the open updates grouped
 * by what the user has to do, each said in one plain sentence, and the log
 * of recent updates with undo. Stays mounted with its tab; the run itself
 * lives in the main process, so this only mirrors its events and stored
 * results.
 */
export const UsdbUpdatesPanel = ({
  entries,
  allEntries,
  filtered,
  filterInput,
  visible,
}: {
  /** The library songs that match the search field. */
  entries: ResolvedEntry[];
  /** The whole library, for the names in the applied log. */
  allEntries: ResolvedEntry[];
  /** The search field narrows the list (else the scope is "all"). */
  filtered: boolean;
  filterInput: ReactNode;
  /** The tab is shown; while hidden, list reloads wait until it is. */
  visible: boolean;
}) => {
  const t = useT();
  const u = t.usdb;
  const progress = useIpcEvent("event:usdbUpdatesProgress", null);
  const stemsRunning = useIpcEvent("event:stemsProgress", null) !== null;
  const running = progress !== null;
  const autoApply = useAutoApply();

  const [rows, setRows] = useState<UsdbResultRow[]>([]);
  const [current, setCurrent] = useState(0);
  const [log, setLog] = useState<UsdbAppliedEntry[]>([]);
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [failures, setFailures] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [loginRequired, setLoginRequired] = useState(false);
  const [recentToo, setRecentToo] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmUndoAll, setConfirmUndoAll] = useState(false);
  // Main keeps the run's position, so the button survives a reload.
  const [resumable, setResumable] = useState<UsdbResumableRun | null>(null);
  const wasRunning = useRef(false);
  const reloadSeq = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    try {
      const [listed, applied] = await Promise.all([
        window.ultrastar.usdbUpdatesList(),
        window.ultrastar.usdbUpdatesApplied(),
      ]);
      // An older answer must not overwrite a newer one.
      if (seq !== reloadSeq.current) return;
      setRows(listed.rows);
      setCurrent(listed.current);
      setResumable(listed.resumable);
      setLog(applied);
    } catch (e) {
      if (seq === reloadSeq.current) setError(thrownErrorText(t, e));
    }
  }, [t]);

  // During a run main reports a change after nearly every song. Reloading
  // the whole list each time would keep main and the renderer busy for
  // hours, so a run's changes are coalesced and a hidden tab only notes them.
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const runningRef = useRef(running);
  runningRef.current = running;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const staleRef = useRef(false);
  const reloadIfVisible = useCallback(() => {
    if (visibleRef.current) void reloadRef.current();
    else staleRef.current = true;
  }, []);
  const coalescer = useMemo(
    () => createCoalescer(reloadIfVisible, RUN_RELOAD_MS, systemTimers),
    [reloadIfVisible],
  );
  useEffect(() => () => coalescer.cancel(), [coalescer]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(
    () =>
      window.ultrastar.on("event:usdbUpdatesChanged", () => {
        if (runningRef.current) coalescer.request();
        else reloadIfVisible();
      }),
    [coalescer, reloadIfVisible],
  );
  useEffect(() => {
    if (!visible || !staleRef.current) return;
    staleRef.current = false;
    coalescer.cancel();
    void reload();
  }, [visible, reload, coalescer]);

  useEffect(
    () =>
      window.ultrastar.on("event:error", (err) => {
        if (err.context !== "usdbUpdates") return;
        if (err.code === "usdbLoginRequired") setLoginRequired(true);
        else if (err.code) setError(codeText(t, err.code, "usdbSongFailed"));
      }),
    [t],
  );

  // The run ended: show the final state, with where it can be resumed.
  useEffect(() => {
    if (progress) {
      wasRunning.current = true;
      return;
    }
    setCancelling(false);
    if (!wasRunning.current) return;
    wasRunning.current = false;
    // At once, not after the coalescing interval.
    coalescer.cancel();
    reloadIfVisible();
  }, [progress, coalescer, reloadIfVisible]);

  const collator = useMemo(() => new Intl.Collator(t.locale), [t.locale]);
  const applied = useMemo(() => openApplied(log), [log]);
  const groups = useMemo(() => groupRows(rows, collator), [rows, collator]);
  const paused = resumable !== null;
  const summary = useMemo(
    () => summaryOf(rows, current, paused),
    [rows, current, paused],
  );
  const names = useMemo(() => namesByKey(allEntries), [allEntries]);
  const { scope, count } = useMemo(
    () => scopeOf(entries, filtered),
    [entries, filtered],
  );

  const fail = (e: unknown): void => {
    if (errorCodeOf(e) === "usdbLoginRequired") setLoginRequired(true);
    else setError(thrownErrorText(t, e));
  };

  const start = (request: UsdbUpdatesStartRequest): void => {
    setResumable(null);
    setLoginRequired(false);
    setError("");
    setMessage(null);
    // Resolves only when the run has ended; progress comes as events.
    window.ultrastar.usdbUpdatesStart(request).catch((e) => {
      fail(e);
      // A refused start leaves the saved run as it was.
      void reload();
    });
  };

  const cancel = (): void => {
    setCancelling(true);
    window.ultrastar.usdbUpdatesCancel().catch((e) => {
      setCancelling(false);
      fail(e);
    });
  };

  /** One action of the panel at a time; failures stay at their songs. */
  const runBatch = async (
    keys: string[],
    action: () => Promise<UsdbBatchResult>,
  ): Promise<void> => {
    setBusy(true);
    setError("");
    setMessage(null);
    setFailures((previous) => {
      const next = new Map(previous);
      for (const key of keys) next.delete(key);
      return next;
    });
    try {
      const result = await action();
      setMessage(
        u.batchResult(result.done, result.reclassified, result.failed.length),
      );
      if (result.failed.length > 0)
        setFailures((previous) => {
          const next = new Map(previous);
          for (const f of result.failed) next.set(f.key, f.code);
          return next;
        });
      if (result.failed.some((f) => f.code === "usdbLoginRequired"))
        setLoginRequired(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      void reload();
    }
  };

  const applyKeys = (keys: string[], reloadMedia = false) =>
    void runBatch(keys, async () => {
      const result = await (reloadMedia
        ? window.ultrastar.usdbUpdatesApplyWithMedia(keys)
        : window.ultrastar.usdbUpdatesApply(keys));
      if (result.done > 0) notifySongFilesChanged();
      return result;
    });
  const keepKeys = (keys: string[]) =>
    void runBatch(keys, () => window.ultrastar.usdbUpdatesKeepLocal(keys));
  const undo = (target: string | "all") =>
    void runBatch(
      target === "all" ? applied.map((a) => a.key) : [target],
      async () => {
        const result = await window.ultrastar.usdbUpdatesUndo(target);
        if (result.done > 0) notifySongFilesChanged();
        return result;
      },
    );

  // Stable wrappers, so the memoised rows do not re-render per panel render.
  const latest = useRef({ applyKeys, keepKeys });
  latest.current = { applyKeys, keepKeys };
  const onApply = useCallback(
    (key: string, reloadMedia: boolean) =>
      latest.current.applyKeys([key], reloadMedia),
    [],
  );
  const onKeep = useCallback(
    (key: string) => latest.current.keepKeys([key]),
    [],
  );

  // Apply and undo write song files, which the stem run must not race.
  const writeBlocked = busy || stemsRunning;
  const writeTitle = stemsRunning
    ? t.errors.code.stemsRunning
    : busy
      ? u.busyHint
      : undefined;
  const startTitle = stemsRunning ? t.errors.code.stemsRunning : undefined;
  const rowActions = useMemo<RowActions>(
    () => ({ writeBlocked, busy, writeTitle, onApply, onKeep }),
    [writeBlocked, busy, writeTitle, onApply, onKeep],
  );

  const limitOf = (group: string): number => limits[group] ?? PAGE;
  const more = (group: string) => () =>
    setLimits((previous) => ({
      ...previous,
      [group]: (previous[group] ?? PAGE) + PAGE,
    }));

  return (
    <section
      className="library-tools usdb-updates"
      aria-label={u.heading}
      data-tour="usdb-panel"
    >
      <h3>{u.heading}</h3>
      <p className="muted">{u.intro}</p>
      <div className="row">{filterInput}</div>
      <p className="muted">{u.scope}</p>
      <div className="row">
        {running ? (
          <button
            type="button"
            className="btn"
            disabled={cancelling}
            onClick={cancel}
          >
            <Square size={14} aria-hidden /> {u.cancel}
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            disabled={stemsRunning || count === 0}
            title={startTitle}
            onClick={() => start({ scope, autoApply, recheck: recentToo })}
          >
            <RefreshCw size={14} aria-hidden /> {u.check(count)}
          </button>
        )}
        {resumable && !running && (
          <button
            type="button"
            className="btn"
            disabled={stemsRunning}
            title={startTitle ?? u.resumeHint}
            onClick={() => start({ ...resumable.request, autoApply })}
          >
            <Play size={14} aria-hidden /> {u.resume}
          </button>
        )}
        <label className="usdb-check" title={u.recentTooHint}>
          <input
            type="checkbox"
            checked={recentToo}
            disabled={running}
            onChange={(e) => setRecentToo(e.target.checked)}
          />{" "}
          {u.recentToo}
        </label>
      </div>
      {count === 0 && <p className="muted">{u.noSongs}</p>}
      {stemsRunning && !running && (
        <p className="muted">{t.errors.code.stemsRunning}</p>
      )}
      {loginRequired && (
        <p role="alert" className="usdb-login-required">
          <TriangleAlert size={16} aria-hidden /> {u.loginRequired}
        </p>
      )}
      {progress ? (
        <div role="status">
          <p>
            {u.progress(progress.done, progress.total)}
            {progress.autoApplied > 0 &&
              ` · ${u.progressApplied(progress.autoApplied)}`}
            {progress.skipped > 0 && ` · ${u.skipped(progress.skipped)}`}
          </p>
          <progress
            aria-label={u.heading}
            value={progress.done}
            max={Math.max(progress.total, 1)}
          />
          {progress.current && (
            <p className="muted">
              {u.current(progress.current.artist, progress.current.title)}
            </p>
          )}
          {cancelling && <p className="muted">{u.cancelling}</p>}
        </div>
      ) : (
        summary !== null &&
        summary.checked > 0 && (
          <p className="usdb-summary">
            {u.summary(summary.checked, summary.current, summary.changed)}
          </p>
        )
      )}
      {resumable && !running && (
        <p className="muted">{u.stopped(resumable.done, resumable.total)}</p>
      )}
      {error && (
        <p role="alert" className="editor-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">{u.working}</p>}
      {!running &&
        summary !== null &&
        summary.checked > 0 &&
        rows.length === 0 && (
        <p className="usdb-all-current">
          <CircleCheck size={16} aria-hidden /> {u.allCurrent}
        </p>
      )}

      {ACTION_GROUPS.map((group) => {
        const list = groups[group];
        if (list.length === 0) return null;
        const Icon = GROUP_ICON[group];
        return (
          <section
            key={group}
            className={`usdb-group is-${group}`}
            aria-label={u.group[group]}
          >
            <div className="row usdb-group-head">
              <h4>
                <Icon size={16} aria-hidden />{" "}
                {u.counter(u.group[group], list.length)}
              </h4>
              {group === "takeable" &&
                // Refused by the auto apply (a locked file, ...): these wait
                // for the user like any other, with their reason in the row.
                (autoApply && !list.some((row) => row.outcome === "error") ? (
                  <span className="muted" title={u.autoApplyOnHint}>
                    {u.autoApplyOn}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    disabled={writeBlocked}
                    title={writeTitle ?? u.applyAllHint}
                    onClick={() => applyKeys(list.map((row) => row.key))}
                  >
                    <Check size={14} aria-hidden /> {u.applyAll}
                  </button>
                ))}
            </div>
            <p className="muted">{u.groupNote[group]}</p>
            <ul className="usdb-rows">
              {list.slice(0, limitOf(group)).map((row) => (
                <ResultRow
                  key={row.key}
                  row={row}
                  group={group}
                  failure={failures.get(row.key)}
                  actions={rowActions}
                />
              ))}
            </ul>
            {list.length > limitOf(group) && (
              <LoadMore key={limitOf(group)} onMore={more(group)} />
            )}
          </section>
        );
      })}

      {groups.failed.length > 0 && (
        <details className="usdb-group is-failed">
          <summary>
            <CircleAlert size={16} aria-hidden />{" "}
            {u.counter(u.group.failed, groups.failed.length)}
          </summary>
          <p className="muted">{u.groupNote.failed}</p>
          <ul className="usdb-rows">
            {groups.failed.slice(0, limitOf("failed")).map((row) => (
              <li key={row.key} className="usdb-row">
                <strong>
                  {row.artist} – {row.title}
                </strong>
                <div className="usdb-row-sentence">
                  {codeText(t, row.errorCode ?? "usdbSongFailed", "usdbSongFailed")}
                </div>
              </li>
            ))}
          </ul>
          {groups.failed.length > limitOf("failed") && (
            <LoadMore key={limitOf("failed")} onMore={more("failed")} />
          )}
        </details>
      )}

      {applied.length > 0 && (
        <details className="usdb-group is-applied">
          <summary>
            <Undo2 size={16} aria-hidden />{" "}
            {u.counter(u.recentlyApplied, applied.length)}
          </summary>
          <p className="muted">{u.log.hint}</p>
          <div className="row">
            {confirmUndoAll ? (
              <>
                <span>{u.log.confirmUndoAll(applied.length)}</span>
                <button
                  type="button"
                  className="btn"
                  disabled={writeBlocked}
                  title={writeTitle}
                  onClick={() => {
                    setConfirmUndoAll(false);
                    undo("all");
                  }}
                >
                  {t.library.confirmYes}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setConfirmUndoAll(false)}
                >
                  {t.library.confirmNo}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn"
                disabled={writeBlocked}
                title={writeTitle}
                onClick={() => setConfirmUndoAll(true)}
              >
                <Undo2 size={14} aria-hidden /> {u.log.undoAll(applied.length)}
              </button>
            )}
          </div>
          <ul className="usdb-rows">
            {applied.slice(0, limitOf("applied")).map((entry) => {
              const name = names.get(entry.key);
              const failure = failures.get(entry.key);
              return (
                <li key={entry.key} className="usdb-row">
                  <div className="row">
                    <strong>
                      {name
                        ? `${name.artist} – ${name.title}`
                        : folderOfKey(entry.key)}
                    </strong>
                    <span className="muted">
                      {entry.auto ? u.log.auto : u.log.manual} ·{" "}
                      {u.log.at(formatDate(entry.at, t.locale))}
                    </span>
                    <button
                      type="button"
                      className="btn small"
                      disabled={writeBlocked}
                      title={writeTitle ?? u.log.hint}
                      onClick={() => undo(entry.key)}
                    >
                      <Undo2 size={14} aria-hidden /> {u.log.undo}
                    </button>
                  </div>
                  {failure && (
                    <p role="alert" className="editor-error">
                      {codeText(t, failure, "usdbSongFailed")}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {applied.length > limitOf("applied") && (
            <LoadMore key={limitOf("applied")} onMore={more("applied")} />
          )}
        </details>
      )}
    </section>
  );
};
