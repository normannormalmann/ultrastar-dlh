import type { FC } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppError, InitialState } from "../shared/ipcContract.ts";
import {
  WHATS_NEW_VERSIONS,
  type WhatsNewVersion,
  newsVersionFor,
} from "../shared/whatsNewVersions.ts";
import DownloadBar from "./components/DownloadBar.tsx";
import LibraryFolderModal from "./components/LibraryFolderModal.tsx";
import StartModal, {
  type StartModalScreen,
} from "./components/StartModal.tsx";
import Tour from "./components/Tour.tsx";
import {
  basicTourSteps,
  hasNewsTour,
  newsTourSteps,
} from "./components/tourSteps.ts";
import { appErrorText, errorContextLabel } from "./errorText.ts";
import {
  type EditorTarget,
  OpenEditorContext,
} from "./components/editor/openEditor.ts";
import Sidebar, { type ViewId } from "./components/Sidebar.tsx";
import SupportCard from "./components/SupportCard.tsx";
import { useDownloadedEntries, useIpcEvent } from "./hooks.ts";
import {
  aufloesenSprache,
  type Sprache,
  SpracheProvider,
  useT,
} from "./i18n/index.tsx";
import CreateView from "./views/CreateView.tsx";
import { type Entwurf, leererEntwurf } from "./views/createDraft.ts";
import DownloadedView from "./views/DownloadedView.tsx";
import EditorView from "./views/EditorView.tsx";
import LibraryCheckView from "./views/LibraryCheckView.tsx";
import QueueView from "./views/QueueView.tsx";
import RepairView from "./views/RepairView.tsx";
import SearchView from "./views/SearchView.tsx";
import SettingsView from "./views/SettingsView.tsx";
import TrashView from "./views/TrashView.tsx";

const ERROR_DISPLAY_MS = 6000;

/** Main only names versions from the same list; anything else shows nothing. */
const startModalFor = (
  screen: InitialState["startScreen"],
): StartModalScreen | null => {
  if (screen?.kind === "welcome") return screen;
  if (screen?.kind !== "whatsNew") return null;
  const version = WHATS_NEW_VERSIONS.find((v) => v === screen.version);
  return version ? { kind: "whatsNew", version } : null;
};

type RunningTour = { kind: "basic" } | { kind: "news"; version: WhatsNewVersion };

/** Inside the provider, so it speaks the same language as the rest. */
const Ladeanzeige: FC = () => {
  const t = useT();
  return (
    <div className="app-shell">
      <div className="main-view muted">{t.app.initialising}</div>
    </div>
  );
};

/**
 * Outer component: only loads the initial state. The shell is only mounted
 * afterwards, so the useIpcEvent hooks start with the correct initial values
 * (hook initial values are only picked up on the first render).
 */
export const App: FC = () => {
  const [initial, setInitial] = useState<InitialState | null>(null);
  // Until the config is in, the system language is the best guess; it only
  // ever changes here through the settings picker.
  const [sprache, setSprache] = useState<Sprache>(() =>
    aufloesenSprache(undefined),
  );

  useEffect(() => {
    void window.ultrastar.getInitialState().then((s) => {
      setSprache(aufloesenSprache(s.config?.uiLanguage));
      setInitial(s);
    });
  }, []);
  // Main's own dialogs follow the language shown, saved or not. Only once
  // the config is in: the guess before it must not override the setting.
  useEffect(() => {
    if (initial) void window.ultrastar.setUiLanguage(sprache).catch(() => {});
  }, [initial, sprache]);

  return (
    <SpracheProvider sprache={sprache}>
      {initial ? (
        <Shell initial={initial} onSprache={setSprache} />
      ) : (
        <Ladeanzeige />
      )}
    </SpracheProvider>
  );
};

const Shell: FC<{
  initial: InitialState;
  onSprache: (s: Sprache) => void;
}> = ({ initial, onSprache }) => {
  const t = useT();
  const [view, setView] = useState<ViewId>("search");
  const [lastError, setLastError] = useState<AppError | null>(null);

  useEffect(
    () =>
      window.ultrastar.on("event:error", (err) => {
        setLastError(err);
        setTimeout(() => setLastError(null), ERROR_DISPLAY_MS);
      }),
    [],
  );

  const status = useIpcEvent("event:status", initial.status);
  const queue = useIpcEvent("event:queueChanged", initial.queue);
  const config = useIpcEvent("event:config", initial.config);
  const downloaded = useDownloadedEntries(initial.downloaded);
  // Startwert aus dem Initialzustand: eine wiederhergestellte Queue meldet
  // sich, bevor dieser Hook zuhoert.
  const creations = useIpcEvent("event:creations", initial.creations);
  const update = useIpcEvent("event:update", initial.update);
  const [entwurf, setEntwurf] = useState<Entwurf>(() =>
    leererEntwurf(crypto.randomUUID()),
  );
  const [editorZiel, setEditorZiel] = useState<EditorTarget | null>(null);

  const [startModal, setStartModal] = useState(() =>
    startModalFor(initial.startScreen),
  );
  // Comes before the welcome: nothing else is usable without a song folder.
  const [folderChoice, setFolderChoice] = useState(initial.folderChoice);
  const [tour, setTour] = useState<RunningTour | null>(null);
  // The view the user was on before a tour drove the sidebar; restored after.
  const viewBeforeTour = useRef<ViewId>("search");
  const newsVersion = newsVersionFor(initial.version, WHATS_NEW_VERSIONS);
  const tourSteps = useMemo(
    () =>
      tour?.kind === "basic"
        ? basicTourSteps(t)
        : tour?.kind === "news"
          ? newsTourSteps(t, tour.version)
          : [],
    [tour, t],
  );

  // Where the focus goes back once the start screen or tour is gone. The
  // element itself, or (it may have unmounted while the tour switched
  // views) its data-return-focus key to find its new instance.
  const returnFocus = useRef<{ el: Element | null; key: string | null } | null>(
    null,
  );
  const rememberFocus = () => {
    if (returnFocus.current) return;
    const el = document.activeElement;
    returnFocus.current = {
      el,
      key: el?.getAttribute("data-return-focus") ?? null,
    };
  };
  const overlayOpen =
    folderChoice !== null || startModal !== null || tour !== null;
  const wasOpen = useRef(overlayOpen);
  useEffect(() => {
    if (overlayOpen) {
      wasOpen.current = true;
      return;
    }
    // Only on the way out of an overlay, not on the first render.
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const saved = returnFocus.current;
    returnFocus.current = null;
    // Runs after the commit that lifted `inert`, so the element can focus.
    const target =
      (saved?.el?.isConnected && saved.el !== document.body
        ? saved.el
        : saved?.key
          ? document.querySelector(`[data-return-focus="${saved.key}"]`)
          : null) ?? document.querySelector(".nav-item.active");
    if (target instanceof HTMLElement) target.focus();
  }, [overlayOpen]);

  const openNews = (version: WhatsNewVersion) => {
    rememberFocus();
    setStartModal({ kind: "whatsNew", version });
  };
  const startTour = useCallback(
    (next: RunningTour) => {
      rememberFocus();
      viewBeforeTour.current = view;
      setTour(next);
    },
    [view],
  );
  const closeStartModal = (thenTour: boolean) => {
    if (!startModal) return;
    setStartModal(null);
    // Closing in any way counts as seen; a failed save only means it shows
    // again next start, which is no reason to bother the user now.
    void window.ultrastar.onboardingSeen(startModal.kind).catch(() => {});
    if (thenTour)
      startTour(
        startModal.kind === "welcome"
          ? { kind: "basic" }
          : { kind: "news", version: startModal.version },
      );
  };
  const endTour = useCallback(() => {
    // Close first: a failed save (e.g. a broken config.json) must not keep
    // the tour on screen.
    setTour(null);
    setView(viewBeforeTour.current);
    if (tour?.kind === "basic")
      void window.ultrastar.onboardingSeen("tour").catch(() => {});
  }, [tour]);

  return (
    <OpenEditorContext.Provider value={setEditorZiel}>
      <div className="app-shell">
        {/* While a start screen or the tour is open, nothing behind it takes
            focus, keys or clicks. display: contents keeps the shell's grid. */}
        <div
          className="app-content"
          inert={overlayOpen}
        >
          <Sidebar
            active={view}
            onSelect={setView}
            queueCount={queue.length}
            creationCount={creations.filter((c) => c.status === "queued").length}
            status={status}
          />
          <main className="main-view">
            {lastError && (
              <div className="error-banner">
                [{errorContextLabel(t, lastError.context)}]{" "}
                {appErrorText(t, lastError)}
              </div>
            )}
            <SupportCard downloadedCount={downloaded.length} />
            {view === "search" && (
              <SearchView downloaded={downloaded} status={status} />
            )}
            {view === "create" && (
              <CreateView
                entwurf={entwurf}
                setEntwurf={setEntwurf}
                downloaded={downloaded}
              />
            )}
            {view === "queue" && (
              <QueueView queue={queue} creations={creations} />
            )}
            {view === "downloaded" && <DownloadedView entries={downloaded} />}
            {/* Stays mounted: the report and a running USDB check survive a
                trip to another view. */}
            <div hidden={view !== "library"}>
              <LibraryCheckView
                entries={downloaded}
                visible={view === "library"}
              />
            </div>
            {view === "trash" && <TrashView />}
            {view === "repair" && <RepairView status={status} />}
            {view === "settings" && (
              <SettingsView
                initialConfig={config}
                version={initial.version}
                update={update}
                onSprache={onSprache}
                onTour={() => startTour({ kind: "basic" })}
                onNews={
                  newsVersion
                    ? () => openNews(newsVersion)
                    : undefined
                }
              />
            )}
          </main>
          <DownloadBar />
          {editorZiel && (
            <EditorView
              key={editorZiel.songDir}
              songDir={editorZiel.songDir}
              heading={editorZiel.heading}
              onClose={() => setEditorZiel(null)}
            />
          )}
        </div>
        {folderChoice && (
          <LibraryFolderModal
            // A second folder to move gets a dialog of its own.
            key={folderChoice.current ?? "first"}
            choice={folderChoice}
            onDone={setFolderChoice}
          />
        )}
        {!folderChoice && startModal && !tour && (
          <StartModal
            screen={startModal}
            canTour={
              startModal.kind === "welcome" ||
              hasNewsTour(t, startModal.version)
            }
            onTour={() => closeStartModal(true)}
            onClose={() => closeStartModal(false)}
          />
        )}
        {tour && (
          <Tour steps={tourSteps} onView={setView} onEnd={endTour} />
        )}
      </div>
    </OpenEditorContext.Provider>
  );
};

export default App;
