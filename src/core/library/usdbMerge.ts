// Takes a USDB version over into a local song.txt without losing anything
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
  return media.videoGap === undefined
    ? withoutHeader(result, "VIDEOGAP")
    : withHeader(result, "VIDEOGAP", media.videoGap);
};

/**
 * Notes (all voices) and the headers USDB has come from `remoteText`. Local
 * media headers, every local header USDB lacks, the text after "E", the line
 * ending and the RELATIVE format stay as they are.
 */
export const mergeUsdbUpdate = (
  localText: string,
  remoteText: string,
  media?: MergeMedia,
): UsdbMergeResult => {
  const local = parseSongTxt(localText);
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
  return { text: serializeSongTxt(song), removedLocalHeaders };
};
