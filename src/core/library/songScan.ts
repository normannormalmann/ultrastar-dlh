import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
import { safeSongFile } from "./inspect.ts";

export type ScannedSong = {
  file: string;
  songDir: string;
  artist: string;
  title: string;
  audioPath: string;
};
export type ScanSkip = {
  file: string;
  reason: "unparsable" | "noAudioHeader" | "audioMissing";
};

/** Like scanSongFiles (no directory symlinks), but takes every *.txt. */
const listTxtFiles = async (root: string): Promise<string[]> => {
  const files: string[] = [];
  const visit = async (dir: string): Promise<void> => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt"))
        files.push(path);
    }
  };
  await visit(root);
  return files.sort();
};

/**
 * Finds every UltraStar song below root, whatever the txt is called. Files
 * that are not songs (no parse, no title/artist) are ignored silently.
 */
export const scanUltraStarSongs = (
  root: string,
): Effect.Effect<{ songs: ScannedSong[]; skipped: ScanSkip[] }, never> =>
  Effect.promise(async () => {
    const songs: ScannedSong[] = [];
    const skipped: ScanSkip[] = [];
    for (const file of await listTxtFiles(root)) {
      let song: ReturnType<typeof parseSongTxt>;
      try {
        song = parseSongTxt(decodeSongBytes(await readFile(file)).text);
      } catch {
        continue;
      }
      const artist = headerValue(song, "ARTIST")?.trim() ?? "";
      const title = headerValue(song, "TITLE")?.trim() ?? "";
      if (!artist || !title) continue;
      // A blank #AUDIO counts as absent, so foreign txts fall back to #MP3.
      const audio =
        headerValue(song, "AUDIO")?.trim() ||
        headerValue(song, "MP3")?.trim() ||
        "";
      if (!audio) {
        skipped.push({ file, reason: "noAudioHeader" });
        continue;
      }
      const songDir = resolve(file, "..");
      const audioPath = await safeSongFile(songDir, audio);
      if (!audioPath) {
        skipped.push({ file, reason: "audioMissing" });
        continue;
      }
      songs.push({ file, songDir, artist, title, audioPath });
    }
    return { songs, skipped };
  });
