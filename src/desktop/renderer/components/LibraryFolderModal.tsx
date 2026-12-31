import { FolderOpen, FolderSearch } from "lucide-react";
import type { FC } from "react";
import { useEffect, useRef, useState } from "react";
import type { FolderChoice } from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useT } from "../i18n/index.tsx";
import { keepFocusUnlessControl, trapTab } from "./Tour.tsx";

/**
 * The song folder has to be chosen before the app is used: on a fresh
 * profile, and when a library folder lies in the app's install folder,
 * which an update replaces. There is no way around it - no close button,
 * no Escape - because every other screen would write into that folder.
 */
export const LibraryFolderModal: FC<{
  choice: NonNullable<FolderChoice>;
  /** Called with what is still to choose (usually null). */
  onDone: (next: FolderChoice) => void;
}> = ({ choice, onDone }) => {
  const t = useT();
  const [path, setPath] = useState(choice.suggested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const moving = choice.reason === "insideInstall";

  useEffect(() => {
    primaryRef.current?.focus();
  }, []);
  useEffect(() => {
    // Escape must not reach handlers behind the dialog.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const pick = async (): Promise<void> => {
    setError(null);
    const chosen = await window.ultrastar.chooseDirectory();
    if (chosen) setPath(chosen);
  };
  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      onDone(await window.ultrastar.libraryConfirmFolder(path));
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={keepFocusUnlessControl}>
      <div
        ref={dialogRef}
        className="modal start-modal"
        role="dialog"
        onKeyDown={(e) => trapTab(e, dialogRef.current)}
        aria-modal="true"
        aria-labelledby="library-folder-title"
      >
        <h2 id="library-folder-title">
          <FolderOpen size={20} aria-hidden />
          {moving ? t.libraryFolder.moveTitle : t.libraryFolder.title}
        </h2>
        <p>{moving ? t.libraryFolder.moveText : t.libraryFolder.text}</p>
        {moving && choice.current && (
          <p className="muted" style={{ overflowWrap: "anywhere" }}>
            {t.libraryFolder.from} <strong>{choice.current}</strong>
          </p>
        )}
        <p style={{ overflowWrap: "anywhere" }}>
          {moving ? t.libraryFolder.to : t.libraryFolder.folder}{" "}
          <strong>{path}</strong>
        </p>
        {error && <div className="error-banner">{error}</div>}
        <div className="row">
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void pick()}
          >
            <FolderSearch size={16} aria-hidden /> {t.libraryFolder.pick}
          </button>
          <button
            ref={primaryRef}
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy
              ? moving
                ? t.libraryFolder.movingNow
                : t.libraryFolder.saving
              : moving
                ? t.libraryFolder.moveConfirm
                : t.libraryFolder.confirm}
          </button>
        </div>
      </div>
    </div>
  );
};

export default LibraryFolderModal;
