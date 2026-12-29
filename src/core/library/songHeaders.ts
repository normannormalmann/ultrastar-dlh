// src/core/library/songHeaders.ts
// Header groups shared by the USDB update modules. A leaf module on purpose:
// it imports nothing, so any of them can use it without an import cycle.

/** Headers that describe the local copy (media, encoding, format), not the song. */
export const LOCAL_HEADERS: ReadonlySet<string> = new Set([
  "AUDIO",
  "MP3",
  "VIDEO",
  "VIDEOGAP",
  "COVER",
  "BACKGROUND",
  "ENCODING",
  "RELATIVE",
  // Stem tracks are produced locally (library tools), USDB never has them.
  "VOCALS",
  "INSTRUMENTAL",
  // Marker of a video offset folded into the timeline (videoGapShift.ts).
  "DLHVIDEOGAP",
]);

/** Headers that name the song's audio and video. */
export const MEDIA_HEADERS: readonly string[] = ["MP3", "AUDIO", "VIDEO"];

/** Headers that name the stem tracks (library tools). */
export const STEM_HEADERS: readonly string[] = ["VOCALS", "INSTRUMENTAL"];

/** Every header that names a file of the song folder. */
export const FILE_HEADERS: readonly string[] = [
  ...MEDIA_HEADERS,
  ...STEM_HEADERS,
  "COVER",
  "BACKGROUND",
];

/** Headers that feed the note timeline or the song's sections (upper case). */
export const MUSICAL_HEADERS: ReadonlySet<string> = new Set([
  "BPM",
  "GAP",
  "START",
  "END",
  "VIDEOGAP",
  "PREVIEWSTART",
  "MEDLEYSTARTBEAT",
  "MEDLEYENDBEAT",
  "CALCMEDLEY",
  "RESOLUTION",
  "NOTESGAP",
  "RELATIVE",
]);

/**
 * The "#KEY:value" lines of the header block (keys upper case, values as
 * written), without parsing the notes: the block ends at the first other
 * non-empty line; lines without a colon are skipped.
 */
export const headerBlock = (text: string): { key: string; value: string }[] => {
  const headers: { key: string; value: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, "").trim();
    if (line === "") continue;
    if (!line.startsWith("#")) break;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    headers.push({
      key: line.slice(1, colon).trim().toUpperCase(),
      value: line.slice(colon + 1),
    });
  }
  return headers;
};
