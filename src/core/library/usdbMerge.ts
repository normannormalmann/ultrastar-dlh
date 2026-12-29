// Takes a USDB version over into a local song file without losing anything
// that only the local file has.
import {
  headerValue,
  parseSongTxt,
  serializeSongTxt,
  withHeader,
  withoutHeader,
  type SongTxt,
} from "../edit/songTxt.ts";
import { LOCAL_HEADERS, STEM_HEADERS } from "./songHeaders.ts";
import { metadataEditsSinceBase, moveLocalBeatHeaders } from "./usdbClassify.ts";
import { applyVideoGapShift, removeVideoGapShift } from "./videoGapShift.ts";

/** The base without a folded video offset; null if it cannot be read. */
const parseUnshifted = (text: string): SongTxt | null => {
  try {
    return parseSongTxt(removeVideoGapShift(text).text);
  } catch {
    return null;
  }
};

/** Freshly downloaded media the merged file has to point to. */
export type MergeMedia = { file: string; videoGap?: string };

export type UsdbMergeResult = {
  text: string;
  /** Local headers that USDB explicitly empties. */
  removedLocalHeaders: string[];
};

const withMedia = (song: SongTxt, media: MergeMedia): SongTxt => {
  let result = withHeader(song, "MP3", media.file);
  result = withHeader(result, "VIDEO", media.file);
  // The old audio and stem tracks belong to the replaced media.
  for (const key of ["AUDIO", ...STEM_HEADERS])
    result = withoutHeader(result, key);
  // Re-added rather than replaced: folding the offset needs the key spelled
  // "VIDEOGAP".
  result = withoutHeader(result, "VIDEOGAP");
  return media.videoGap === undefined
    ? result
    : withHeader(result, "VIDEOGAP", media.videoGap);
};

/** The offset in seconds to fold into the merged timeline; 0 for none. */
const mediaOffset = (media: MergeMedia): number => {
  const seconds = Number(media.videoGap?.trim().replace(",", "."));
  return Number.isFinite(seconds) ? seconds : 0;
};

/**
 * Notes (all voices) and the headers USDB has come from `remoteText`. Local
 * media headers, every local header USDB lacks, the text after "E", the line
 * ending and the RELATIVE format stay as they are.
 *
 * A video offset folded into the local timeline (#DLHVIDEOGAP) is taken out
 * before merging and folded in again afterwards; new `media` brings its own
 * offset instead. An offset still pending in the local file stays pending.
 *
 * `baseText` is the USDB version stored at the last download or update: a
 * metadata header the user changed (or added, or deleted) since then while
 * USDB kept it keeps its local value, in place (metadataEditsSinceBase).
 * Without it, or if it does not parse, USDB's headers win as before.
 * Throws the coded errors of applyVideoGapShift.
 */
export const mergeUsdbUpdate = (
  localText: string,
  remoteText: string,
  media?: MergeMedia,
  baseText?: string,
): UsdbMergeResult => {
  const unshifted = removeVideoGapShift(localText);
  const local = parseSongTxt(unshifted.text);
  const remote = parseSongTxt(remoteText);
  const base = baseText === undefined ? null : parseUnshifted(baseText);
  const kept = base
    ? metadataEditsSinceBase(local, remote, base).kept
    : new Set<string>();
  const remoteOnly = remote.headers.filter(
    ({ key }) => !LOCAL_HEADERS.has(key.toUpperCase()),
  );
  const remoteKeys = new Set(remoteOnly.map(({ key }) => key.toUpperCase()));
  // A kept header takes USDB's place with the local line, or goes if the
  // user deleted it; the local copy below is then skipped via remoteKeys.
  const fromRemote = remoteOnly.flatMap((header) => {
    const upper = header.key.toUpperCase();
    if (!kept.has(upper)) return [header];
    const own = local.headers.find(({ key }) => key.toUpperCase() === upper);
    return own ? [own] : [];
  });
  const removedLocalHeaders = fromRemote
    .filter(
      ({ key, value }) =>
        value.trim() === "" && (headerValue(local, key) ?? "").trim() !== "",
    )
    .map(({ key }) => key.toUpperCase());

  let song: SongTxt = {
    headers: [
      ...fromRemote,
      // ENCODING stays too: the apply writes the file in its old encoding
      // (encodeSongText) and keeps the header consistent with it.
      ...local.headers.filter(({ key }) => !remoteKeys.has(key.toUpperCase())),
    ],
    tracks: remote.tracks,
    eol: local.eol,
    // Must match the local #RELATIVE header kept above.
    relative: local.relative,
    trailer: local.trailer,
  };
  // Beat headers only the local file has follow the notes to USDB's grid.
  for (const move of moveLocalBeatHeaders(local, remote))
    song =
      move.to === undefined
        ? withoutHeader(song, move.key)
        : withHeader(song, move.key, move.to);
  if (media) song = withMedia(song, media);
  const merged = serializeSongTxt(song);
  const offset = media ? mediaOffset(media) : (unshifted.seconds ?? 0);
  return { text: applyVideoGapShift(merged, offset), removedLocalHeaders };
};
