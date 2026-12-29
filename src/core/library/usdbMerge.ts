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
import { LOCAL_HEADERS } from "./songHeaders.ts";
import { applyVideoGapShift, removeVideoGapShift } from "./videoGapShift.ts";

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
  for (const key of ["AUDIO", "VOCALS", "INSTRUMENTAL"])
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
 * Throws the coded errors of applyVideoGapShift.
 */
export const mergeUsdbUpdate = (
  localText: string,
  remoteText: string,
  media?: MergeMedia,
): UsdbMergeResult => {
  const unshifted = removeVideoGapShift(localText);
  const local = parseSongTxt(unshifted.text);
  const remote = parseSongTxt(remoteText);
  const fromRemote = remote.headers.filter(
    ({ key }) => !LOCAL_HEADERS.has(key.toUpperCase()),
  );
  const remoteKeys = new Set(fromRemote.map(({ key }) => key.toUpperCase()));
  const removedLocalHeaders = fromRemote
    .filter(
      ({ key, value }) =>
        value.trim() === "" && (headerValue(local, key) ?? "").trim() !== "",
    )
    .map(({ key }) => key.toUpperCase());

  let song: SongTxt = {
    headers: [
      ...fromRemote,
      // ENCODING is dropped: the merged file is written as UTF-8.
      ...local.headers.filter(({ key }) => {
        const upper = key.toUpperCase();
        return upper !== "ENCODING" && !remoteKeys.has(upper);
      }),
    ],
    tracks: remote.tracks,
    eol: local.eol,
    // Must match the local #RELATIVE header kept above.
    relative: local.relative,
    trailer: local.trailer,
  };
  if (media) song = withMedia(song, media);
  const merged = serializeSongTxt(song);
  const offset = media ? mediaOffset(media) : (unshifted.seconds ?? 0);
  return { text: applyVideoGapShift(merged, offset), removedLocalHeaders };
};
