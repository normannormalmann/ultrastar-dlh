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
