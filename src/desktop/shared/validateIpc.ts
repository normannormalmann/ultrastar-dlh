import { EVENT_CHANNELS, type InvokeChannel } from "./ipcContract.ts";

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const string = (value: unknown, max = 4096): value is string =>
  typeof value === "string" && value.length <= max && !value.includes("\0");
const id = (value: unknown): boolean => Number.isSafeInteger(value);
const song = (value: unknown): boolean =>
  object(value) &&
  id(value.apiId) &&
  string(value.artist, 512) &&
  string(value.title, 512) &&
  Array.isArray(value.languages) &&
  value.languages.every((item) => string(item, 100));
export const youtubeUrl = (value: unknown): boolean => {
  if (!string(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      [
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "youtu.be",
        "music.youtube.com",
      ].includes(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};
const source = (value: unknown): boolean =>
  object(value) &&
  (value.kind === "youtube"
    ? youtubeUrl(value.url)
    : value.kind === "datei" && string(value.pfad));
const singleLine = (value: unknown): boolean =>
  string(value, 512) && !/[\r\n]/.test(value);
const job = (value: unknown): boolean =>
  object(value) &&
  string(value.id, 128) &&
  /^[\w-]+$/.test(value.id) &&
  source(value.quelle) &&
  singleLine(value.artist) &&
  singleLine(value.title) &&
  singleLine(value.language) &&
  string(value.lyricsText, 1_000_000) &&
  (value.syncedLyricsText === undefined ||
    string(value.syncedLyricsText, 1_000_000)) &&
  (value.genre === undefined || singleLine(value.genre)) &&
  (value.year === undefined || id(value.year)) &&
  (value.bpm === undefined ||
    (typeof value.bpm === "number" &&
      Number.isFinite(value.bpm) &&
      value.bpm > 0)) &&
  (value.coverWahl === undefined ||
    value.coverWahl === "keins" ||
    (object(value.coverWahl) && string(value.coverWahl.pfad)));
const nonEmpty = (value: unknown): value is string =>
  string(value) && value !== "";
/** A list of folders, result keys or trash op ids. */
const nonEmptyList = (value: unknown): boolean =>
  Array.isArray(value) && value.length <= 100_000 && value.every(nonEmpty);
/** Trash op ids: at least one; "all" is a separate literal. */
const opIds = (value: unknown): boolean =>
  nonEmptyList(value) && (value as unknown[]).length > 0;
const search = (value: unknown): boolean =>
  object(value) &&
  string(value.artist, 512) &&
  string(value.title, 512) &&
  (value.page === undefined || (id(value.page) && Number(value.page) > 0));

/** TypeScript does not validate data crossing the renderer boundary. */
export const validateIpcPayload = (
  channel: InvokeChannel,
  value: unknown,
): void => {
  let valid: boolean;
  switch (channel) {
    case "app:getEventState":
      valid =
        typeof value === "string" &&
        (EVENT_CHANNELS as readonly string[]).includes(value);
      break;
    case "download:single":
    case "search:preview":
      valid = song(value);
      break;
    case "queue:add":
      valid =
        Array.isArray(value) && value.length <= 50_000 && value.every(song);
      break;
    case "create:queueAdd":
      valid = Array.isArray(value) && value.length <= 100 && value.every(job);
      break;
    case "queue:remove":
      valid = id(value);
      break;
    case "covers:get":
      valid =
        object(value) &&
        id(value.apiId) &&
        (value.songDir === undefined || string(value.songDir));
      break;
    case "usdb:search":
    case "queue:fetchAllPages":
      valid = search(value);
      break;
    case "editor:load":
    case "editor:cancelAnalysis":
    case "covers:getLocal":
    case "shell:openFolder":
    case "create:youtubeSearch":
    case "create:queueRemove":
      valid = string(value);
      break;
    case "library:forgetEntry":
    case "library:addRoot":
    case "library:confirmFolder":
    case "library:setDownloadRoot":
    case "library:removeRoot":
      valid = string(value) && value !== "";
      break;
    case "library:forgetDuplicates":
      valid = value === undefined;
      break;
    case "library:fixOverlaps":
    case "library:fixVideoGap":
    case "library:redownload":
      valid =
        Array.isArray(value) &&
        value.length <= 100_000 &&
        value.every((dir) => string(dir) && dir !== "");
      break;
    case "library:setRootPath":
      valid =
        object(value) &&
        string(value.id, 128) &&
        string(value.path) &&
        value.path !== "";
      break;
    case "editor:close":
    case "usdbUpdates:detail":
    case "usdbUpdates:undo":
      // undo also takes the literal "all".
      valid = nonEmpty(value);
      break;
    case "usdbUpdates:start":
      valid =
        object(value) &&
        (value.scope === "all" || nonEmptyList(value.scope)) &&
        typeof value.autoApply === "boolean" &&
        (value.recheck === undefined || typeof value.recheck === "boolean");
      break;
    case "usdbUpdates:apply":
    case "usdbUpdates:applyWithMedia":
    case "usdbUpdates:keepLocal":
      valid = nonEmptyList(value);
      break;
    // The root comes as an id; main maps it to an online root's path.
    case "ui:language":
      valid = nonEmpty(value);
      break;
    case "onboarding:seen":
      valid = value === "welcome" || value === "whatsNew" || value === "tour";
      break;
    case "trash:list":
      valid = object(value) && nonEmpty(value.rootId);
      break;
    case "trash:restore":
      valid =
        object(value) && nonEmpty(value.rootId) && opIds(value.opIds);
      break;
    case "trash:delete":
      valid =
        object(value) &&
        nonEmpty(value.rootId) &&
        (value.opIds === "all" || opIds(value.opIds));
      break;
    case "editor:save":
      valid =
        object(value) &&
        string(value.songDir) &&
        string(value.revision, 64) &&
        object(value.song) &&
        Array.isArray(value.song.headers) &&
        Array.isArray(value.song.tracks) &&
        value.song.tracks.length <= 32;
      break;
    case "editor:analyze":
      valid =
        object(value) &&
        string(value.songDir) &&
        [48, 60].includes(value.midiOffset as number);
      break;
    case "settings:save":
      valid =
        object(value) &&
        string(value.downloadDir) &&
        (value.libraryRoots === undefined ||
          (Array.isArray(value.libraryRoots) &&
            value.libraryRoots.every(
              (root) =>
                object(root) && string(root.id, 128) && string(root.path),
            ))) &&
        (value.downloadRootId === undefined ||
          string(value.downloadRootId, 128)) &&
        typeof value.browser === "string" &&
        [
          "edge",
          "chrome",
          "firefox",
          "brave",
          "chromium",
          "opera",
          "vivaldi",
        ].includes(value.browser) &&
        (value.downloadConcurrency === undefined ||
          (id(value.downloadConcurrency) &&
            Number(value.downloadConcurrency) >= 1 &&
            Number(value.downloadConcurrency) <= 5));
      break;
    case "binaries:install":
    case "environment:install":
      valid = value === undefined || typeof value === "boolean";
      break;
    case "create:sourceInfo":
      valid = source(value);
      break;
    case "create:lyricsSearch":
      valid =
        object(value) && singleLine(value.artist) && singleLine(value.title);
      break;
    case "create:coverCandidates":
      valid =
        object(value) &&
        string(value.jobId, 128) &&
        /^[\w-]+$/.test(value.jobId) &&
        singleLine(value.artist) &&
        singleLine(value.title) &&
        (value.thumbnailUrl === undefined || string(value.thumbnailUrl));
      break;
    case "create:chooseFile":
      valid = value === "audio" || value === "bild";
      break;
    // Explicit although the default says the same: the library root comes
    // from the config in main, never from the renderer.
    case "stems:plan":
    case "stems:lastPlan":
    case "stems:start":
    case "stems:cancel":
    case "melodymania:status":
    case "melodymania:installMod":
      valid = value === undefined;
      break;
    default:
      valid = value === undefined;
  }
  if (!valid) throw new Error(`Invalid payload for ${channel}`);
};
