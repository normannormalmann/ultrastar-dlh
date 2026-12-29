// src/desktop/renderer/i18n/en.ts
import type { Katalog } from "./index.tsx";

const LOCALE = "en-GB";

export const en: Katalog = {
  app: {
    initialising: "Starting up…",
  },
  nav: {
    search: "Search",
    create: "Create",
    queue: "Queue",
    downloaded: "Downloaded",
    library: "Library check",
    trash: "Trash",
    repair: "Repair",
    settings: "Settings",
    usdbLogin: "USDB login",
    aiEnv: "AI",
    aiState: {
      ready: "ready",
      outdated: "out of date",
      broken: "damaged",
      missing: "not set up",
      unknown: "checking",
    },
  },
  downloads: {
    done: "done",
  },
  creation: {
    details: "Details",
    remove: "Remove",
    openFolder: "Open folder",
    lowConfidence:
      "The sync is uncertain — the detection was inconclusive in several places. Check the song in the correction editor.",
    stage: {
      vorbereiten: "preparing",
      starte: "pipeline starting",
      loadModels: "loading models",
      beschaffen: "fetching",
      separate: "separating",
      transcribe: "transcribing",
      align: "aligning",
      pitch: "pitch",
      tempo: "tempo",
      notes: "notes",
      paket: "building package",
    },
    status: {
      queued: "waiting",
      running: "running",
      completed: "done",
      failed: "failed",
      cancelled: "cancelled",
    },
  },
  repair: {
    reason: {
      bot_protection: {
        label: "YouTube bot protection",
        hint: "YouTube wants cookies. In Settings → Browser for YouTube cookies pick a browser you are signed in to YouTube with, close that browser, and run the scan again.",
      },
      video_unavailable: {
        label: "Video no longer available",
        hint: "The linked video was deleted, made private, or is blocked in your country. Only a different link on USDB helps here.",
      },
      no_link: {
        label: "No video link found",
        hint: "The USDB comments hold no link and the YouTube search found nothing suitable. These songs need a link by hand.",
      },
      rate_limit: {
        label: "Too many requests",
        hint: "YouTube throttled us for a while. Scan again later — a few hours usually suffice.",
      },
      auth_error: {
        label: "Access denied",
        hint: "USDB or YouTube refused the request. Check the USDB status dot at the bottom left and restart the app if needed.",
      },
      network_error: {
        label: "Network problem",
        hint: "The connection dropped or timed out. Another scan usually picks these songs up.",
      },
      unknown: {
        label: "Unknown error",
        hint: "No pattern we recognise. The details are in each song's folder and in the log.",
      },
    },
    title: "Video repair",
    intro:
      "Scans the download folder for songs with a missing or broken video.mp4 and downloads those videos again. Songs without a tracking entry are reconstructed along the way.",
    scanRunning: "Scanning…",
    startScan: "Start scan",
    done: "Done!",
    repaired: "Repaired:",
    trackingRebuilt: (n: number) => `tracking reconstructed: ${n}`,
    unrepairable: (n: number) => `Beyond repair (${n}):`,
    andMore: (n: number) => `… and ${n} more`,
  },
  /** Number formatting follows the UI language, not the system. */
  locale: LOCALE,
  search: {
    preview: "Listen",
    previewLabel: "Song preview",
    previewLoading: "Loading preview …",
    previewUnavailable: "The preview is not available. Please try again.",
    previewClose: "Close preview",
    title: "Search",
    artistPlaceholder: "Artist…",
    titlePlaceholder: "Title…",
    searching: "Searching…",
    searchButton: "Search",
    filters: "Filters",
    languageAll: "Language: all",
    genreAll: "Genre: all",
    yearPlaceholder: "Year",
    sortBy: (label: string) => `Sort by: ${label}`,
    descending: "descending",
    ascending: "ascending",
    stockAll: "Library: all",
    stockMissing: "Only missing",
    stockOwned: "Only owned",
    onlyGolden: "Golden notes only",
    onlySongcheck: "Songcheck only",
    noHits: "No matches.",
    allOnPageOwned: "Every match on this page is already in your library.",
    allOnPageMissing: "No match on this page is in your library yet.",
    colArtist: "Artist",
    colTitle: "Title",
    colLanguages: "Languages",
    colRating: "Rating",
    colViews: "Views",
    alreadyDownloaded: "already downloaded",
    download: "Download",
    queue: "Queue",
    pageToQueue: "Page to queue",
    allPages: (n: number) => `All ${n} pages`,
    prevPage: "Previous page",
    nextPage: "Next page",
    pageOf: (p: number, total: number) => `Page ${p} / ${total}`,
    entireDatabase: "Whole database to queue",
    confirmEntireDatabase:
      "Really load the ENTIRE USDB database into the queue? That is tens of thousands of songs and will take a while.",
    loadingPages: (current: number, total: number) =>
      `Loading pages… (${current}/${total})`,
    order: {
      lastchange: "Last modified",
      interpret: "Artist",
      title: "Title",
      year: "Year",
      rating: "Rating",
      views: "Views",
    },
  },
  downloaded: {
    heading: (n: string) => `Downloaded (${n})`,
    unknown: "Unknown",
    importing: "Importing…",
    importArchive: "Import archive",
    filterPlaceholder: "Filter…",
    yearFrom: "Year from",
    yearTo: "to",
    sortNewest: "Newest first",
    sortArtist: "Artist A–Z",
    sortTitle: "Title A–Z",
    sortYear: "Year ascending",
    refreshLabel: "Refresh list",
    refreshTitle: "Refresh list (re-checks what is on disk)",
    refreshing: "Refreshing…",
    refresh: "Refresh",
    enriching: "Looking up genres…",
    enrichGenres: "Fill in genres",
    hits: (n: string) => `${n} matches`,
    cancel: "Cancel",
    enrichProgress: (current: number, total: number, found: number) =>
      `Looking up genres… (${current}/${total} · ${found} found)`,
    enrichResult: (enriched: number, notFound: number, patched: number) =>
      `${enriched} genres filled in · ${notFound} not found · ${patched} song files updated`,
    enrichFilesFailed: (n: number) => ` · ${n} files failed`,
    enrichCancelled: " · cancelled",
    scanningArchive: (current: string, total: string) =>
      `Scanning archive… (${current}/${total})`,
    checkingLibrary: (current: string, total: string) =>
      `Checking library… (${current}/${total})`,
    empty:
      "Nothing here yet. Already have songs on disk? Import your existing archive from the download folder — no re-downloading needed.",
    noFilterHits: "No matches for this filter.",
    colArtist: "Artist",
    colTitle: "Title",
    colDate: "Date",
    folder: "Folder",
    showingOf: (shown: string, total: string) =>
      `Showing ${shown} of ${total} — keep scrolling to load more.`,
    imported: (n: number) => `${n} songs imported`,
    importedWithoutVideo: (n: number) =>
      `${n} of them without a video — run the repair so they show up here`,
    importSkipped: (n: number) => `${n} already present`,
    importRefreshed: (n: number) => `${n} entries gained metadata`,
  },
  queue: {
    title: "Queue",
    runningWithRest: (n: number) => `Running… (${n} left)`,
    downloadN: (n: number) => `Download ${n} songs`,
    cancelAfterBatch: "Cancel (after the current batch)",
    clear: "Empty the queue",
    empty: "The queue is empty.",
    colArtist: "Artist",
    colTitle: "Title",
    remove: "Remove",
    skippedExisting: (n: number): string =>
      n === 1
        ? "1 song is already in the library and was skipped."
        : `${n.toLocaleString(LOCALE)} songs are already in the library and were skipped.`,
    andMore: (n: number) => `… and ${n} more.`,
    failed: (n: number) => `Failed (${n})`,
    colSong: "Song",
    colError: "Error",
    retry: "Retry",
    creations: "Creations",
    createN: (n: number) => `Create ${n} songs`,
    cancelCurrent: "Cancel the running song",
    removeWaiting: "Remove the waiting ones",
    noCreations: "No creations yet. The wizard lives under “Create”.",
  },
  create: {
    title: "Create a song",
    steps: { 1: "Song", 2: "Source", 3: "Lyrics", 4: "Image", 5: "Review" },
    envMissing: "The AI environment is not set up yet.",
    envBroken: "The AI environment is damaged.",
    envOutdated: "The AI environment is out of date.",
    envHint:
      "You can still prepare songs — they only start once the environment is in place.",
    envInstalling: "Setting up…",
    envInstallNow: "Set up now",
    back: "Back",
    next: "Next",
    reason: {
      artistAndTitleMissing: "Artist and title are missing.",
      artistMissing: "Artist is missing.",
      titleMissing: "Title is missing.",
      languageMissing: "Language is missing.",
      languageModelMissing: "There is no model for this language.",
      noSource: "No source picked.",
      noLyrics: "No lyrics pasted.",
      openQuestions: (n: number) =>
        `${n} open question${n === 1 ? "" : "s"} about the lyrics.`,
      noLineLeft: "Nothing is left after cleaning up the lyrics.",
      noCoverChoice: "No image decision yet.",
    },
    source: {
      searching: "Searching…",
      searchYoutube: "Search YouTube",
      localFile: "Local audio file…",
      linkPlaceholder: "…or paste a YouTube link",
      apply: "Apply",
      noHits: "No hits. Check the artist and title — or paste a link instead.",
      noDuration:
        "The playing time could not be determined — step 3 will not suggest any lyrics.",
      fileUnreadable:
        "The file was unreadable or had no recognisable duration. Please check it.",
      chosen: "Chosen",
      choose: "Choose",
      chosenLabel: "Chosen:",
    },
    cover: {
      searching: "Looking for images…",
      albumCover: "Album cover",
      youtubeImage: "YouTube image",
      ownFile: "Own file…",
      noImage: "No image",
      nothingFound:
        "No album cover found and no YouTube image available — pick your own file or carry on without one.",
    },
    review: {
      song: "Song",
      language: "Language",
      source: "Source",
      lyricLines: "Lyric lines",
      syncedLyrics: "Synced lyrics",
      syncedPresent: "available",
      syncedNone: "none",
      image: "Image",
      imageNone: "none",
      imageChosen: "chosen",
      duplicate: (name: string) =>
        `“${name}” is already in your library. The new folder is put beside it; the old one stays untouched.`,
      submitting: "Queueing…",
      toQueue: "Add to queue",
      hint:
        "It starts from the queue — only one song runs at a time there, because there is only one GPU.",
    },
    lyrics: {
      noDuration: "Without a playing time there is no way to query LRCLIB.",
      notFound: "Nothing found on LRCLIB — please paste the lyrics by hand.",
      found: "Synced lyrics found — they improve the timing.",
      searching: "Searching…",
      lookUp: "Look on LRCLIB",
      syncedPresent: "Synced lyrics available ✓",
      placeholder: "One line per sung phrase. Blank lines separate blocks.",
      dropped: (zeilen: string) =>
        `These lines are dropped because they are never sung: ${zeilen}`,
      repeatQuestion: (zeile: number, marker: string) =>
        `Line ${zeile} ends with “${marker}”. What should be sung twice?`,
      repeatLineOnly: "Only this line",
      repeatWholeBlock: (n: number) => `The whole block (${n} lines)`,
      chorusQuestion: (zeile: number) =>
        `Line ${zeile} holds nothing but a chorus reference.`,
      chorusInsertAsk: (erste: string) => ` Insert that chorus? (“${erste}” …)`,
      chorusNone: " There is no earlier chorus that could be inserted.",
      chorusInsert: "Insert the chorus",
      chorusDrop: "Drop the line",
    },
    song: {
      artistPlaceholder: "Artist…",
      titlePlaceholder: "Title…",
      languageLabel: "Language",
      genrePlaceholder: "Genre (optional)",
      yearPlaceholder: "Year (optional)",
      bpmPlaceholder: "BPM (optional)",
      hint:
        "Artist and title also decide the folder name. Leave BPM empty if you do not know it — the pipeline works out the tempo itself.",
    },
  },
  settings: {
    title: "Settings",
    roots: {
      heading: "Library",
      hint: "Your songs may live in several folders, also on different drives. Removing only takes the folder off the list; files stay untouched. After plugging in a drive: Downloaded → “Refresh”.",
      empty: "No folder yet. Add the folder your songs live (or should live) in.",
      add: "Add folder…",
      changePath: "Change path…",
      setTarget: "Set as download target",
      target: "Download target",
      remove: "Remove",
      online: "reachable",
      offline: "offline",
      songs: (n: number, formatted: string) =>
        `${formatted} ${n === 1 ? "song" : "songs"}`,
    },
    cookieBrowser: "Browser for YouTube cookies",
    cookieBrowserHint:
      "yt-dlp uses this browser's cookies to get past YouTube's bot protection. You should be signed in to YouTube there.",
    downloads: "Downloads",
    folderLayoutLabel: "Folder layout for new downloads",
    layoutFlat: "Artist - Title (flat)",
    layoutArtist: "Artist / Artist - Title",
    layoutLetter: "A / Artist - Title (first letter)",
    example: (pfad: string) => `Example: ${pfad}`,
    parallelDownloads: "Parallel downloads",
    videoQuality: "Video quality",
    quality720: "720p max.",
    quality1080: "1080p max.",
    qualityBest: "Best available",
    genreSource: "Genre source",
    genreSourceHint:
      "Where missing genres are looked up (Library → “Fill in genres”). Deezer needs no key.",
    providerDeezer: "Deezer (recommended)",
    providerLastfm: "Last.fm (API key required)",
    providerMusicbrainz: "MusicBrainz (slow, 1/s)",
    lastfmKeyPlaceholder: "Last.fm API key",
    save: "Save",
    saved: "saved",
    tools: "Tools",
    checking: "Checking…",
    sourceSystem: "System",
    sourceManaged: "App-managed",
    sourceMissing: "missing",
    clearCoverCache: "Empty the cover cache",
    coversDeleted: (n: number) => `${n} cover files deleted`,
    installing: "Installing…",
    installMissingTools: "Install the missing tools automatically",
    updating: "Updating…",
    updateNow: "Update now",
    manualBefore: "Manual alternative: install ",
    manualAfter: " and add them to your PATH, then restart the app.",
    melodyMania: {
      title: "Melody Mania",
      intro: "With the vocals keys, singers control the original vocals live during a song. The song needs separated tracks (Downloaded → Separate tracks).",
      gameMissing: "Melody Mania was not found.",
      notInstalled: "Vocals keys not installed",
      outdated: "Vocals keys outdated",
      installedActive: "Vocals keys installed and active",
      installedNotEnabled: "Vocals keys installed, but not enabled in the game",
      install: "Install vocals keys",
      update: "Update vocals keys",
      reinstall: "Reinstall",
      installing: "Installing …",
      done: "Done. Active the next time Melody Mania starts.",
      doneManual: "Installed, but not enabled automatically: please enable “Vocals per Taste” and “Vocals per MIDI” in the game under Options → Mods.",
      doneGameRunning: "Installed. Melody Mania is running: enable “Vocals per Taste” and “Vocals per MIDI” in the game under Options → Mods, or close the game and install again here.",
      keys: "During a song: F5 quieter · F6 louder · F9 sing freely ↔ sing along",
      midi: "MIDI controller (Windows): a fader sets the vocals smoothly, a button toggles like F9. Choose which fader and button in the game under Options → Mods → Vocals per Taste.",
    },
    aiEnv: "AI environment (song creation)",
    statusLabel: "Status:",
    lastError: (detail: string) => `Last error: ${detail}`,
    envReady: (variante: string, python: string) =>
      `ready (${variante}, Python ${python})`,
    envOutdated: "out of date - updating is recommended",
    envBroken: (schritt: string) => `damaged (step ${schritt})`,
    envMissing: "not set up",
    settingUp: "Setting up…",
    retry: "Try again",
    setupAiEnv: "Set up the AI environment (~8 GB)",
    reinstall: "Reinstall",
    cancel: "Cancel",
    step: {
      uv: "Tool (uv)",
      venv: "Python 3.12",
      gpu: "GPU detection",
      torch: "Torch",
      sidecar: "Pipeline package",
      preload: "AI models",
    },
    app: "App",
    appVersion: (v: string) => `UltraStar Desktop v${v}`,
    checkUpdates: "Check for updates",
    downloadVersion: (v: string) => `Download version ${v}`,
    restartAndInstall: "Restart and install",
    updateDisabled: "Updates are only available in the installed app.",
    updateChecking: "Looking for updates…",
    updateUptodate: "You are on the newest version.",
    updateAvailable: (v: string) => `Version ${v} is available.`,
    updateDownloading: (v: string) => `Downloading version ${v}…`,
    updateReady: (v: string) => `Version ${v} is ready.`,
    updateNotChecked: "Not checked yet.",
    language: "Language",
    supportProject: "Support the project",
  },
  support: {
    title: "Enjoying UltraStar DLH?",
    text: "The app is free and a hobby project – a star on GitHub helps others find it, and a coffee keeps development going.",
    textWithCount: (count: string) =>
      `You already have ${count} songs in your collection. The app is free and a hobby project – a star on GitHub helps others find it, and a coffee keeps development going.`,
    star: "Star on GitHub",
    coffee: "Buy me a coffee",
    later: "Later",
    never: "Don't show again",
  },
  editor: {
    legend: {
      normal: "Normal",
      golden: "Golden / golden rap",
      rap: "Rap",
      freestyle: "Freestyle (transparent)",
      overlap: "Overlap",
      check: "Check timing / pitch",
      sung: "Sung in",
    },
    showReference: "Original vocals (turquoise line)",
    vocalOnly: "Vocals only",
    analyze: "Analyse original vocals",
    analyzeUpdate: "Update vocal analysis",
    pitchBase: "Pitch reference",
    pitchBaseStandard: "Standard (C4 = 0)",
    pitchBaseLegacy: "Older AI creation (C3 = 0)",
    analysisStage: {
      separate: "Separating vocals …",
      pitch: "Measuring pitches …",
      prepare: "Preparing analysis …",
    },
    analysisCancel: "Cancel analysis",
    unsurePitch:
      "Pitch not measured. Freestyle is not scored. Check pitch and note type after correcting.",
    unsurePitchAndTiming:
      "Pitch not measured; the timing is uncertain too. Freestyle is not scored.",
    rate: "Speed",
    rateLabel: "Playback speed",
    open: "Edit",
    openTitle: "Edit notes and sync in the correction editor",
    loading: "Loading song…",
    close: "Close",
    save: "Save",
    saving: "Saving…",
    saved: "Saved",
    unsaved: "Unsaved changes",
    discardAndClose: "Discard and close",
    saveAndClose: "Save and close",
    keepEditing: "Keep editing",
    conflictReload: "Reload from disk",
    conflictOverwrite: "Overwrite anyway",
    undo: "Undo (Ctrl+Z)",
    redo: "Redo (Ctrl+Y)",
    play: "Play (Space)",
    pause: "Pause (Space)",
    playLine: "Play line (P)",
    tones: "Play note tones (T)",
    zoomIn: "Zoom in (+)",
    zoomOut: "Zoom out (−)",
    gap: "GAP (ms)",
    bpm: "BPM",
    noAudio: "No audio file found — editing works, playback does not.",
    converted:
      "The file is encoded as Windows-1252 and will be converted to UTF-8 on save.",
    backupHint:
      "The version from before your first save stays in the folder as a backup (the song file with .bak added).",
    overlaps: (n: number) =>
      n === 1
        ? "1 note overlaps the one before it"
        : `${n} notes overlap the one before them`,
    noteCount: (n: string) => `${n} notes`,
    noteTitle: "Note",
    noSelection: "No note selected — click one or use ← and →.",
    beat: "Beat",
    length: "Length",
    pitch: "Pitch",
    syllable: "Syllable",
    noteType: "Type",
    time: "Time",
    line: "Line",
    type: {
      normal: "normal",
      golden: "golden",
      freestyle: "freestyle",
      rap: "rap",
      rapGolden: "golden rap",
    },
    shortcutsTitle: "Keyboard shortcuts",
    shortcuts: [
      ["← →", "Select previous / next note"],
      ["Shift + ← →", "Move note by one beat"],
      ["Ctrl + ← →", "Shorten / lengthen note"],
      ["Ctrl + Shift + ← →", "Move note and everything after it"],
      ["↑ ↓", "Pitch up / down (with Shift: an octave)"],
      ["Space", "Play / pause"],
      ["P", "Play the note's line"],
      ["E", "Edit syllable"],
      ["S / M", "Split note / merge with the next one"],
      ["L", "Line break after the note on / off"],
      ["G / F / R", "Golden / freestyle / rap on / off"],
      ["Del", "Delete note"],
      ["T", "Note tones on / off"],
      ["U / K", "Next uncertain spot / mark as checked"],
      ["I", "Sing in the note's line"],
      ["Enter / Esc", "Apply / discard the sung pitches"],
      ["Tab", "Duets: switch voice"],
      ["Ctrl + Z / Y / S", "Undo / redo / save"],
    ],
    mouseHint:
      "Mouse: drag a note to move it (with Shift, everything after it too), drag its right edge to change the length, click empty space to set the playback position. The wheel scrolls, Ctrl + wheel zooms.",
    error: {
      notFound: "The song file was not found.",
      ambiguous:
        "The folder holds several song files. The app cannot tell which one counts and opens none of them.",
      noNotes: "The file contains no notes.",
      badLine: "The file contains a line that is not valid UltraStar format.",
      badHeader: "The file contains an invalid header line.",
      badValue: "Invalid note values — nothing was saved.",
      changedOnDisk:
        "The file was changed outside the editor in the meantime.",
      writeFailed: "Saving failed. Is the song currently open in a game?",
      outsideLibrary: "The folder is not inside your library.",
    },
    atLine: (n: number) => ` (line ${n})`,
    unsureInterpolated:
      "Uncertain: the detection only estimated the timing here.",
    unsureLow: "Uncertain: the detection was not sure here.",
    markChecked: "Checked (K)",
    nextUnsure: "Jump to the next uncertain spot (U)",
    unsureCount: (n: number) =>
      n === 1 ? "1 uncertain spot" : `${n} uncertain spots`,
    singIn: "Sing in the line (I) — corrects the pitches from your singing",
    singRecording: "Sing along with the line …",
    singHeadphones: "Headphones work best, otherwise the microphone hears the original too.",
    singStop: "Stop",
    singNothing:
      "No clear singing detected. Move a little closer to the microphone and try again.",
    singResult: (changes: number, judged: number) =>
      changes === 0
        ? `${judged} notes recognised — all pitches are right already.`
        : `${changes} of ${judged} recognised notes get a different pitch (dashed).`,
    singOctave: (shift: number) =>
      shift < 0
        ? `You sang ${-shift === 1 ? "an octave" : `${-shift} octaves`} lower — compensated.`
        : `You sang ${shift === 1 ? "an octave" : `${shift} octaves`} higher — compensated.`,
    singOffset: (ms: number) =>
      `You were ${Math.abs(ms)} ms ${ms > 0 ? "behind" : "ahead of"} the music — compensated.`,
    singApply: "Apply (Enter)",
    singRetry: "Again",
    singDiscard: "Discard (Esc)",
    singNoMic:
      "No microphone available. Check that one is connected and that Windows allows access (Settings → Privacy → Microphone).",
    voice: (marker: string) => `Voice ${marker.replace(/^P\s*/, "")}`,
    voiceHint: "The other voice is shown faintly in the background.",
    relativeHint: "The file is in RELATIVE format and is saved that way again.",
  },
  library: {
    loading: "Loading library …",
    loadingCount: (current: string, total: string) =>
      `${current} of ${total} entries`,
    inspectWalking: (found: string) => `${found} folders found`,
    inspectChecking: (done: string, total: string) =>
      `${done} of ${total} checked`,
    duplicateEntries: (n: string) => `Duplicate entries (${n})`,
    duplicateEntriesHint:
      "Only entries in the library list are removed, never files.",
    forgetAll: "Clean up all",
    confirmForgetAll: (n: number, text: string) =>
      n === 1 ? "Really clean up 1 entry?" : `Really clean up ${text} entries?`,
    confirmYes: "Yes",
    confirmNo: "Cancel",
    usdbConflict: (ids: string) =>
      `Different USDB numbers (${ids}) – please decide one by one`,
    showEntries: "Show entries",
    cleaned: (n: number, text: string) =>
      n === 1 ? "1 entry cleaned up" : `${text} entries cleaned up`,
    forgetEntry: "Forget entry",
    offline: "Offline",
    label: "Library check",
    inspect: "Check validity & duplicates",
    inspecting: "Checking the library …",
    intro:
      "Finds broken song files, missing media and duplicate entries, and offers what can be fixed automatically.",
    summary: (scanned, issues, duplicates) =>
      `${scanned} ${scanned === 1 ? "song" : "songs"} checked · ${issues} ${issues === 1 ? "finding" : "findings"} · ${duplicates} ${duplicates === 1 ? "possible duplicate group" : "possible duplicate groups"}`,
    noIssues: "No errors found in the checked files.",
    severity: { error: "Error", warning: "Note" },
    media: {
      audio: "Audio",
      video: "Video",
      cover: "Cover",
      background: "Background",
    },
    issue: {
      trackedMissing: () =>
        "Tracked song: the song file or the song folder is missing.",
      duplicateEntry: (i) =>
        `Duplicate entry: ${i.entries ?? 2} entries of the library list point to this folder.`,
      endMarkerMissing: () => "The end marker E is missing.",
      artistTitleMissing: () => "ARTIST or TITLE is missing.",
      bpmInvalid: () => "BPM is missing or invalid.",
      gapInvalid: () => "GAP is invalid.",
      audioMissing: () => "AUDIO/MP3 is missing.",
      mediaMissing: (i, media) =>
        `${media}: the file is missing, empty or outside the song folder (${i.value ?? ""}).`,
      noteInvalid: (i) =>
        `Track ${i.track ?? "?"}, note ${i.note ?? "?"}: invalid note values.`,
      noteOverlap: (i) =>
        `Track ${i.track ?? "?"}, note ${i.note ?? "?"}: overlap or wrong order.`,
      videoGapUnshifted: () =>
        "The USDB video offset (#VIDEOGAP) is not folded in yet; the notes run out of step with picture and sound.",
      videoGapUnfixable: () =>
        "The USDB video offset (#VIDEOGAP) cannot be folded in: the video starts later than the singing, so GAP would drop below 0. Please adjust it by hand in the editor.",
      songFileAmbiguous: (i) =>
        `Several song files in the folder (${(i.names ?? []).join(", ")}). The app cannot tell which one counts and skips the folder. Rename the right one to song.txt or remove the others.`,
      unreadable: (i) => `The file cannot be read: ${i.detail ?? ""}`,
    },
    moreIssues: "Show more findings",
    moreDuplicates: "Show more duplicates",
    folders: (n) => (n === 1 ? "1 folder" : `${n} folders`),
    duplicateHint:
      "Identical names can also stand for different versions or duets. Please compare before deleting.",
    openFolder: "Open folder",
    group: {
      trackedMissing: "Tracked songs without a folder",
      unreadable: "Unreadable files",
      audioMissing: "AUDIO/MP3 missing",
      "mediaMissing:audio": "Audio file missing",
      endMarkerMissing: "End marker E missing",
      artistTitleMissing: "ARTIST or TITLE missing",
      bpmInvalid: "Invalid BPM",
      gapInvalid: "Invalid GAP",
      noteInvalid: "Invalid notes",
      noteOverlap: "Overlapping notes",
      "mediaMissing:video": "Video file missing",
      "mediaMissing:cover": "Cover missing",
      "mediaMissing:background": "Background image missing (no video)",
      videoGapUnshifted: "Video offset not folded in",
      videoGapUnfixable: "Video offset cannot be folded in",
      songFileAmbiguous: "Several song files in the folder",
    },
    groupHeading: (label, count) =>
      `${label} (${count.toLocaleString(LOCALE)})`,
    songDuplicates: "Possible duplicates",
    openInEditor: "Open in editor",
    fixOverlaps: "Fix simple overlaps",
    fixOverlapsHint:
      "Shortens a note that runs into the next note when that one starts later. The song is written again like an editor save; the previous version is kept as a backup (.bak). USDB updates then see the song as changed locally. Notes that start at the same time or earlier stay as findings for the editor.",
    confirmFixOverlaps: (notes, songs) =>
      `Shorten ${notes === 1 ? "1 note" : `${notes.toLocaleString(LOCALE)} notes`} in ${songs === 1 ? "1 song" : `${songs.toLocaleString(LOCALE)} songs`}?`,
    fixingOverlaps: "Fixing …",
    fixedOverlaps: (notes, songs, failed) =>
      `Shortened ${notes === 1 ? "1 note" : `${notes.toLocaleString(LOCALE)} notes`} in ${songs === 1 ? "1 song" : `${songs.toLocaleString(LOCALE)} songs`}${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} could not be changed` : ""}.`,
    fixVideoGap: "Fix offset",
    fixVideoGapAll: "Fix all",
    fixingVideoGap: "Fixing …",
    videoGapHint:
      "On USDB, the notes are timed against an MP3 without the video's intro; #VIDEOGAP says how far the video is shifted against it. The app plays sound and picture from the same video file, so the offset is folded into GAP, START, END and PREVIEWSTART and noted as #DLHVIDEOGAP. The previous song file goes to the app's trash.",
    videoGapUnfixableHint:
      "Here the video starts later than the singing. Folding the offset in would push GAP below 0, so the file stays as it is. Please adjust these songs by hand in the editor.",
    confirmFixVideoGap: (songs) =>
      `Fix the offset in ${songs === 1 ? "1 song" : `${songs.toLocaleString(LOCALE)} songs`}?`,
    fixedVideoGap: (fixed, failed) =>
      `Fixed ${fixed === 1 ? "1 song" : `${fixed.toLocaleString(LOCALE)} songs`}${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} could not be changed` : ""}.`,
    redownload: "Download again",
    redownloading: "Queueing …",
    redownloadHint:
      "Puts the songs back in the queue. The download goes into a new folder; the old one stays unchanged and can be deleted afterwards.",
    redownloaded: (added, skipped, notFound) =>
      [
        added === 1
          ? "1 song added to the queue"
          : `${added.toLocaleString(LOCALE)} songs added to the queue`,
        skipped > 0
          ? `${skipped.toLocaleString(LOCALE)} already queued`
          : "",
        notFound > 0
          ? `${notFound.toLocaleString(LOCALE)} have no USDB id in the library list – please download them again from Search`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    stems: {
      heading: "Separate tracks",
      intro:
        "Creates a vocals and an instrumental track (OGG) for every song and links them in the song file.",
      plan: (open: number, alreadyDone: number, gb: string) =>
        `${open} ${open === 1 ? "song" : "songs"} open · ${alreadyDone} already done · about ${gb} GB of disk space`,
      planAt: (time: string) => `As of: ${time}`,
      scratchHint:
        "While it runs, about 150 MB of temporary space on the system drive is needed as well (one song at a time).",
      checkPlan: "Check scope",
      planning: "Working out the scope …",
      scanListing: (folders: string) =>
        `Searching folders … ${folders} so far`,
      scanReading: (done: string, total: string) =>
        `Reading song files: ${done} of ${total}`,
      scanChecking: (done: string, total: string) =>
        `Checking existing tracks: ${done} of ${total}`,
      start: (open: number) => `Separate tracks (${open})`,
      nothingToDo: "All songs already have separated tracks.",
      cancel: "Cancel",
      progress: (i: number, n: number, artist: string, title: string) =>
        `Song ${i} of ${n}: ${artist} – ${title}`,
      result: (done: number, failed: number) =>
        `${done} ${done === 1 ? "song" : "songs"} separated · ${failed} failed`,
      failedHeading: "Failed",
      reason: {
        audioMissing: "The audio file is missing.",
        noAudioHeader: "The song file does not point to an audio file.",
        unreadable: "The file could not be read.",
        writeFailed:
          "The tracks were created, but the song file could not be updated.",
        audio_unreadable:
          "The audio could not be read or encoded (e.g. damaged file, ffmpeg missing or disk full).",
        device_error: "The graphics card reported an error.",
        env_missing: "The AI environment is incomplete.",
        pipeline_failed: "The separation failed.",
      },
      reasonUnknown: (code: string) => `Unknown error (${code}).`,
    },
  },
  trash: {
    intro:
      "Files an update replaced. They take up space until you delete them for good.",
    loading: "Reading the trash…",
    empty: "The trash is empty.",
    offline: (paths) => `Not reachable, so not shown: ${paths}`,
    total: (n, text, size) => `${text} ${n === 1 ? "entry" : "entries"}, ${size}`,
    selectAll: "Select all",
    selectRow: (name) => `Select ${name}`,
    song: "Song",
    files: "Files",
    size: "Size",
    date: "Date",
    reasonHeading: "Reason",
    folder: "Library folder",
    reason: {
      usdbText: "USDB update: song file",
      usdbMedia: "USDB update: audio/video",
      usdbStems: "USDB update: vocal and instrumental tracks",
      videoGapFix: "Video offset folded in: song file",
    },
    restore: "Restore",
    restoreSelected: "Restore selection",
    deleteSelected: "Delete permanently",
    emptyTrash: "Empty trash",
    offlineUntouched:
      "Unreachable library folders are not affected.",
    confirmDelete: (n, text, size) =>
      `Permanently delete ${text} ${n === 1 ? "entry" : "entries"} (${size})? This cannot be undone.`,
    restored: (n, text) => `${text} ${n === 1 ? "file" : "files"} restored.`,
    problems: (n, text) =>
      `${text} ${n === 1 ? "entry was" : "entries were"} not processed, see below.`,
    blocked: (files) =>
      `Not restored, because these files already exist or their target is not allowed: ${files}`,
  },
  usdb: {
    heading: "USDB updates",
    intro:
      "Compares your songs with their current version on USDB. The check keeps running in the background when you leave this page.",
    scope:
      "Checks the songs with a USDB id that match the search field; empty means all. Songs checked in the last 30 days are skipped; “Check again” includes them.",
    filterPlaceholder: "Narrow the USDB check (artist, title)…",
    check: (n) => `Check for USDB updates (${n.toLocaleString(LOCALE)})`,
    resume: "Resume",
    resumeHint: "Continues where the check was stopped.",
    cancel: "Cancel",
    cancelling: "Stopping after the current request …",
    recheck: "Check again",
    recheckHint:
      "Checks every song in scope again, including those checked in the last 30 days.",
    autoApply: "Apply automatically",
    autoApplyHint:
      "The app applies unambiguous updates (metadata only, fixed errors; for “grid only” it remembers the USDB version and the file stays) right away. Off by default: the check then only reports, and the unambiguous cases can be applied together.",
    pendingUnambiguous: (n) =>
      `${n.toLocaleString(LOCALE)} unambiguous ${n === 1 ? "update is" : "updates are"} waiting for you. The check changed nothing.`,
    applyAllUnambiguous: (n) =>
      `Apply all unambiguous now (${n.toLocaleString(LOCALE)})`,
    alwaysAutoApply: "Always apply automatically from now on",
    noSongs: "No song with a USDB id in scope.",
    progress: (done, total, autoApplied, needsReview, errors) =>
      `${done.toLocaleString(LOCALE)} of ${total.toLocaleString(LOCALE)} · ${autoApplied.toLocaleString(LOCALE)} applied automatically · ${needsReview.toLocaleString(LOCALE)} to review · ${errors.toLocaleString(LOCALE)} ${errors === 1 ? "error" : "errors"}`,
    skipped: (n) => `${n.toLocaleString(LOCALE)} unreachable, skipped`,
    current: (artist, title) => `Now: ${artist} – ${title}`,
    stopped: (done, total) =>
      `Stopped at ${done.toLocaleString(LOCALE)} of ${total.toLocaleString(LOCALE)}.`,
    loginRequired:
      "The USDB login is missing or has expired, so the check has stopped. The “USDB” dot in the sidebar shows the state; the app logs in again on its next start. Then use “Resume” – the check continues where it stopped.",
    filterLabel: "Filter by category",
    filterAll: "All open",
    filterErrors: "Errors",
    filterApplied: "Applied",
    counter: (label, n) => `${label} (${n.toLocaleString(LOCALE)})`,
    category: {
      identical: "Unchanged",
      localEdited: "Edited by you",
      gridOnly: "Grid only",
      metadataOnly: "Metadata only",
      fixesErrors: "Fixes errors",
      timing: "Timing changed",
      content: "Content changed",
    },
    unambiguous: "unambiguous",
    unambiguousHint:
      "With “Apply automatically” on, the app would have applied this change by itself.",
    empty: "No open USDB updates.",
    emptyFilter: "Nothing open in this filter.",
    selectAllInFilter: (n) =>
      `Select all in filter (${n.toLocaleString(LOCALE)})`,
    clearSelection: "Clear selection",
    selectRow: (artist, title) => `Select ${artist} – ${title}`,
    selected: (n) => `${n.toLocaleString(LOCALE)} selected`,
    apply: "Apply",
    keepLocal: "Keep local version",
    applyHint:
      "Replaces the notes and the headers USDB has; local extra lines and headers only you changed stay. A timing update, too, is applied as text only; the app downloads video and sound again only when you choose so in a song's details. For “grid only” the file stays as it is. The old song file goes to the app's trash.",
    reloadMedia: "Reload video and sound",
    reloadMediaHint:
      "This update moves notes against the audio. Unticked, only the text is applied, matched to the video in the folder. Ticked, the app downloads the video linked on USDB again and moves the old media to the trash.",
    keepLocalHint:
      "Leaves the files as they are and remembers the USDB version as the baseline. Only a later change on USDB shows up again.",
    working: "Working …",
    busyHint: "Please wait until the running action has finished.",
    batchResult: (done, reclassified, failed) =>
      [
        `${done.toLocaleString(LOCALE)} done`,
        reclassified > 0
          ? `${reclassified.toLocaleString(LOCALE)} changed meanwhile and classified again`
          : "",
        failed > 0 ? `${failed.toLocaleString(LOCALE)} failed` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    moreFacts: (n) => `+${n.toLocaleString(LOCALE)} more`,
    showDetail: (artist, title) => `Details of ${artist} – ${title}`,
    loadingDetail: "Loading the texts from USDB …",
    noFacts: "No details stored.",
    checkedAt: (date) => `Checked: ${date}`,
    baseVersion: "Stored USDB base version",
    noBase:
      "No stored base version: the song was downloaded before the app kept one.",
    localVersion: "My local version",
    proposedVersion: "Proposal: the file after applying",
    log: {
      hint: "Undo puts the old song file and replaced media back from the trash – only if the song has not changed since.",
      empty: "Nothing applied yet.",
      auto: "automatic",
      manual: "manual",
      undo: "Undo",
      undoAll: (n) => `Undo all (${n.toLocaleString(LOCALE)})`,
      confirmUndoAll: (n) =>
        n === 1
          ? "Really undo 1 update?"
          : `Really undo ${n.toLocaleString(LOCALE)} updates?`,
      at: (date) => `applied ${date}`,
    },
    fact: {
      notesAdded: (n) =>
        `+${n.toLocaleString(LOCALE)} ${n === 1 ? "note" : "notes"}`,
      notesRemoved: (n) =>
        `−${n.toLocaleString(LOCALE)} ${n === 1 ? "note" : "notes"}`,
      pitchChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "pitch" : "pitches"}`,
      syllableChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "syllable" : "syllables"}`,
      breaksMoved: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "line break" : "line breaks"} moved`,
      lengthChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "note length" : "note lengths"} changed`,
      notesMoved: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "note" : "notes"} moved`,
      typeChanged: (n, from, to) =>
        `${n.toLocaleString(LOCALE)} × ${from} → ${to}`,
      gapShift: (ms) =>
        `GAP ${ms > 0 ? "+" : ""}${ms.toLocaleString(LOCALE)} ms`,
      onsetShift: (meanMs, maxMs) =>
        `Onsets moved: avg ${meanMs.toLocaleString(LOCALE)} ms, max ${maxMs.toLocaleString(LOCALE)} ms`,
      bpm: (from, to) =>
        `BPM ${from.toLocaleString(LOCALE)} → ${to.toLocaleString(LOCALE)}`,
      metadata: (key, from, to) =>
        `#${key}: ${from ?? "(missing)"} → ${to ?? "(missing)"}`,
      timingHeader: (key, from, to) =>
        `#${key}: ${from ?? "(missing)"} → ${to ?? "(missing)"}`,
      localHeaderRemoved: (key) => `The local header #${key} would be removed`,
      beatHeaderRounded: (key, from, to) =>
        `#${key} moves noticeably on the new grid (${from} → ${to})`,
      beatHeaderDropped: (key, from) =>
        `#${key}:${from} would lie outside the song and is dropped`,
      errorFixed: (issue) => `Fixes: ${issue}`,
      errorAdded: (issue) => `New error: ${issue}`,
      localUnreadable: "Local file is faulty",
    },
    issue: {
      trackedMissing: "song folder missing",
      duplicateEntry: "duplicate entry",
      endMarkerMissing: "end marker E missing",
      artistTitleMissing: "ARTIST or TITLE missing",
      bpmInvalid: "invalid BPM",
      gapInvalid: "invalid GAP",
      audioMissing: "AUDIO/MP3 missing",
      mediaMissing: "media file missing",
      noteInvalid: "invalid notes",
      noteOverlap: "overlapping notes",
      unreadable: "file unreadable",
      videoGapUnshifted: "video offset not folded in",
      videoGapUnfixable: "video offset cannot be folded in",
      songFileAmbiguous: "several song files",
    },
    noteType: {
      ":": "normal",
      "*": "golden",
      F: "freestyle",
      R: "rap",
      G: "golden rap",
    },
  },
  errors: {
    context: {
      erstellen: "Create",
      warnung: "Notice",
      download: "Download",
      tracking: "Library",
      "bulk-fetch": "Queue",
      binaries: "Tools",
      repair: "Repair",
      stems: "Separate tracks",
      usdbUpdates: "USDB updates",
    } as Record<string, string>,
    code: {
      creationBusy:
        "Please finish or cancel the running song creation first.",
      vocalAnalysisRunning: "A vocal analysis is already running.",
      vocalAnalysisBusy: "Please finish or cancel the vocal analysis first.",
      aiEnvNotReady:
        "Please set up or update the AI environment in the settings.",
      analysisNoAudio: "No audio file found for the analysis.",
      folderOutsideLibrary: "The folder is not inside your library.",
      previewBusy: "A preview is already loading.",
      previewNotFound: "No YouTube preview found.",
      usdbLoginRequired: "Please log in to USDB first.",
      nested: "This folder lies inside a library folder or contains one. Songs would be counted twice.",
      duplicate: "This folder is already in the library.",
      lastRoot: "The last library folder cannot be removed.",
      notChosen: "Please pick the folder in the folder dialog.",
      melodyManiaMissing: "Melody Mania was not found. Please start the game once.",
      analysisCancelled: "Analysis cancelled.",
      analysisTimeout: "The analysis exceeded the time limit of 30 minutes.",
      analysisFailed: "Analysis failed",
      analysisNoPitch: "No reliable vocal pitch found.",
      analysisAudioChanged:
        "The audio changed during the analysis. Please start again.",
      previewInvalidId: "Invalid YouTube ID.",
      previewLoadFailed:
        "The preview could not be loaded. Check yt-dlp and whether YouTube is reachable.",
      previewUnsupported: "YouTube did not return a supported preview.",
      usdbNoSong: "USDB does not return a song version.",
      usdbLocalChanged:
        "The song was edited in the meantime. Please check for updates again.",
      fileLocked: "The file is currently open in another program.",
      usdbVideoStartsLate:
        "The video starts later than the first note; the offset cannot be folded in.",
      usdbShiftUnsupported:
        "The song file's headers do not allow folding in the video offset without loss.",
      usdbVideoTooShort:
        "The downloaded video is shorter than the song; the old files are unchanged.",
      usdbNoVideoLink:
        "Timing changed, but no video is linked on USDB.",
      diskFull:
        "Not enough free disk space for the new download.",
      usdbRollbackIncomplete:
        "The update could not be fully reverted. The old files are in the app's trash; the update will be completed on the next start.",
      usdbMediaShared:
        "Another song file in the same folder (a duet, for example) uses this song's audio, video or tracks, so video and sound are not reloaded. Apply the text only, or split the folder first.",
      usdbRemoteUnreadable: "The USDB version of this song is broken and cannot be read.",
      usdbSongFailed: "Something went wrong with this song.",
      usdbSongUnavailable: "The song folder cannot be reached right now.",
      usdbUndoChangedSince:
        "The song has changed since the update, so undo leaves it as it is.",
      editorOpen: "The song is open in the editor. Please close the editor first.",
      stemsRunning: "Please finish or cancel the track separation first.",
      usdbRequestsFailing:
        "The USDB update check was paused: five requests in a row failed (no connection or USDB unreachable). Earlier results stay; “Resume” checks the affected songs again.",
      downloadsRunning: "Please finish or cancel the downloads first.",
      videoRepairRunning: "Please let the video repair finish first.",
      usdbUpdatesRunning: "Please finish or cancel the USDB update check first.",
      libraryRootOffline: "This library folder is not reachable right now.",
      trashRestoreFailed: "These files could not be restored from the trash.",
      trashAccessDenied: "Access denied: you do not have permission for these files.",
      archiveImportBusy:
        "Import is not possible while downloads, a repair or genre enrichment are running. Please wait and try again.",
      repairBusy:
        "Repair is not possible while downloads, the archive import or genre enrichment are running. Please wait and try again.",
      genreEnrichRunning: "Genre enrichment is already running.",
      genreEnrichBusy:
        "Enrichment is not possible while downloads, an import or a repair are running.",
      lastfmKeyMissing:
        "Last.fm needs an API key (Settings → Genre source).",
      envSetupRunning: "A setup is already running.",
      aiEnvMissing:
        "The AI environment is not set up (Settings → AI environment).",
      aiEnvOutdated:
        "The AI environment is outdated — please update it (Settings → AI environment).",
      workerCrashLimit:
        "The AI pipeline crashed three times in a row — the queue is paused.",
      stemsBusy: "Please finish or cancel the track separation first.",
      stemsCrashLimit:
        "The AI pipeline crashed three times in a row — track separation was stopped.",
      queueSaveFailed: "The queue could not be saved",
      toolsMissing:
        "yt-dlp or ffmpeg is not installed. Downloads are disabled (Settings → Tools).",
      downloadRootOffline:
        "The download folder is not reachable or not set yet. Connect the drive or check the folder in Settings.",
      coverChosenMissing: "The chosen image no longer exists — package without a cover.",
      coverNotFound: "No cover found — package without a cover.",
      stemsNotCreated:
        "The vocal and instrumental tracks could not be created — song saved without them (“Separate tracks” can add them later).",
      coverDownloadFailed: "Cover could not be downloaded",
      trackingFailed: "Download ok, but the library entry could not be saved",
    },
  },
};
