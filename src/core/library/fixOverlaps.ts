// src/core/library/fixOverlaps.ts
// The one overlap repair that needs no judgement: a note that runs into the
// next one, where the next one starts later, ends where the next one
// starts. Same-start and out-of-order notes stay findings for the editor.
import { existsSync } from "node:fs";
import { Effect } from "effect";
import {
  loadSongForEdit,
  type SongFileError,
  saveEditedSong,
} from "../edit/songFile.ts";
import type { SongTxt } from "../edit/songTxt.ts";

/**
 * Compares each note with the one before it in its track, like the library
 * inspection does. notes counts the shortened notes.
 */
export const shortenSimpleOverlaps = (
  song: SongTxt,
): { song: SongTxt; notes: number } => {
  let notes = 0;
  const tracks = song.tracks.map((track) => ({
    ...track,
    notes: track.notes.map((note, index) => {
      const next = track.notes[index + 1];
      if (
        !next ||
        next.beat <= note.beat ||
        next.beat >= note.beat + note.length
      )
        return note;
      notes += 1;
      return { ...note, length: Math.max(1, next.beat - note.beat) };
    }),
  }));
  return { song: notes > 0 ? { ...song, tracks } : song, notes };
};

/**
 * Through the editor's save path: atomic, line endings kept, <name>.bak
 * written before the first change and never overwritten. `name` is the
 * folder's song file (resolveSongFile), song.txt when absent. A file without
 * simple overlaps is left untouched.
 */
export const fixSongOverlaps = (
  songDir: string,
  name?: string,
): Effect.Effect<{ notes: number }, SongFileError> =>
  Effect.gen(function* () {
    const loaded = yield* loadSongForEdit(songDir, existsSync, name);
    const { song, notes } = shortenSimpleOverlaps(loaded.song);
    if (notes > 0) yield* saveEditedSong(songDir, song, loaded.revision, name);
    return { notes };
  });
