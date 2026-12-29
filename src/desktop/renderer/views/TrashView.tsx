import { RotateCcw, Trash2 } from "lucide-react";
import { type FC, useCallback, useEffect, useRef, useState } from "react";
import type { TrashReason } from "../../../core/library/trash.ts";
import type {
  LibraryRootInfo,
  TrashRootList,
} from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useT } from "../i18n/index.tsx";
import {
  fileNames,
  formatBytes,
  idsByRoot,
  restoreErrorText,
  type TrashRow,
  toggleAll,
  totalSize,
  toTrashRows,
  trashErrorCode,
} from "./trashView.ts";

/**
 * The app trash of every reachable library folder: restore or delete for
 * good. Each root is listed on its own, so one unreadable trash does not
 * hide the others.
 */
export const TrashView: FC = () => {
  const t = useT();
  const s = t.trash;
  const [rows, setRows] = useState<TrashRow[] | null>(null);
  const [roots, setRoots] = useState<LibraryRootInfo[]>([]);
  const [listErrors, setListErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  /** The delete asked for: exactly these rows go after "yes". */
  const [confirming, setConfirming] = useState<{
    rows: TrashRow[];
    everything: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Why a restore or delete left an operation in the trash, by row key. */
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const [restored, setRestored] = useState<number | null>(null);
  /** Messages of failed calls; their rows may be gone from the list. */
  const [failures, setFailures] = useState<string[]>([]);
  const loadSeq = useRef(0);

  const errorText = useCallback(
    (e: unknown): string => {
      const code = trashErrorCode(e);
      return code ? t.errors.code[code] : thrownErrorText(t, e);
    },
    [t],
  );

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const failed: string[] = [];
    const lists: TrashRootList[] = [];
    let known: LibraryRootInfo[] = [];
    try {
      known = await window.ultrastar.libraryRoots();
      for (const root of known.filter((r) => r.online)) {
        try {
          lists.push(...(await window.ultrastar.trashList(root.id)));
        } catch (e) {
          failed.push(`${root.path}: ${errorText(e)}`);
        }
      }
    } catch (e) {
      failed.push(errorText(e));
    }
    // An older answer must not overwrite a newer one.
    if (seq !== loadSeq.current) return;
    setRoots(known);
    setListErrors(failed);
    setRows(toTrashRows(lists));
  }, [errorText]);

  useEffect(() => {
    void load();
    return window.ultrastar.on("event:trashChanged", () => void load());
  }, [load]);

  const all = rows ?? [];
  const chosen = all.filter((row) => selected.has(row.key));
  const unhandled = all.filter((row) => problems.has(row.key)).length;
  const offline = roots.filter((r) => !r.online).map((r) => r.path);
  const count = (n: number): string => n.toLocaleString(t.locale);
  const size = (bytes: number): string => formatBytes(bytes, t.locale);
  const reasonText = (reason: TrashReason): string =>
    // trash.json is a file on disk: an unknown reason is shown as it is.
    Object.hasOwn(s.reason, reason) ? s.reason[reason] : reason;
  const rootPath = (rootId: string): string =>
    roots.find((r) => r.id === rootId)?.path ?? rootId;
  const dateText = (at: string): string =>
    new Date(at).toLocaleString(t.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    });

  const act = async (
    action: (found: Map<string, string>) => Promise<void>,
  ): Promise<void> => {
    setBusy(true);
    setConfirming(null);
    setRestored(null);
    setProblems(new Map());
    setFailures([]);
    const found = new Map<string, string>();
    try {
      await action(found);
    } finally {
      setProblems(found);
      await load();
      setBusy(false);
    }
  };

  const restore = (targets: TrashRow[]) =>
    act(async (found) => {
      let files = 0;
      for (const [rootId, group] of idsByRoot(targets)) {
        try {
          const results = await window.ultrastar.trashRestore(
            rootId,
            group.map((row) => row.op.id),
          );
          for (const result of results) {
            files += result.restored;
            const key = `${rootId}\n${result.opId}`;
            if (result.error)
              found.set(key, restoreErrorText(result.error, t));
            else if (result.blocked.length > 0)
              found.set(key, s.blocked(result.blocked.join(", ")));
          }
        } catch (e) {
          for (const row of group) found.set(row.key, errorText(e));
          setFailures((old) => [...new Set([...old, errorText(e)])]);
        }
      }
      setRestored(files);
    });

  const remove = (targets: TrashRow[]) =>
    act(async (found) => {
      for (const [rootId, group] of idsByRoot(targets)) {
        try {
          await window.ultrastar.trashDelete(
            rootId,
            group.map((row) => row.op.id),
          );
        } catch (e) {
          // Core deletes what it can: the rows still listed are the failed
          // ones.
          for (const row of group) found.set(row.key, errorText(e));
          setFailures((old) => [...new Set([...old, errorText(e)])]);
        }
      }
    });

  const toggle = (key: string): void => {
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    setSelected(next);
  };

  return (
    <div>
      <h2>{t.nav.trash}</h2>
      <p className="muted">{s.intro}</p>
      {offline.length > 0 && (
        <p className="muted">{s.offline(offline.join(", "))}</p>
      )}
      {listErrors.map((message) => (
        <p key={message} role="alert" className="editor-error">
          {message}
        </p>
      ))}
      {restored !== null && (
        <p role="status">{s.restored(restored, count(restored))}</p>
      )}
      {failures.map((message) => (
        <p key={message} role="alert" className="editor-error">
          {message}
        </p>
      ))}
      {unhandled > 0 && (
        <p role="alert" className="editor-error">
          {s.problems(unhandled, count(unhandled))}
        </p>
      )}

      {rows === null ? (
        <p className="muted">{s.loading}</p>
      ) : rows.length === 0 ? (
        <p className="muted">{s.empty}</p>
      ) : (
        <>
          <p>
            {s.total(rows.length, count(rows.length), size(totalSize(rows)))}
          </p>
          <div className="row trash-actions">
            <label className="row-inline">
              <input
                type="checkbox"
                checked={chosen.length === rows.length}
                disabled={busy}
                onChange={() => setSelected(toggleAll(rows, selected))}
              />
              {s.selectAll}
            </label>
            {confirming ? (
              <>
                <span>
                  {s.confirmDelete(
                    confirming.rows.length,
                    count(confirming.rows.length),
                    size(totalSize(confirming.rows)),
                  )}
                  {confirming.everything &&
                    offline.length > 0 &&
                    ` ${s.offlineUntouched}`}
                </span>
                <button
                  type="button"
                  className="btn danger"
                  disabled={busy}
                  onClick={() => void remove(confirming.rows)}
                >
                  {t.library.confirmYes}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setConfirming(null)}
                >
                  {t.library.confirmNo}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || chosen.length === 0}
                  onClick={() => void restore(chosen)}
                >
                  <RotateCcw size={14} aria-hidden />
                  {s.restoreSelected}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || chosen.length === 0}
                  onClick={() => setConfirming({ rows: chosen, everything: false })}
                >
                  <Trash2 size={14} aria-hidden />
                  {s.deleteSelected}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => setConfirming({ rows, everything: true })}
                >
                  {s.emptyTrash}
                </button>
              </>
            )}
          </div>
          <table className="song-table">
            <thead>
              <tr>
                <th />
                <th>{s.song}</th>
                <th>{s.files}</th>
                <th>{s.size}</th>
                <th>{s.date}</th>
                <th>{s.reasonHeading}</th>
                <th>{s.folder}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                // Entries of an edited trash.json may lack the song.
                const name = row.op.song
                  ? `${row.op.song.artist} - ${row.op.song.title}`
                  : row.op.id;
                const problem = problems.get(row.key);
                return (
                  <tr key={row.key}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={s.selectRow(name)}
                        checked={selected.has(row.key)}
                        disabled={busy}
                        onChange={() => toggle(row.key)}
                      />
                    </td>
                    <td>
                      {name}
                      {problem && (
                        <div role="alert" className="editor-error">
                          {problem}
                        </div>
                      )}
                    </td>
                    <td className="trash-files">
                      {fileNames(row.op).join(", ")}
                    </td>
                    <td className="trash-nowrap">{size(row.size)}</td>
                    <td className="trash-nowrap">{dateText(row.op.at)}</td>
                    <td>{reasonText(row.op.reason)}</td>
                    <td className="trash-files">{rootPath(row.rootId)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy}
                        onClick={() => void restore([row])}
                      >
                        {s.restore}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
};

export default TrashView;
