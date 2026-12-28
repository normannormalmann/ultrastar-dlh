import { useCallback, useEffect, useState } from "react";
import { FolderPlus, Trash2 } from "lucide-react";
import type { AppConfig, LibraryRootInfo } from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useT } from "../i18n/index.tsx";

/** The library folders: add, change path, pick the download target, remove. */
export const LibraryRoots = ({ config }: { config: AppConfig | null }) => {
  const t = useT();
  const [roots, setRoots] = useState<LibraryRootInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    void window.ultrastar
      .libraryRoots()
      .then(setRoots)
      .catch(() => {});
  }, []);

  // Paths and the download target come with the config, counts with a reload.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload on change
  useEffect(() => {
    load();
  }, [load, config?.libraryRoots, config?.downloadRootId]);
  useEffect(
    () => window.ultrastar.on("event:downloadedChanged", load),
    [load],
  );

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      load();
      setBusy(false);
    }
  };

  const withFolder = (use: (dir: string) => Promise<void>) =>
    run(async () => {
      const dir = await window.ultrastar.chooseDirectory();
      if (dir) await use(dir);
    });

  return (
    <section style={{ marginBottom: 18 }}>
      <h3>{t.settings.roots.heading}</h3>
      <p className="muted" style={{ maxWidth: 560 }}>
        {t.settings.roots.hint}
      </p>
      {roots !== null && roots.length === 0 && (
        <p className="muted">{t.settings.roots.empty}</p>
      )}
      <ul style={{ listStyle: "none", padding: 0, maxWidth: 760 }}>
        {roots?.map((root) => {
          const isTarget = root.id === config?.downloadRootId;
          return (
            <li key={root.id} style={{ marginBottom: 12 }}>
              <strong style={{ overflowWrap: "anywhere" }}>{root.path}</strong>
              <div className="muted">
                {root.online
                  ? t.settings.roots.online
                  : t.settings.roots.offline}
                {" · "}
                {t.settings.roots.songs(
                  root.songCount,
                  root.songCount.toLocaleString(t.locale),
                )}
                {isTarget && ` · ${t.settings.roots.target}`}
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() =>
                    void withFolder((dir) =>
                      window.ultrastar.librarySetRootPath(root.id, dir),
                    )
                  }
                >
                  {t.settings.roots.changePath}
                </button>
                {!isTarget && (
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        window.ultrastar.librarySetDownloadRoot(root.id),
                      )
                    }
                  >
                    {t.settings.roots.setTarget}
                  </button>
                )}
                <button
                  type="button"
                  className="btn small"
                  disabled={busy || roots.length < 2}
                  onClick={() =>
                    void run(() => window.ultrastar.libraryRemoveRoot(root.id))
                  }
                >
                  <Trash2 size={13} aria-hidden />
                  {t.settings.roots.remove}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() =>
          void withFolder((dir) => window.ultrastar.libraryAddRoot(dir))
        }
      >
        <FolderPlus size={14} aria-hidden />
        {t.settings.roots.add}
      </button>
      {error && (
        <p role="alert" className="editor-error">
          {error}
        </p>
      )}
    </section>
  );
};
