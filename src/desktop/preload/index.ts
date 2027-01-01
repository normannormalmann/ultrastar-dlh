import { contextBridge, ipcRenderer } from "electron";
import {
  EVENT_CHANNELS,
  type EventChannel,
  type EventPayloads,
  type UltrastarApi,
} from "../shared/ipcContract.ts";

const on = <C extends EventChannel>(
  channel: C,
  listener: (payload: EventPayloads[C]) => void,
): (() => void) => {
  if (!(EVENT_CHANNELS as readonly string[]).includes(channel)) {
    throw new Error(`Unknown event channel: ${channel}`);
  }
  const wrapped = (
    _event: Electron.IpcRendererEvent,
    payload: EventPayloads[C],
  ) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
};

const api: UltrastarApi = {
  editorAnalyze: (request) => ipcRenderer.invoke("editor:analyze", request),
  editorCancelAnalysis: (folder) =>
    ipcRenderer.invoke("editor:cancelAnalysis", folder),
  getEventState: (channel) => ipcRenderer.invoke("app:getEventState", channel),
  libraryInspect: () => ipcRenderer.invoke("library:inspect"),
  usdbUpdatesStart: (request) =>
    ipcRenderer.invoke("usdbUpdates:start", request),
  usdbUpdatesCancel: () => ipcRenderer.invoke("usdbUpdates:cancel"),
  usdbUpdatesList: () => ipcRenderer.invoke("usdbUpdates:list"),
  usdbUpdatesApplied: () => ipcRenderer.invoke("usdbUpdates:applied"),
  usdbUpdatesDetail: (key) => ipcRenderer.invoke("usdbUpdates:detail", key),
  usdbUpdatesApply: (keys) => ipcRenderer.invoke("usdbUpdates:apply", keys),
  usdbUpdatesApplyWithMedia: (keys) =>
    ipcRenderer.invoke("usdbUpdates:applyWithMedia", keys),
  usdbUpdatesKeepLocal: (keys) =>
    ipcRenderer.invoke("usdbUpdates:keepLocal", keys),
  usdbUpdatesUndo: (key) => ipcRenderer.invoke("usdbUpdates:undo", key),
  setUiLanguage: (language) => ipcRenderer.invoke("ui:language", language),
  onboardingSeen: (what) => ipcRenderer.invoke("onboarding:seen", what),
  libraryConfirmFolder: (path) =>
    ipcRenderer.invoke("library:confirmFolder", path),
  trashList: (rootId) => ipcRenderer.invoke("trash:list", { rootId }),
  trashRestore: (rootId, opIds) =>
    ipcRenderer.invoke("trash:restore", { rootId, opIds }),
  trashDelete: (rootId, opIds) =>
    ipcRenderer.invoke("trash:delete", { rootId, opIds }),
  searchPreview: (song) => ipcRenderer.invoke("search:preview", song),
  getInitialState: () => ipcRenderer.invoke("app:getInitialState"),
  search: (req) => ipcRenderer.invoke("usdb:search", req),
  downloadSingle: (song) => ipcRenderer.invoke("download:single", song),
  failedList: () => ipcRenderer.invoke("downloads:failedList"),
  archiveImport: () => ipcRenderer.invoke("archive:import"),
  libraryRefresh: () => ipcRenderer.invoke("library:refresh"),
  libraryForgetEntry: (songDir) =>
    ipcRenderer.invoke("library:forgetEntry", songDir),
  libraryForgetDuplicates: () =>
    ipcRenderer.invoke("library:forgetDuplicates"),
  libraryFixOverlaps: (songDirs) =>
    ipcRenderer.invoke("library:fixOverlaps", songDirs),
  libraryFixVideoGap: (songDirs) =>
    ipcRenderer.invoke("library:fixVideoGap", songDirs),
  libraryRedownload: (songDirs) =>
    ipcRenderer.invoke("library:redownload", songDirs),
  libraryRoots: () => ipcRenderer.invoke("library:roots"),
  libraryAddRoot: (path) => ipcRenderer.invoke("library:addRoot", path),
  librarySetRootPath: (id, path) =>
    ipcRenderer.invoke("library:setRootPath", { id, path }),
  librarySetDownloadRoot: (id) =>
    ipcRenderer.invoke("library:setDownloadRoot", id),
  libraryRemoveRoot: (id) => ipcRenderer.invoke("library:removeRoot", id),
  queueAdd: (songs) => ipcRenderer.invoke("queue:add", songs),
  queueRemove: (apiId) => ipcRenderer.invoke("queue:remove", apiId),
  queueClear: () => ipcRenderer.invoke("queue:clear"),
  queueStart: () => ipcRenderer.invoke("queue:start"),
  queueCancel: () => ipcRenderer.invoke("queue:cancel"),
  queueFetchAllPages: (req) => ipcRenderer.invoke("queue:fetchAllPages", req),
  queueEntireDatabase: () => ipcRenderer.invoke("queue:entireDatabase"),
  repairStart: () => ipcRenderer.invoke("repair:start"),
  settingsGet: () => ipcRenderer.invoke("settings:get"),
  settingsSave: (config) => ipcRenderer.invoke("settings:save", config),
  chooseDirectory: () => ipcRenderer.invoke("settings:chooseDirectory"),
  binariesStatus: () => ipcRenderer.invoke("binaries:status"),
  binariesInstall: (force) => ipcRenderer.invoke("binaries:install", force),
  environmentStatus: () => ipcRenderer.invoke("environment:status"),
  environmentInstall: (force) =>
    ipcRenderer.invoke("environment:install", force),
  environmentCancel: () => ipcRenderer.invoke("environment:cancel"),
  createQueueAdd: (jobs) => ipcRenderer.invoke("create:queueAdd", jobs),
  createQueueRemove: (id) => ipcRenderer.invoke("create:queueRemove", id),
  createQueueClear: () => ipcRenderer.invoke("create:queueClear"),
  createStart: () => ipcRenderer.invoke("create:start"),
  createCancel: () => ipcRenderer.invoke("create:cancel"),
  createYoutubeSearch: (query) =>
    ipcRenderer.invoke("create:youtubeSearch", query),
  createSourceInfo: (quelle) => ipcRenderer.invoke("create:sourceInfo", quelle),
  createLyricsSearch: (a) => ipcRenderer.invoke("create:lyricsSearch", a),
  createCoverCandidates: (a) => ipcRenderer.invoke("create:coverCandidates", a),
  createChooseFile: (art) => ipcRenderer.invoke("create:chooseFile", art),
  coverGet: (apiId, songDir) =>
    ipcRenderer.invoke("covers:get", { apiId, songDir }),
  coverGetLocal: (songDir) => ipcRenderer.invoke("covers:getLocal", songDir),
  coversClearCache: () => ipcRenderer.invoke("covers:clearCache"),
  openFolder: (path) => ipcRenderer.invoke("shell:openFolder", path),
  genresEnrich: () => ipcRenderer.invoke("genres:enrich"),
  genresCancel: () => ipcRenderer.invoke("genres:cancel"),
  usdbQualityRefresh: () => ipcRenderer.invoke("usdbQuality:refresh"),
  usdbQualityCancel: () => ipcRenderer.invoke("usdbQuality:cancel"),
  updateCheck: () => ipcRenderer.invoke("update:check"),
  updateDownload: () => ipcRenderer.invoke("update:download"),
  updateInstall: () => ipcRenderer.invoke("update:install"),
  editorLoad: (songDir) => ipcRenderer.invoke("editor:load", songDir),
  editorClose: (songDir) => ipcRenderer.invoke("editor:close", songDir),
  editorSave: (req) => ipcRenderer.invoke("editor:save", req),
  stemsPlan: () => ipcRenderer.invoke("stems:plan"),
  stemsLastPlan: () => ipcRenderer.invoke("stems:lastPlan"),
  melodyManiaStatus: () => ipcRenderer.invoke("melodymania:status"),
  melodyManiaInstallMod: () => ipcRenderer.invoke("melodymania:installMod"),
  stemsStart: () => ipcRenderer.invoke("stems:start"),
  stemsCancel: () => ipcRenderer.invoke("stems:cancel"),
  on,
};

contextBridge.exposeInMainWorld("ultrastar", api);
