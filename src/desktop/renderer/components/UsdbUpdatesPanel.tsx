import {
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Play,
  RefreshCw,
  RotateCcw,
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
import type {
  UsdbBatchResult,
  UsdbResultRow,
  UsdbUpdateDetail,
  UsdbUpdatesProgress,
  UsdbUpdatesStartRequest,
} from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useIpcEvent } from "../hooks.ts";
import { useT } from "../i18n/index.tsx";
import {
  codeText,
  countByFilter,
  FILTER_ORDER,
  factSummary,
  factText,
  folderOfKey,
  namesByKey,
  openApplied,
  pruneSelection,
  rowsOf,
  sameRow,
  scopeOf,
  selectableKeys,
  selectedIn,
  createCoalescer,
  unambiguousKeys,
  type UsdbFilter,
} from "./usdbUpdatesView.ts";

const AUTO_APPLY_KEY = "usdbUpdates.autoApply";
const PAGE = 100;
/** How often a running check reloads the list at most. */
const RUN_RELOAD_MS = 4000;

/**
 * Off unless the user switched it on: a first run only reports. Storage
 * may be unavailable.
 */
const loadAutoApply = (): boolean => {
  try {
    return localStorage.getItem(AUTO_APPLY_KEY) === "true";
  } catch {
    return false;
  }
};

const saveAutoApply = (value: boolean): void => {
  try {
    localStorage.setItem(AUTO_APPLY_KEY, String(value));
  } catch {
    // Only the preference is lost.
  }
};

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

/** Facts and the three texts of one song; the texts come fresh from USDB. */
const RowDetail = ({
  row,
  actions,
}: {
  row: UsdbResultRow;
  /** Apply and keep-local for this song; absent for error rows. */
  actions: RowActions | null;
}) => {
  const t = useT();
  const u = t.usdb;
  const [detail, setDetail] = useState<UsdbUpdateDetail | null>(null);
  const [error, setError] = useState("");
  const [reloadMedia, setReloadMedia] = useState(false);
  const mediaChoice = needsMediaReload(row);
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
      {actions && mediaChoice && (
        <p className="muted">
          <label title={u.reloadMediaHint}>
            <input
              type="checkbox"
              checked={reloadMedia}
              onChange={(e) => setReloadMedia(e.target.checked)}
            />{" "}
            {u.reloadMedia}
          </label>
          <br />
          {u.reloadMediaHint}
        </p>
      )}
      {actions && (
        <div className="row">
          <button
            type="button"
            className="btn"
            disabled={actions.writeBlocked}
            title={actions.writeTitle ?? u.applyHint}
            onClick={() => actions.onApply(row.key, mediaChoice && reloadMedia)}
          >
            <Check size={14} aria-hidden /> {u.apply}
          </button>
          <button
            type="button"
            className="btn"
            disabled={actions.busy}
            title={actions.busy ? u.busyHint : u.keepLocalHint}
            onClick={() => actions.onKeep(row.key)}
          >
            {u.keepLocal}
          </button>
        </div>
      )}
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
  onToggle: (key: string) => void;
  /** `reloadMedia`: the user chose to load video and sound again. */
  onApply: (key: string, reloadMedia: boolean) => void;
  onKeep: (key: string) => void;
};

type ResultRowProps = {
  row: UsdbResultRow;
  checked: boolean;
  /** Error code of the last action on this song. */
  failure: string | undefined;
  actions: RowActions;
};

// Memoised: during a run the list reloads every few seconds with new row
// objects, and most rows render exactly as before.
const ResultRow = memo(function ResultRow({
  row,
  checked,
  failure,
  actions,
}: ResultRowProps) {
  const t = useT();
  const u = t.usdb;
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  const isError = row.outcome === "error";
  return (
    <li className="usdb-row">
      <div className="usdb-row-head">
        {isError ? (
          <span className="usdb-checkbox-gap" />
        ) : (
          <input
            type="checkbox"
            checked={checked}
            onChange={() => actions.onToggle(row.key)}
            aria-label={u.selectRow(row.artist, row.title)}
          />
        )}
        <button
          type="button"
          className="library-issue-group-toggle"
          aria-expanded={open}
          aria-label={u.showDetail(row.artist, row.title)}
          onClick={() => setOpen((value) => !value)}
        >
          <Chevron size={16} aria-hidden />
          <strong>
            {row.artist} – {row.title}
          </strong>
        </button>
        <span className={`usdb-badge${isError ? " is-error" : ""}`}>
          {isError
            ? u.filterErrors
            : u.category[row.category ?? "content"]}
        </span>
        {!isError && row.unambiguous && (
          <span className="usdb-badge is-ok" title={u.unambiguousHint}>
            <BadgeCheck size={12} aria-hidden /> {u.unambiguous}
          </span>
        )}
      </div>
      <div className="muted usdb-row-summary">
        {isError
          ? codeText(t, row.errorCode ?? "usdbSongFailed")
          : factSummary(t, row.facts)}
      </div>
      {failure && (
        <p role="alert" className="editor-error">
          {codeText(t, failure)}
        </p>
      )}
      {open && <RowDetail row={row} actions={isError ? null : actions} />}
    </li>
  );
},
(a: ResultRowProps, b: ResultRowProps) =>
  sameRow(a.row, b.row) &&
  a.checked === b.checked &&
  a.failure === b.failure &&
  a.actions === b.actions);

/**
 * The USDB update check: start, progress, results by category with bulk
 * actions, and the log of applied updates with undo. Stays mounted with its
 * tab; the run itself lives in the main process, so this only mirrors its
 * events and stored results.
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

  const [rows, setRows] = useState<UsdbResultRow[]>([]);
  const [log, setLog] = useState<UsdbAppliedEntry[]>([]);
  const [filter, setFilter] = useState<UsdbFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [limit, setLimit] = useState(PAGE);
  const [logLimit, setLogLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [failures, setFailures] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [loginRequired, setLoginRequired] = useState(false);
  const [autoApply, setAutoApply] = useState(loadAutoApply);
  const [cancelling, setCancelling] = useState(false);
  const [confirmUndoAll, setConfirmUndoAll] = useState(false);
  const [resumable, setResumable] = useState<{
    request: UsdbUpdatesStartRequest;
    done: number;
    total: number;
  } | null>(null);
  const lastRequest = useRef<UsdbUpdatesStartRequest | null>(null);
  const lastProgress = useRef<UsdbUpdatesProgress | null>(null);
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
      setRows(listed);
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
    () =>
      createCoalescer(reloadIfVisible, RUN_RELOAD_MS, {
        now: () => Date.now(),
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (handle) => window.clearTimeout(handle as number),
      }),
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
        else if (err.code) setError(codeText(t, err.code));
      }),
    [t],
  );

  // The run ended: remember where, so it can be resumed from here.
  useEffect(() => {
    if (progress) {
      lastProgress.current = progress;
      return;
    }
    setCancelling(false);
    const last = lastProgress.current;
    lastProgress.current = null;
    if (!last) return;
    // The final state at once, not after the coalescing interval.
    coalescer.cancel();
    reloadIfVisible();
    if (last.done < last.total && lastRequest.current)
      setResumable({
        request: lastRequest.current,
        done: last.done,
        total: last.total,
      });
  }, [progress, coalescer, reloadIfVisible]);

  const collator = useMemo(() => new Intl.Collator(t.locale), [t.locale]);
  const applied = useMemo(() => openApplied(log), [log]);
  const counts = useMemo(
    () => countByFilter(rows, applied.length),
    [rows, applied.length],
  );
  const shown = useMemo(
    () => rowsOf(rows, filter, collator),
    [rows, filter, collator],
  );
  const names = useMemo(() => namesByKey(allEntries), [allEntries]);
  const { scope, count } = useMemo(
    () => scopeOf(entries, filtered),
    [entries, filtered],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per filter
  useEffect(() => {
    setLimit(PAGE);
  }, [filter]);
  useEffect(() => {
    setSelected((previous) => pruneSelection(previous, rows));
  }, [rows]);

  const fail = (e: unknown): void => {
    if (errorCodeOf(e) === "usdbLoginRequired") setLoginRequired(true);
    else setError(thrownErrorText(t, e));
  };

  const start = (request: UsdbUpdatesStartRequest): void => {
    lastRequest.current = request;
    setResumable(null);
    setLoginRequired(false);
    setError("");
    setMessage(null);
    // Resolves only when the run has ended; progress comes as events.
    window.ultrastar.usdbUpdatesStart(request).catch(fail);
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
      // What failed stays selected for another try.
      const failed = new Set(result.failed.map((f) => f.key));
      setSelected(
        (previous) => new Set([...previous].filter((key) => failed.has(key))),
      );
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      void reload();
    }
  };

  const applyKeys = (keys: string[], reloadMedia = false) =>
    void runBatch(keys, () =>
      reloadMedia
        ? window.ultrastar.usdbUpdatesApplyWithMedia(keys)
        : window.ultrastar.usdbUpdatesApply(keys),
    );
  const keepKeys = (keys: string[]) =>
    void runBatch(keys, () => window.ultrastar.usdbUpdatesKeepLocal(keys));
  const undo = (target: string | "all") =>
    void runBatch(target === "all" ? applied.map((a) => a.key) : [target], () =>
      window.ultrastar.usdbUpdatesUndo(target),
    );

  const toggle = useCallback(
    (key: string): void =>
      setSelected((previous) => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    [],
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
  // First runs only report: what the app could have taken over itself.
  const pending = useMemo(() => unambiguousKeys(rows), [rows]);
  // Bulk actions take the selected songs of this filter only.
  const selectable = useMemo(() => selectableKeys(shown), [shown]);
  const selectedKeys = useMemo(
    () => selectedIn(selected, shown),
    [selected, shown],
  );
  const rowActions = useMemo<RowActions>(
    () => ({ writeBlocked, busy, writeTitle, onToggle: toggle, onApply, onKeep }),
    [writeBlocked, busy, writeTitle, toggle, onApply, onKeep],
  );

  const filterLabel = (f: UsdbFilter): string =>
    f === "all"
      ? u.filterAll
      : f === "error"
        ? u.filterErrors
        : f === "applied"
          ? u.filterApplied
          : u.category[f];

  return (
    <section className="library-tools usdb-updates" aria-label={u.heading}>
      <h3>{u.heading}</h3>
      <p className="muted">{u.intro}</p>
      <div className="row">{filterInput}</div>
      <p className="muted">{u.scope}</p>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={running || stemsRunning || count === 0}
          title={startTitle}
          onClick={() => start({ scope, autoApply })}
        >
          <RefreshCw size={14} aria-hidden /> {u.check(count)}
        </button>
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
            className="btn"
            disabled={stemsRunning || count === 0}
            title={startTitle ?? u.recheckHint}
            onClick={() => start({ scope, autoApply, recheck: true })}
          >
            <RotateCcw size={14} aria-hidden /> {u.recheck}
          </button>
        )}
        <label className="usdb-auto-apply" title={u.autoApplyHint}>
          <input
            type="checkbox"
            checked={autoApply}
            onChange={(e) => {
              setAutoApply(e.target.checked);
              saveAutoApply(e.target.checked);
            }}
          />{" "}
          {u.autoApply}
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
      {progress && (
        <div role="status">
          <p>
            {u.progress(
              progress.done,
              progress.total,
              progress.autoApplied,
              progress.needsReview,
              progress.errors,
            )}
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
      {!running && !autoApply && pending.length > 0 && (
        <div className="row usdb-pending" role="status">
          <span>{u.pendingUnambiguous(pending.length)}</span>
          <button
            type="button"
            className="btn"
            disabled={writeBlocked}
            title={writeTitle ?? u.autoApplyHint}
            onClick={() => applyKeys(pending)}
          >
            <Check size={14} aria-hidden /> {u.applyAllUnambiguous(pending.length)}
          </button>
          <button
            type="button"
            className="btn"
            title={u.autoApplyHint}
            onClick={() => {
              setAutoApply(true);
              saveAutoApply(true);
            }}
          >
            {u.alwaysAutoApply}
          </button>
        </div>
      )}

      <div className="row" role="group" aria-label={u.filterLabel}>
        {FILTER_ORDER.filter(
          (f) => f === "all" || f === "applied" || (counts.get(f) ?? 0) > 0,
        ).map((f) => (
          <button
            key={f}
            type="button"
            className={`btn small${filter === f ? " primary" : ""}`}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {u.counter(filterLabel(f), counts.get(f) ?? 0)}
          </button>
        ))}
      </div>

      {filter === "applied" ? (
        <>
          <p className="muted">{u.log.hint}</p>
          {applied.length === 0 ? (
            <p>{u.log.empty}</p>
          ) : (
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
          )}
          <ul className="usdb-rows">
            {applied.slice(0, logLimit).map((entry) => {
              const name = names.get(entry.key);
              const failure = failures.get(entry.key);
              return (
                <li key={entry.key} className="usdb-row">
                  <div className="usdb-row-head">
                    <strong>
                      {name
                        ? `${name.artist} – ${name.title}`
                        : folderOfKey(entry.key)}
                    </strong>
                    <span className="usdb-badge">
                      {u.category[entry.category]}
                    </span>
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
                      {codeText(t, failure)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {applied.length > logLimit && (
            <LoadMore
              key={logLimit}
              onMore={() => setLogLimit((value) => value + PAGE)}
            />
          )}
        </>
      ) : (
        <>
          {shown.length === 0 ? (
            <p>{rows.length === 0 ? u.empty : u.emptyFilter}</p>
          ) : (
            <div className="row">
              <button
                type="button"
                className="btn"
                disabled={selectable.length === 0}
                onClick={() => setSelected(new Set(selectable))}
              >
                {u.selectAllInFilter(selectable.length)}
              </button>
              {selectedKeys.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSelected(new Set())}
                  >
                    {u.clearSelection}
                  </button>
                  <span>{u.selected(selectedKeys.length)}</span>
                  <button
                    type="button"
                    className="btn"
                    disabled={writeBlocked}
                    title={writeTitle ?? u.applyHint}
                    onClick={() => applyKeys(selectedKeys)}
                  >
                    <Check size={14} aria-hidden /> {u.apply}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    title={busy ? u.busyHint : u.keepLocalHint}
                    onClick={() => keepKeys(selectedKeys)}
                  >
                    {u.keepLocal}
                  </button>
                </>
              )}
              {busy && <span role="status">{u.working}</span>}
            </div>
          )}
          <ul className="usdb-rows">
            {shown.slice(0, limit).map((row) => (
              <ResultRow
                key={row.key}
                row={row}
                checked={selected.has(row.key)}
                failure={failures.get(row.key)}
                actions={rowActions}
              />
            ))}
          </ul>
          {shown.length > limit && (
            <LoadMore
              key={limit}
              onMore={() => setLimit((value) => value + PAGE)}
            />
          )}
        </>
      )}
    </section>
  );
};
