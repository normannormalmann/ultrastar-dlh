// src/desktop/renderer/i18n/es.ts
import type { Katalog } from "./index.tsx";

const LOCALE = "es-ES";

export const es: Katalog = {
  app: {
    initialising: "Inicializando…",
  },
  nav: {
    search: "Buscar",
    create: "Crear",
    queue: "Cola",
    downloaded: "Descargadas",
    library: "Revisar biblioteca",
    trash: "Papelera",
    repair: "Reparación",
    settings: "Ajustes",
    usdbLogin: "Sesión en USDB",
    deno: "Deno (el entorno de JavaScript que yt-dlp necesita para YouTube)",
    aiEnv: "IA",
    aiState: {
      ready: "listo",
      outdated: "desactualizado",
      broken: "dañado",
      missing: "sin configurar",
      unknown: "comprobando",
    },
  },
  downloads: {
    done: "listo",
  },
  creation: {
    details: "Detalles",
    remove: "Quitar",
    openFolder: "Abrir carpeta",
    lowConfidence:
      "La sincronización no es fiable — el reconocimiento fue dudoso en varios puntos. Revisa la canción en el editor de corrección.",
    stage: {
      vorbereiten: "preparando",
      starte: "iniciando la canalización",
      loadModels: "cargando modelos",
      beschaffen: "obteniendo",
      separate: "separando",
      transcribe: "transcribiendo",
      align: "alineando",
      pitch: "tono",
      tempo: "tempo",
      notes: "notas",
      paket: "montando paquete",
    },
    status: {
      queued: "en espera",
      running: "en curso",
      completed: "lista",
      failed: "fallida",
      cancelled: "cancelada",
    },
  },
  repair: {
    reason: {
      bot_protection: {
        label: "Protección antibots de YouTube",
        hint: "YouTube pide cookies. En Ajustes → Navegador para las cookies de YouTube elige un navegador en el que hayas iniciado sesión en YouTube, ciérralo y vuelve a lanzar el análisis.",
      },
      video_unavailable: {
        label: "El vídeo ya no está disponible",
        hint: "El vídeo enlazado se borró, se puso en privado o está bloqueado en tu país. Aquí solo ayuda otro enlace en USDB.",
      },
      no_link: {
        label: "No se encontró enlace de vídeo",
        hint: "Los comentarios de USDB no traen enlace y la búsqueda en YouTube no encontró nada adecuado. Estas canciones necesitan un enlace a mano.",
      },
      rate_limit: {
        label: "Demasiadas peticiones",
        hint: "YouTube nos ha frenado temporalmente. Vuelve a analizar más tarde — normalmente bastan unas horas.",
      },
      js_runtime: {
        label: "Falta el entorno de JavaScript",
        hint: "yt-dlp necesita Deno para YouTube. Instálalo en Ajustes → Herramientas y vuelve a iniciar la reparación.",
      },
      auth_error: {
        label: "Acceso denegado",
        hint: "USDB o YouTube rechazaron la petición. Comprueba el punto de estado de USDB abajo a la izquierda y reinicia la aplicación si hace falta.",
      },
      network_error: {
        label: "Problema de red",
        hint: "La conexión se cortó o expiró. Otro análisis suele recuperar estas canciones.",
      },
      unknown: {
        label: "Error desconocido",
        hint: "Ningún patrón conocido. Los detalles están en la carpeta de cada canción y en el registro.",
      },
    },
    title: "Reparación de vídeos",
    intro:
      "Recorre la carpeta de descargas en busca de canciones con un video.mp4 ausente o dañado y vuelve a descargar esos vídeos. Las canciones sin registro de seguimiento se reconstruyen por el camino.",
    scanRunning: "Analizando…",
    startScan: "Iniciar análisis",
    done: "¡Listo!",
    repaired: "Reparadas:",
    trackingRebuilt: (n: number) => `seguimiento reconstruido: ${n}`,
    unrepairable: (n: number) => `Irreparables (${n}):`,
    andMore: (n: number) => `… y ${n} más`,
  },
  /** Number formatting follows the UI language, not the system. */
  locale: LOCALE,
  search: {
    preview: "Escuchar",
    previewLabel: "Vista previa de la canción",
    previewLoading: "Cargando la vista previa …",
    previewUnavailable:
      "La vista previa no está disponible. Inténtalo de nuevo.",
    previewClose: "Cerrar la vista previa",
    title: "Buscar",
    artistPlaceholder: "Intérprete…",
    titlePlaceholder: "Título…",
    searching: "Buscando…",
    searchButton: "Buscar",
    filters: "Filtros",
    languageAll: "Idioma: todos",
    genreAll: "Género: todos",
    yearPlaceholder: "Año",
    sortBy: (label: string) => `Ordenar por: ${label}`,
    descending: "descendente",
    ascending: "ascendente",
    stockAll: "Colección: todo",
    stockMissing: "Solo las que faltan",
    stockOwned: "Solo las que tengo",
    onlyGolden: "Solo golden notes",
    onlySongcheck: "Solo songcheck",
    noHits: "Sin resultados.",
    allOnPageOwned: "Todos los resultados de esta página ya están en tu colección.",
    allOnPageMissing: "Ningún resultado de esta página está aún en tu colección.",
    colArtist: "Intérprete",
    colTitle: "Título",
    colLanguages: "Idiomas",
    colRating: "Valoración",
    colViews: "Visitas",
    alreadyDownloaded: "ya descargada",
    download: "Descargar",
    queue: "Cola",
    pageToQueue: "Página a la cola",
    allPages: (n: number) => `Las ${n} páginas`,
    prevPage: "Página anterior",
    nextPage: "Página siguiente",
    pageOf: (p: number, total: number) => `Página ${p} / ${total}`,
    entireDatabase: "Base de datos completa a la cola",
    confirmEntireDatabase:
      "¿Cargar de verdad TODA la base de datos de USDB en la cola? Son decenas de miles de canciones y llevará un buen rato.",
    loadingPages: (current: number, total: number) =>
      `Cargando páginas… (${current}/${total})`,
    order: {
      lastchange: "Última modificación",
      interpret: "Intérprete",
      title: "Título",
      year: "Año",
      rating: "Valoración",
      views: "Visitas",
    },
  },
  downloaded: {
    heading: (n: string) => `Descargadas (${n})`,
    unknown: "Desconocido",
    importing: "Importando…",
    importArchive: "Importar colección",
    filterPlaceholder: "Filtrar…",
    yearFrom: "Año desde",
    yearTo: "hasta",
    sortNewest: "Más recientes primero",
    sortArtist: "Intérprete A–Z",
    sortTitle: "Título A–Z",
    sortYear: "Año ascendente",
    sortRating: "Mejor valoración",
    sortViews: "Más visitas",
    ratingAny: "Valoración: todas",
    ratingMin: (stars: string) => `desde ★ ${stars}`,
    colRating: "USDB",
    songcheckMark: "Songcheck: revisada por el equipo de USDB",
    goldenMark: "Con golden notes",
    viewsTitle: (views: string) => `${views} visitas en USDB`,
    qualityRefresh: "Actualizar datos de calidad de USDB",
    qualityRefreshing: "Leyendo las listas de USDB…",
    qualityHint:
      "Datos de calidad de USDB: lee la valoración, las visitas, las golden notes y el songcheck de todas las canciones desde las listas de USDB (unos minutos).",
    qualityLast: (date: string) => ` Última actualización: ${date}.`,
    qualitySongcheckList: (done: string, total: string) =>
      `Leyendo la lista de songcheck… (página ${done}/${total})`,
    qualityRatingList: (done: string, total: string) =>
      `Leyendo valoraciones… (página ${done}/${total})`,
    qualitySaving: "Guardando los datos de calidad de USDB…",
    qualityPaused: (minutes: number) =>
      ` · USDB pide una pausa, se continúa en unos ${minutes} min`,
    qualityResult: (updated: string, pages: string) =>
      `Datos de calidad de USDB guardados para ${updated} canciones (${pages} páginas leídas)`,
    qualitySongcheckOpen:
      " · lista de songcheck incompleta: ninguna canción se marcó como «no revisada»",
    refreshLabel: "Actualizar lista",
    refreshTitle: "Actualizar lista (vuelve a comprobar lo que hay en disco)",
    refreshing: "Actualizando…",
    refresh: "Actualizar",
    enriching: "Buscando géneros…",
    enrichGenres: "Completar géneros",
    hits: (n: string) => `${n} resultados`,
    cancel: "Cancelar",
    enrichProgress: (current: number, total: number, found: number) =>
      `Buscando géneros… (${current}/${total} · ${found} encontrados)`,
    enrichResult: (enriched: number, notFound: number, patched: number) =>
      `${enriched} géneros completados · ${notFound} sin encontrar · ${patched} archivos de canción actualizados`,
    enrichFilesFailed: (n: number) => ` · ${n} archivos fallidos`,
    enrichCancelled: " · cancelado",
    scanningArchive: (current: string, total: string) =>
      `Analizando la colección… (${current}/${total})`,
    checkingLibrary: (current: string, total: string) =>
      `Comprobando la colección… (${current}/${total})`,
    empty:
      "Todavía no hay nada. ¿Ya tienes canciones en el disco? Importa tu colección existente desde la carpeta de descargas — sin volver a descargar nada.",
    noFilterHits: "Ningún resultado para este filtro.",
    colArtist: "Intérprete",
    colTitle: "Título",
    colDate: "Fecha",
    folder: "Carpeta",
    showingOf: (shown: string, total: string) =>
      `Mostrando ${shown} de ${total} — sigue bajando para cargar más.`,
    imported: (n: number) => `${n} canciones importadas`,
    importedWithoutVideo: (n: number) =>
      `${n} de ellas sin vídeo — ejecuta la reparación para que aparezcan aquí`,
    importSkipped: (n: number) => `${n} ya estaban`,
    importRefreshed: (n: number) => `${n} entradas completadas con metadatos`,
  },
  queue: {
    title: "Cola",
    runningWithRest: (n: number) => `En curso… (quedan ${n})`,
    downloadN: (n: number) => `Descargar ${n} canciones`,
    cancelAfterBatch: "Cancelar (tras el lote actual)",
    clear: "Vaciar la cola",
    empty: "La cola está vacía.",
    colArtist: "Intérprete",
    colTitle: "Título",
    remove: "Quitar",
    skippedExisting: (n: number): string =>
      n === 1
        ? "1 canción ya está en la biblioteca y se ha omitido."
        : `${n.toLocaleString(LOCALE)} canciones ya están en la biblioteca y se han omitido.`,
    andMore: (n: number) => `… y ${n} más.`,
    failed: (n: number) => `Fallidas (${n})`,
    colSong: "Canción",
    colError: "Error",
    retry: "Reintentar",
    creations: "Creaciones",
    createN: (n: number) => `Crear ${n} ${n === 1 ? "canción" : "canciones"}`,
    cancelCurrent: "Cancelar la canción en curso",
    removeWaiting: "Quitar las que esperan",
    noCreations: "Todavía no hay creaciones. El asistente está en “Crear”.",
  },
  create: {
    title: "Crear una canción",
    steps: { 1: "Canción", 2: "Fuente", 3: "Letra", 4: "Imagen", 5: "Revisar" },
    envMissing: "El entorno de IA todavía no está configurado.",
    envBroken: "El entorno de IA está dañado.",
    envOutdated: "El entorno de IA está desactualizado.",
    envHint:
      "Aun así puedes preparar canciones — solo empiezan cuando el entorno esté listo.",
    envInstalling: "Configurando…",
    envInstallNow: "Configurar ahora",
    back: "Atrás",
    next: "Siguiente",
    reason: {
      artistAndTitleMissing: "Faltan el intérprete y el título.",
      artistMissing: "Falta el intérprete.",
      titleMissing: "Falta el título.",
      languageMissing: "Falta el idioma.",
      languageModelMissing: "No hay modelo para este idioma.",
      noSource: "No has elegido ninguna fuente.",
      noLyrics: "No has pegado ninguna letra.",
      openQuestions: (n: number) =>
        `${n} pregunta${n === 1 ? "" : "s"} pendiente${n === 1 ? "" : "s"} sobre la letra.`,
      noLineLeft: "Tras depurar la letra no queda ninguna línea.",
      noCoverChoice: "Aún no has decidido la imagen.",
    },
    source: {
      searching: "Buscando…",
      searchYoutube: "Buscar en YouTube",
      localFile: "Archivo de audio local…",
      linkPlaceholder: "…o pega un enlace de YouTube",
      apply: "Aplicar",
      noHits: "Sin resultados. Revisa el intérprete y el título — o pega un enlace.",
      noDuration:
        "No se pudo determinar la duración — el paso 3 no propondrá ninguna letra.",
      fileUnreadable:
        "El archivo no se pudo leer o no tiene una duración reconocible. Compruébalo.",
      chosen: "Elegida",
      choose: "Elegir",
      chosenLabel: "Elegida:",
    },
    cover: {
      searching: "Buscando imágenes…",
      albumCover: "Portada del álbum",
      youtubeImage: "Imagen de YouTube",
      ownFile: "Archivo propio…",
      noImage: "Sin imagen",
      nothingFound:
        "No se encontró portada del álbum ni hay imagen de YouTube — elige un archivo propio o continúa sin imagen.",
    },
    review: {
      song: "Canción",
      language: "Idioma",
      source: "Fuente",
      lyricLines: "Líneas de letra",
      syncedLyrics: "Letra sincronizada",
      syncedPresent: "disponible",
      syncedNone: "ninguna",
      image: "Imagen",
      imageNone: "ninguna",
      imageChosen: "elegida",
      duplicate: (name: string) =>
        `«${name}» ya está en tu colección. La carpeta nueva se coloca al lado; la antigua queda intacta.`,
      submitting: "Poniendo en cola…",
      toQueue: "A la cola",
      hint:
        "Se inicia desde la cola — allí solo se procesa una canción a la vez, porque solo hay una GPU.",
    },
    lyrics: {
      noDuration: "Sin la duración no se puede consultar LRCLIB.",
      notFound: "No se encontró nada en LRCLIB — pega la letra a mano.",
      found: "Letra sincronizada encontrada — mejora la sincronización.",
      searching: "Buscando…",
      lookUp: "Consultar LRCLIB",
      syncedPresent: "Hay letra sincronizada ✓",
      placeholder:
        "Una línea por frase cantada. Las líneas vacías separan bloques.",
      dropped: (zeilen: string) =>
        `Estas líneas se descartan porque nunca se cantan: ${zeilen}`,
      repeatQuestion: (zeile: number, marker: string) =>
        `La línea ${zeile} termina en «${marker}». ¿Qué debe cantarse dos veces?`,
      repeatLineOnly: "Solo esta línea",
      repeatWholeBlock: (n: number) => `El bloque entero (${n} líneas)`,
      chorusQuestion: (zeile: number) =>
        `La línea ${zeile} solo contiene una referencia al estribillo.`,
      chorusInsertAsk: (erste: string) =>
        ` ¿Insertar ese estribillo? («${erste}» …)`,
      chorusNone: " No hay ningún estribillo anterior que se pueda insertar.",
      chorusInsert: "Insertar el estribillo",
      chorusDrop: "Descartar la línea",
    },
    song: {
      artistPlaceholder: "Intérprete…",
      titlePlaceholder: "Título…",
      languageLabel: "Idioma",
      genrePlaceholder: "Género (opcional)",
      yearPlaceholder: "Año (opcional)",
      bpmPlaceholder: "BPM (opcional)",
      hint:
        "El intérprete y el título también definen el nombre de la carpeta. Deja BPM vacío si no lo sabes — la canalización deduce el tempo por su cuenta.",
    },
  },
  settings: {
    title: "Ajustes",
    usdbAutoApply:
      "Aceptar automáticamente las actualizaciones que se pueden aceptar sin riesgo",
    usdbAutoApplyHint:
      "Afecta a las actualizaciones de USDB de la comprobación de la biblioteca: la aplicación acepta sola las pequeñas correcciones, como un año de publicación añadido. Cada una se puede deshacer.",
    roots: {
      heading: "Biblioteca",
      hint: "Tus canciones pueden estar en varias carpetas, incluso en discos distintos. Quitar solo retira la carpeta de la lista; los archivos no se tocan. Después de conectar un disco: Descargadas → «Actualizar».",
      empty: "Todavía no hay ninguna carpeta. Añade la carpeta donde están (o estarán) tus canciones.",
      add: "Añadir carpeta…",
      changePath: "Cambiar ruta…",
      setTarget: "Usar como destino de descarga",
      target: "Destino de descarga",
      remove: "Quitar",
      online: "disponible",
      offline: "sin conexión",
      songs: (n: number, formatted: string) =>
        `${formatted} ${n === 1 ? "canción" : "canciones"}`,
    },
    cookieBrowser: "Navegador para las cookies de YouTube",
    cookieBrowserHint:
      "yt-dlp usa las cookies de este navegador para sortear la protección antibots de YouTube. Deberías haber iniciado sesión en YouTube ahí.",
    downloads: "Descargas",
    folderLayoutLabel: "Estructura de carpetas para las descargas nuevas",
    layoutFlat: "Intérprete - Título (plana)",
    layoutArtist: "Intérprete / Intérprete - Título",
    layoutLetter: "A / Intérprete - Título (letra inicial)",
    example: (pfad: string) => `Ejemplo: ${pfad}`,
    parallelDownloads: "Descargas simultáneas",
    videoQuality: "Calidad de vídeo",
    quality720: "máx. 720p",
    quality1080: "máx. 1080p",
    qualityBest: "La mejor disponible",
    genreSource: "Fuente de géneros",
    genreSourceHint:
      "De dónde se completan los géneros que faltan (Colección → «Completar géneros»). Deezer no necesita clave.",
    providerDeezer: "Deezer (recomendado)",
    providerLastfm: "Last.fm (requiere clave de API)",
    providerMusicbrainz: "MusicBrainz (lento, 1/s)",
    lastfmKeyPlaceholder: "Clave de API de Last.fm",
    save: "Guardar",
    saved: "guardado",
    tools: "Herramientas",
    checking: "Comprobando…",
    sourceSystem: "Sistema",
    sourceManaged: "Gestionada por la app",
    sourceMissing: "falta",
    clearCoverCache: "Vaciar la caché de portadas",
    coversDeleted: (n: number) => `${n} archivos de portada eliminados`,
    installing: "Instalando…",
    installMissingTools: "Instalar automáticamente las herramientas que faltan",
    updating: "Actualizando…",
    updateNow: "Actualizar ahora",
    manualBefore: "Alternativa manual: instala ",
    manualAfter: " y añádelos al PATH, después reinicia la aplicación.",
    melodyMania: {
      title: "Melody Mania",
      intro: "Con las teclas de voz, los cantantes regulan la voz original en directo durante la canción. La canción necesita pistas separadas (Descargadas → Separar pistas).",
      gameMissing: "No se encontró Melody Mania.",
      notInstalled: "Teclas de voz no instaladas",
      outdated: "Teclas de voz desactualizadas",
      installedActive: "Teclas de voz instaladas y activas",
      installedNotEnabled: "Teclas de voz instaladas, pero no activadas en el juego",
      install: "Instalar teclas de voz",
      update: "Actualizar teclas de voz",
      reinstall: "Reinstalar",
      installing: "Instalando …",
      done: "Listo. Activas la próxima vez que inicies Melody Mania.",
      doneManual: "Instalado, pero no activado automáticamente: actívalos en el juego en Opciones → Mods («Vocals per Taste» y «Vocals per MIDI»).",
      doneGameRunning: "Instalado. Melody Mania está abierto: activa «Vocals per Taste» y «Vocals per MIDI» en el juego en Opciones → Mods, o cierra el juego y vuelve a instalar aquí.",
      keys: "Durante la canción: F5 más bajo · F6 más alto · F9 cantar libre ↔ cantar con la voz",
      midi: "Controlador MIDI (Windows): un fader regula la voz de forma continua y un botón alterna como F9. Qué fader y qué botón se eligen en el juego en Opciones → Mods → Vocals per Taste.",
    },
    aiEnv: "Entorno de IA (creación de canciones)",
    statusLabel: "Estado:",
    lastError: (detail: string) => `Último error: ${detail}`,
    envReady: (variante: string, python: string) =>
      `listo (${variante}, Python ${python})`,
    envOutdated: "desactualizado - se recomienda actualizar",
    envBroken: (schritt: string) => `dañado (paso ${schritt})`,
    envMissing: "sin configurar",
    settingUp: "Configurando…",
    retry: "Intentar de nuevo",
    setupAiEnv: "Configurar el entorno de IA (~8 GB)",
    reinstall: "Reinstalar",
    cancel: "Cancelar",
    step: {
      uv: "Herramienta (uv)",
      vcRuntime: "Visual C++ Runtime",
      venv: "Python 3.12",
      gpu: "Detección de GPU",
      torch: "Torch",
      sidecar: "Paquete de la canalización",
      preload: "Modelos de IA",
    },
    app: "Aplicación",
    appVersion: (v: string) => `UltraStar Desktop v${v}`,
    checkUpdates: "Buscar actualizaciones",
    reportBug: "Informar de un error",
    reportBugHint:
      "Abre un formulario rellenado en GitHub (hace falta una cuenta). La versión y el estado de las herramientas ya están incluidos.",
    downloadVersion: (v: string) => `Descargar la versión ${v}`,
    restartAndInstall: "Reiniciar e instalar",
    updateDisabled: "Las actualizaciones solo existen en la app instalada.",
    updateChecking: "Buscando actualizaciones…",
    updateUptodate: "Tienes la versión más reciente.",
    updateAvailable: (v: string) => `La versión ${v} está disponible.`,
    updateDownloading: (v: string) => `Descargando la versión ${v}…`,
    updateReady: (v: string) => `La versión ${v} está lista.`,
    updateNotChecked: "Todavía sin comprobar.",
    language: "Idioma",
    supportProject: "Apoyar el proyecto",
  },
  libraryFolder: {
    title: "¿Dónde quieres guardar tus canciones?",
    text: "Todo lo que descargues o crees acaba en esta carpeta. Puedes cambiarla más tarde en los ajustes y añadir más carpetas.",
    folder: "Carpeta:",
    pick: "Elegir otra carpeta…",
    confirm: "Usar esta carpeta",
    saving: "Guardando…",
    moveTitle: "Tu carpeta de canciones tiene que mudarse",
    moveText:
      "Tus canciones están en la carpeta de instalación de la app. Windows reemplaza esa carpeta en cada actualización y las canciones se perderían. Elige un lugar seguro; la app lo mueve todo allí.",
    from: "Hasta ahora:",
    to: "Nueva:",
    moveConfirm: "Mover las canciones",
    movingNow: "Moviendo…",
  },
  failureHint: {
    label: "Qué puedes hacer:",
    cancelled: "Has cancelado el proceso. Vuelve a iniciarlo.",
    vcRuntime:
      "Falta Microsoft Visual C++ Runtime. Inicia la configuración otra vez y confirma el aviso de Windows, o instálalo tú mismo desde https://aka.ms/vs/17/release/vc_redist.x64.exe y vuelve a intentarlo.",
    diskFull:
      "El disco está lleno. El entorno de IA necesita unos 12 GB: libera espacio y vuelve a intentarlo.",
    gpuMemory:
      "No hay suficiente memoria gráfica. Cierra los programas que usan la tarjeta gráfica (juegos, vídeos en el navegador) y vuelve a intentarlo.",
    dllLoad:
      "No se pudo cargar una biblioteca del sistema. Suele ayudar: instalar las actualizaciones de Windows, actualizar el controlador gráfico y reinstalar el entorno de IA en los ajustes.",
    fileLocked:
      "Un archivo estaba bloqueado, a menudo por un antivirus o por una segunda ventana de la app. Cierra las demás instancias y vuelve a intentarlo.",
    network:
      "La conexión se cortó o el servidor no respondió. Comprueba internet, VPN, proxy y cortafuegos y vuelve a intentarlo: lo ya descargado se conserva.",
    gpuDriver:
      "La tarjeta gráfica o su controlador no son compatibles así. Actualiza el controlador de NVIDIA y reinstala el entorno de IA.",
    jsRuntime:
      "A yt-dlp le falta el entorno de JavaScript Deno. Ajustes → Herramientas → «Actualizar ahora» lo instala.",
  },
  support: {
    title: "¿Te gusta UltraStar DLH?",
    text: "La app es gratuita y un proyecto personal: una estrella en GitHub ayuda a que otros la encuentren, y un café mantiene vivo el desarrollo.",
    textWithCount: (count: string) =>
      `Ya tienes ${count} canciones en tu colección. La app es gratuita y un proyecto personal: una estrella en GitHub ayuda a que otros la encuentren, y un café mantiene vivo el desarrollo.`,
    star: "Estrella en GitHub",
    coffee: "Invítame a un café",
    later: "Más tarde",
    never: "No volver a mostrar",
  },
  editor: {
    legend: {
      normal: "Normal",
      golden: "Dorada / rap dorado",
      rap: "Rap",
      freestyle: "Freestyle (transparente)",
      overlap: "Solapamiento",
      check: "Revisar sincronización / tono",
      sung: "Cantado",
    },
    showReference: "Voz original (línea turquesa)",
    vocalOnly: "Solo voz",
    analyze: "Analizar la voz original",
    analyzeUpdate: "Actualizar el análisis de voz",
    pitchBase: "Referencia de tono",
    pitchBaseStandard: "Estándar (C4 = 0)",
    pitchBaseLegacy: "Creación de IA antigua (C3 = 0)",
    analysisStage: {
      separate: "Separando la voz …",
      pitch: "Midiendo los tonos …",
      prepare: "Preparando el análisis …",
    },
    analysisCancel: "Cancelar el análisis",
    unsurePitch:
      "Tono no medido. Freestyle no puntúa. Revisa el tono y el tipo de nota tras la corrección.",
    unsurePitchAndTiming:
      "Tono no medido; la sincronización también es dudosa. Freestyle no puntúa.",
    rate: "Velocidad",
    rateLabel: "Velocidad de reproducción",
    open: "Editar",
    openTitle: "Editar notas y sincronización en el editor de corrección",
    loading: "Cargando canción…",
    close: "Cerrar",
    save: "Guardar",
    saving: "Guardando…",
    saved: "Guardado",
    unsaved: "Cambios sin guardar",
    discardAndClose: "Descartar y cerrar",
    discardQuestion: "¿Descartar las notas sin guardar?",
    saveAndClose: "Guardar y cerrar",
    keepEditing: "Seguir editando",
    conflictReload: "Recargar desde el disco",
    conflictOverwrite: "Sobrescribir de todos modos",
    undo: "Deshacer (Ctrl+Z)",
    redo: "Rehacer (Ctrl+Y)",
    play: "Reproducir (Espacio)",
    pause: "Pausar (Espacio)",
    playLine: "Reproducir línea (P)",
    tones: "Tocar los tonos de las notas (T)",
    zoomIn: "Acercar (+)",
    zoomOut: "Alejar (−)",
    gap: "GAP (ms)",
    bpm: "BPM",
    noAudio:
      "No se encontró archivo de audio — se puede editar, pero no reproducir.",
    converted:
      "El archivo está codificado en Windows-1252 y se convertirá a UTF-8 al guardar.",
    backupHint:
      "La versión anterior a tu primer guardado se queda en la carpeta como copia de seguridad (el archivo de la canción con .bak añadido).",
    overlaps: (n: number) =>
      n === 1
        ? "1 nota se solapa con la anterior"
        : `${n} notas se solapan con la anterior`,
    noteCount: (n: string) => `${n} notas`,
    noteTitle: "Nota",
    noSelection: "Ninguna nota seleccionada — haz clic en una o usa ← y →.",
    beat: "Beat",
    length: "Duración",
    pitch: "Tono",
    syllable: "Sílaba",
    noteType: "Tipo",
    time: "Tiempo",
    line: "Línea",
    type: {
      normal: "normal",
      golden: "dorada",
      freestyle: "libre",
      rap: "rap",
      rapGolden: "rap dorado",
    },
    shortcutsTitle: "Atajos de teclado",
    shortcuts: [
      ["← →", "Seleccionar la nota anterior / siguiente"],
      ["Mayús + ← →", "Mover la nota un beat"],
      ["Ctrl + ← →", "Acortar / alargar la nota"],
      ["Ctrl + Mayús + ← →", "Mover la nota y todo lo que sigue"],
      ["↑ ↓", "Subir / bajar el tono (con Mayús: una octava)"],
      ["Espacio", "Reproducir / pausar"],
      ["P", "Reproducir la línea de la nota"],
      ["E", "Editar la sílaba"],
      ["S / M", "Dividir la nota / unirla con la siguiente"],
      ["L", "Salto de línea tras la nota sí / no"],
      ["G / F / R", "Dorada / libre / rap sí / no"],
      ["Supr", "Borrar la nota"],
      ["T", "Tonos de las notas sí / no"],
      ["U / K", "Siguiente punto dudoso / marcar como revisado"],
      ["I", "Cantar la línea de la nota"],
      ["Intro / Esc", "Aplicar / descartar los tonos cantados"],
      ["Tab", "Duetos: cambiar de voz"],
      ["Ctrl + Z / Y / S", "Deshacer / rehacer / guardar"],
    ],
    mouseHint:
      "Ratón: arrastra una nota para moverla (con Mayús, también todo lo que sigue), arrastra su borde derecho para cambiar la duración, haz clic en un hueco para fijar la posición de reproducción. La rueda desplaza, Ctrl + rueda hace zoom.",
    error: {
      notFound: "No se encontró el archivo de la canción.",
      ambiguous:
        "La carpeta contiene varios archivos de canción. La app no sabe cuál vale y no abre ninguno.",
      noNotes: "El archivo no contiene notas.",
      badLine:
        "El archivo contiene una línea que no es formato UltraStar válido.",
      badHeader: "El archivo contiene una línea de cabecera no válida.",
      badValue: "Valores de nota no válidos — no se ha guardado nada.",
      changedOnDisk:
        "El archivo se modificó fuera del editor mientras tanto.",
      writeFailed: "No se pudo guardar. ¿Está la canción abierta en un juego?",
      outsideLibrary: "La carpeta no está dentro de tu biblioteca.",
    },
    atLine: (n: number) => ` (línea ${n})`,
    unsureInterpolated:
      "Dudoso: el reconocimiento solo estimó la sincronización de este punto.",
    unsureLow: "Dudoso: el reconocimiento no estaba seguro aquí.",
    markChecked: "Revisado (K)",
    nextUnsure: "Ir al siguiente punto dudoso (U)",
    unsureCount: (n: number) =>
      n === 1 ? "1 punto dudoso" : `${n} puntos dudosos`,
    singIn: "Cantar la línea (I): corrige los tonos según tu canto",
    singRecording: "Canta la línea …",
    singHeadphones: "Mejor con auriculares; si no, el micrófono también oye el original.",
    singStop: "Terminar",
    singNothing:
      "No se detectó un canto claro. Acércate un poco más al micrófono e inténtalo de nuevo.",
    singResult: (cambios: number, evaluadas: number) =>
      cambios === 0
        ? `${evaluadas} notas reconocidas: todos los tonos ya son correctos.`
        : `${cambios} de ${evaluadas} notas reconocidas reciben otro tono (discontinuo).`,
    singOctave: (desplazamiento: number) =>
      desplazamiento < 0
        ? `Cantaste ${-desplazamiento === 1 ? "una octava" : `${-desplazamiento} octavas`} más grave; compensado.`
        : `Cantaste ${desplazamiento === 1 ? "una octava" : `${desplazamiento} octavas`} más agudo; compensado.`,
    singOffset: (ms: number) =>
      `Ibas ${Math.abs(ms)} ms ${ms > 0 ? "por detrás de" : "por delante de"} la música; compensado.`,
    singApply: "Aplicar (Intro)",
    singRetry: "Otra vez",
    singDiscard: "Descartar (Esc)",
    singNoMic:
      "No hay micrófono disponible. Comprueba que haya uno conectado y que Windows permita el acceso (Configuración → Privacidad → Micrófono).",
    voice: (marker: string) => `Voz ${marker.replace(/^P\s*/, "")}`,
    voiceHint: "La otra voz se ve tenue al fondo.",
    relativeHint: "El archivo está en formato RELATIVE y se guarda de nuevo así.",
  },
  library: {
    loading: "Cargando la biblioteca …",
    loadingCount: (current: string, total: string) =>
      `${current} de ${total} entradas`,
    inspectWalking: (found: string) => `${found} carpetas encontradas`,
    inspectChecking: (done: string, total: string) =>
      `${done} de ${total} comprobadas`,
    duplicateEntries: (n: string) => `Entradas duplicadas (${n})`,
    duplicateEntriesHint:
      "Solo se eliminan entradas de la lista de la biblioteca, nunca archivos.",
    forgetAll: "Limpiar todo",
    confirmForgetAll: (n: number, text: string) =>
      n === 1 ? "¿Limpiar 1 entrada?" : `¿Limpiar ${text} entradas?`,
    confirmYes: "Sí",
    confirmNo: "Cancelar",
    usdbConflict: (ids: string) =>
      `Números de USDB distintos (${ids}): decide uno por uno`,
    showEntries: "Mostrar entradas",
    cleaned: (n: number, text: string) =>
      n === 1 ? "1 entrada limpiada" : `${text} entradas limpiadas`,
    forgetEntry: "Olvidar entrada",
    offline: "Sin conexión",
    label: "Revisión de la biblioteca",
    inspect: "Comprobar validez y duplicados",
    inspecting: "Revisando la biblioteca …",
    stale: "Estos resultados ya no están actualizados.",
    inspectAgain: "Volver a revisar",
    intro:
      "Encuentra archivos de canciones dañados, medios que faltan y entradas duplicadas, y ofrece lo que se puede corregir automáticamente.",
    summary: (scanned, issues, duplicates) =>
      `${scanned} ${scanned === 1 ? "canción revisada" : "canciones revisadas"} · ${issues} ${issues === 1 ? "aviso" : "avisos"} · ${duplicates} ${duplicates === 1 ? "posible grupo de duplicados" : "posibles grupos de duplicados"}`,
    noIssues: "No se encontraron errores en los archivos revisados.",
    severity: { error: "Error", warning: "Aviso" },
    media: {
      audio: "Audio",
      video: "Vídeo",
      cover: "Carátula",
      background: "Fondo",
    },
    issue: {
      trackedMissing: () =>
        "Canción registrada: falta el archivo de la canción o su carpeta.",
      duplicateEntry: (i) =>
        `Entrada duplicada: ${i.entries ?? 2} entradas de la lista de la biblioteca apuntan a esta carpeta.`,
      endMarkerMissing: () => "Falta la marca final E.",
      artistTitleMissing: () => "Falta ARTIST o TITLE.",
      bpmInvalid: () => "Falta BPM o no es válido.",
      gapInvalid: () => "GAP no es válido.",
      audioMissing: () => "Falta AUDIO/MP3.",
      mediaMissing: (i, media) =>
        `${media}: el archivo falta, está vacío o queda fuera de la carpeta de la canción (${i.value ?? ""}).`,
      noteInvalid: (i) =>
        `Pista ${i.track ?? "?"}, nota ${i.note ?? "?"}: valores de nota no válidos.`,
      noteOverlap: (i) =>
        `Pista ${i.track ?? "?"}, nota ${i.note ?? "?"}: solapamiento u orden incorrecto.`,
      videoGapUnshifted: () =>
        "El desfase de vídeo de USDB (#VIDEOGAP) aún no está incorporado; las notas van desfasadas respecto a la imagen y el sonido.",
      videoGapUnfixable: () =>
        "El desfase de vídeo de USDB (#VIDEOGAP) no se puede incorporar: el vídeo empieza más tarde que el canto y GAP quedaría por debajo de 0. Ajústalo a mano en el editor.",
      songFileAmbiguous: (i) =>
        `Varios archivos de canción en la carpeta (${(i.names ?? []).join(", ")}). La app no sabe cuál vale y omite la carpeta. Cambia el nombre del correcto a song.txt o quita los demás.`,
      unreadable: (i) => `No se puede leer el archivo: ${i.detail ?? ""}`,
    },
    moreIssues: "Mostrar más avisos",
    moreDuplicates: "Mostrar más duplicados",
    folders: (n) => (n === 1 ? "1 carpeta" : `${n} carpetas`),
    duplicateHint:
      "Los mismos nombres también pueden corresponder a versiones distintas o a duetos. Compara antes de borrar.",
    openFolder: "Abrir carpeta",
    group: {
      trackedMissing: "Canciones registradas sin carpeta",
      unreadable: "Archivos ilegibles",
      audioMissing: "Falta AUDIO/MP3",
      "mediaMissing:audio": "Falta el archivo de audio",
      endMarkerMissing: "Falta la marca final E",
      artistTitleMissing: "Falta ARTIST o TITLE",
      bpmInvalid: "BPM no válido",
      gapInvalid: "GAP no válido",
      noteInvalid: "Notas no válidas",
      noteOverlap: "Notas superpuestas",
      "mediaMissing:video": "Falta el archivo de vídeo",
      "mediaMissing:cover": "Falta la portada",
      "mediaMissing:background": "Falta la imagen de fondo (sin vídeo)",
      videoGapUnshifted: "Desfase de vídeo sin incorporar",
      videoGapUnfixable: "Desfase de vídeo no incorporable",
      songFileAmbiguous: "Varios archivos de canción en la carpeta",
    },
    groupHeading: (label, count) =>
      `${label} (${count.toLocaleString(LOCALE)})`,
    songDuplicates: "Posibles duplicados",
    openInEditor: "Abrir en el editor",
    fixOverlaps: "Corregir superposiciones simples",
    fixOverlapsHint:
      "Acorta una nota que invade la siguiente cuando esta empieza más tarde. La canción se vuelve a escribir como al guardar en el editor; la versión anterior se conserva como copia de seguridad (.bak). Después, las actualizaciones de USDB ven la canción como modificada localmente. Las notas que empiezan a la vez o antes quedan como aviso para el editor.",
    confirmFixOverlaps: (notes, songs) =>
      `¿Acortar ${notes === 1 ? "1 nota" : `${notes.toLocaleString(LOCALE)} notas`} en ${songs === 1 ? "1 canción" : `${songs.toLocaleString(LOCALE)} canciones`}?`,
    fixingOverlaps: "Corrigiendo …",
    fixedOverlaps: (notes, songs, failed) =>
      `${notes === 1 ? "1 nota acortada" : `${notes.toLocaleString(LOCALE)} notas acortadas`} en ${songs === 1 ? "1 canción" : `${songs.toLocaleString(LOCALE)} canciones`}${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} no se pudieron cambiar` : ""}.`,
    fixVideoGap: "Corregir desfase",
    fixVideoGapAll: "Corregir todos",
    fixingVideoGap: "Corrigiendo …",
    videoGapHint:
      "En USDB, las notas se sincronizan con un MP3 sin la introducción del vídeo; #VIDEOGAP indica cuánto está desplazado el vídeo respecto a él. La app reproduce sonido e imagen del mismo archivo de vídeo, por eso el desfase se incorpora en GAP, START, END y PREVIEWSTART y se anota como #DLHVIDEOGAP. El archivo de la canción anterior va a la papelera de la app.",
    videoGapUnfixableHint:
      "Aquí el vídeo empieza más tarde que el canto. Incorporar el desfase dejaría GAP por debajo de 0, así que el archivo se queda como está. Ajusta estas canciones a mano en el editor.",
    confirmFixVideoGap: (songs) =>
      `¿Corregir el desfase en ${songs === 1 ? "1 canción" : `${songs.toLocaleString(LOCALE)} canciones`}?`,
    fixedVideoGap: (fixed, failed) =>
      `${fixed === 1 ? "1 canción corregida" : `${fixed.toLocaleString(LOCALE)} canciones corregidas`}${failed > 0 ? ` · ${failed.toLocaleString(LOCALE)} no se pudieron cambiar` : ""}.`,
    redownload: "Volver a descargar",
    redownloading: "Añadiendo a la cola …",
    redownloadHint:
      "Vuelve a poner las canciones en la cola. La descarga va a una carpeta nueva; la antigua no cambia y se puede borrar después.",
    redownloaded: (added, skipped, notFound) =>
      [
        added === 1
          ? "1 canción añadida a la cola"
          : `${added.toLocaleString(LOCALE)} canciones añadidas a la cola`,
        skipped > 0
          ? `${skipped.toLocaleString(LOCALE)} ya estaban en la cola`
          : "",
        notFound > 0
          ? `${notFound.toLocaleString(LOCALE)} sin número de USDB en la lista de la colección: vuelve a descargarlas desde la búsqueda`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    stems: {
      heading: "Separar pistas",
      intro:
        "Crea una pista de voz y una instrumental (OGG) para cada canción y las enlaza en el archivo de la canción.",
      plan: (open: number, alreadyDone: number, gb: string) =>
        `${open} ${open === 1 ? "canción pendiente" : "canciones pendientes"} · ${alreadyDone} ya hechas · unos ${gb} GB de espacio`,
      planAt: (time: string) => `Actualizado: ${time}`,
      scratchHint:
        "Mientras se ejecuta se necesitan además unos 150 MB temporales en la unidad del sistema (una canción tras otra).",
      checkPlan: "Comprobar alcance",
      planning: "Calculando el alcance …",
      scanListing: (folders: string) =>
        `Buscando carpetas … ${folders} hasta ahora`,
      scanReading: (done: string, total: string) =>
        `Leyendo archivos de canciones: ${done} de ${total}`,
      scanChecking: (done: string, total: string) =>
        `Comprobando pistas existentes: ${done} de ${total}`,
      start: (open: number) => `Separar pistas (${open})`,
      nothingToDo: "Todas las canciones ya tienen pistas separadas.",
      cancel: "Cancelar",
      progress: (i: number, n: number, artist: string, title: string) =>
        `Canción ${i} de ${n}: ${artist} – ${title}`,
      result: (done: number, failed: number) =>
        `${done} ${done === 1 ? "canción separada" : "canciones separadas"} · ${failed} con error`,
      failedHeading: "Con error",
      reason: {
        audioMissing: "Falta el archivo de audio.",
        noAudioHeader: "El archivo de la canción no apunta a ningún archivo de audio.",
        unreadable: "No se pudo leer el archivo.",
        writeFailed:
          "Las pistas se crearon, pero no se pudo actualizar el archivo de la canción.",
        audio_unreadable:
          "No se pudo leer ni codificar el audio (p. ej. archivo dañado, falta ffmpeg o disco lleno).",
        device_error: "La tarjeta gráfica informó de un error.",
        env_missing: "El entorno de IA está incompleto.",
        pipeline_failed: "La separación ha fallado.",
      },
      reasonUnknown: (code: string) => `Error desconocido (${code}).`,
    },
  },
  trash: {
    intro:
      "Archivos que una actualización ha sustituido. Ocupan espacio hasta que los elimines definitivamente.",
    loading: "Leyendo la papelera…",
    empty: "La papelera está vacía.",
    offline: (paths) => `No accesibles, por eso no se muestran: ${paths}`,
    total: (n, text, size) => `${text} ${n === 1 ? "entrada" : "entradas"}, ${size}`,
    selectAll: "Seleccionar todo",
    selectRow: (name) => `Seleccionar ${name}`,
    song: "Canción",
    files: "Archivos",
    size: "Tamaño",
    date: "Fecha",
    reasonHeading: "Motivo",
    folder: "Carpeta de la biblioteca",
    reason: {
      usdbText: "Actualización de USDB: archivo de la canción",
      usdbMedia: "Actualización de USDB: audio/vídeo",
      usdbStems: "Actualización de USDB: pistas vocal e instrumental",
      videoGapFix: "Desfase de vídeo incorporado: archivo de canción",
    },
    restore: "Restaurar",
    restoreSelected: "Restaurar selección",
    deleteSelected: "Eliminar definitivamente",
    emptyTrash: "Vaciar papelera",
    offlineUntouched:
      "Las carpetas de la biblioteca no accesibles no se ven afectadas.",
    confirmDelete: (n, text, size) =>
      `¿Eliminar definitivamente ${text} ${n === 1 ? "entrada" : "entradas"} (${size})? No se puede deshacer.`,
    restored: (n, text) =>
      `${text} ${n === 1 ? "archivo restaurado" : "archivos restaurados"}.`,
    problems: (n, text) =>
      `${text} ${n === 1 ? "entrada no procesada" : "entradas no procesadas"}, ver abajo.`,
    blocked: (files) =>
      `No restaurado, porque estos archivos ya existen o su destino no está permitido: ${files}`,
  },
  usdb: {
    heading: "Actualizaciones de USDB",
    intro:
      "Compara tus canciones con su versión actual en USDB. La comprobación sigue en segundo plano aunque salgas de esta sección.",
    scope:
      "Se comprueban las canciones con ID de USDB que coinciden con el campo de búsqueda; vacío significa todas. Las comprobadas en los últimos 30 días se omiten, salvo que marques «También las comprobadas hace poco».",
    filterPlaceholder: "Limitar la comprobación de USDB (artista, título)…",
    check: (n) =>
      `Buscar actualizaciones en USDB (${n.toLocaleString(LOCALE)})`,
    resume: "Continuar",
    resumeHint: "Sigue donde se detuvo la comprobación.",
    cancel: "Cancelar",
    cancelling: "Se detendrá tras la consulta en curso …",
    recentToo: "También las comprobadas hace poco",
    recentTooHint:
      "Comprueba también las canciones ya comprobadas en los últimos 30 días.",
    noSongs: "No hay ninguna canción con ID de USDB en el alcance.",
    progress: (done, total) =>
      `${done.toLocaleString(LOCALE)} de ${total.toLocaleString(LOCALE)} canciones comprobadas`,
    progressApplied: (n) =>
      `${n.toLocaleString(LOCALE)} ${n === 1 ? "aceptada" : "aceptadas"} automáticamente`,
    skipped: (n) => `${n.toLocaleString(LOCALE)} inaccesibles, omitidas`,
    current: (artist, title) => `Ahora: ${artist} – ${title}`,
    stopped: (done, total) =>
      `Detenida en ${done.toLocaleString(LOCALE)} de ${total.toLocaleString(LOCALE)}.`,
    loginRequired:
      "Falta el inicio de sesión en USDB o ha caducado, por eso la comprobación se ha detenido. El punto «USDB» de la barra lateral muestra el estado; la aplicación vuelve a iniciar sesión en el próximo arranque. Después pulsa «Continuar»: la comprobación sigue donde se quedó.",
    summary: (checked, current, changed) =>
      `${checked.toLocaleString(LOCALE)} ${checked === 1 ? "canción comprobada" : "canciones comprobadas"} · ${current.toLocaleString(LOCALE)} al día · ${changed.toLocaleString(LOCALE)} con cambios en USDB`,
    allCurrent: "Todo al día. Ninguna de tus canciones ha cambiado en USDB.",
    counter: (label, n) => `${label} (${n.toLocaleString(LOCALE)})`,
    group: {
      takeable: "Se puede aceptar",
      review: "Échale un vistazo",
      ownEdits: "Has cambiado la canción por tu cuenta",
      failed: "No se pudo comprobar",
    },
    groupNote: {
      takeable:
        "Pequeñas correcciones de USDB. Tus notas y tu sincronización se quedan como están.",
      review:
        "Cambios más grandes en USDB. Mientras no pulses nada, tu canción se queda como está.",
      ownEdits:
        "Han cambiado tanto tu canción como la versión de USDB. Mientras no pulses nada, se queda tu versión.",
      failed:
        "Estas canciones no se pudieron comparar con USDB. La próxima comprobación lo vuelve a intentar.",
    },
    recentlyApplied: "Aceptadas hace poco",
    applyAll: "Aceptar todas",
    applyAllHint:
      "Acepta todas las canciones de este grupo. Cada una se puede deshacer en «Aceptadas hace poco».",
    autoApplyOn: "Se acepta automáticamente",
    autoApplyOnHint: "Activado en los ajustes, en «Biblioteca».",
    apply: "Aceptar",
    applyHint:
      "Acepta la versión de USDB. Tu archivo de la canción anterior va a la papelera de la aplicación; «Deshacer» lo recupera.",
    keep: "Dejar así",
    keepHint:
      "Deja tu canción como está. Solo un cambio nuevo en USDB vuelve a aparecer aquí.",
    takeUsdb: "Usar la versión de USDB",
    keepMine: "Conservar la mía",
    confirmTakeUsdb:
      "Se perderán tus propios cambios en esta canción (van a la papelera).",
    details: "Detalles",
    reloadMedia: "Volver a descargar también vídeo y sonido",
    reloadMediaHint:
      "Sin marcar, la aplicación solo ajusta el texto a tu vídeo. Marcado, vuelve a descargar el vídeo enlazado en USDB y mueve los archivos anteriores a la papelera.",
    working: "En curso …",
    busyHint: "Espera a que termine la acción en curso.",
    batchResult: (done, reclassified, failed) =>
      [
        `${done.toLocaleString(LOCALE)} hechas`,
        reclassified > 0
          ? `${reclassified.toLocaleString(LOCALE)} cambiadas entretanto y comprobadas de nuevo`
          : "",
        failed > 0 ? `${failed.toLocaleString(LOCALE)} fallidas` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    showDetail: (artist, title) => `Detalles de ${artist} – ${title}`,
    loadingDetail: "Cargando los textos desde USDB …",
    noFacts: "No hay detalles guardados.",
    checkedAt: (date) => `Comprobada: ${date}`,
    baseVersion: "Versión base de USDB guardada",
    noBase:
      "No hay versión base guardada: la canción se descargó antes de que la aplicación la guardara.",
    localVersion: "Mi versión local",
    proposedVersion: "Propuesta: el archivo tras aceptar",
    log: {
      hint: "Deshacer restaura el archivo de la canción antiguo y los medios sustituidos desde la papelera, solo si la canción no ha cambiado desde entonces.",
      auto: "automática",
      manual: "manual",
      undo: "Deshacer",
      undoAll: (n) => `Deshacer todo (${n.toLocaleString(LOCALE)})`,
      confirmUndoAll: (n) =>
        n === 1
          ? "¿Deshacer de verdad 1 actualización?"
          : `¿Deshacer de verdad ${n.toLocaleString(LOCALE)} actualizaciones?`,
      at: (date) => `aceptada ${date}`,
    },
    text: {
      usdbDid: (list) => `USDB ha ${list}.`,
      youDid: (list) => `Has ${list}.`,
      headerChanged: (the, from, to) => `cambiado ${the} de ${from} a ${to}`,
      headerAdded: (the, value) => `añadido ${the} (${value})`,
      headerTouched: (the) => `cambiado ${the}`,
      earlier: (seconds) => `adelantado la voz ${seconds} s`,
      later: (seconds) => `retrasado la voz ${seconds} s`,
      timingSeveral: "ajustado la sincronización en varios puntos",
      timingAt: (n) =>
        `ajustado la sincronización en ${n.toLocaleString(LOCALE)} ${n === 1 ? "punto" : "puntos"}`,
      timingChanged: "cambiado la sincronización",
      lengths: (n) =>
        `alargado o acortado ${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      lyrics: (n) =>
        `corregido la letra en ${n.toLocaleString(LOCALE)} ${n === 1 ? "punto" : "puntos"}`,
      pitches: (n) =>
        `cambiado ${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      notesAdded: (n) =>
        `añadido ${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      notesRemoved: (n) =>
        `quitado ${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      noteTypes: (n, from, to) =>
        `cambiado el tipo de ${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"} (${from} → ${to})`,
      lineBreaks: (n) =>
        `movido los saltos de línea en ${n.toLocaleString(LOCALE)} ${n === 1 ? "punto" : "puntos"}`,
      fixed: (issue) => `corregido un fallo (${issue})`,
      more: (n) =>
        `hecho ${n.toLocaleString(LOCALE)} ${n === 1 ? "cambio más" : "cambios más"}`,
      conflict: (name, local, remote) =>
        `${name}: en tu copia ${local}, en USDB ${remote}.`,
      removedByYou: (the, remote) =>
        `Has eliminado ${the}; en USDB: ${remote}.`,
      emptyValue: "vacío",
      bothChanged:
        "Has cambiado esta canción y en USDB hay una versión nueva.",
      medleyShifts: "Al aceptarla, tu parte de medley se desplaza un poco.",
      medleyDropped: "Al aceptarla, tu parte de medley desaparece.",
      errorAdded: (issue) =>
        `Atención: la versión de USDB tiene un fallo (${issue}).`,
      localUnreadable:
        "Tu archivo de la canción no se puede leer. La versión de USDB lo sustituiría.",
      changedSomehow: "USDB ha cambiado la canción.",
      hint: {
        timing: "Solo hace falta si la canción no va sincronizada en tu equipo.",
        lyrics: "Acéptala si quieres la corrección.",
        notes: "Acéptala si quieres la versión nueva.",
        metadata: "Acéptala si prefieres los datos de USDB.",
        fixes: "Acéptala si quieres que el fallo se corrija también en tu copia.",
      },
      header: {
        ARTIST: { name: "Artista", the: "el artista" },
        TITLE: { name: "Título", the: "el título" },
        YEAR: { name: "Año de publicación", the: "el año de publicación" },
        GENRE: { name: "Género", the: "el género" },
        LANGUAGE: { name: "Idioma", the: "el idioma" },
        EDITION: { name: "Edición", the: "la edición" },
        ALBUM: { name: "Álbum", the: "el álbum" },
        CREATOR: { name: "Creador", the: "el creador" },
        AUTHOR: { name: "Autor", the: "el autor" },
        TAGS: { name: "Etiquetas", the: "las etiquetas" },
        COMMENT: { name: "Comentario", the: "el comentario" },
        PROVIDEDBY: { name: "Fuente", the: "la fuente" },
        VERSION: { name: "Versión del formato", the: "la versión del formato" },
        P1: { name: "Nombre del cantante 1", the: "el nombre del cantante 1" },
        P2: { name: "Nombre del cantante 2", the: "el nombre del cantante 2" },
        DUETSINGERP1: { name: "Nombre del cantante 1", the: "el nombre del cantante 1" },
        DUETSINGERP2: { name: "Nombre del cantante 2", the: "el nombre del cantante 2" },
        COVER: { name: "Portada", the: "la portada" },
        BACKGROUND: { name: "Imagen de fondo", the: "la imagen de fondo" },
        VIDEO: { name: "Vídeo", the: "el vídeo" },
        START: { name: "Inicio", the: "el inicio" },
        END: { name: "Final", the: "el final" },
        PREVIEWSTART: { name: "Inicio de la vista previa", the: "el inicio de la vista previa" },
        MEDLEYSTARTBEAT: { name: "Inicio del medley", the: "el inicio del medley" },
        MEDLEYENDBEAT: { name: "Final del medley", the: "el final del medley" },
        CALCMEDLEY: { name: "Detección del medley", the: "la detección del medley" },
      },
      otherHeader: { name: "Otro dato", the: "otro dato" },
    },
    fact: {
      notesAdded: (n) =>
        `+${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      notesRemoved: (n) =>
        `−${n.toLocaleString(LOCALE)} ${n === 1 ? "nota" : "notas"}`,
      pitchChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "tono" : "tonos"}`,
      syllableChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "sílaba" : "sílabas"}`,
      breaksMoved: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "salto de línea movido" : "saltos de línea movidos"}`,
      lengthChanged: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "duración de nota cambiada" : "duraciones de nota cambiadas"}`,
      notesMoved: (n) =>
        `${n.toLocaleString(LOCALE)} ${n === 1 ? "nota movida" : "notas movidas"}`,
      typeChanged: (n, from, to) =>
        `${n.toLocaleString(LOCALE)} × ${from} → ${to}`,
      gapShift: (ms) =>
        `GAP ${ms > 0 ? "+" : ""}${ms.toLocaleString(LOCALE)} ms`,
      onsetShift: (meanMs, maxMs) =>
        `Entradas desplazadas: media ${meanMs.toLocaleString(LOCALE)} ms, máx. ${maxMs.toLocaleString(LOCALE)} ms`,
      bpm: (from, to) =>
        `BPM ${from.toLocaleString(LOCALE)} → ${to.toLocaleString(LOCALE)}`,
      metadata: (key, from, to) =>
        `#${key}: ${from ?? "(falta)"} → ${to ?? "(falta)"}`,
      timingHeader: (key, from, to) =>
        `#${key}: ${from ?? "(falta)"} → ${to ?? "(falta)"}`,
      localHeaderRemoved: (key, to) =>
        `#${key}: eliminado en tu copia, en USDB ${to}`,
      beatHeaderRounded: (key, from, to) =>
        `#${key} se desplaza de forma apreciable en la nueva cuadrícula (${from} → ${to})`,
      beatHeaderDropped: (key, from) =>
        `#${key}:${from} quedaría fuera de la canción y se elimina`,
      errorFixed: (issue) => `Corrige: ${issue}`,
      errorAdded: (issue) => `Error nuevo: ${issue}`,
      localUnreadable: "Archivo local defectuoso",
    },
    issue: {
      trackedMissing: "falta la carpeta de la canción",
      duplicateEntry: "entrada duplicada",
      endMarkerMissing: "falta la marca de final",
      artistTitleMissing: "falta el artista o el título",
      bpmInvalid: "tempo no válido",
      gapInvalid: "desfase inicial no válido",
      audioMissing: "falta AUDIO/MP3",
      mediaMissing: "falta un archivo multimedia",
      noteInvalid: "notas defectuosas",
      noteOverlap: "notas superpuestas",
      unreadable: "archivo ilegible",
      videoGapUnshifted: "desfase de vídeo sin incorporar",
      videoGapUnfixable: "desfase de vídeo no incorporable",
      songFileAmbiguous: "varios archivos de canción",
    },
    noteType: {
      ":": "normal",
      "*": "dorada",
      F: "libre",
      R: "rap",
      G: "rap dorado",
    },
  },
  errors: {
    usdbPauseMinutes: (n: number) =>
      `USDB pide una pausa. Vuelve a intentarlo dentro de ${n === 1 ? "1 minuto" : `${n} minutos`}.`,
    context: {
      erstellen: "Crear",
      warnung: "Aviso",
      download: "Descarga",
      tracking: "Biblioteca",
      "bulk-fetch": "Cola",
      binaries: "Herramientas",
      repair: "Reparación",
      stems: "Separar pistas",
      usdbUpdates: "Actualizaciones de USDB",
    } as Record<string, string>,
    code: {
      creationBusy:
        "Termina o cancela primero la creación de canción en curso.",
      vocalAnalysisRunning: "Ya hay un análisis de voz en curso.",
      vocalAnalysisBusy: "Termina o cancela primero el análisis de voz.",
      aiEnvNotReady: "Configura o actualiza el entorno de IA en los ajustes.",
      analysisNoAudio:
        "No se encontró ningún archivo de audio para el análisis.",
      folderOutsideLibrary: "La carpeta no está dentro de tu biblioteca.",
      previewBusy: "Ya se está cargando una vista previa.",
      previewNotFound: "No se encontró ninguna vista previa en YouTube.",
      usdbLoginRequired: "Inicia sesión primero en USDB.",
      nested: "Esta carpeta está dentro de una carpeta de la biblioteca o contiene una. Las canciones se contarían dos veces.",
      duplicate: "Esta carpeta ya está en la biblioteca.",
      lastRoot: "La última carpeta de la biblioteca no se puede quitar.",
      notChosen: "Elige la carpeta en el cuadro de selección.",
      folderNotEmpty:
        "La carpeta de destino no está vacía. Elige una carpeta vacía o nueva para que al mover no se sobrescriba nada.",
      folderInsideInstall:
        "Esta carpeta está dentro de la carpeta de instalación de la app, que cada actualización reemplaza. Elige otra.",
      melodyManiaMissing: "No se encontró Melody Mania. Inicia el juego una vez.",
      analysisCancelled: "Análisis cancelado.",
      analysisTimeout: "El análisis superó el límite de 30 minutos.",
      analysisFailed: "El análisis ha fallado",
      analysisNoPitch: "No se encontró un tono de voz fiable.",
      analysisAudioChanged:
        "El audio cambió durante el análisis. Vuelve a iniciarlo.",
      previewInvalidId: "ID de YouTube no válido.",
      previewLoadFailed:
        "No se pudo cargar la vista previa. Comprueba yt-dlp y la conexión con YouTube.",
      previewUnsupported: "YouTube no devolvió una vista previa compatible.",
      jsRuntimeMissing:
        "Falta Deno, el entorno de JavaScript necesario para descargar de YouTube. Elige «Instalar automáticamente las herramientas que faltan» en Ajustes → Herramientas y vuelve a intentarlo.",
      usdbNoSong: "USDB no devuelve ninguna versión de la canción.",
      usdbLocalChanged:
        "La canción se editó entretanto. Vuelve a buscar actualizaciones.",
      fileLocked: "Otro programa tiene el archivo abierto en este momento.",
      usdbVideoStartsLate:
        "El vídeo empieza después de la primera nota; no se puede incorporar el desfase.",
      usdbShiftUnsupported:
        "El archivo de la canción no se puede ajustar sin pérdidas al vídeo que ya tienes.",
      usdbVideoTooShort:
        "El vídeo descargado es más corto que la canción; los archivos anteriores no se han modificado.",
      usdbNoVideoLink:
        "El timing ha cambiado, pero no hay ningún vídeo enlazado en USDB.",
      diskFull:
        "No hay suficiente espacio libre en el disco para la nueva descarga.",
      usdbRollbackIncomplete:
        "No se pudo deshacer la actualización por completo. Los archivos anteriores están en la papelera de la aplicación; la actualización se completará en el próximo inicio.",
      usdbMediaShared:
        "Otro archivo de canción en la misma carpeta (por ejemplo, un dueto) usa el audio, el vídeo o las pistas de esta canción, así que no se vuelven a descargar vídeo ni sonido. Acepta solo el texto o divide antes la carpeta.",
      usdbRemoteUnreadable: "La versión de USDB de esta canción está dañada y no se puede leer.",
      usdbSongFailed: "Se produjo un error con esta canción.",
      usdbSongUnavailable: "No se puede acceder a la carpeta de la canción en este momento.",
      usdbUndoChangedSince:
        "La canción ha cambiado desde la actualización, así que deshacer la deja como está.",
      editorOpen: "La canción está abierta en el editor. Cierra primero el editor.",
      stemsRunning: "Termina o cancela primero la separación de pistas.",
      usdbPause: "USDB pide una pausa. Vuelve a intentarlo dentro de unos minutos.",
      usdbRequestsFailing:
        "La búsqueda de actualizaciones de USDB se ha detenido: cinco solicitudes seguidas fallaron (sin conexión o USDB no disponible). Los resultados anteriores se conservan; «Continuar» vuelve a comprobar las canciones afectadas.",
      downloadsRunning: "Termina o cancela primero las descargas.",
      videoRepairRunning: "Deja que termine primero la reparación de vídeos.",
      usdbUpdatesRunning: "Termina o cancela primero la búsqueda de actualizaciones de USDB.",
      libraryRootOffline: "Esta carpeta de la biblioteca no está accesible en este momento.",
      trashRestoreFailed: "No se pudieron recuperar estos archivos de la papelera.",
      trashAccessDenied: "Acceso denegado: faltan permisos para estos archivos.",
      archiveImportBusy:
        "No se puede importar mientras haya descargas, una reparación o la búsqueda de géneros en curso. Espera e inténtalo de nuevo.",
      repairBusy:
        "No se puede reparar mientras haya descargas, la importación del archivo o la búsqueda de géneros en curso. Espera e inténtalo de nuevo.",
      genreEnrichRunning: "La búsqueda de géneros ya está en curso.",
      genreEnrichBusy:
        "No se pueden completar géneros mientras haya descargas, una importación o una reparación en curso.",
      usdbQualityRunning:
        "Los datos de calidad de USDB se están actualizando. Inténtalo de nuevo después.",
      usdbQualityBusy:
        "No se puede actualizar mientras haya descargas, una importación, la búsqueda de géneros o la carga de la biblioteca en curso.",
      lastfmKeyMissing:
        "Last.fm necesita una clave de API (Ajustes → Fuente de géneros).",
      envSetupRunning: "Ya hay una instalación en curso.",
      aiEnvMissing:
        "El entorno de IA no está configurado (Ajustes → Entorno de IA).",
      aiEnvOutdated:
        "El entorno de IA está desactualizado; actualízalo (Ajustes → Entorno de IA).",
      workerCrashLimit:
        "La canalización de IA falló tres veces seguidas; la cola está en pausa.",
      stemsBusy: "Termina o cancela primero la separación de pistas.",
      stemsCrashLimit:
        "La canalización de IA falló tres veces seguidas; se detuvo la separación de pistas.",
      queueSaveFailed: "No se pudo guardar la cola",
      toolsMissing:
        "yt-dlp o ffmpeg no está instalado. Las descargas están desactivadas (Ajustes → Herramientas).",
      downloadRootOffline:
        "No se puede acceder a la carpeta de descargas o aún no está definida. Conecta la unidad o revisa la carpeta en Ajustes.",
      coverChosenMissing: "La imagen elegida ya no existe; paquete sin portada.",
      coverNotFound: "No se encontró portada; paquete sin portada.",
      stemsNotCreated:
        "No se pudieron crear las pistas de voz e instrumental; canción guardada sin ellas («Separar pistas» puede añadirlas después).",
      coverDownloadFailed: "No se pudo descargar la portada",
      trackingFailed: "Descarga correcta, pero no se pudo guardar la entrada en la biblioteca",
    },
  },
  tour: {
    next: "Siguiente",
    back: "Atrás",
    skip: "Saltar",
    done: "Listo",
    step: (n: number, total: number) => `Paso ${n} de ${total}`,
    start: "Hacer el recorrido corto",
    later: "Más tarde",
    welcomeTitle: "¡Te damos la bienvenida!",
    welcomeText:
      "Con esta app encuentras canciones de karaoke en USDB, las descargas con su vídeo y mantienes tu colección en orden. El recorrido corto te enseña en un minuto dónde está todo.",
    basic: [
      {
        title: "Buscar",
        text: "Aquí encuentras canciones en USDB. Con los filtros acotas la búsqueda y con un clic una canción pasa a la cola.",
      },
      {
        title: "Cola",
        text: "Aquí se descargan las canciones de la cola. Si una descarga falla, puedes volver a intentarlo.",
      },
      {
        title: "Descargadas",
        text: "Esta es tu colección. Aquí corriges notas, abres la carpeta de una canción y añades los géneros que faltan.",
      },
      {
        title: "Revisar biblioteca",
        text: "Encuentra problemas como vídeos que faltan o archivos dañados, y mira si hay versiones más nuevas de tus canciones en USDB. «Se puede aceptar»: una corrección pequeña, tus notas se mantienen. «Échale un vistazo»: un cambio más grande que conviene que mires tú. «Has cambiado la canción por tu cuenta»: tu versión se mantiene hasta que decidas. Cada actualización se puede deshacer.",
      },
      {
        title: "Papelera",
        text: "Lo que la app sustituye o borra no se pierde. Desde aquí lo recuperas.",
      },
      {
        title: "Crear",
        text: "Aquí conviertes un archivo de audio en una canción propia. Un asistente te guía paso a paso.",
      },
      {
        title: "Reparación",
        text: "Vuelve a descargar los vídeos que faltan o están dañados.",
      },
      {
        title: "Ajustes",
        text: "Aquí eliges las carpetas de tus canciones, también en varios discos. Además eliges el navegador para YouTube y activas o desactivas que la app acepte sola las actualizaciones pequeñas.",
      },
      {
        title: "¿Todo listo?",
        text: "Los puntos de abajo a la izquierda muestran si todo funciona: la sesión en USDB, los ayudantes para vídeo y sonido (yt-dlp, ffmpeg, Deno) y la IA. Verde significa listo.",
      },
    ],
    again: "Ver el recorrido otra vez",
    showNews: "Ver novedades",
    saveFirst: "Guarda primero tus cambios de arriba.",
  },
  whatsNew: {
    title: (v: string) => `Novedades de la versión ${v}`,
    showMe: "Enséñamelo",
    close: "Cerrar",
    versions: {
      "1.10.0": {
        points: [
          "Actualizaciones de USDB: Revisar biblioteca compara tus canciones con USDB y ordena lo que hay que hacer.",
          "Papelera: todo lo que la app sustituye o borra se puede recuperar.",
          "Aceptar automáticamente (Ajustes): la app acepta sola las correcciones pequeñas y claras.",
          "Desfase de vídeo: las canciones en las que imagen y sonido van desfasados se pueden corregir.",
          "Los archivos de canción ya pueden llamarse como quieras.",
        ],
        tour: [
          {
            title: "Actualizaciones de USDB",
            text: "Revisar biblioteca ahora compara tus canciones con USDB y ordena los cambios: lo que se puede aceptar, lo que conviene que mires y las canciones que has cambiado tú. Cada actualización se puede deshacer.",
          },
          {
            title: "Papelera",
            text: "Todo lo que la app sustituye o borra acaba aquí. Desde aquí lo recuperas, también una actualización aceptada.",
          },
          {
            title: "Aceptar automáticamente",
            text: "Si lo activas, la app acepta sola las correcciones pequeñas y claras. También se pueden deshacer.",
          },
        ],
      },
      "1.10.1": {
        points: [
          "Las descargas de YouTube vuelven a funcionar en equipos recién configurados: la app instala por sí misma el entorno que faltaba (Deno).",
          "Crear canciones y separar pistas ya no necesitan un FFmpeg instalado aparte.",
          "La configuración de IA comprueba Microsoft Visual C++ Runtime y lo descarga si hace falta.",
          "Los mensajes de error indican la causa y qué puedes hacer.",
          "Informar de un error: Ajustes → App abre un formulario ya rellenado.",
          "La carpeta de canciones se elige en el primer inicio y ya nunca queda dentro de la carpeta de instalación.",
          "Melody Mania: el Korg nanoKONTROL Studio funciona sin configurar nada. El logotipo de la app vuelve a la barra de tareas.",
        ],
        tour: [],
      },
      "1.11.0": {
        points: [
          "Crear canciones: la letra se alinea ahora con toda la canción de una vez. En una prueba con 137 canciones revisadas, el 63 % de las notas queda a menos de 100 ms, antes el 49 %; los errores graves son ya poco frecuentes.",
          "Las notas terminan donde se detiene la voz, en lugar de alargarse hasta la palabra siguiente.",
          "Crear una canción tarda aproximadamente la mitad.",
          "Biblioteca: la valoración de USDB, las visitas, las notas doradas y el songcheck se pueden consultar, ordenar y filtrar.",
          "Corregido: en algunas canciones la creación se interrumpía al medir el tono.",
        ],
        tour: [],
      },
    },
  },
};
