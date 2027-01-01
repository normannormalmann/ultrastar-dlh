// src/desktop/renderer/i18n/de.ts
// Source of truth: the shape inferred here types the English and Spanish
// catalogs, so a key that exists only in German fails to compile.
import type {
  LibraryIssue,
  LibraryIssueCode,
} from "../../../core/library/inspect.ts";
import type { StemFailureReason } from "../../../core/library/stemRun.ts";
import type { TrashReason } from "../../../core/library/trash.ts";
import type { NoteType } from "../../../core/edit/songTxt.ts";
import type { IssueGroupKey } from "../components/issueGroups.ts";
import type { UsdbGroup } from "../components/usdbUpdatesView.ts";
import type { WhatsNewVersion } from "../../shared/whatsNewVersions.ts";

/** The values a library finding carries; see core/library/inspect.ts. */
type IssueInfo = Pick<
  LibraryIssue,
  "media" | "value" | "track" | "note" | "detail" | "entries" | "names"
>;

/** One step of a guided tour: a short title and one or two sentences. */
export type TourStepText = { title: string; text: string };
/** A release's what's-new entry: its points and the mini tour over them. */
type VersionNews = { points: string[]; tour: TourStepText[] };

const LOCALE = "de-DE";

export const de = {
  app: {
    initialising: "Initialisiere…",
  },
  nav: {
    search: "Suche",
    create: "Erstellen",
    queue: "Queue",
    downloaded: "Heruntergeladen",
    library: "Bibliothek prüfen",
    trash: "Papierkorb",
    repair: "Reparatur",
    settings: "Einstellungen",
    usdbLogin: "USDB-Login",
    deno: "Deno (JavaScript-Laufzeit, die yt-dlp für YouTube braucht)",
    aiEnv: "KI",
    aiState: {
      ready: "bereit",
      outdated: "veraltet",
      broken: "defekt",
      missing: "nicht eingerichtet",
      unknown: "wird geprüft",
    },
  },
  downloads: {
    done: "fertig",
  },
  creation: {
    details: "Details",
    remove: "Entfernen",
    openFolder: "Ordner öffnen",
    lowConfidence:
      "Der Sync ist unsicher — die Erkennung war an mehreren Stellen unschlüssig. Prüfe den Song im Korrektur-Editor.",
    stage: {
      vorbereiten: "vorbereiten",
      starte: "Pipeline startet",
      loadModels: "Modelle laden",
      beschaffen: "beschaffen",
      separate: "trennen",
      transcribe: "erkennen",
      align: "ausrichten",
      pitch: "Tonhöhe",
      tempo: "Tempo",
      notes: "Noten",
      paket: "Paket bauen",
    },
    status: {
      queued: "wartet",
      running: "läuft",
      completed: "fertig",
      failed: "fehlgeschlagen",
      cancelled: "abgebrochen",
    },
  },
  repair: {
    reason: {
      bot_protection: {
        label: "YouTube-Bot-Schutz",
        hint: "YouTube verlangt Cookies. Einstellungen → Browser für YouTube-Cookies auf einen Browser stellen, in dem du bei YouTube angemeldet bist, diesen Browser schließen und den Scan erneut starten.",
      },
      video_unavailable: {
        label: "Video nicht mehr verfügbar",
        hint: "Das verlinkte Video wurde gelöscht, auf privat gestellt oder ist in deinem Land gesperrt. Hier hilft nur ein anderer Link auf USDB.",
      },
      no_link: {
        label: "Kein Video-Link gefunden",
        hint: "In den USDB-Kommentaren steht kein Link, und die YouTube-Suche fand nichts Passendes. Diese Songs brauchen einen Link von Hand.",
      },
      rate_limit: {
        label: "Zu viele Anfragen",
        hint: "YouTube hat vorübergehend gebremst. Später erneut scannen — meist reichen ein paar Stunden.",
      },
      js_runtime: {
        label: "JavaScript-Laufzeit fehlt",
        hint: "yt-dlp braucht Deno für YouTube. Installiere es unter Einstellungen → Tools und starte die Reparatur noch einmal.",
      },
      auth_error: {
        label: "Zugriff verweigert",
        hint: "USDB oder YouTube haben die Anfrage abgelehnt. Prüfe den USDB-Status unten links und starte die App notfalls neu.",
      },
      network_error: {
        label: "Netzwerkproblem",
        hint: "Verbindung unterbrochen oder Zeitüberschreitung. Ein erneuter Scan holt diese Songs meist nach.",
      },
      unknown: {
        label: "Unbekannter Fehler",
        hint: "Kein bekanntes Muster. Details stehen im Ordner der jeweiligen Songs bzw. im Log.",
      },
    },
    title: "Video-Reparatur",
    intro:
      "Durchsucht den Download-Ordner nach Songs mit fehlendem oder defektem video.mp4 und lädt die Videos erneut herunter. Songs ohne Tracking-Eintrag werden dabei rekonstruiert.",
    scanRunning: "Scan läuft…",
    startScan: "Scan starten",
    done: "Fertig!",
    repaired: "Repariert:",
    trackingRebuilt: (n: number) => `Tracking rekonstruiert: ${n}`,
    unrepairable: (n: number) => `Nicht reparierbar (${n}):`,
    andMore: (n: number) => `… und ${n} weitere`,
  },
  /** Number formatting follows the UI language, not the system. */
  locale: LOCALE,
  search: {
    preview: "Anhören",
    previewLabel: "Songvorschau",
    previewLoading: "Vorschau wird geladen …",
    previewUnavailable:
      "Die Vorschau ist nicht verfügbar. Bitte erneut versuchen.",
    previewClose: "Vorschau schließen",
    title: "Suche",
    artistPlaceholder: "Interpret…",
    titlePlaceholder: "Titel…",
    searching: "Suche…",
    searchButton: "Suchen",
    filters: "Filter",
    languageAll: "Sprache: Alle",
    genreAll: "Genre: Alle",
    yearPlaceholder: "Jahr",
    sortBy: (label: string) => `Sortierung: ${label}`,
    descending: "absteigend",
    ascending: "aufsteigend",
    stockAll: "Bestand: Alle",
    stockMissing: "Nur fehlende",
    stockOwned: "Nur vorhandene",
    onlyGolden: "Nur Golden Notes",
    onlySongcheck: "Nur Songcheck",
    noHits: "Keine Treffer.",
    allOnPageOwned: "Alle Treffer dieser Seite sind bereits vorhanden.",
    allOnPageMissing: "Alle Treffer dieser Seite sind noch nicht vorhanden.",
    colArtist: "Interpret",
    colTitle: "Titel",
    colLanguages: "Sprachen",
    colRating: "Bewertung",
    colViews: "Views",
    alreadyDownloaded: "bereits heruntergeladen",
    download: "Herunterladen",
    queue: "Queue",
    pageToQueue: "Seite in Queue",
    allPages: (n: number) => `Alle ${n} Seiten`,
    prevPage: "Vorherige Seite",
    nextPage: "Nächste Seite",
    pageOf: (p: number, total: number) => `Seite ${p} / ${total}`,
    entireDatabase: "Ganze Datenbank in Queue",
    confirmEntireDatabase:
      "Wirklich die GESAMTE USDB-Datenbank in die Queue laden? Das sind zehntausende Songs und dauert eine Weile.",
    loadingPages: (current: number, total: number) =>
      `Lade Seiten… (${current}/${total})`,
    order: {
      lastchange: "Zuletzt geändert",
      interpret: "Interpret",
      title: "Titel",
      year: "Jahr",
      rating: "Bewertung",
      views: "Views",
    },
  },
  downloaded: {
    heading: (n: string) => `Heruntergeladen (${n})`,
    unknown: "Unbekannt",
    importing: "Importiere…",
    importArchive: "Archiv importieren",
    filterPlaceholder: "Filtern…",
    yearFrom: "Jahr von",
    yearTo: "bis",
    sortNewest: "Neueste zuerst",
    sortArtist: "Interpret A–Z",
    sortTitle: "Titel A–Z",
    sortYear: "Jahr aufsteigend",
    sortRating: "Beste Bewertung",
    sortViews: "Meiste Aufrufe",
    ratingAny: "Bewertung: alle",
    ratingMin: (stars: string) => `ab ★ ${stars}`,
    colRating: "USDB",
    songcheckMark: "Songcheck: vom USDB-Team geprüft",
    goldenMark: "Mit Golden Notes",
    viewsTitle: (views: string) => `${views} Aufrufe auf USDB`,
    qualityRefresh: "USDB-Qualitätsdaten aktualisieren",
    qualityRefreshing: "Lese USDB-Listen…",
    qualityHint:
      "USDB-Qualitätsdaten: Bewertung, Aufrufe, Golden Notes und Songcheck für alle Songs aus den USDB-Listen lesen (einige Minuten).",
    qualityLast: (date: string) => ` Zuletzt aktualisiert: ${date}.`,
    qualitySongcheckList: (done: string, total: string) =>
      `Lese Songcheck-Liste… (Seite ${done}/${total})`,
    qualityRatingList: (done: string, total: string) =>
      `Lese Bewertungen… (Seite ${done}/${total})`,
    qualitySaving: "Speichere USDB-Qualitätsdaten…",
    qualityPaused: (minutes: number) =>
      ` · USDB bittet um eine Pause, weiter in etwa ${minutes} min`,
    qualityResult: (updated: string, pages: string) =>
      `USDB-Qualitätsdaten für ${updated} Songs gespeichert (${pages} Seiten gelesen)`,
    qualitySongcheckOpen:
      " · Songcheck-Liste unvollständig: kein Song wurde als „nicht geprüft“ markiert",
    refreshLabel: "Liste aktualisieren",
    refreshTitle: "Liste aktualisieren (prüft den Ordner-Bestand neu)",
    refreshing: "Aktualisiere…",
    refresh: "Aktualisieren",
    enriching: "Suche Genres…",
    enrichGenres: "Genres nachtragen",
    hits: (n: string) => `${n} Treffer`,
    cancel: "Abbrechen",
    enrichProgress: (current: number, total: number, found: number) =>
      `Suche Genres… (${current}/${total} · ${found} gefunden)`,
    enrichResult: (enriched: number, notFound: number, patched: number) =>
      `${enriched} Genres nachgetragen · ${notFound} nicht gefunden · ${patched} Songdateien aktualisiert`,
    enrichFilesFailed: (n: number) => ` · ${n} Dateien fehlgeschlagen`,
    enrichCancelled: " · abgebrochen",
    scanningArchive: (current: string, total: string) =>
      `Scanne Archiv… (${current}/${total})`,
    checkingLibrary: (current: string, total: string) =>
      `Prüfe Bestand… (${current}/${total})`,
    empty:
      "Noch keine Einträge. Du hast bereits Songs auf der Platte? Importiere dein bestehendes Archiv aus dem Download-Ordner — ganz ohne erneute Downloads.",
    noFilterHits: "Keine Treffer für den Filter.",
    colArtist: "Interpret",
    colTitle: "Titel",
    colDate: "Datum",
    folder: "Ordner",
    showingOf: (shown: string, total: string) =>
      `${shown} von ${total} angezeigt — weiterscrollen lädt mehr.`,
    imported: (n: number) => `${n} Songs importiert`,
    importedWithoutVideo: (n: number) =>
      `davon ${n} ohne Video — Reparatur ausführen, damit sie hier erscheinen`,
    importSkipped: (n: number) => `${n} bereits vorhanden`,
    importRefreshed: (n: number) => `${n} Einträge um Metadaten ergänzt`,
  },
  queue: {
    title: "Queue",
    runningWithRest: (n: number) => `Läuft… (${n} verbleibend)`,
    downloadN: (n: number) => `${n} Songs herunterladen`,
    cancelAfterBatch: "Abbrechen (nach aktuellem Batch)",
    clear: "Queue leeren",
    empty: "Die Queue ist leer.",
    colArtist: "Interpret",
    colTitle: "Titel",
    remove: "Entfernen",
    skippedExisting: (n: number): string =>
      n === 1
        ? "1 Song ist schon in der Bibliothek und wurde übersprungen."
        : `${n.toLocaleString(LOCALE)} Songs sind schon in der Bibliothek und wurden übersprungen.`,
    andMore: (n: number) => `… und ${n} weitere.`,
    failed: (n: number) => `Fehlgeschlagen (${n})`,
    colSong: "Song",
    colError: "Fehler",
    retry: "Erneut",
    creations: "Erstellungen",
    createN: (n: number) => `${n} ${n === 1 ? "Song" : "Songs"} erstellen`,
    cancelCurrent: "Laufenden Song abbrechen",
    removeWaiting: "Wartende entfernen",
    noCreations: "Noch keine Erstellungen. Der Assistent liegt unter „Erstellen“.",
  },
  create: {
    title: "Song erstellen",
    steps: { 1: "Song", 2: "Quelle", 3: "Liedtext", 4: "Bild", 5: "Prüfen" },
    envMissing: "Die KI-Umgebung ist noch nicht eingerichtet.",
    envBroken: "Die KI-Umgebung ist beschädigt.",
    envOutdated: "Die KI-Umgebung ist veraltet.",
    envHint:
      "Songs lassen sich trotzdem vorbereiten — gestartet werden sie erst, wenn die Umgebung steht.",
    envInstalling: "Wird eingerichtet…",
    envInstallNow: "Jetzt einrichten",
    back: "Zurück",
    next: "Weiter",
    reason: {
      artistAndTitleMissing: "Interpret und Titel fehlen.",
      artistMissing: "Interpret fehlt.",
      titleMissing: "Titel fehlt.",
      languageMissing: "Sprache fehlt.",
      languageModelMissing: "Für diese Sprache fehlt das Modell.",
      noSource: "Keine Quelle gewählt.",
      noLyrics: "Kein Liedtext eingefügt.",
      openQuestions: (n: number) =>
        `Noch ${n} offene Rückfrage${n === 1 ? "" : "n"} zum Text.`,
      noLineLeft: "Nach dem Aufbereiten bleibt keine Zeile übrig.",
      noCoverChoice: "Noch keine Bildentscheidung.",
    },
    source: {
      searching: "Sucht…",
      searchYoutube: "Bei YouTube suchen",
      localFile: "Lokale Audiodatei…",
      linkPlaceholder: "…oder YouTube-Link einfügen",
      apply: "Übernehmen",
      noHits: "Keine Treffer. Prüfe Interpret und Titel — oder füge einen Link ein.",
      noDuration:
        "Die Spieldauer war nicht zu ermitteln — Schritt 3 macht dann keinen Textvorschlag.",
      fileUnreadable:
        "Die Datei war nicht lesbar oder ohne erkennbare Dauer. Bitte prüfen.",
      chosen: "Gewählt",
      choose: "Wählen",
      chosenLabel: "Gewählt:",
    },
    cover: {
      searching: "Suche Bilder…",
      albumCover: "Album-Cover",
      youtubeImage: "YouTube-Bild",
      ownFile: "Eigene Datei…",
      noImage: "Kein Bild",
      nothingFound:
        "Kein Album-Cover gefunden und kein YouTube-Bild vorhanden — eigene Datei wählen oder ohne Bild fortfahren.",
    },
    review: {
      song: "Song",
      language: "Sprache",
      source: "Quelle",
      lyricLines: "Textzeilen",
      syncedLyrics: "Synchronisierte Lyrics",
      syncedPresent: "liegen vor",
      syncedNone: "keine",
      image: "Bild",
      imageNone: "keines",
      imageChosen: "gewählt",
      duplicate: (name: string) =>
        `„${name}“ liegt schon in der Bibliothek. Der neue Ordner wird danebengelegt, der alte bleibt unberührt.`,
      submitting: "Wird eingereiht…",
      toQueue: "Zur Queue",
      hint:
        "Gestartet wird in der Queue — dort läuft immer nur ein Song, weil es nur eine GPU gibt.",
    },
    lyrics: {
      noDuration: "Ohne Spieldauer ist keine LRCLIB-Abfrage möglich.",
      notFound: "Bei LRCLIB nichts gefunden — bitte den Text von Hand einfügen.",
      found: "Synchronisierte Lyrics gefunden — sie verbessern das Timing.",
      searching: "Sucht…",
      lookUp: "Bei LRCLIB nachsehen",
      syncedPresent: "Synchronisierte Lyrics liegen vor ✓",
      placeholder:
        "Eine Zeile pro gesungener Phrase. Leerzeilen trennen Blöcke.",
      dropped: (zeilen: string) =>
        `Diese Zeilen fliegen raus, weil sie nie gesungen werden: ${zeilen}`,
      repeatQuestion: (zeile: number, marker: string) =>
        `Zeile ${zeile} endet auf „${marker}“. Was soll doppelt gesungen werden?`,
      repeatLineOnly: "Nur diese Zeile",
      repeatWholeBlock: (n: number) => `Den ganzen Block (${n} Zeilen)`,
      chorusQuestion: (zeile: number) =>
        `In Zeile ${zeile} steht nur ein Refrain-Verweis.`,
      chorusInsertAsk: (erste: string) => ` Diesen Refrain einsetzen? („${erste}“ …)`,
      chorusNone: " Es gibt keinen früheren Refrain, den man einsetzen könnte.",
      chorusInsert: "Refrain einsetzen",
      chorusDrop: "Zeile verwerfen",
    },
    song: {
      artistPlaceholder: "Interpret…",
      titlePlaceholder: "Titel…",
      languageLabel: "Sprache",
      genrePlaceholder: "Genre (optional)",
      yearPlaceholder: "Jahr (optional)",
      bpmPlaceholder: "BPM (optional)",
      hint:
        "Interpret und Titel bestimmen auch den Ordnernamen. BPM leer lassen, wenn unbekannt — die Pipeline ermittelt das Tempo dann selbst.",
    },
  },
  settings: {
    title: "Einstellungen",
    usdbAutoApply:
      "Updates, die bedenkenlos übernommen werden können, automatisch übernehmen",
    usdbAutoApplyHint:
      "Gilt für die USDB-Updates in der Bibliotheksprüfung: kleine Korrekturen wie ein ergänztes Erscheinungsjahr übernimmt die App dann selbst. Jede Übernahme lässt sich rückgängig machen.",
    roots: {
      heading: "Bibliothek",
      hint: "Deine Songs dürfen in mehreren Ordnern liegen, auch auf verschiedenen Festplatten. Entfernen nimmt nur den Ordner aus der Liste, Dateien bleiben unberührt. Nach dem Anschließen einer Festplatte: Heruntergeladen → „Aktualisieren“.",
      empty: "Noch kein Ordner. Füge den Ordner hinzu, in dem deine Songs liegen (sollen).",
      add: "Ordner hinzufügen…",
      changePath: "Pfad ändern…",
      setTarget: "Als Download-Ziel festlegen",
      target: "Download-Ziel",
      remove: "Entfernen",
      online: "erreichbar",
      offline: "offline",
      songs: (n: number, formatted: string) =>
        `${formatted} ${n === 1 ? "Song" : "Songs"}`,
    },
    cookieBrowser: "Browser für YouTube-Cookies",
    cookieBrowserHint:
      "yt-dlp nutzt die Cookies dieses Browsers, um YouTube-Bot-Schutz zu umgehen. Du solltest dort in YouTube eingeloggt sein.",
    downloads: "Downloads",
    folderLayoutLabel: "Ordnerstruktur neuer Downloads",
    layoutFlat: "Artist - Titel (flach)",
    layoutArtist: "Artist / Artist - Titel",
    layoutLetter: "A / Artist - Titel (Anfangsbuchstabe)",
    example: (pfad: string) => `Beispiel: ${pfad}`,
    parallelDownloads: "Parallele Downloads",
    videoQuality: "Video-Qualität",
    quality720: "max. 720p",
    quality1080: "max. 1080p",
    qualityBest: "Beste verfügbare",
    genreSource: "Genre-Quelle",
    genreSourceHint:
      "Quelle für das Nachtragen fehlender Genres (Bibliothek → „Genres nachtragen“). Deezer braucht keinen Key.",
    providerDeezer: "Deezer (empfohlen)",
    providerLastfm: "Last.fm (API-Key nötig)",
    providerMusicbrainz: "MusicBrainz (langsam, 1/s)",
    lastfmKeyPlaceholder: "Last.fm API-Key",
    save: "Speichern",
    saved: "gespeichert",
    tools: "Tools",
    checking: "Prüfe…",
    sourceSystem: "System",
    sourceManaged: "App-verwaltet",
    sourceMissing: "fehlt",
    clearCoverCache: "Cover-Cache leeren",
    coversDeleted: (n: number) => `${n} Cover-Dateien gelöscht`,
    installing: "Installiere…",
    installMissingTools: "Fehlende Tools automatisch installieren",
    updating: "Aktualisiere…",
    updateNow: "Jetzt aktualisieren",
    manualBefore: "Manuelle Alternative: ",
    manualAfter: " installieren und in den PATH aufnehmen, dann App neu starten.",
    melodyMania: {
      title: "Melody Mania",
      intro: "Mit den Vocals-Tasten regeln Sänger die Originalstimme live während des Songs. Dafür braucht der Song getrennte Spuren (Heruntergeladen → Spuren trennen).",
      gameMissing: "Melody Mania wurde nicht gefunden.",
      notInstalled: "Vocals-Tasten nicht installiert",
      outdated: "Vocals-Tasten veraltet",
      installedActive: "Vocals-Tasten installiert und aktiv",
      installedNotEnabled: "Vocals-Tasten installiert, aber im Spiel nicht eingeschaltet",
      install: "Vocals-Tasten installieren",
      update: "Vocals-Tasten aktualisieren",
      reinstall: "Erneut installieren",
      installing: "Wird installiert …",
      done: "Fertig. Beim nächsten Start von Melody Mania aktiv.",
      doneManual: "Installiert, aber nicht automatisch eingeschaltet: bitte im Spiel unter Optionen → Mods „Vocals per Taste“ und „Vocals per MIDI“ einschalten.",
      doneGameRunning: "Installiert. Melody Mania läuft gerade: im Spiel unter Optionen → Mods „Vocals per Taste“ und „Vocals per MIDI“ einschalten, oder das Spiel schließen und hier erneut installieren.",
      keys: "Im Song: F5 leiser · F6 lauter · F9 frei singen ↔ mitsingen",
      midi: "MIDI-Controller (Windows): Ein Fader regelt die Vocals stufenlos, ein Knopf schaltet wie F9. Welcher Fader und Knopf, stellst du im Spiel unter Optionen → Mods → Vocals per Taste ein.",
    },
    aiEnv: "KI-Umgebung (Song-Erstellung)",
    statusLabel: "Status:",
    lastError: (detail: string) => `Letzter Fehler: ${detail}`,
    envReady: (variante: string, python: string) =>
      `bereit (${variante}, Python ${python})`,
    envOutdated: "veraltet - Aktualisierung empfohlen",
    envBroken: (schritt: string) => `defekt (Schritt ${schritt})`,
    envMissing: "nicht eingerichtet",
    settingUp: "Richte ein…",
    retry: "Erneut versuchen",
    setupAiEnv: "KI-Umgebung einrichten (~8 GB)",
    reinstall: "Neu installieren",
    cancel: "Abbrechen",
    step: {
      uv: "Werkzeug (uv)",
      vcRuntime: "Visual C++ Runtime",
      venv: "Python 3.12",
      gpu: "GPU-Erkennung",
      torch: "Torch",
      sidecar: "Pipeline-Paket",
      preload: "KI-Modelle",
    },
    app: "App",
    appVersion: (v: string) => `UltraStar Desktop v${v}`,
    checkUpdates: "Auf Updates prüfen",
    reportBug: "Fehler melden",
    reportBugHint:
      "Öffnet ein vorausgefülltes Formular auf GitHub (Konto nötig). Version und Tool-Status stehen schon drin.",
    downloadVersion: (v: string) => `Version ${v} herunterladen`,
    restartAndInstall: "Neu starten und installieren",
    updateDisabled: "Updates gibt es nur in der installierten App.",
    updateChecking: "Suche nach Updates…",
    updateUptodate: "Du hast die neueste Version.",
    updateAvailable: (v: string) => `Version ${v} ist verfügbar.`,
    updateDownloading: (v: string) => `Lade Version ${v}…`,
    updateReady: (v: string) => `Version ${v} ist bereit.`,
    updateNotChecked: "Noch nicht geprüft.",
    language: "Sprache",
    supportProject: "Projekt unterstützen",
  },
  libraryFolder: {
    title: "Wo sollen deine Songs liegen?",
    text: "Alles, was du herunterlädst oder erstellst, landet in diesem Ordner. Du kannst ihn später in den Einstellungen ändern und weitere Ordner hinzufügen.",
    folder: "Ordner:",
    pick: "Anderen Ordner wählen…",
    confirm: "Diesen Ordner verwenden",
    saving: "Speichere…",
    moveTitle: "Dein Songordner muss umziehen",
    moveText:
      "Deine Songs liegen im Installationsordner der App. Windows ersetzt diesen Ordner bei jedem Update – die Songs wären dann weg. Wähle einen sicheren Ort; die App verschiebt alles dorthin.",
    from: "Bisher:",
    to: "Neu:",
    moveConfirm: "Songs verschieben",
    movingNow: "Verschiebe…",
  },
  failureHint: {
    label: "Was du tun kannst:",
    cancelled: "Du hast den Vorgang abgebrochen. Starte ihn einfach noch einmal.",
    vcRuntime:
      "Die Microsoft Visual C++ Runtime fehlt. Starte die Einrichtung noch einmal und bestätige die Windows-Abfrage – oder installiere sie selbst von https://aka.ms/vs/17/release/vc_redist.x64.exe und versuche es dann erneut.",
    diskFull:
      "Der Datenträger ist voll. Die KI-Umgebung braucht rund 12 GB – gib Speicherplatz frei und versuche es erneut.",
    gpuMemory:
      "Der Grafikspeicher reicht nicht. Schließe Programme, die die Grafikkarte nutzen (Spiele, Videos im Browser), und versuche es erneut.",
    dllLoad:
      "Eine Systembibliothek ließ sich nicht laden. Meist hilft: Windows-Updates einspielen, den Grafiktreiber aktualisieren und die KI-Umgebung in den Einstellungen neu installieren.",
    fileLocked:
      "Eine Datei war gesperrt – oft durch einen Virenscanner oder ein zweites Fenster der App. Schließe andere Instanzen und versuche es erneut.",
    network:
      "Die Verbindung brach ab oder der Server antwortete nicht. Prüfe Internet, VPN, Proxy und Firewall und versuche es erneut – bereits Geladenes bleibt erhalten.",
    gpuDriver:
      "Die Grafikkarte oder ihr Treiber wird so nicht unterstützt. Aktualisiere den NVIDIA-Treiber und installiere die KI-Umgebung neu.",
    jsRuntime:
      "yt-dlp fehlt die JavaScript-Laufzeit Deno. Einstellungen → Tools → „Jetzt aktualisieren“ installiert sie.",
  },
  support: {
    title: "Gefällt dir UltraStar DLH?",
    text: "Die App ist kostenlos und ein Freizeitprojekt – ein Stern auf GitHub hilft anderen, sie zu finden, und ein Kaffee hält die Entwicklung am Laufen.",
    textWithCount: (count: string) =>
      `Du hast schon ${count} Songs in deiner Sammlung. Die App ist kostenlos und ein Freizeitprojekt – ein Stern auf GitHub hilft anderen, sie zu finden, und ein Kaffee hält die Entwicklung am Laufen.`,
    star: "Stern auf GitHub",
    coffee: "Buy me a coffee",
    later: "Später",
    never: "Nicht mehr anzeigen",
  },
  editor: {
    legend: {
      normal: "Normal",
      golden: "Golden / goldener Rap",
      rap: "Rap",
      freestyle: "Freestyle (transparent)",
      overlap: "Überlappung",
      check: "Timing / Tonhöhe prüfen",
      sung: "Eingesungen",
    },
    showReference: "Originalgesang (türkise Linie)",
    vocalOnly: "Nur Gesang",
    analyze: "Originalgesang analysieren",
    analyzeUpdate: "Gesangsanalyse aktualisieren",
    pitchBase: "Tonhöhenbezug",
    pitchBaseStandard: "Standard (C4 = 0)",
    pitchBaseLegacy: "Ältere KI-Erstellung (C3 = 0)",
    analysisStage: {
      separate: "Gesang trennen …",
      pitch: "Tonhöhen messen …",
      prepare: "Analyse vorbereiten …",
    },
    analysisCancel: "Analyse abbrechen",
    unsurePitch:
      "Tonhöhe nicht gemessen. Freestyle wird nicht bewertet. Tonhöhe und Notentyp nach der Korrektur prüfen.",
    unsurePitchAndTiming:
      "Tonhöhe nicht gemessen; auch das Timing ist unsicher. Freestyle wird nicht bewertet.",
    rate: "Tempo",
    rateLabel: "Abspieltempo",
    open: "Bearbeiten",
    openTitle: "Noten und Sync im Korrektur-Editor bearbeiten",
    loading: "Lade Song…",
    close: "Schließen",
    save: "Speichern",
    saving: "Speichere…",
    saved: "Gespeichert",
    unsaved: "Ungespeicherte Änderungen",
    discardAndClose: "Verwerfen und schließen",
    discardQuestion: "Ungespeicherte Noten verwerfen?",
    saveAndClose: "Speichern und schließen",
    keepEditing: "Weiter bearbeiten",
    conflictReload: "Von der Festplatte neu laden",
    conflictOverwrite: "Trotzdem überschreiben",
    undo: "Rückgängig (Strg+Z)",
    redo: "Wiederholen (Strg+Y)",
    play: "Abspielen (Leertaste)",
    pause: "Anhalten (Leertaste)",
    playLine: "Zeile anspielen (P)",
    tones: "Töne mitspielen (T)",
    zoomIn: "Hineinzoomen (+)",
    zoomOut: "Herauszoomen (−)",
    gap: "GAP (ms)",
    bpm: "BPM",
    noAudio: "Keine Audiodatei gefunden — bearbeiten geht, abspielen nicht.",
    converted:
      "Die Datei ist in Windows-1252 kodiert und wird beim Speichern in UTF-8 umgewandelt.",
    backupHint:
      "Die Fassung vor deinem ersten Speichern bleibt als Sicherung (Songdatei mit der Endung .bak) im Ordner.",
    overlaps: (n: number) =>
      n === 1
        ? "1 Note überlappt ihre Vorgängerin"
        : `${n} Noten überlappen ihre Vorgängerin`,
    noteCount: (n: string) => `${n} Noten`,
    noteTitle: "Note",
    noSelection: "Keine Note ausgewählt — klicke eine an oder nutze ← und →.",
    beat: "Beat",
    length: "Länge",
    pitch: "Ton",
    syllable: "Silbe",
    noteType: "Art",
    time: "Zeit",
    line: "Zeile",
    type: {
      normal: "normal",
      golden: "golden",
      freestyle: "Freestyle",
      rap: "Rap",
      rapGolden: "Rap golden",
    },
    shortcutsTitle: "Tastenkürzel",
    shortcuts: [
      ["← →", "Note davor / danach wählen"],
      ["Umschalt + ← →", "Note um einen Beat verschieben"],
      ["Strg + ← →", "Note kürzen / verlängern"],
      ["Strg + Umschalt + ← →", "Note und alles danach verschieben"],
      ["↑ ↓", "Ton höher / tiefer (mit Umschalt: Oktave)"],
      ["Leertaste", "Abspielen / anhalten"],
      ["P", "Zeile der Note anspielen"],
      ["E", "Silbe bearbeiten"],
      ["S / M", "Note teilen / mit der nächsten verbinden"],
      ["L", "Zeilenumbruch nach der Note an / aus"],
      ["G / F / R", "golden / Freestyle / Rap an / aus"],
      ["Entf", "Note löschen"],
      ["T", "Töne mitspielen an / aus"],
      ["U / K", "Nächste unsichere Stelle / als geprüft abhaken"],
      ["I", "Zeile der Note einsingen"],
      ["Enter / Esc", "Eingesungene Töne übernehmen / verwerfen"],
      ["Tab", "Bei Duetten: Stimme wechseln"],
      ["Strg + Z / Y / S", "Rückgängig / wiederholen / speichern"],
    ],
    mouseHint:
      "Maus: Note ziehen verschiebt sie (mit Umschalt alles danach), rechte Kante ziehen ändert die Länge, Klick ins Leere setzt die Abspielposition. Mausrad scrollt, Strg + Mausrad zoomt.",
    error: {
      notFound: "Die Songdatei wurde nicht gefunden.",
      ambiguous:
        "Der Ordner enthält mehrere Songdateien. Die App weiß nicht, welche gilt, und öffnet keine davon.",
      noNotes: "Die Datei enthält keine Noten.",
      badLine:
        "Die Datei enthält eine Zeile, die kein gültiges UltraStar-Format ist.",
      badHeader: "Die Datei enthält eine ungültige Kopfzeile.",
      badValue: "Ungültige Notenwerte — es wurde nichts gespeichert.",
      changedOnDisk:
        "Die Datei wurde inzwischen außerhalb des Editors geändert.",
      writeFailed:
        "Speichern fehlgeschlagen. Ist der Song gerade in einem Spiel geöffnet?",
      outsideLibrary: "Der Ordner liegt nicht in deiner Bibliothek.",
    },
    atLine: (n: number) => ` (Zeile ${n})`,
    unsureInterpolated:
      "Unsicher: Das Timing dieser Stelle hat die Erkennung nur geschätzt.",
    unsureLow: "Unsicher: Die Erkennung war sich hier nicht sicher.",
    markChecked: "Geprüft (K)",
    nextUnsure: "Zur nächsten unsicheren Stelle springen (U)",
    unsureCount: (n: number) =>
      n === 1 ? "1 unsichere Stelle" : `${n} unsichere Stellen`,
    singIn: "Zeile einsingen (I) — korrigiert die Tonhöhen nach deinem Gesang",
    singRecording: "Sing die Zeile mit …",
    singHeadphones: "Am besten mit Kopfhörern, sonst hört das Mikrofon das Original mit.",
    singStop: "Beenden",
    singNothing:
      "Kein klarer Gesang erkannt. Etwas näher ans Mikrofon und noch einmal versuchen.",
    singResult: (aenderungen: number, beurteilt: number) =>
      aenderungen === 0
        ? `${beurteilt} Noten erkannt — alle Töne stimmen schon.`
        : `${aenderungen} von ${beurteilt} erkannten Noten bekommen einen anderen Ton (gestrichelt).`,
    singOctave: (verschiebung: number) =>
      verschiebung < 0
        ? `Du hast ${-verschiebung === 1 ? "eine Oktave" : `${-verschiebung} Oktaven`} tiefer gesungen — ausgeglichen.`
        : `Du hast ${verschiebung === 1 ? "eine Oktave" : `${verschiebung} Oktaven`} höher gesungen — ausgeglichen.`,
    singOffset: (ms: number) =>
      `Dein Einsatz lag ${Math.abs(ms)} ms ${ms > 0 ? "hinter" : "vor"} der Musik — ausgeglichen.`,
    singApply: "Übernehmen (Enter)",
    singRetry: "Nochmal",
    singDiscard: "Verwerfen (Esc)",
    singNoMic:
      "Kein Mikrofon verfügbar. Prüfe, ob eines angeschlossen ist und Windows den Zugriff erlaubt (Einstellungen → Datenschutz → Mikrofon).",
    voice: (marker: string) => `Stimme ${marker.replace(/^P\s*/, "")}`,
    voiceHint: "Die andere Stimme ist blass im Hintergrund zu sehen.",
    relativeHint: "Die Datei ist im RELATIVE-Format und wird so auch wieder gespeichert.",
  },
  library: {
    loading: "Bibliothek wird geladen …",
    loadingCount: (current: string, total: string) =>
      `${current} von ${total} Einträgen`,
    inspectWalking: (found: string) => `${found} Ordner gefunden`,
    inspectChecking: (done: string, total: string) =>
      `${done} von ${total} geprüft`,
    duplicateEntries: (n: string) => `Doppelte Einträge (${n})`,
    duplicateEntriesHint:
      "Entfernt werden nur Einträge der Bibliotheksliste, nie Dateien.",
    forgetAll: "Alle bereinigen",
    confirmForgetAll: (n: number, text: string) =>
      n === 1 ? "1 Eintrag wirklich bereinigen?" : `${text} Einträge wirklich bereinigen?`,
    confirmYes: "Ja",
    confirmNo: "Abbrechen",
    usdbConflict: (ids: string) =>
      `Verschiedene USDB-Nummern (${ids}) – bitte einzeln entscheiden`,
    showEntries: "Einträge anzeigen",
    cleaned: (n: number, text: string) =>
      n === 1 ? "1 Eintrag bereinigt" : `${text} Einträge bereinigt`,
    forgetEntry: "Eintrag vergessen",
    offline: "Offline",
    label: "Bibliotheksprüfung",
    inspect: "Gültigkeit & Duplikate prüfen",
    inspecting: "Bibliothek wird geprüft …",
    stale: "Die Ergebnisse sind nicht mehr aktuell.",
    inspectAgain: "Erneut prüfen",
    intro:
      "Findet kaputte Songdateien, fehlende Medien und doppelte Einträge und bietet an, was sich automatisch beheben lässt.",
    summary: (scanned: number, issues: number, duplicates: number) =>
      `${scanned} ${scanned === 1 ? "Song" : "Songs"} geprüft · ${issues} ${issues === 1 ? "Hinweis" : "Hinweise"} · ${duplicates} ${duplicates === 1 ? "mögliche Duplikatgruppe" : "mögliche Duplikatgruppen"}`,
    noIssues: "Keine Fehler in den geprüften Dateien gefunden.",
    severity: { error: "Fehler", warning: "Hinweis" },
    media: {
      audio: "Audio",
      video: "Video",
      cover: "Cover",
      background: "Hintergrund",
    },
    issue: {
      trackedMissing: (_i: IssueInfo) =>
        "Erfasster Song: Die Songdatei oder der Songordner fehlt.",
      duplicateEntry: (i: IssueInfo) =>
        `Doppelter Eintrag: ${i.entries ?? 2} Einträge der Bibliotheksliste zeigen auf diesen Ordner.`,
      endMarkerMissing: (_i: IssueInfo) => "Abschlussmarkierung E fehlt.",
      artistTitleMissing: (_i: IssueInfo) => "ARTIST oder TITLE fehlt.",
      bpmInvalid: (_i: IssueInfo) => "BPM fehlt oder ist ungültig.",
      gapInvalid: (_i: IssueInfo) => "GAP ist ungültig.",
      audioMissing: (_i: IssueInfo) => "AUDIO/MP3 fehlt.",
      mediaMissing: (i: IssueInfo, media: string) =>
        `${media}: Datei fehlt, ist leer oder liegt außerhalb des Songordners (${i.value ?? ""}).`,
      noteInvalid: (i: IssueInfo) =>
        `Spur ${i.track ?? "?"}, Note ${i.note ?? "?"}: ungültige Notenwerte.`,
      noteOverlap: (i: IssueInfo) =>
        `Spur ${i.track ?? "?"}, Note ${i.note ?? "?"}: Überlappung oder falsche Reihenfolge.`,
      videoGapUnshifted: (_i: IssueInfo) =>
        "Der Video-Versatz von USDB (#VIDEOGAP) ist noch nicht eingerechnet; die Noten laufen gegen Bild und Ton versetzt.",
      videoGapUnfixable: (_i: IssueInfo) =>
        "Der Video-Versatz von USDB (#VIDEOGAP) lässt sich nicht einrechnen: Das Video beginnt später als der Gesang, GAP würde unter 0 fallen. Bitte im Editor von Hand anpassen.",
      songFileAmbiguous: (i: IssueInfo) =>
        `Mehrere Songdateien im Ordner (${(i.names ?? []).join(", ")}). Die App weiß nicht, welche gilt, und lässt den Ordner aus. Benenne die richtige in song.txt um oder entferne die anderen.`,
      unreadable: (i: IssueInfo) =>
        `Datei kann nicht gelesen werden: ${i.detail ?? ""}`,
    },
    moreIssues: "Weitere Hinweise anzeigen",
    moreDuplicates: "Weitere Duplikate anzeigen",
    folders: (n: number) => (n === 1 ? "1 Ordner" : `${n} Ordner`),
    duplicateHint:
      "Gleiche Namen können auch verschiedene Versionen oder Duette bezeichnen. Bitte vor dem Löschen vergleichen.",
    openFolder: "Ordner öffnen",
    group: {
      trackedMissing: "Erfasste Songs ohne Ordner",
      unreadable: "Nicht lesbare Dateien",
      audioMissing: "AUDIO/MP3 fehlt",
      "mediaMissing:audio": "Audiodatei fehlt",
      endMarkerMissing: "Abschlussmarkierung E fehlt",
      artistTitleMissing: "ARTIST oder TITLE fehlt",
      bpmInvalid: "BPM ungültig",
      gapInvalid: "GAP ungültig",
      noteInvalid: "Ungültige Noten",
      noteOverlap: "Überlappende Noten",
      "mediaMissing:video": "Videodatei fehlt",
      "mediaMissing:cover": "Cover fehlt",
      "mediaMissing:background": "Hintergrundbild fehlt (ohne Video)",
      videoGapUnshifted: "Video-Versatz nicht eingerechnet",
      videoGapUnfixable: "Video-Versatz nicht einrechenbar",
      songFileAmbiguous: "Mehrere Songdateien im Ordner",
    } satisfies Record<IssueGroupKey, string>,
    groupHeading: (label: string, count: number) =>
      `${label} (${count.toLocaleString(LOCALE)})`,
    songDuplicates: "Mögliche Duplikate",
    openInEditor: "Im Editor öffnen",
    fixOverlaps: "Einfache Überlappungen korrigieren",
    fixOverlapsHint:
      "Kürzt eine Note, die in die später beginnende nächste Note hineinragt. Der Song wird dabei wie beim Speichern im Editor neu geschrieben; die bisherige Fassung bleibt als Sicherung (.bak) erhalten. USDB-Updates sehen den Song danach als lokal geändert. Noten, die gleichzeitig oder früher beginnen, bleiben als Hinweis für den Editor.",
    confirmFixOverlaps: (notes: number, songs: number) =>
      `${notes === 1 ? "1 Note" : `${notes.toLocaleString(LOCALE)} Noten`} in ${songs === 1 ? "1 Song" : `${songs.toLocaleString(LOCALE)} Songs`} kürzen?`,
    fixingOverlaps: "Wird korrigiert …",
    fixedOverlaps: (notes: number, songs: number, failed: number) =>
      `${notes === 1 ? "1 Note" : `${notes.toLocaleString(LOCALE)} Noten`} in ${songs === 1 ? "1 Song" : `${songs.toLocaleString(LOCALE)} Songs`} gekürzt${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} nicht änderbar` : ""}.`,
    fixVideoGap: "Versatz korrigieren",
    fixVideoGapAll: "Alle korrigieren",
    fixingVideoGap: "Wird korrigiert …",
    videoGapHint:
      "Bei USDB bezieht sich der Start der Noten auf eine MP3 ohne Video-Vorspann; #VIDEOGAP sagt, wie weit das Video dagegen verschoben ist. Die App spielt Ton und Bild aus derselben Videodatei, deshalb wird der Versatz in GAP, START, END und PREVIEWSTART eingerechnet und mit #DLHVIDEOGAP vermerkt. Die bisherige Songdatei landet im Papierkorb der App.",
    videoGapUnfixableHint:
      "Hier beginnt das Video später als der Gesang. Den Versatz einzurechnen würde GAP unter 0 drücken, deshalb bleibt die Datei unverändert. Bitte die Songs im Editor von Hand anpassen.",
    confirmFixVideoGap: (songs: number) =>
      `Versatz in ${songs === 1 ? "1 Song" : `${songs.toLocaleString(LOCALE)} Songs`} korrigieren?`,
    fixedVideoGap: (fixed: number, failed: number) =>
      `${fixed === 1 ? "1 Song" : `${fixed.toLocaleString(LOCALE)} Songs`} korrigiert${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} nicht änderbar` : ""}.`,
    redownload: "Neu herunterladen",
    redownloading: "Wird eingereiht …",
    redownloadHint:
      "Stellt die Songs erneut in die Warteschlange. Der Download landet in einem neuen Ordner; der alte bleibt unverändert und kann danach gelöscht werden.",
    redownloaded: (added: number, skipped: number, notFound: number) =>
      [
        added === 1
          ? "1 Song in die Warteschlange gestellt"
          : `${added.toLocaleString(LOCALE)} Songs in die Warteschlange gestellt`,
        skipped > 0
          ? `${skipped.toLocaleString(LOCALE)} schon in der Warteschlange`
          : "",
        notFound > 0
          ? `${notFound.toLocaleString(LOCALE)} ohne USDB-Nummer in der Bibliotheksliste – bitte über die Suche neu laden`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    stems: {
      heading: "Spuren trennen",
      intro:
        "Erzeugt für jeden Song eine Gesangs- und eine Instrumentalspur (OGG) und trägt sie in die Songdatei ein.",
      plan: (open: number, alreadyDone: number, gb: string) =>
        `${open} ${open === 1 ? "Song" : "Songs"} offen · ${alreadyDone} bereits fertig · ca. ${gb} GB Speicher`,
      planAt: (time: string) => `Stand: ${time}`,
      scratchHint:
        "Während des Laufs werden zusätzlich ca. 150 MB temporär auf dem Systemlaufwerk gebraucht (ein Song nach dem anderen).",
      checkPlan: "Umfang prüfen",
      planning: "Umfang wird ermittelt …",
      scanListing: (folders: string) =>
        `Ordner werden durchsucht … ${folders} bisher`,
      scanReading: (done: string, total: string) =>
        `Songdateien werden gelesen: ${done} von ${total}`,
      scanChecking: (done: string, total: string) =>
        `Vorhandene Spuren werden geprüft: ${done} von ${total}`,
      start: (open: number) => `Spuren trennen (${open})`,
      nothingToDo: "Alle Songs haben bereits getrennte Spuren.",
      cancel: "Abbrechen",
      progress: (i: number, n: number, artist: string, title: string) =>
        `Song ${i} von ${n}: ${artist} – ${title}`,
      result: (done: number, failed: number) =>
        `${done} ${done === 1 ? "Song" : "Songs"} getrennt · ${failed} fehlgeschlagen`,
      failedHeading: "Fehlgeschlagen",
      reason: {
        audioMissing: "Die Audiodatei fehlt.",
        noAudioHeader: "Die Songdatei verweist auf keine Audiodatei.",
        unreadable: "Die Datei konnte nicht gelesen werden.",
        writeFailed:
          "Die Spuren wurden erzeugt, aber die Songdatei konnte nicht aktualisiert werden.",
        audio_unreadable:
          "Das Audio konnte nicht gelesen oder kodiert werden (z. B. Datei beschädigt, ffmpeg fehlt oder Speicher voll).",
        device_error: "Die Grafikkarte meldete einen Fehler.",
        env_missing: "Die KI-Umgebung ist unvollständig.",
        pipeline_failed: "Die Trennung ist fehlgeschlagen.",
      } satisfies Record<StemFailureReason, string>,
      reasonUnknown: (code: string) => `Unbekannter Fehler (${code}).`,
    },
  },
  trash: {
    intro:
      "Dateien, die ein Update ersetzt hat. Sie belegen Platz, bis du sie endgültig löschst.",
    loading: "Papierkorb wird gelesen…",
    empty: "Der Papierkorb ist leer.",
    offline: (paths: string) => `Nicht erreichbar, daher nicht angezeigt: ${paths}`,
    total: (n: number, text: string, size: string) =>
      `${text} ${n === 1 ? "Eintrag" : "Einträge"}, ${size}`,
    selectAll: "Alle auswählen",
    selectRow: (name: string) => `${name} auswählen`,
    song: "Song",
    files: "Dateien",
    size: "Größe",
    date: "Datum",
    reasonHeading: "Grund",
    folder: "Bibliotheksordner",
    reason: {
      usdbText: "USDB-Update: Songdatei",
      usdbMedia: "USDB-Update: Audio/Video",
      usdbStems: "USDB-Update: Gesangs- und Instrumentalspur",
      videoGapFix: "Video-Versatz eingerechnet: Songdatei",
    } satisfies Record<TrashReason, string>,
    restore: "Wiederherstellen",
    restoreSelected: "Auswahl wiederherstellen",
    deleteSelected: "Endgültig löschen",
    emptyTrash: "Papierkorb leeren",
    offlineUntouched:
      "Nicht erreichbare Bibliotheksordner bleiben unberührt.",
    confirmDelete: (n: number, text: string, size: string) =>
      `${text} ${n === 1 ? "Eintrag" : "Einträge"} (${size}) endgültig löschen? Das lässt sich nicht rückgängig machen.`,
    restored: (n: number, text: string) =>
      `${text} ${n === 1 ? "Datei" : "Dateien"} wiederhergestellt.`,
    problems: (n: number, text: string) =>
      `${text} ${n === 1 ? "Eintrag" : "Einträge"} nicht verarbeitet, siehe unten.`,
    blocked: (files: string) =>
      `Nicht wiederhergestellt, weil diese Dateien schon vorhanden sind oder ihr Ziel nicht erlaubt ist: ${files}`,
  },
  usdb: {
    heading: "USDB-Updates",
    intro:
      "Vergleicht deine Songs mit der aktuellen Fassung auf USDB. Die Prüfung läuft im Hintergrund weiter, auch wenn du den Bereich verlässt.",
    scope:
      "Geprüft werden die Songs mit USDB-ID, die zum Suchfeld passen; leer heißt alle. Songs, die in den letzten 30 Tagen schon geprüft wurden, lässt die Prüfung aus – außer mit dem Haken „Auch kürzlich geprüfte Songs“.",
    filterPlaceholder: "USDB-Prüfung eingrenzen (Interpret, Titel) …",
    check: (n: number) => `USDB-Updates prüfen (${n.toLocaleString(LOCALE)})`,
    resume: "Fortsetzen",
    resumeHint: "Macht an der Stelle weiter, an der die Prüfung angehalten wurde.",
    cancel: "Abbrechen",
    cancelling: "Wird nach dem laufenden Abruf beendet …",
    recentToo: "Auch kürzlich geprüfte Songs",
    recentTooHint:
      "Prüft auch die Songs, die in den letzten 30 Tagen schon geprüft wurden.",
    noSongs: "Im Umfang ist kein Song mit USDB-ID.",
    progress: (done: number, total: number) =>
      `${done.toLocaleString(LOCALE)} von ${total.toLocaleString(LOCALE)} Songs geprüft`,
    progressApplied: (n: number) =>
      `${n.toLocaleString(LOCALE)} automatisch übernommen`,
    skipped: (n: number) =>
      `${n.toLocaleString(LOCALE)} nicht erreichbar, übersprungen`,
    current: (artist: string, title: string) => `Gerade: ${artist} – ${title}`,
    stopped: (done: number, total: number) =>
      `Angehalten bei ${done.toLocaleString(LOCALE)} von ${total.toLocaleString(LOCALE)}.`,
    loginRequired:
      "Die USDB-Anmeldung fehlt oder ist abgelaufen, deshalb ist die Prüfung angehalten. Der Punkt „USDB“ in der Seitenleiste zeigt den Stand; die App meldet sich beim nächsten Start neu an. Danach mit „Fortsetzen“ weitermachen – die Prüfung macht an der gespeicherten Stelle weiter.",
    summary: (checked: number, current: number, changed: number) =>
      `${checked.toLocaleString(LOCALE)} ${checked === 1 ? "Song" : "Songs"} geprüft · ${current.toLocaleString(LOCALE)} aktuell · ${changed.toLocaleString(LOCALE)} mit Änderungen auf USDB`,
    allCurrent: "Alles aktuell. Keiner deiner Songs wurde auf USDB geändert.",
    counter: (label: string, n: number) =>
      `${label} (${n.toLocaleString(LOCALE)})`,
    group: {
      takeable: "Kann übernommen werden",
      review: "Bitte kurz ansehen",
      ownEdits: "Du hast den Song selbst geändert",
      failed: "Konnte nicht geprüft werden",
    } satisfies Record<UsdbGroup, string>,
    groupNote: {
      takeable:
        "Kleine Korrekturen von USDB. Deine Noten und dein Timing bleiben, wie sie sind.",
      review:
        "Größere Änderungen auf USDB. Solange du nichts drückst, bleibt dein Song, wie er ist.",
      ownEdits:
        "Dein Song und die Fassung auf USDB haben sich beide geändert. Solange du nichts drückst, bleibt deine Fassung.",
      failed:
        "Diese Songs ließen sich nicht mit USDB vergleichen. Die nächste Prüfung versucht es noch einmal.",
    } satisfies Record<UsdbGroup, string>,
    recentlyApplied: "Zuletzt übernommen",
    applyAll: "Alle übernehmen",
    applyAllHint:
      "Übernimmt alle Songs dieser Gruppe. Jede Übernahme lässt sich unter „Zuletzt übernommen“ rückgängig machen.",
    autoApplyOn: "Wird automatisch übernommen",
    autoApplyOnHint:
      "Eingeschaltet in den Einstellungen unter „Bibliothek“.",
    apply: "Übernehmen",
    applyHint:
      "Übernimmt die Fassung von USDB. Deine bisherige Songdatei kommt in den Papierkorb der App; „Rückgängig“ holt sie zurück.",
    keep: "So lassen",
    keepHint:
      "Lässt deinen Song, wie er ist. Erst eine neue Änderung auf USDB erscheint hier wieder.",
    takeUsdb: "USDB-Fassung nehmen",
    keepMine: "Meine behalten",
    confirmTakeUsdb:
      "Deine eigenen Änderungen an diesem Song gehen dabei verloren (sie landen im Papierkorb).",
    details: "Details",
    reloadMedia: "Video und Ton auch neu laden",
    reloadMediaHint:
      "Ohne Haken passt die App nur den Text an dein Video an. Mit Haken lädt sie das auf USDB verlinkte Video neu und legt die alten Dateien in den Papierkorb.",
    working: "Wird ausgeführt …",
    busyHint: "Bitte warten, bis die laufende Aktion fertig ist.",
    batchResult: (done: number, reclassified: number, failed: number) =>
      [
        `${done.toLocaleString(LOCALE)} erledigt`,
        reclassified > 0
          ? `${reclassified.toLocaleString(LOCALE)} inzwischen geändert und neu geprüft`
          : "",
        failed > 0 ? `${failed.toLocaleString(LOCALE)} fehlgeschlagen` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    showDetail: (artist: string, title: string) =>
      `Details zu ${artist} – ${title}`,
    loadingDetail: "Die Texte werden von USDB geladen …",
    noFacts: "Keine Einzelheiten gespeichert.",
    checkedAt: (date: string) => `Geprüft: ${date}`,
    baseVersion: "Gespeicherte USDB-Ausgangsfassung",
    noBase:
      "Keine gespeicherte Ausgangsfassung: Der Song wurde geladen, bevor die App sie speicherte.",
    localVersion: "Meine lokale Fassung",
    proposedVersion: "Vorschlag: so sieht die Datei nach dem Übernehmen aus",
    log: {
      hint: "Rückgängig stellt die alte Songdatei und ersetzte Medien aus dem Papierkorb wieder her – nur, wenn der Song seitdem nicht geändert wurde.",
      auto: "automatisch",
      manual: "von Hand",
      undo: "Rückgängig",
      undoAll: (n: number) =>
        `Alle rückgängig machen (${n.toLocaleString(LOCALE)})`,
      confirmUndoAll: (n: number) =>
        n === 1
          ? "1 Übernahme wirklich rückgängig machen?"
          : `${n.toLocaleString(LOCALE)} Übernahmen wirklich rückgängig machen?`,
      at: (date: string) => `übernommen ${date}`,
    },
    text: {
      usdbDid: (list: string) => `USDB hat ${list}.`,
      youDid: (list: string) => `Du hast ${list}.`,
      headerChanged: (the: string, from: string, to: string) =>
        `${the} von ${from} auf ${to} geändert`,
      headerAdded: (the: string, value: string) => `${the} (${value}) ergänzt`,
      headerTouched: (the: string) => `${the} geändert`,
      earlier: (seconds: string) =>
        `den Gesangseinsatz um ${seconds} s vorverlegt`,
      later: (seconds: string) =>
        `den Gesangseinsatz um ${seconds} s nach hinten verlegt`,
      timingSeveral: "das Timing an mehreren Stellen angepasst",
      timingAt: (n: number) =>
        `das Timing an ${n.toLocaleString(LOCALE)} ${n === 1 ? "Stelle" : "Stellen"} angepasst`,
      timingChanged: "das Timing geändert",
      lengths: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Ton" : "Töne"} verlängert oder verkürzt`,
      lyrics: (n: number) =>
        `den Text an ${n.toLocaleString(LOCALE)} ${n === 1 ? "Stelle" : "Stellen"} korrigiert`,
      pitches: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Ton" : "Töne"} geändert`,
      notesAdded: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Ton" : "Töne"} ergänzt`,
      notesRemoved: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Ton" : "Töne"} entfernt`,
      noteTypes: (n: number, from: string, to: string) =>
        `bei ${n.toLocaleString(LOCALE)} ${n === 1 ? "Ton" : "Tönen"} die Notenart geändert (${from} → ${to})`,
      lineBreaks: (n: number) =>
        `die Zeilenumbrüche an ${n.toLocaleString(LOCALE)} ${n === 1 ? "Stelle" : "Stellen"} verschoben`,
      fixed: (issue: string) => `einen Fehler behoben (${issue})`,
      more: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "weitere Änderung" : "weitere Änderungen"} gemacht`,
      conflict: (name: string, local: string, remote: string) =>
        `${name}: bei dir ${local}, auf USDB ${remote}.`,
      removedByYou: (the: string, remote: string) =>
        `Du hast ${the} entfernt; auf USDB: ${remote}.`,
      emptyValue: "leer",
      bothChanged:
        "Du hast den Song selbst geändert, und auf USDB gibt es eine neue Fassung.",
      medleyShifts: "Beim Übernehmen verschiebt sich dein Medley-Bereich leicht.",
      medleyDropped: "Beim Übernehmen fällt dein Medley-Bereich weg.",
      errorAdded: (issue: string) =>
        `Achtung: Die Fassung auf USDB hat einen Fehler (${issue}).`,
      localUnreadable:
        "Deine Songdatei lässt sich nicht lesen. Die Fassung von USDB würde sie ersetzen.",
      changedSomehow: "USDB hat den Song geändert.",
      hint: {
        timing: "Nur nötig, wenn der Song bei dir nicht synchron läuft.",
        lyrics: "Übernimm es, wenn du die Korrektur willst.",
        notes: "Übernimm es, wenn du die neue Fassung willst.",
        metadata: "Übernimm es, wenn dir die Angaben von USDB lieber sind.",
        fixes: "Übernimm es, wenn der Fehler bei dir auch behoben werden soll.",
      },
      header: {
        ARTIST: { name: "Interpret", the: "den Interpreten" },
        TITLE: { name: "Titel", the: "den Titel" },
        YEAR: { name: "Erscheinungsjahr", the: "das Erscheinungsjahr" },
        GENRE: { name: "Genre", the: "das Genre" },
        LANGUAGE: { name: "Sprache", the: "die Sprache" },
        EDITION: { name: "Edition", the: "die Edition" },
        ALBUM: { name: "Album", the: "das Album" },
        CREATOR: { name: "Ersteller", the: "den Ersteller" },
        AUTHOR: { name: "Autor", the: "den Autor" },
        TAGS: { name: "Schlagwörter", the: "die Schlagwörter" },
        COMMENT: { name: "Kommentar", the: "den Kommentar" },
        PROVIDEDBY: { name: "Quelle", the: "die Quelle" },
        VERSION: { name: "Formatversion", the: "die Formatversion" },
        P1: { name: "Name von Sänger 1", the: "den Namen von Sänger 1" },
        P2: { name: "Name von Sänger 2", the: "den Namen von Sänger 2" },
        DUETSINGERP1: { name: "Name von Sänger 1", the: "den Namen von Sänger 1" },
        DUETSINGERP2: { name: "Name von Sänger 2", the: "den Namen von Sänger 2" },
        COVER: { name: "Cover", the: "das Cover" },
        BACKGROUND: { name: "Hintergrundbild", the: "das Hintergrundbild" },
        VIDEO: { name: "Video", the: "das Video" },
        START: { name: "Startzeit", the: "die Startzeit" },
        END: { name: "Endzeit", the: "die Endzeit" },
        PREVIEWSTART: { name: "Vorschaustart", the: "den Vorschaustart" },
        MEDLEYSTARTBEAT: { name: "Medley-Anfang", the: "den Medley-Anfang" },
        MEDLEYENDBEAT: { name: "Medley-Ende", the: "das Medley-Ende" },
        CALCMEDLEY: { name: "Medley-Erkennung", the: "die Medley-Erkennung" },
      },
      otherHeader: { name: "Weitere Angabe", the: "eine weitere Angabe" },
    },
    fact: {
      notesAdded: (n: number) =>
        `+${n.toLocaleString(LOCALE)} ${n === 1 ? "Note" : "Noten"}`,
      notesRemoved: (n: number) =>
        `−${n.toLocaleString(LOCALE)} ${n === 1 ? "Note" : "Noten"}`,
      pitchChanged: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Tonhöhe" : "Tonhöhen"}`,
      syllableChanged: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Silbe" : "Silben"}`,
      breaksMoved: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Zeilenumbruch" : "Zeilenumbrüche"} verschoben`,
      lengthChanged: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Notenlänge" : "Notenlängen"} geändert`,
      notesMoved: (n: number) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "Note" : "Noten"} verschoben`,
      typeChanged: (n: number, from: string, to: string) =>
        `${n.toLocaleString(LOCALE)} × ${from} → ${to}`,
      gapShift: (ms: number) =>
        `GAP ${ms > 0 ? "+" : ""}${ms.toLocaleString(LOCALE)} ms`,
      onsetShift: (meanMs: number, maxMs: number) =>
        `Einsätze verschoben: Ø ${meanMs.toLocaleString(LOCALE)} ms, max. ${maxMs.toLocaleString(LOCALE)} ms`,
      bpm: (from: number, to: number) =>
        `BPM ${from.toLocaleString(LOCALE)} → ${to.toLocaleString(LOCALE)}`,
      metadata: (key: string, from?: string, to?: string) =>
        `#${key}: ${from ?? "(fehlt)"} → ${to ?? "(fehlt)"}`,
      timingHeader: (key: string, from?: string, to?: string) =>
        `#${key}: ${from ?? "(fehlt)"} → ${to ?? "(fehlt)"}`,
      localHeaderRemoved: (key: string, to: string) =>
        `#${key}: bei dir entfernt, auf USDB ${to}`,
      beatHeaderRounded: (key: string, from: string, to: string) =>
        `#${key} rutscht beim Umrechnen auf das neue Raster spürbar (${from} → ${to})`,
      beatHeaderDropped: (key: string, from: string) =>
        `#${key}:${from} läge außerhalb des Songs und fällt weg`,
      errorFixed: (issue: string) => `Behebt: ${issue}`,
      errorAdded: (issue: string) => `Neuer Fehler: ${issue}`,
      localUnreadable: "Lokale Datei fehlerhaft",
    },
    issue: {
      trackedMissing: "Songordner fehlt",
      duplicateEntry: "doppelter Eintrag",
      endMarkerMissing: "Song-Ende-Markierung fehlt",
      artistTitleMissing: "Interpret oder Titel fehlt",
      bpmInvalid: "Tempoangabe ungültig",
      gapInvalid: "Startversatz ungültig",
      audioMissing: "AUDIO/MP3 fehlt",
      mediaMissing: "Mediendatei fehlt",
      noteInvalid: "fehlerhafte Töne",
      noteOverlap: "überlappende Töne",
      unreadable: "Datei nicht lesbar",
      videoGapUnshifted: "Video-Versatz nicht eingerechnet",
      videoGapUnfixable: "Video-Versatz nicht einrechenbar",
      songFileAmbiguous: "mehrere Songdateien",
    } satisfies Record<LibraryIssueCode, string>,
    noteType: {
      ":": "Normal",
      "*": "Golden",
      F: "Freestyle",
      R: "Rap",
      G: "Golden Rap",
    } satisfies Record<NoteType, string>,
  },
  errors: {
    /** usdbPause with its minutes (the detail of the coded error). */
    usdbPauseMinutes: (n: number) =>
      `USDB bittet um eine Pause. Bitte in ${n === 1 ? "einer Minute" : `${n} Minuten`} noch einmal versuchen.`,
    context: {
      erstellen: "Erstellen",
      warnung: "Hinweis",
      download: "Download",
      tracking: "Bibliothek",
      "bulk-fetch": "Queue",
      binaries: "Tools",
      repair: "Reparatur",
      stems: "Spuren trennen",
      usdbUpdates: "USDB-Updates",
    } as Record<string, string>,
    code: {
      creationBusy:
        "Bitte zuerst die laufende Songerstellung abschließen oder abbrechen.",
      vocalAnalysisRunning: "Eine Gesangsanalyse läuft bereits.",
      vocalAnalysisBusy:
        "Bitte zuerst die Gesangsanalyse abschließen oder abbrechen.",
      aiEnvNotReady:
        "Bitte die KI-Umgebung in den Einstellungen einrichten oder aktualisieren.",
      analysisNoAudio: "Keine Audiodatei für die Analyse gefunden.",
      folderOutsideLibrary: "Der Ordner liegt nicht in deiner Bibliothek.",
      previewBusy: "Eine Vorschau wird bereits geladen.",
      previewNotFound: "Keine YouTube-Vorschau gefunden.",
      usdbLoginRequired: "Bitte zuerst bei USDB anmelden.",
      nested: "Dieser Ordner liegt in einem Bibliotheksordner oder enthält einen. Songs würden sonst doppelt gezählt.",
      duplicate: "Dieser Ordner ist schon in der Bibliothek.",
      lastRoot: "Der letzte Bibliotheksordner lässt sich nicht entfernen.",
      notChosen: "Bitte den Ordner über den Auswahldialog wählen.",
      folderNotEmpty:
        "Der Zielordner ist nicht leer. Wähle einen leeren oder neuen Ordner, damit beim Verschieben nichts überschrieben wird.",
      folderInsideInstall:
        "Dieser Ordner liegt im Installationsordner der App. Der wird bei jedem Update ersetzt – bitte wähle einen anderen.",
      melodyManiaMissing: "Melody Mania wurde nicht gefunden. Bitte das Spiel einmal starten.",
      analysisCancelled: "Analyse abgebrochen.",
      analysisTimeout:
        "Die Analyse hat das Zeitlimit von 30 Minuten überschritten.",
      analysisFailed: "Analyse fehlgeschlagen",
      analysisNoPitch: "Keine verlässliche Gesangstonhöhe gefunden.",
      analysisAudioChanged:
        "Das Audio wurde während der Analyse geändert. Bitte erneut starten.",
      previewInvalidId: "Ungültige YouTube-ID.",
      previewLoadFailed:
        "Die Vorschau konnte nicht geladen werden. Prüfe yt-dlp und die Erreichbarkeit von YouTube.",
      previewUnsupported: "YouTube lieferte keine unterstützte Vorschau.",
      jsRuntimeMissing:
        "Für YouTube-Downloads fehlt die JavaScript-Laufzeit Deno. Bitte unter Einstellungen → Tools „Fehlende Tools automatisch installieren“ wählen und es danach noch einmal versuchen.",
      usdbNoSong: "USDB liefert keine Songfassung.",
      usdbLocalChanged:
        "Der Song wurde zwischenzeitlich bearbeitet. Bitte erneut nach Updates suchen.",
      fileLocked: "Die Datei ist gerade von einem anderen Programm geöffnet.",
      usdbVideoStartsLate:
        "Das Video beginnt später als der erste Ton; der Versatz lässt sich nicht einrechnen.",
      usdbShiftUnsupported:
        "Die Songdatei lässt sich nicht verlustfrei auf das vorhandene Video abstimmen.",
      usdbVideoTooShort:
        "Das geladene Video ist kürzer als der Song; die alten Dateien bleiben unverändert.",
      usdbNoVideoLink:
        "Timing geändert, aber auf USDB ist kein Video verlinkt.",
      diskFull:
        "Nicht genug freier Speicherplatz für den Neudownload.",
      usdbRollbackIncomplete:
        "Das Update ließ sich nicht vollständig zurücknehmen. Die alten Dateien liegen im Papierkorb der App; beim nächsten Start wird das Update abgeschlossen.",
      usdbMediaShared:
        "Eine andere Songdatei im selben Ordner (etwa ein Duett) nutzt Audio, Video oder Spuren dieses Songs. Video und Ton werden deshalb nicht neu geladen; nur den Text übernehmen oder den Ordner zuerst aufteilen.",
      usdbRemoteUnreadable: "Die USDB-Fassung dieses Songs ist fehlerhaft und lässt sich nicht lesen.",
      usdbSongFailed: "Bei diesem Song ist ein Fehler aufgetreten.",
      usdbSongUnavailable: "Der Songordner ist gerade nicht erreichbar.",
      usdbUndoChangedSince:
        "Der Song wurde seit dem Update geändert; Rückgängig lässt ihn deshalb unverändert.",
      editorOpen: "Der Song ist im Editor geöffnet. Bitte den Editor zuerst schließen.",
      stemsRunning: "Bitte zuerst das Trennen der Spuren abschließen oder abbrechen.",
      usdbUpdatesRunning: "Bitte zuerst die Suche nach USDB-Updates abschließen oder abbrechen.",
      usdbPause: "USDB bittet um eine Pause. Bitte in ein paar Minuten noch einmal versuchen.",
      usdbRequestsFailing:
        "Die Suche nach USDB-Updates wurde angehalten: fünf Anfragen hintereinander sind fehlgeschlagen (keine Verbindung oder USDB nicht erreichbar). Bisherige Ergebnisse bleiben; „Fortsetzen“ prüft die betroffenen Songs erneut.",
      downloadsRunning: "Bitte zuerst die Downloads abschließen oder abbrechen.",
      videoRepairRunning: "Bitte zuerst die Video-Reparatur abschließen.",
      libraryRootOffline: "Dieser Bibliotheksordner ist gerade nicht erreichbar.",
      trashRestoreFailed: "Diese Dateien ließen sich nicht aus dem Papierkorb zurückholen.",
      trashAccessDenied: "Zugriff verweigert: Für diese Dateien fehlen die Berechtigungen.",
      archiveImportBusy:
        "Import nicht möglich, während Downloads, eine Reparatur oder Genre-Anreicherung laufen. Bitte warten und erneut versuchen.",
      repairBusy:
        "Reparatur nicht möglich, während Downloads, der Archiv-Import oder die Genre-Anreicherung laufen. Bitte warten und erneut versuchen.",
      genreEnrichRunning: "Die Genre-Anreicherung läuft bereits.",
      genreEnrichBusy:
        "Anreicherung nicht möglich, während Downloads, Import oder Reparatur laufen.",
      usdbQualityRunning:
        "Die USDB-Qualitätsdaten werden gerade aktualisiert. Bitte danach erneut versuchen.",
      usdbQualityBusy:
        "Aktualisieren nicht möglich, während Downloads, Import, Genre-Anreicherung oder das Laden der Bibliothek laufen.",
      lastfmKeyMissing:
        "Last.fm benötigt einen API-Key (Einstellungen → Genre-Quelle).",
      envSetupRunning: "Eine Einrichtung läuft bereits.",
      aiEnvMissing:
        "Die KI-Umgebung ist nicht eingerichtet (Einstellungen → KI-Umgebung).",
      aiEnvOutdated:
        "Die KI-Umgebung ist veraltet — bitte aktualisieren (Einstellungen → KI-Umgebung).",
      workerCrashLimit:
        "Die KI-Pipeline ist dreimal in Folge abgestürzt — die Queue ist pausiert.",
      stemsBusy:
        "Bitte zuerst das Trennen der Spuren abschließen oder abbrechen.",
      stemsCrashLimit:
        "Die KI-Pipeline ist dreimal in Folge abgestürzt — das Trennen der Spuren wurde abgebrochen.",
      queueSaveFailed: "Die Queue konnte nicht gespeichert werden",
      toolsMissing:
        "yt-dlp oder ffmpeg ist nicht installiert. Downloads sind deaktiviert (Einstellungen → Tools).",
      downloadRootOffline:
        "Der Download-Ordner ist nicht erreichbar oder noch nicht festgelegt. Bitte das Laufwerk anschließen oder den Ordner in den Einstellungen prüfen.",
      coverChosenMissing: "Das gewählte Bild ist nicht mehr vorhanden — Paket ohne Cover.",
      coverNotFound: "Kein Cover gefunden — Paket ohne Cover.",
      stemsNotCreated:
        "Gesangs- und Instrumentalspur konnten nicht erzeugt werden — Song ohne Spuren gespeichert („Spuren trennen“ holt das nach).",
      coverDownloadFailed: "Cover konnte nicht geladen werden",
      trackingFailed: "Download ok, aber der Bibliothekseintrag konnte nicht gespeichert werden",
    },
  },
  tour: {
    next: "Weiter",
    back: "Zurück",
    skip: "Überspringen",
    done: "Fertig",
    step: (n: number, total: number) => `Schritt ${n} von ${total}`,
    start: "Kurze Tour starten",
    later: "Später",
    welcomeTitle: "Willkommen!",
    welcomeText:
      "Mit dieser App findest du Karaoke-Songs auf USDB, lädst sie samt Video herunter und hältst deine Sammlung in Ordnung. Die kurze Tour zeigt dir in einer Minute, wo alles liegt.",
    basic: [
      {
        title: "Suche",
        text: "Hier findest du Songs auf USDB. Mit den Filtern grenzt du die Suche ein, mit einem Klick kommt ein Song in die Queue.",
      },
      {
        title: "Queue",
        text: "Hier werden die Songs aus der Queue heruntergeladen. Klappt ein Download nicht, kannst du ihn noch einmal versuchen.",
      },
      {
        title: "Heruntergeladen",
        text: "Das ist deine Sammlung. Hier korrigierst du Noten, öffnest den Ordner eines Songs und trägst fehlende Genres nach.",
      },
      {
        title: "Bibliothek prüfen",
        text: "Findet Probleme wie fehlende Videos oder kaputte Dateien und schaut, ob es auf USDB neuere Fassungen deiner Songs gibt. „Kann übernommen werden“: eine kleine Korrektur, deine Noten bleiben. „Bitte kurz ansehen“: eine größere Änderung, die du dir besser selbst anschaust. „Du hast den Song selbst geändert“: deine Fassung bleibt, bis du entscheidest. Jedes Update lässt sich rückgängig machen.",
      },
      {
        title: "Papierkorb",
        text: "Was die App ersetzt oder löscht, ist nicht weg. Hier holst du es zurück.",
      },
      {
        title: "Erstellen",
        text: "Hier machst du aus einer Audiodatei einen eigenen Song. Ein Assistent führt dich Schritt für Schritt.",
      },
      {
        title: "Reparatur",
        text: "Lädt fehlende oder kaputte Videos neu herunter.",
      },
      {
        title: "Einstellungen",
        text: "Hier legst du deine Song-Ordner fest, auch auf mehreren Festplatten. Außerdem wählst du den Browser für YouTube und schaltest das automatische Übernehmen kleiner Updates ein oder aus.",
      },
      {
        title: "Alles bereit?",
        text: "Die Punkte unten links zeigen, ob alles läuft: die Anmeldung bei USDB, die Helfer für Video und Ton (yt-dlp, ffmpeg, Deno) und die KI. Grün heißt bereit.",
      },
    ],
    again: "Tour noch einmal ansehen",
    showNews: "Neuigkeiten anzeigen",
    saveFirst: "Speichere zuerst deine Änderungen oben.",
  },
  whatsNew: {
    title: (v: string) => `Neu in ${v}`,
    showMe: "Zeig mir's",
    close: "Schließen",
    versions: {
      "1.10.0": {
        points: [
          "USDB-Updates: Bibliothek prüfen vergleicht deine Songs mit USDB und sortiert, was zu tun ist.",
          "Papierkorb: alles, was die App ersetzt oder löscht, lässt sich zurückholen.",
          "Automatisch übernehmen (Einstellungen): kleine, eindeutige Korrekturen übernimmt die App selbst.",
          "Video-Versatz: Songs, bei denen Bild und Ton versetzt sind, lassen sich korrigieren.",
          "Song-Dateien dürfen jetzt beliebig heißen.",
        ],
        tour: [
          {
            title: "USDB-Updates",
            text: "Bibliothek prüfen vergleicht deine Songs jetzt mit USDB und sortiert die Änderungen: was übernommen werden kann, was du kurz ansehen solltest und Songs, die du selbst geändert hast. Jedes Update lässt sich rückgängig machen.",
          },
          {
            title: "Papierkorb",
            text: "Alles, was die App ersetzt oder löscht, landet hier. Von hier holst du es zurück, auch ein übernommenes Update.",
          },
          {
            title: "Automatisch übernehmen",
            text: "Schaltest du das ein, übernimmt die App kleine, eindeutige Korrekturen selbst. Auch die lassen sich rückgängig machen.",
          },
        ],
      },
      "1.10.1": {
        points: [
          "YouTube-Downloads laufen wieder auf frisch eingerichteten Rechnern: die App installiert die fehlende Laufzeit (Deno) selbst.",
          "Song-Erstellung und Spurtrennung brauchen kein zusätzlich installiertes FFmpeg mehr.",
          "Die KI-Einrichtung prüft die Microsoft Visual C++ Runtime und lädt sie bei Bedarf nach.",
          "Fehlermeldungen nennen die Ursache und was du tun kannst.",
          "Fehler melden: Einstellungen → App öffnet ein vorausgefülltes Formular.",
          "Der Songordner wird beim ersten Start gewählt und liegt nie mehr im Installationsordner.",
          "Melody Mania: Korg nanoKONTROL Studio funktioniert ohne Einstellen. Das App-Logo ist zurück in der Taskleiste.",
        ],
        tour: [],
      },
      "1.11.0": {
        points: [
          "Songs erstellen: Der Text wird jetzt am ganzen Lied auf einmal ausgerichtet. Im Test mit 137 geprüften Songs sitzen 63 % der Noten auf weniger als 100 ms genau, vorher 49 %; grobe Ausreißer sind selten geworden.",
          "Noten enden dort, wo die Stimme aufhört, statt bis zum nächsten Wort zu laufen.",
          "Die Erstellung eines Songs dauert etwa halb so lang.",
          "Bibliothek: USDB-Bewertung, Aufrufe, goldene Noten und Songcheck lassen sich abrufen, sortieren und filtern.",
          "Behoben: Bei einzelnen Songs brach die Erstellung bei der Tonhöhenmessung ab.",
        ],
        tour: [],
      },
    } satisfies Record<WhatsNewVersion, VersionNews>,
  },
};
